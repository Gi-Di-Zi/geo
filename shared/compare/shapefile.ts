import { parseDbf, parseShp } from 'shpjs'
import proj4 from 'proj4'
import { zipList } from '../sniff.ts'
import { readZipEntry } from '../zip-entry.ts'
import { LOCATION_CRS } from '../link/location.ts'
import type { VectorLayer } from './vector.ts'

const invalid = 'SHP 묶음을 읽지 못했습니다. 같은 이름의 .shp, .dbf, .prj를 ZIP으로 묶어 주세요.'

function dbfEncoding(dbf: ArrayBuffer, cpg?: ArrayBuffer) {
  const name = new TextDecoder().decode(cpg).trim()

  if (/^(?:ANSI\s*|CP)?949$/i.test(name)) return 'euc-kr'

  if (name) return new TextDecoder(name === '65001' ? 'utf-8' : name).encoding
  const header = new DataView(dbf).getUint16(8, true)

  try {
    new TextDecoder('utf-8', { fatal: true }).decode(dbf.slice(header))

    return 'utf-8'
  } catch {
    return 'euc-kr'
  }
}

export async function shpLayers(file: File): Promise<VectorLayer[]> {
  const entries = await zipList(file)

  if (!entries || entries.length > 512 || entries.reduce((total, e) => total + e.usize, 0) > 16 * 1024 ** 2) {
    throw new Error('SHP ZIP의 압축 해제 크기는 16MiB, 파일 수는 512개까지 지원합니다.')
  }

  const parts = new Map<string, ArrayBuffer>()

  for (const entry of entries) {
    if (!/\.(shp|dbf|prj|cpg)$/i.test(entry.name) || /(^|\/)(__MACOSX\/|\._)/i.test(entry.name)) continue
    const key = entry.name.toLowerCase()

    if (parts.has(key)) throw new Error('ZIP 안에 이름이 같은 SHP 구성 파일이 있습니다.')
    const bytes = new Uint8Array(entry.usize)

    await readZipEntry(file, entry, invalid, bytes)
    parts.set(key, bytes.buffer)
  }

  const geometryFiles = entries.filter(e => /\.shp$/i.test(e.name) && parts.has(e.name.toLowerCase()))

  if (!geometryFiles.length) throw new Error(invalid)

  return geometryFiles.map(entry => {
    const label = entry.name.slice(0, -4)
    const base = label.toLowerCase()
    const shp = parts.get(base + '.shp')!
    const dbf = parts.get(base + '.dbf')
    const crs = new TextDecoder().decode(parts.get(base + '.prj')).trim()

    if (!dbf || !crs) throw new Error(label + '에 .dbf 또는 .prj가 없습니다. 속성과 원본 좌표계를 함께 넣어 주세요.')
    const header = new DataView(shp)
    const records = new DataView(dbf)

    if (header.byteLength < 100 || header.getInt32(0) !== 9994 || header.getInt32(24) * 2 !== shp.byteLength
        || records.byteLength < 33 || records.getUint32(4, true) > 10000) throw new Error(invalid)

    if (![1, 3, 5, 8].includes(header.getInt32(32, true))) throw new Error('2D 점·선·면 SHP만 비교할 수 있습니다.')
    const count = records.getUint32(4, true)
    const start = records.getUint16(8, true)
    const step = records.getUint16(10, true)

    if (!step || start < 33 || start + step * count > dbf.byteLength) throw new Error(invalid)

    // shpjs는 모르는 좌표계를 무시하므로 변환 전에 확인한다.
    try {
      proj4(crs, 'EPSG:4326')
    } catch {
      throw new Error(label + '의 .prj 좌표계를 인식할 수 없습니다. 원본 좌표계를 확인하세요.')
    }

    const encoding = dbfEncoding(dbf, parts.get(base + '.cpg'))
    const properties = parseDbf(dbf, new TextEncoder().encode(encoding).buffer)
    const geometries = parseShp(shp, crs)

    if (geometries.length !== count || properties.length !== count) throw new Error('SHP 도형과 DBF 속성 개수가 다릅니다.')

    const features = geometries.flatMap((geometry, i) => records.getUint8(start + step * i) === 42 ? [] : [
      { type: 'Feature', properties: properties[i], geometry },
    ])

    const projection = LOCATION_CRS.find(id => id === crs) ?? /^(?:PROJCS|GEOGCS|PROJCRS|GEOGCRS)\s*\[\s*"([^"]{1,80})"/i.exec(crs)?.[1] ?? '.prj'

    return { label, projection, features }
  })
}
