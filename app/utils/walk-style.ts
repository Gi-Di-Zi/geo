import type { Coordinate } from 'ol/coordinate.js'
import { LineString, MultiLineString } from 'ol/geom.js'
import { Stroke, Style } from 'ol/style.js'
import type { StyleFunction } from 'ol/style/Style.js'
import { ink, type Paint } from './walk-conditions.ts'

export type WalkSection = 'all' | 'out' | 'back'

export const walkColors = { out: '#00775d', back: '#6041bd' }

const edge = (a: Coordinate, b: Coordinate) => [a.join(), b.join()].sort().join('|')

// 같은 길을 되짚는 구간만 진행 방향 기준 오른쪽으로 옮긴다.
function separate(points: Coordinate[], shared: Set<string>) {
  const shifts = points.map(() => ({ x: 0, y: 0 }))

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!

    if (!shared.has(edge(a, b))) continue
    const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!
    const length = Math.hypot(dx, dy)

    if (!length) continue

    for (const shift of [shifts[i - 1]!, shifts[i]!]) {
      shift.x += dy / length
      shift.y -= dx / length
    }
  }

  return (offset: number) => points.map((point, i) => {
    const { x, y } = shifts[i]!
    const length = Math.hypot(x, y)

    if (!length || !offset) return point

    return [point[0]! + offset * x / length, point[1]! + offset * y / length]
  })
}

// 화살표 크기와 간격을 화면 픽셀로 맞추고 각 화살표가 놓인 선분의 방향을 따른다.
function arrows(path: LineString, resolution: number) {
  const length = path.getLength()
  const count = Math.min(240, Math.max(1, Math.round(length / resolution / 74)))
  const step = length / count
  let next = step / 2
  const heads: Coordinate[][] = []

  path.forEachSegment((a, b) => {
    const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!
    const size = Math.hypot(dx, dy)

    if (!size) return
    const x = dx * resolution / size, y = dy * resolution / size

    while (next < size) {
      const cx = a[0]! + dx * next / size, cy = a[1]! + dy * next / size

      heads.push([
        [cx - 3 * x - 4 * y, cy - 3 * y + 4 * x],
        [cx + 3 * x, cy + 3 * y],
        [cx - 3 * x + 4 * y, cy - 3 * y - 4 * x],
      ])
      next += step
    }

    next -= size
  })

  return new MultiLineString(heads)
}

function sectionStyles(path: LineString, part: 'out' | 'back', resolution: number, paint: Paint, start: number) {
  const color = paint.length ? ink.unknown : walkColors[part]
  const heads = arrows(path, resolution)

  const styles = [
    new Style({ geometry: path, zIndex: 0, stroke: new Stroke({ color: 'white', width: 10 }) }),
    new Style({ geometry: path, zIndex: 1, stroke: new Stroke({ color, width: 6 }) }),
    new Style({ geometry: heads, zIndex: 2, stroke: new Stroke({ color, width: 5 }) }),
    new Style({ geometry: heads, zIndex: 3, stroke: new Stroke({ color: 'white', width: 2.4 }) }),
  ]

  if (!paint.length) return styles
  const points = path.getCoordinates()
  const groups = new Map<string, Coordinate[][]>()

  for (let i = 1; i < points.length; i++) {
    const tag = paint[start + i - 1]

    if (!tag || tag === 'unknown') continue
    const lines = groups.get(ink[tag]) ?? []

    lines.push([points[i - 1]!, points[i]!])
    groups.set(ink[tag], lines)
  }

  for (const [shade, lines] of groups) {
    styles.push(new Style({ geometry: new MultiLineString(lines), zIndex: 1, stroke: new Stroke({ color: shade, width: 6 }) }))
  }

  return styles
}

export function walkStyle(path: LineString, turnIndex: number, section: () => WalkSection, conditions?: () => Paint): StyleFunction {
  const points = path.getCoordinates()
  const out = points.slice(0, turnIndex + 1), back = points.slice(turnIndex)
  const visited = new Set<string>(), shared = new Set<string>()
  const repeated = new MultiLineString([])

  for (let i = 1; i < points.length; i++) {
    const key = edge(points[i - 1]!, points[i]!)

    if (visited.has(key)) {
      shared.add(key)
      repeated.appendLineString(new LineString([points[i - 1]!, points[i]!]))
    }

    visited.add(key)
  }

  const outbound = separate(out, shared), inbound = separate(back, shared)
  let previous = 0, visible: WalkSection | undefined
  let profile: Paint | undefined
  let styles: Style[] = []

  return (_, resolution) => {
    const part = section()
    const paint = conditions?.()

    if (resolution === previous && part === visible && profile === paint) return styles
    profile = paint
    previous = resolution
    visible = part
    const offset = part === 'all' ? resolution * 4.5 : 0

    styles = []

    if (part !== 'back') styles.push(...sectionStyles(new LineString(outbound(offset)), 'out', resolution, paint ?? [], 0))

    if (part !== 'out') styles.push(...sectionStyles(new LineString(inbound(offset)), 'back', resolution, paint ?? [], turnIndex))

    if (part === 'all' && shared.size) {
      styles.push(new Style({ geometry: repeated, zIndex: -1, stroke: new Stroke({ color: '#e99c19', width: 23 }) }))
    }

    return styles
  }
}
