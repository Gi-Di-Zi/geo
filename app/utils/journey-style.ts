import { MultiPoint, Point } from 'ol/geom.js'
import type { LineString } from 'ol/geom.js'
import BusStop from 'ol/style/RegularShape.js'
import { Circle, Fill, Stroke, Style, Text } from 'ol/style.js'
import type { StyleFunction } from 'ol/style/Style.js'
import { legColor } from '../../shared/directions/transit.ts'
import type { Leg } from '../../shared/directions/transit.ts'

export function stopSymbol(bus: boolean, color: string) {
  const fill = new Fill({ color: 'white' })
  const stroke = new Stroke({ color, width: 2, lineJoin: 'round' })
  const radius = 3.5

  return bus
    ? new BusStop({ points: 4, angle: Math.PI / 4, radius: radius * Math.SQRT2, fill, stroke })
    : new Circle({ radius, fill, stroke })
}

// 노선명은 지도 안쪽으로 펼치고 가로 구간에서는 선을 가리지 않도록 위로 띄운다.
function labelPlacement(path: LineString, centerX: number) {
  const middle = path.getCoordinateAt(.5)
  const before = path.getCoordinateAt(.45)
  const after = path.getCoordinateAt(.55)
  const horizontal = Math.abs(after[0]! - before[0]!) > Math.abs(after[1]! - before[1]!) * 1.5
  const right = middle[0]! < centerX

  return {
    middle, offsetX: right ? 19 : -19, offsetY: horizontal ? -24 : 0,
    textAlign: right ? 'left' : 'right',
  } as const
}

export function journeyStyle(path: LineString, leg: Leg, transit: boolean, active: boolean, centerX: number, loop = false): StyleFunction {
  const walking = transit && leg.mode === 'walk'
  const bus = leg.mode === 'bus'
  const color = loop ? '#00775d' : active ? (walking ? '#384858' : legColor(leg)) : '#8094ac'

  const styles = [
    new Style({ stroke: new Stroke({ color: 'white', width: walking ? 7 : 10 }) }),
    new Style({ zIndex: 1, stroke: new Stroke({
      color, width: walking ? 4 : 6, lineCap: bus ? 'butt' : 'round',
      lineDash: bus ? [14, 6] : walking ? [0.1, 8] : [],
    }) }),
  ]

  if (loop) {
    for (const fraction of [.12, .36, .62, .86]) {
      const a = path.getCoordinateAt(fraction - .006), b = path.getCoordinateAt(fraction + .006)

      styles.push(new Style({
        zIndex: 2, geometry: new Point(path.getCoordinateAt(fraction)),
        text: new Text({
          text: '❯', font: 'bold 14px sans-serif', rotation: Math.atan2(a[1]! - b[1]!, b[0]! - a[0]!),
          fill: new Fill({ color: 'white' }), stroke: new Stroke({ color, width: 3 }),
        }),
      }))
    }
  }

  if (!bus && leg.mode !== 'rail') return () => styles

  if (active) {
    const { middle, ...placement } = labelPlacement(path, centerX)

    styles.push(new Style({
      zIndex: 3, geometry: new Point(middle),
      text: new Text({
        text: bus ? '버스 ' + leg.line + '번' : '지하철 ' + leg.line,
        ...placement, font: 'bold 12px "IBM Plex Sans KR", sans-serif', padding: [4, 7, 4, 7],
        fill: new Fill({ color: '#132943' }), backgroundFill: new Fill({ color: 'white' }),
        backgroundStroke: new Stroke({ color, width: 2, lineJoin: 'round' }),
      }),
    }))
  }

  const points = path.getCoordinates()
  const stops = new MultiPoint([])

  styles.push(new Style({ zIndex: 2, geometry: stops, image: stopSymbol(bus, color) }))
  let previous = 0

  // 축소했을 때 기호가 연속해서 선을 덮지 않도록 중간 정류장만 솎는다.
  return (_, resolution) => {
    if (resolution === previous) return styles
    previous = resolution
    const gap = (bus ? 24 : 14) * resolution
    const last = points.at(-1)!
    const visible = [points[0]!]

    for (const point of points.slice(1, -1)) {
      const before = visible.at(-1)!

      if (Math.hypot(point[0]! - before[0]!, point[1]! - before[1]!) < gap) continue

      if (Math.hypot(point[0]! - last[0]!, point[1]! - last[1]!) >= gap) visible.push(point)
    }

    stops.setCoordinates([...visible, last])

    return styles
  }
}
