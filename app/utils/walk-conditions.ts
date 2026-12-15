import type { Coordinate } from 'ol/coordinate.js'
import { fromLonLat } from 'ol/proj.js'
import { getDistance } from 'ol/sphere.js'
import type { Leg } from '../../shared/directions/transit.ts'

export type WalkMode = 'normal' | 'surface' | 'grade'

export type Surface = 'paved' | 'blocks' | 'unpaved' | 'gravel' | 'unknown'

export type Grade = 'up' | 'steepUp' | 'down' | 'steepDown' | 'flat' | 'unknown'

export type Paint = (Surface | Grade)[]

export const ink = {
  paved: '#1760c0', blocks: '#7933b1', unpaved: '#995018', gravel: '#db8410', unknown: '#697589',
  up: '#e66c13', steepUp: '#b4253d', flat: '#00755b', down: '#1387bf', steepDown: '#3939ac',
}

export function surface(tag: string): Surface {
  if (/^(?:paving_stones|sett|cobblestone|concrete:plates)$/.test(tag)) return 'blocks'

  if (/^(?:gravel|fine_gravel|pebblestone)$/.test(tag)) return 'gravel'

  if (/^(?:paved|asphalt|concrete|concrete:lanes|metal|wood)$/.test(tag)) return 'paved'

  if (/^(?:unpaved|dirt|earth|ground|sand|mud|grass|compacted|rock|woodchips)$/.test(tag)) return 'unpaved'

  return 'unknown'
}

// BRouter의 각 행은 해당 구간이 끝나는 지점을 백만분의 일 도 단위로 기록한다.
// 경로가 같은 점을 두 번 지날 수 있어 전진하면서만 찾는다.
export function courseSurfaces(leg: Leg) {
  const [header, ...rows] = leg.profile?.messages ?? []
  const lon = header?.indexOf('Longitude') ?? -1
  const lat = header?.indexOf('Latitude') ?? -1
  const tags = header?.indexOf('WayTags') ?? -1
  const values: Surface[] = Array.from({ length: leg.path.length - 1 }, () => 'unknown')

  if (lon < 0 || lat < 0 || tags < 0) return values
  let index = 0

  for (const row of rows) {
    const x = Number(row[lon]), y = Number(row[lat])

    if (!Number.isInteger(x) || !Number.isInteger(y)) break
    let end = index

    while (end < leg.path.length) {
      const point = leg.path[end]!

      if (Math.round(point[0] * 1e6) === x && Math.round(point[1] * 1e6) === y) break
      end++
    }

    if (end === leg.path.length) break
    const material = /(?:^| )surface=([^ ]+)/.exec(row[tags] ?? '')?.[1]

    values.fill(surface(material ?? ''), index, end)
    index = end
  }

  return values
}

// 짧은 선분의 높이 오차가 급경사로 보이지 않도록 약 40m 구간의 변화량을 쓴다.
export function grades(points: Coordinate[], heights: (number | undefined)[], scale: number): Grade[] {
  const lengths = [0]
  const result: Grade[] = []

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!

    lengths.push(lengths[i - 1]! + scale * Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!))
  }

  function height(index: number, neighbor: number, distance: number) {
    const first = heights[index], second = heights[neighbor]

    if (first === undefined || second === undefined) return
    const span = lengths[neighbor]! - lengths[index]!

    return span ? first + (second - first) * (distance - lengths[index]!) / span : first
  }

  for (let i = 1; i < points.length; i++) {
    let left = i - 1, right = i
    const start = (lengths[i - 1]! + lengths[i]!) / 2

    while (left && start - lengths[left]! < 20 && heights[left - 1] !== undefined) left--

    while (right + 1 < points.length && lengths[right]! - start < 20 && heights[right + 1] !== undefined) right++
    const from = Math.max(lengths[left]!, start - 20)
    const to = Math.min(lengths[right]!, start + 20)
    const a = height(left, left + 1, from), b = height(right, right - 1, to)
    const distance = to - from

    if (a === undefined || b === undefined || heights[i] === undefined || heights[i - 1] === undefined || distance < 12) {
      result.push('unknown')
      continue
    }

    const slope = (b - a) / distance

    if (slope >= .08) result.push('steepUp')
    else if (slope <= -.08) result.push('steepDown')
    else result.push(slope >= .03 ? 'up' : slope <= -.03 ? 'down' : 'flat')
  }

  return result
}

export function conditionDistances(leg: Leg, paint: Paint, section: 'all' | 'out' | 'back') {
  const meters = new Map<Paint[number], number>()
  const start = section === 'back' ? leg.turnIndex ?? 0 : 0
  const end = section === 'out' ? leg.turnIndex ?? paint.length : paint.length

  for (let i = start; i < end; i++) {
    const tag = paint[i]

    if (tag) meters.set(tag, (meters.get(tag) ?? 0) + getDistance(leg.path[i]!, leg.path[i + 1]!))
  }

  return meters
}

export type RoadLookup = (from: Coordinate, to: Coordinate) => Surface

export type Elevation = (point: Coordinate) => number | undefined

export function routePaint(leg: Leg, mode: WalkMode, road?: RoadLookup, elevation?: Elevation): Paint {
  if (mode === 'normal') return []
  const points = leg.path.map(p => fromLonLat(p))

  if (mode === 'surface') {
    return courseSurfaces(leg).map((tag, i) => {
      if (tag !== 'unknown' || !road) return tag

      return road(points[i]!, points[i + 1]!)
    })
  }

  const scale = Math.cos(leg.path[0]![1] * Math.PI / 180)

  // 반환점에서 진행 방향이 바뀔 때 양쪽 구간의 높이 변화가 서로 상쇄되지 않게 한다.
  function part(start: number, end: number) {
    const segment = points.slice(start, end)
    const heights = leg.profile?.heights?.slice(start, end)
    const measured = heights ? grades(segment, heights, scale) : []

    if (measured.length && !measured.includes('unknown')) return measured
    const terrain = grades(segment, segment.map(p => elevation?.(p)), scale)

    return terrain.map((tag, i) => measured[i] && measured[i] !== 'unknown' ? measured[i] : tag)
  }

  if (!leg.turnIndex) return part(0, points.length)

  return [...part(0, leg.turnIndex + 1), ...part(leg.turnIndex, points.length)]
}
