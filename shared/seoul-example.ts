import { array, int, length, minLength, minimum, number, object, string, tuple } from 'zod/mini'

export const overviewFile = 'seoul-areas-dining-2026-v1.json'
const point = tuple([number(), number()])
const count = int().check(minimum(0))

export const overviewSchema = array(object({
  name: string().check(minLength(1)),
  center: point,
  ring: array(point).check(minLength(4)),
  sales: tuple([count, count]),
})).check(length(25))

export type Overview = ReturnType<typeof overviewSchema.parse>

export type Quarter = 1 | 2

export function quarterFile(areas: Overview, quarter: Quarter) {
  const features = areas.map(area => ({
    type: 'Feature',
    properties: { 자치구: area.name, '주말 외식 추정 결제 건수': area.sales[quarter - 1] },
    geometry: { type: 'Polygon', coordinates: [area.ring] },
  }))

  return new File([JSON.stringify({ type: 'FeatureCollection', features })], '서울 외식업 2026년 ' + quarter + '분기.geojson', { type: 'application/geo+json' })
}
