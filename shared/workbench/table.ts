import { lifetime } from './expiry.ts'
import { z } from 'zod'
import { readDelimited } from '../link/delimited.ts'
import { LOCATION_CRS, parseLocation, toWgs84, type LocationCrs } from '../link/location.ts'
import { getDistance } from 'ol/sphere.js'

export const limits = { uncompressedBytes: 1024 ** 2, rows: 2000, columns: 50 }

const cell = z.string().max(5000)
const grid = z.array(z.array(cell).max(limits.columns)).min(2).max(limits.rows + 1)
const index = z.int().min(-1).max(limits.columns - 1)
const point = z.tuple([z.number().min(-180).max(180), z.number().min(-85.0511).max(85.0511)])
const fix = z.object({ point: point.optional(), note: z.string().max(500) })

export type Position = z.infer<typeof point>

export type Fix = z.infer<typeof fix>

const state = z.object({
  manual: z.boolean().optional(), born: z.int().positive(), name: z.string().max(300), table: grid,
  x: index, y: index, address: index, label: index, measure: index,
  crs: z.enum(LOCATION_CRS), mode: z.enum(['xy', 'address', 'pnu']),
  fixes: z.record(z.string().regex(/^\d+$/), fix), center: z.int().min(-1).max(limits.rows),
  radius: z.number().min(1).max(100000), columns: z.array(index).max(limits.columns),
})

export type Session = z.infer<typeof state>

export function readSnapshot(raw: string) {
  return state.parse(JSON.parse(raw))
}

export function restore(raw: string, now = Date.now()) {
  const value = readSnapshot(raw)

  if (value.born > now || value.born + lifetime <= now) throw new Error('미리보기 기간이 끝났습니다.')

  return value
}

export function sheet(text: string, delimiter: string) {
  if (text.length > limits.uncompressedBytes || new TextEncoder().encode(text).byteLength > limits.uncompressedBytes) throw new Error('표가 1MiB를 넘습니다. 필요한 행과 열만 남겨 주세요.')

  return readDelimited(text.replace(/^\uFEFF/, ''), delimiter, limits)
}

export function prepare(table: string[][], name: string, born = Date.now()): Session {
  const [head, ...rows] = table

  if (!head?.length || !rows.length) throw new Error('첫 줄에 열 이름을 넣고 데이터 한 줄 이상을 입력하세요.')

  if (rows.length > limits.rows || head.length > limits.columns) throw new Error('최대 2,000행, 50열입니다. 표를 나눠 주세요.')

  if (rows.some(row => row.length > head.length)) throw new Error('첫 줄보다 열이 많은 행이 있습니다. 구분자와 열 이름을 확인하세요.')

  // XLSX에서 긴 공유 문자열 하나를 여러 셀이 참조할 수 있다. 세션에 펼치기 전에 제한한다.
  let size = 0

  for (const row of table) {
    for (const value of row) size += value.length

    if (size > limits.uncompressedBytes) throw new Error('표의 전체 셀 내용이 너무 큽니다. 필요한 행과 열만 남겨 주세요.')
  }

  if (!grid.safeParse(table).success) throw new Error('셀은 5,000자 이내여야 합니다.')

  const headers = head.map(s => s.trim())

  if (headers.includes('') || new Set(headers).size < headers.length) throw new Error('빈 열 이름과 중복된 열 이름을 수정해 주세요.')

  const match = (pattern: RegExp) => headers.findIndex(h => pattern.test(h))
  const longitude = headers.findLastIndex(h => /^_*Geo_경도$/.test(h))
  const latitude = headers.findLastIndex(h => /^_*Geo_위도$/.test(h))
  const x = longitude >= 0 ? longitude : match(/^(경도|longitude|lon|lng|x좌표|x|.*_x)$/i)
  const y = latitude >= 0 ? latitude : match(/^(위도|latitude|lat|y좌표|y|.*_y)$/i)
  const pnu = match(/^(pnu|필지고유번호)$/i)
  const address = match(/주소|address/i)
  const label = Math.max(0, match(/이름|명칭|상호|지점명|매장명|^name$|^시설명$/i))

  return {
    table, name, born, x, y, label, address: address < 0 ? pnu : address,
    mode: x >= 0 && y >= 0 ? 'xy' : address >= 0 ? 'address' : pnu >= 0 ? 'pnu' : 'xy',
    crs: 'EPSG:4326', fixes: {}, center: -1, radius: 1000, measure: -1, columns: [label],
  }
}

export function locate(x: string, y: string, crs: LocationCrs): Fix {
  if (!x.trim() || !y.trim()) return { note: '좌표 누락' }

  if (/[\s,]/.test(x.trim() + y.trim())) return { note: '좌표 형식 확인' }

  try {
    const { lon, lat } = toWgs84(parseLocation(x.trim() + ',' + y.trim(), crs))

    if (Math.abs(lat) > 85.0511) return { note: '지도 표시 범위 밖' }

    return { point: [lon, lat], note: '좌표 확인' }
  } catch {
    const swapped = crs === 'EPSG:4326' && Math.abs(Number(x)) <= 90 && Math.abs(Number(y)) > 90 && Math.abs(Number(y)) <= 180

    return { note: swapped ? '경도·위도 순서 확인' : '좌표 범위·형식 확인' }
  }
}

export interface Entry extends Fix {
  id: number
  label: string
  cells: string[]
  region: string
  duplicate: boolean
}

export function inspect(s: Session, region: (p: Position) => string): Entry[] {
  const seen = new Map<string, Entry>()

  return s.table.slice(1).map((cells, id) => {
    const result = s.fixes[id] ?? (s.mode === 'xy'
      ? s.x < 0 || s.y < 0 || s.x === s.y ? { note: '좌표 열 선택' } : locate(cells[s.x] ?? '', cells[s.y] ?? '', s.crs)
      : { note: cells[s.address]?.trim() ? '조회 전' : '주소·PNU 누락' })

    const item: Entry = {
      ...result, id, cells, label: cells[s.label] || (id + 2) + '행', duplicate: false,
      region: result.point ? region(result.point) : '',
    }

    if (item.point) {
      const key = item.point.join(',')
      const previous = seen.get(key)

      if (previous) {
        previous.duplicate = true
        item.duplicate = true
      } else seen.set(key, item)
    }

    return item
  })
}

export function summary(rows: Entry[], measure: number) {
  let sum = 0, count = 0

  for (const row of rows) {
    const text = row.cells[measure]?.trim() ?? ''

    if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) continue
    const value = Number(text.replaceAll(',', ''))

    if (!Number.isFinite(value)) continue
    sum += value
    count++
  }

  return { sum, count }
}

export function compare(rows: Entry[], center: Position, radius: number) {
  const distances = new Map<number, number>()
  const inside: Entry[] = []
  let nearest: Entry | undefined

  for (const row of rows) {
    if (!row.point) continue
    const distance = getDistance(center, row.point)

    distances.set(row.id, distance)

    if (distance <= radius) inside.push(row)

    if (distance > 0 && (!nearest || distance < distances.get(nearest.id)!)) nearest = row
  }

  return { distances, inside, nearest }
}

export function status(row: Entry) {
  return row.note + (row.duplicate ? ' · 같은 위치' : '')
}
