import { array, int, json, literal, maxLength, minLength, never, nullish, object, optional, record, string, union, type JSONType } from 'zod/mini'
import { geometry, readCoordinateTable } from './spatial-file.ts'

export const fileLimit = 2 * 1024 ** 2
export const identifier = union([string(), int()])

const feature = object({
  type: literal('Feature'), id: nullish(identifier), geometry,
  properties: nullish(record(string(), json())), crs: optional(never()),
})

const collection = object({
  type: literal('FeatureCollection'), crs: optional(never()),
  features: array(json()).check(minLength(1), maxLength(10000)),
})

export type Geometry = ReturnType<typeof geometry.parse>

export interface Attributes {
  row: number
  id: string
  fields: Map<string, JSONType>
}

export interface Entry extends Attributes {
  geometry: Geometry
}

export interface SpatialIssue extends Attributes {
  reason: string
}

export interface SpatialCheck {
  rows: Entry[]
  issues: SpatialIssue[]
  filtered?: string
}

export async function decodeSpatial(file: File) {
  const data = await file.arrayBuffer()

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    if (!/\.csv$/i.test(file.name)) throw new Error('GeoJSON은 UTF-8로 저장하세요.')

    return new TextDecoder('euc-kr', { fatal: true }).decode(data)
  }
}

function checkTable(source: string): SpatialCheck {
  const { rows, names, x, y, separator } = readCoordinateTable(source, fileLimit)

  if (x < 0 || y < 0) throw new Error('경도와 위도 열이 필요합니다. lon, lat 또는 x, y도 사용할 수 있습니다.')

  if (names.includes('') || new Set(names).size !== names.length) throw new Error('첫 행에 비어 있거나 중복된 열 이름이 있습니다.')

  const good: Entry[] = []
  const issues: SpatialIssue[] = []
  const kept = [names]

  for (const [index, values] of rows.entries()) {
    if (values.every(value => !value.trim())) continue
    const row = index + 2
    const fields = new Map<string, JSONType>()

    for (const [i, name] of names.entries()) {
      if (i !== x && i !== y && i < values.length) fields.set(name, values[i]!)
    }

    const base = { row, id: '', fields }
    const lon = values[x]?.trim(), lat = values[y]?.trim()
    const coords = [Number(lon), Number(lat)]
    const point = geometry.safeParse({ type: 'Point', coordinates: coords })

    if (values.length !== names.length) issues.push({ ...base, reason: '열 수가 첫 행과 다릅니다.' })
    else if (!lon || !lat) issues.push({ ...base, reason: !lon && !lat ? '경도와 위도 누락' : !lon ? '경도 누락' : '위도 누락' })
    else if (!coords.every(Number.isFinite)) issues.push({ ...base, reason: '좌표가 숫자가 아닙니다.' })
    else if (!point.success) issues.push({ ...base, reason: '위경도 범위 밖입니다. 열 순서와 좌표계를 확인하세요.' })
    else {
      good.push({ ...base, geometry: point.data })
      kept.push(values)
    }
  }

  // 내부 변환용 CSV만 다시 만든다. 원래의 열 순서와 셀 값, 구분자를 보존한다.
  const filtered = issues.length && good.length ? kept.map(values => values.map(value =>
    value.includes(separator) || /["\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value,
  ).join(separator)).join('\r\n') : undefined

  return { rows: good, issues, filtered }
}

function openRing(g: Geometry) {
  const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []

  return polygons.some(rings => rings.some(ring =>
    ring[0]![0] !== ring.at(-1)![0] || ring[0]![1] !== ring.at(-1)![1],
  ))
}

const attributes = object({ id: nullish(identifier), properties: nullish(record(string(), json())) })
const geoError = '2D 위경도 GeoJSON을 사용하세요. 좌표계 지정, 빈 도형, 3차원 좌표는 지원하지 않습니다.'

function checkFeatures(source: string): SpatialCheck {
  const input: unknown = JSON.parse(source)
  const standalone = geometry.safeParse(input)

  if (standalone.success && !openRing(standalone.data) && object({ crs: optional(never()) }).safeParse(input).success) {
    return { rows: [{ row: 1, id: '', fields: new Map(), geometry: standalone.data }], issues: [] }
  }

  const group = collection.safeParse(input)
  const single = object({ type: literal('Feature') }).safeParse(input)

  if (!group.success && !single.success) throw new Error(geoError + ' 최대 1만 개까지 검사합니다.')

  const items = group.success ? group.data.features : [input]
  const rows: Entry[] = []
  const issues: SpatialIssue[] = []
  const kept = []

  for (const [index, raw] of items.entries()) {
    const item = feature.safeParse(raw)
    const values = item.success ? item.data : attributes.safeParse(raw).data

    const base = {
      row: index + 1, id: String(values?.id ?? '').trim(),
      fields: new Map(Object.entries(values?.properties ?? {})),
    }

    if (!item.success) issues.push({ ...base, reason: geoError })
    else if (openRing(item.data.geometry)) issues.push({ ...base, reason: '다각형의 시작점과 끝점이 다릅니다.' })
    else {
      rows.push({ ...base, geometry: item.data.geometry })
      kept.push(raw)
    }
  }

  const filtered = issues.length && rows.length ? JSON.stringify({ type: 'FeatureCollection', features: kept }) : undefined

  return { rows, issues, filtered }
}

export function inspectSpatial(name: string, source: string) {
  const text = source.replace(/^\uFEFF/, '')

  return /\.(csv|xlsx)$/i.test(name) ? checkTable(text) : checkFeatures(text)
}

export function issueCsv(issues: SpatialIssue[]) {
  // 원본의 주소나 속성은 오류 목록에 넣지 않는다.
  return '\uFEFF원본 순번,오류 내용\r\n' + issues.map(item =>
    item.row + ',"' + item.reason.replaceAll('"', '""') + '"\r\n',
  ).join('')
}
