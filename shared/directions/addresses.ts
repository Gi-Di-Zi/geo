import { z } from 'zod'
import { photonFeatures } from './search.ts'
import type { Place } from './network.ts'

export type Address = {
  name: string
  detail: string
  kind: '도로명' | '지번'
  region: string
  road: string
  postcode: string
}

const reply = z.object({
  error: z.literal(''),
  results: z.array(z.object({
    ko_common: z.string(), ko_doro: z.string(), ko_jibeon: z.string(), postcode5: z.string(),
  })),
})

const compact = (value: string) => value.replace(/\s/g, '')

// 건물·필지 번호까지만 조회한다. 상세주소, 층과 호수는 전송하지 않는다.
export function addressQuery(input: string) {
  const text = input.normalize('NFC').trim().replace(/\s*[-−–]\s*/g, '-')
  const parts = text.match(/^(.+?(?:로|길|동|가|리|읍|면))\s*(산|지하)?\s*(\d+(?:-\d+)?)(?:번지)?(?=$|[\s,(])/)

  if (!parts) return
  const street = parts[1]!
  const number = (parts[2] ?? '') + parts[3]
  const kind = /[로길]$/.test(street) ? '도로명' : '지번'

  return { text: street + ' ' + number, kind } as const
}

type Query = NonNullable<ReturnType<typeof addressQuery>>

export async function searchAddresses(query: Query, signal: AbortSignal) {
  const url = new URL('https://api.poesis.kr/post/search.php')

  url.search = new URLSearchParams({ v: '3.4.1', q: query.text }).toString()
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'origin' })

  if (!response.ok) throw new Error('주소 검색 오류')
  const { results } = reply.parse(await response.json())
  const choices = new Map<string, Address>()
  const term = compact(query.text)

  for (const row of results) {
    const region = row.ko_common.trim()
    const road = row.ko_doro.trim()
    const lot = row.ko_jibeon.trim()

    if (!region || !road || !lot) continue
    const [primary, secondary] = query.kind === '도로명' ? [road, lot] : [lot, road]

    // 같은 본번을 포함한 다른 도로나 가지번호를 검색 서비스가 함께 돌려주기도 한다.
    if (!term.endsWith(compact(primary))) continue
    const name = region + ' ' + primary

    choices.set(name + '|' + secondary, {
      name, kind: query.kind, detail: (query.kind === '도로명' ? '지번 ' : '도로명 ') + secondary,
      region, road, postcode: row.postcode5,
    })
  }

  return [...choices.values()]
}

// 지번으로 선택한 경우에도 연결된 도로명과 건물번호를 모두 대조한다.
// 도로 중심점이나 비슷한 상호, 다른 시군구의 같은 건물번호는 사용하지 않는다.
export async function locateAddress(address: Address, signal: AbortSignal): Promise<Place | undefined> {
  const features = await photonFeatures(address.region + ' ' + address.road, signal)
  const [province, ...region] = address.region.split(/\s+/)
  const district = region.find(part => /[구군]$/.test(part))
  const city = region.find(part => part.endsWith('시'))
  let best: Place | undefined
  let score = -1

  for (const { geometry, properties: p } of features) {
    if (p.countrycode !== 'KR' || !p.street || !p.housenumber) continue

    if (compact(p.street + p.housenumber) !== compact(address.road)) continue
    const postal = Boolean(address.postcode && p.postcode === address.postcode)
    const areas = [p.state, p.city, p.county, p.district]
    const borough = areas.find(part => part && /[구군]$/.test(part))

    if (p.state && p.state !== province) continue

    if (district && borough && borough !== district) continue

    if (!postal && (!province || !areas.includes(province))) continue

    if (!postal && city && !areas.includes(city)) continue

    if (!postal && district && !areas.includes(district)) continue
    const rank = (postal ? 4 : 0) + (p.osm_key === 'building' ? 2 : 0) + (p.name ? 0 : 1)

    if (rank <= score) continue
    best = {
      name: address.name, shortName: address.name.slice(address.region.length + 1),
      detail: address.detail, point: geometry.coordinates,
    }
    score = rank
  }

  return best
}
