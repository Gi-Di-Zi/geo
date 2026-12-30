import { decodeSpatial, identifier, inspectSpatial, fileLimit, type Attributes, type Entry, type SpatialCheck, type SpatialIssue } from '../spatial-quality.ts'

export { fileLimit, type Entry, type Geometry } from '../spatial-quality.ts'

export const featureId = 'feature-id'

export interface Dataset {
  name: string
  rows: Entry[]
  keys: { value: string; label: string }[]
  issues: SpatialIssue[]
}

export class NoValidLocations extends Error {
  check: SpatialCheck
  nameOfFile: string

  constructor(name: string, check: SpatialCheck) {
    const first = check.issues[0]!
    const unit = /\.(csv|xlsx)$/i.test(name) ? '행' : '번째 객체'

    super(first.row + unit + ' · ' + first.reason)
    this.nameOfFile = name
    this.check = check
  }
}

export function keyValue(entry: Attributes, key: string) {
  if (key === featureId) return entry.id
  const value = identifier.safeParse(entry.fields.get(key.slice(2)))

  return value.success ? String(value.data).trim() : ''
}

export function parseDataset(name: string, source: string, formatName = name): Dataset {
  const { rows, issues } = inspectSpatial(formatName, source)

  if (!rows.length && issues.length) throw new NoValidLocations(name, { rows, issues })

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

  return { name, rows, keys, issues }
}

export async function readDataset(file: File, name = file.name) {
  if (!/\.(csv|geojson|json)$/i.test(file.name)) throw new Error('엑셀(.xlsx), CSV, GeoJSON, SHP 묶음(.zip) 또는 GeoPackage(.gpkg)를 선택하세요.')

  if (!file.size || file.size > fileLimit) throw new Error('비어 있지 않은 2MiB 이하 파일을 선택하세요.')
  const source = await decodeSpatial(file)

  try {
    return parseDataset(name, source, file.name)
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('JSON 문법을 확인하세요.')
    throw error
  }
}
