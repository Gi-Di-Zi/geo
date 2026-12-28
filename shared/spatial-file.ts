import { array, discriminatedUnion, literal, maximum, minimum, minLength, number, object, tuple } from 'zod/mini'
import { colOf } from './sniff.ts'
import { XY_NAMES } from './catalog/attribute/csv.ts'
import { readDelimited } from './link/delimited.ts'

// 두 지도에서 공통으로 읽을 수 있는 2D 위경도 좌표와 도형
const position = tuple([number().check(minimum(-180), maximum(180)), number().check(minimum(-85.05), maximum(85.05))])
const line = array(position).check(minLength(2))
const polygon = array(array(position).check(minLength(4))).check(minLength(1))

export const geometry = discriminatedUnion('type', [
  object({ type: literal('Point'), coordinates: position }),
  object({ type: literal('MultiPoint'), coordinates: array(position).check(minLength(1)) }),
  object({ type: literal('LineString'), coordinates: line }),
  object({ type: literal('MultiLineString'), coordinates: array(line).check(minLength(1)) }),
  object({ type: literal('Polygon'), coordinates: polygon }),
  object({ type: literal('MultiPolygon'), coordinates: array(polygon).check(minLength(1)) }),
])

export function readCoordinateTable(source: string, maxBytes: number) {
  const first = source.split(/\r?\n/, 1)[0] ?? ''
  const separator = [',', ';', '\t', '|'].sort((a, b) => first.split(b).length - first.split(a).length)[0]!
  const [header, ...rows] = readDelimited(source, separator, { uncompressedBytes: maxBytes, rows: 10000, columns: 256 })
  const names = header?.map(value => value.trim()) ?? []
  const x = colOf(names, XY_NAMES.x), y = colOf(names, XY_NAMES.y)

  return { names, rows, x, y, separator }
}
