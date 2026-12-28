import { XY_NAMES } from './catalog/attribute/csv.ts'
import { colOf } from './sniff.ts'
import { fileLimit, type Entry } from './spatial-quality.ts'
import { addressQuery, locateAddress, searchAddresses } from './directions/addresses.ts'

export function locationColumns(names: string[]) {
  const x = colOf(names, XY_NAMES.x)
  const y = colOf(names, XY_NAMES.y)
  const address = names.findIndex(name => /주소$|^(address|addr)$/i.test(name))

  return { x, y, address }
}

export function tableHeader(rows: string[][]) {
  const names = rows[0]?.map(name => name.trim()) ?? []

  if (!names.length || names.includes('') || new Set(names).size !== names.length) throw new Error('첫 행에 비어 있거나 중복된 열 이름이 있습니다.')

  if (names.some(name => /[\r\n]/.test(name))) throw new Error('첫 행에서 열 이름의 줄바꿈을 지워 주세요.')

  if (!rows.slice(1).some(row => row.some(value => value.trim()))) throw new Error('첫 행 아래에 데이터가 없습니다.')

  return names
}

const csvCell = (value: string) => /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value

// 시각화 서버와 비교 도구 모두 첫 좌표 쌍을 사용한다. 원래 열 이름이 겹칠 때는 덮어쓰지 않는다.
export function coordinateFile(name: string, rows: string[][], x: number, y: number, points?: Map<number, string[]>) {
  const names = tableHeader(rows)

  if (!points && (!names[x] || !names[y] || x === y)) throw new Error('경도와 위도 열을 다르게 선택하세요.')
  const keep = names.map((_, i) => i).filter(i => points || (i !== x && i !== y))
  const headers = keep.map(i => names[i]!)
  const horizontal = ['경도', 'lon', 'lng', 'x'].find(key => !headers.includes(key))
  const vertical = ['위도', 'lat', 'y'].find(key => !headers.includes(key))

  if (!horizontal || !vertical) throw new Error('좌표 열 이름이 겹칩니다. 사용하지 않는 좌표 열을 제거하세요.')
  const lines = [[horizontal, vertical, ...headers].map(csvCell).join(',')]

  for (let i = 1; i < rows.length; i++) {
    const values = rows[i]!

    if (!values.some(value => value.trim())) {
      lines.push('')
      continue
    }

    if (values.length !== names.length) throw new Error((i + 1) + '행의 열 수가 첫 행과 다릅니다.')
    const pair = points ? points.get(i) ?? ['', ''] : [values[x]!, values[y]!]

    lines.push([...pair, ...keep.map(index => values[index]!)].map(csvCell).join(','))
  }

  const file = new File([lines.join('\r\n')], name.replace(/\.[^.]+$/, '') + '.csv', { type: 'text/csv' })

  if (file.size > fileLimit) throw new Error('선택한 표가 CSV로 2MiB를 넘습니다. 행이나 열을 줄여 주세요.')

  return file
}

export function tableGeoJSON(rows: Entry[]) {
  const features = rows.map(row => ({
    type: 'Feature', geometry: row.geometry, properties: Object.fromEntries(row.fields),
  }))

  return new Blob([JSON.stringify({ type: 'FeatureCollection', features })], { type: 'application/geo+json' })
}

export interface AddressGroup {
  query: ReturnType<typeof addressQuery>
  rows: number[]
  status: string
  longitude: string
  latitude: string
}

export const maxAddresses = 20

export function groupAddresses(rows: string[][], index: number) {
  const groups = new Map<string, AddressGroup>()

  for (let i = 1; i < rows.length; i++) {
    const raw = rows[i]?.[index]?.trim()

    if (!raw) continue
    const parsed = addressQuery(raw)
    const query = parsed && /^[가-힣0-9a-zA-Z.· -]{1,100}$/.test(parsed.text) ? parsed : undefined
    const key = query?.text ?? raw
    const group = groups.get(key) ?? { query, rows: [], longitude: '', latitude: '', status: query ? '' : '주소 형식 확인 필요' }

    group.rows.push(i)
    groups.set(key, group)

    if (groups.size > maxAddresses) throw new Error('주소는 중복을 제외하고 ' + maxAddresses + '개까지 확인할 수 있습니다. 표를 나누거나 좌표 열을 선택하세요.')
  }

  if (!groups.size) throw new Error('주소 열에 값이 없습니다.')

  return [...groups.values()]
}

// "서울시" 같은 행정구역 약칭은 허용하되 다른 지역의 같은 도로명은 매칭하지 않는다.
export async function findPoint(query: NonNullable<AddressGroup['query']>, signal: AbortSignal) {
  const matches = await searchAddresses(query, signal)
  const address = matches[0]

  if (!address || matches.length !== 1) return
  const prefix = query.text.replace(/\s/g, '').slice(0, -address.name.slice(address.region.length).replace(/\s/g, '').length)
  const region = address.region.replace(/\s/g, '')

  if (prefix && !region.endsWith(prefix) && !region.replace(/특별시|광역시/g, '시').endsWith(prefix) && !region.replace(/특별시|광역시/g, '').endsWith(prefix)) return

  return locateAddress(address, signal)
}
