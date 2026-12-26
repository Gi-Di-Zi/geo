import { array, int, json, literal, maxLength, minLength, never, nullish, object, optional, record, string, union, type JSONType } from 'zod/mini'
import { geometry, readCoordinateTable } from '../spatial-file.ts'

export const fileLimit = 2 * 1024 ** 2
export const featureId = 'feature-id'
const identifier = union([string(), int()])

const feature = object({
  type: literal('Feature'), id: nullish(identifier), geometry,
  properties: nullish(record(string(), json())), crs: optional(never()),
})

const collection = object({
  type: literal('FeatureCollection'), crs: optional(never()),
  features: array(feature).check(minLength(1), maxLength(10000)),
})

export type Geometry = ReturnType<typeof geometry.parse>

export interface Entry {
  row: number
  id: string
  fields: Map<string, JSONType>
  geometry: Geometry
}

export interface Dataset {
  name: string
  rows: Entry[]
  keys: { value: string; label: string }[]
}

function csv(source: string) {
  const { rows, names, x, y } = readCoordinateTable(source, fileLimit)

  if (x < 0 || y < 0) throw new Error('경도와 위도 열이 필요합니다. lon, lat 또는 x, y도 사용할 수 있습니다.')

  if (names.includes('') || new Set(names).size !== names.length) throw new Error('첫 행에 비어 있거나 중복된 열 이름이 있습니다.')
  const points: Entry[] = []

  for (const [index, values] of rows.entries()) {
    if (values.every(value => !value.trim())) continue
    const row = index + 2

    if (values.length !== names.length) throw new Error(row + '행의 열 수가 첫 행과 다릅니다.')
    const coords = [x, y].map(i => values[i]?.trim() ? Number(values[i]) : NaN)
    const point = geometry.safeParse({ type: 'Point', coordinates: coords })

    if (!point.success) throw new Error(row + '행의 경도와 위도를 확인하세요. 미터 단위 좌표는 위경도로 바꿔 주세요.')
    const fields = new Map<string, JSONType>()

    for (const [i, name] of names.entries()) {
      if (i !== x && i !== y) fields.set(name, values[i]!)
    }

    points.push({ row, id: '', fields, geometry: point.data })
  }

  return points
}

function geojson(source: string) {
  const input: unknown = JSON.parse(source)
  const single = feature.safeParse(input)
  const parsed = collection.safeParse(single.success ? { type: 'FeatureCollection', features: [single.data] } : input)

  if (!parsed.success) {
    const position = parsed.error.issues[0]?.path[1]
    const prefix = Number.isInteger(position) ? (Number(position) + 1) + '번째 객체를 확인하세요. ' : ''

    throw new Error(prefix + '2D 위경도 GeoJSON Feature 또는 FeatureCollection을 사용하세요. 좌표계 지정, 빈 도형, 3차원 좌표는 지원하지 않습니다.')
  }

  return parsed.data.features.map((item, index) => {
    const g = item.geometry
    const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []

    for (const rings of polygons) {
      if (rings.some(ring => ring[0]![0] !== ring.at(-1)![0] || ring[0]![1] !== ring.at(-1)![1])) {
        throw new Error((index + 1) + '번째 다각형의 시작점과 끝점이 다릅니다.')
      }
    }

    return { row: index + 1, id: String(item.id ?? '').trim(), fields: new Map(Object.entries(item.properties ?? {})), geometry: g }
  })
}

export function keyValue(entry: Entry, key: string) {
  if (key === featureId) return entry.id
  const value = identifier.safeParse(entry.fields.get(key.slice(2)))

  return value.success ? String(value.data).trim() : ''
}

export function parseDataset(name: string, source: string): Dataset {
  const text = source.replace(/^\uFEFF/, '')
  const rows = /\.csv$/i.test(name) ? csv(text) : geojson(text)

  if (!rows.length) throw new Error('비교할 데이터가 없습니다. 파일 내용을 확인하세요.')
  const fields = new Set<string>()

  for (const entry of rows) {
    for (const [field, value] of entry.fields) {
      if (field.trim() && identifier.safeParse(value).success) fields.add(field)
    }

    if (fields.size > 256) throw new Error('식별자 후보가 너무 많습니다. 필요한 속성만 남겨 주세요.')
  }

  const keys = [...fields].map(label => ({ label, value: 'p:' + label }))

  if (rows.some(entry => entry.id)) keys.unshift({ label: 'GeoJSON 객체 ID', value: featureId })

  if (!keys.length) throw new Error('항목을 연결할 식별자가 없습니다. 두 파일에 같은 기준의 ID를 넣어 주세요.')

  return { name, rows, keys }
}

export async function readDataset(file: File) {
  if (!/\.(csv|geojson|json)$/i.test(file.name)) throw new Error('CSV, GeoJSON 또는 JSON 파일을 선택하세요.')

  if (!file.size || file.size > fileLimit) throw new Error('비어 있지 않은 2MiB 이하 파일을 선택하세요.')
  const data = await file.arrayBuffer()
  let source: string

  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    if (!/\.csv$/i.test(file.name)) throw new Error('GeoJSON은 UTF-8로 저장하세요.')
    source = new TextDecoder('euc-kr', { fatal: true }).decode(data)
  }

  try {
    return parseDataset(file.name, source)
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('JSON 문법을 확인하세요.')
    throw error
  }
}
