import GeoJSON from 'ol/format/GeoJSON.js'
import WKB from 'ol/format/WKB.js'
import SimpleGeometry from 'ol/geom/SimpleGeometry.js'
import proj4 from 'proj4'
import initSqlJs, { type Database, type SqlValue } from 'sql.js'
import { int, nullish, string, tuple } from 'zod/mini'
import { LOCATION_CRS } from '../link/location.ts'
import type { VectorLayer } from './vector.ts'

const invalid = 'GeoPackage의 벡터 레이어를 읽을 수 없습니다. 2D 점·선·면 데이터인지 확인하세요.'
const wkb = new WKB()
const geo = new GeoJSON()
const layerRecord = tuple([string(), string(), int(), nullish(string()), nullish(int())])

// OGC GeoPackage 1.4의 표준 바이너리 헤더 뒤에 WKB가 이어진다.
function readGeometry(blob: SqlValue | undefined, srs: number, projection: string) {
  if (blob === null) return null

  if (!(blob instanceof Uint8Array) || blob.length < 8) throw new Error(invalid)
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  const flags = view.getUint8(3)
  const envelope = [0, 32, 48, 48, 64][(flags >> 1) & 7]

  if (view.getUint16(0) !== 0x4750 || view.getUint8(2) !== 0 || flags & 0xe0 || envelope === undefined
      || view.getInt32(4, !!(flags & 1)) !== srs) throw new Error(invalid)

  if (flags & 16) return null
  const geometry = wkb.readGeometry(blob.slice(8 + envelope))

  if (!(geometry instanceof SimpleGeometry) || geometry.getStride() !== 2) throw new Error(invalid)

  if (projection !== 'EPSG:4326') {
    const transform = proj4(projection, 'EPSG:4326')

    geometry.applyTransform((input, output = input) => {
      for (let i = 0; i < input.length; i += 2) {
        const xy = transform.forward([input[i]!, input[i + 1]!])

        output[i] = xy[0]!
        output[i + 1] = xy[1]!
      }

      return output
    })
  }

  return geo.writeGeometryObject(geometry)
}

function readTable(db: Database, table: string, column: string, srs: number, projection: string) {
  // 실제 테이블 이름만 사용하고, 인용 부호가 들어가는 레이어 이름도 식별자 하나로 다룬다.
  const statement = db.prepare('SELECT * FROM "' + table.replaceAll('"', '""') + '" LIMIT 10001')
  const features = []

  try {
    const columns = statement.getColumnNames()
    const geom = columns.indexOf(column)

    if (geom < 0 || columns.length > 257) throw new Error(invalid)

    while (statement.step()) {
      if (features.length === 10000) throw new Error(table + ' 레이어는 1만 개 항목을 초과합니다.')
      const values = statement.get()

      const fields = columns.flatMap((name, index) => {
        const value = values[index]

        if (index === geom || value instanceof Uint8Array) return []

        if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
          throw new Error('큰 정수는 문자열로 변환한 다음 비교하세요.')
        }

        return [[name, value]]
      })

      features.push({ type: 'Feature', properties: Object.fromEntries(fields), geometry: readGeometry(values[geom], srs, projection) })
    }
  } finally {
    statement.free()
  }

  return features
}

export async function packageLayers(file: File, wasm?: string): Promise<VectorLayer[]> {
  const data = new Uint8Array(await file.arrayBuffer())

  if (new TextDecoder().decode(data.subarray(0, 16)) !== 'SQLite format 3\0'
      || !['GPKG', 'GP10', 'GP11'].includes(new TextDecoder().decode(data.subarray(68, 72)))) {
    throw new Error('GeoPackage(.gpkg) 파일인지 확인하세요.')
  }

  const SQL = await initSqlJs(wasm ? { locateFile: () => wasm } : undefined)
  const db = new SQL.Database(data)

  try {
    db.run('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;')
    const tables = new Set(db.exec("SELECT name FROM pragma_table_list WHERE schema='main' AND type='table'")[0]?.values.map(row => row[0]))

    if (!tables.has('gpkg_geometry_columns') || !tables.has('gpkg_spatial_ref_sys')) throw new Error(invalid)

    const layers = db.exec(`SELECT g.table_name, g.column_name, g.srs_id, s.organization, s.organization_coordsys_id
      FROM gpkg_geometry_columns AS g LEFT JOIN gpkg_spatial_ref_sys AS s ON g.srs_id = s.srs_id
      ORDER BY g.table_name LIMIT 61`)[0]?.values

    if (!layers?.length) throw new Error('GeoPackage에 비교할 벡터 레이어가 없습니다. 래스터 타일은 지원하지 않습니다.')

    if (layers.length > 60) throw new Error('벡터 레이어는 60개까지 지원합니다.')

    return layers.map(row => {
      const parsed = layerRecord.safeParse(row)

      if (!parsed.success) throw new Error(invalid)
      const [label, column, srs, organization, code] = parsed.data

      if (!tables.has(label)) throw new Error(invalid)
      const projection = LOCATION_CRS.find(id => id === 'EPSG:' + code)

      if (!projection || organization?.toUpperCase() !== 'EPSG') {
        return { label, reason: '좌표계를 확인할 수 없습니다. 지원 좌표계로 다시 저장하세요.' }
      }

      try {
        return { label, projection, features: readTable(db, label, column, srs, projection) }
      } catch (error) {
        return { label, reason: error instanceof Error ? error.message : invalid }
      }
    })
  } finally {
    db.close()
  }
}
