import { z } from 'zod'
import { approach } from './arrivals.ts'
import { coordinates } from './network.ts'
import type { Board, Coordinates, Network, Place } from './network.ts'

const pointText = ([lon, lat]: Coordinates) => lat.toFixed(5) + ', ' + lon.toFixed(5)
const simplify = (name: string) => name.normalize('NFC').replace(/[.·\s-]/g, '').toLowerCase()
const hangul = /[가-힣]/

// 한영 병기만 정리하고 KTX, 브랜드, 승강장 구분 기호 등 고유 표기는 보존한다.
export function localName(value: string) {
  const name = value.replace(/(?<![a-z])APT(?![a-z])/gi, '아파트').trim()

  if (!hangul.test(name)) return name
  const translated = name.match(/^[a-zA-Z\d .'’-]+\s*\(([^()]*[가-힣][^()]*)\)$/)

  if (translated) return translated[1]!.trim()

  return name.replace(/\s+[A-Z][a-z]+(?:[ -][A-Za-z]+)*$/, '')
    .replace(/^[A-Z][a-z]+(?:[ -][A-Za-z]+)*\s+(?=[가-힣])/, '')
    .replace(/\s*\([a-zA-Z][a-zA-Z\s.'’-]*\)\s*$/, '')
    .replace(/\s+[/|]\s+[A-Za-z][A-Za-z\s.'’-]*$/, '')
    .replace(/^[A-Za-z][A-Za-z\s.'’-]*\s+[/|]\s+/, '').trim()
}

// 로마자 입력용 보조 색인. 표시는 원래 역명으로 통일한다.
const initials = 'g kk n d tt r m b pp s ss - j jj ch k t p h'.split(' ')
const vowels = 'a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i'.split(' ')
const finals = '- k k k n n n t l k m l l l p l m p p t t ng t t k t p t'.split(' ')

function romanKey(name: string) {
  return simplify(name.replace(/역$/, '').replace(/[가-힣]/g, c => {
    const i = c.charCodeAt(0) - 44032

    return [initials[Math.floor(i / 588)], vowels[Math.floor(i / 28) % 21], finals[i % 28]].join('')
  }))
}

export function stationIndex(net: Network) {
  const names = net.stops.map(() => new Set<string>())
  const railBoards = new Map<number, Extract<Board, { kind: 'rail' }>>()

  for (const line of net.lines) {
    for (const [i, id] of line.stops.entries()) {
      names[id]!.add(line.name)
      const path = approach(line, net.stops, i)

      if (!path) continue
      const board = railBoards.get(id) ?? { kind: 'rail', line: line.name, approaches: [] }

      if (board.line !== line.name) continue
      const previous = board.approaches.find(item => item.track === path.track)

      if (!previous) board.approaches.push(path)
      else if (previous.stations.length < path.stations.length) previous.stations = path.stations
      railBoards.set(id, board)
    }
  }

  const places = net.stops.map((stop, id) => {
    const lines = names[id]!
    const rail = stop.code === ''
    const name = rail && !stop.name.endsWith('역') ? stop.name + '역' : localName(stop.name)
    const detail = rail ? [...lines].join(' · ') : '버스 ' + stop.code + ' · ' + [...lines].slice(0, 4).join(', ') + (lines.size > 4 ? ' 외' : '')
    const board: Board | undefined = stop.stopId ? { kind: 'bus', stopId: stop.stopId } : railBoards.get(id)
    const place: Place = { name, detail, point: stop.point, ...(board && { board }) }

    return { place, key: simplify(name), alias: rail ? romanKey(name) : simplify(stop.name), code: stop.code }
  })

  // 경로 계산은 경계를 넘는 환승도 쓰므로 원본 인덱스를 유지한다.
  const visible = places.filter((_, id) => !net.districts || net.stops[id]?.district)

  function lookup(query: string): Place[] {
    const term = simplify(query).replace(/station$/, '')

    if (!term) return []
    const exact: Place[] = [], prefix: Place[] = [], other: Place[] = []

    for (const { key, alias, code, place } of visible) {
      if (key === term || key === term + '역' || code === term || alias === term) exact.push(place)
      else if (key.startsWith(term) || alias.startsWith(term)) prefix.push(place)
      else if (key.includes(term) || alias.includes(term)) other.push(place)
    }

    const unique = new Map<string, Place>()

    for (const place of [...exact, ...prefix, ...other]) {
      const key = place.name + '|' + place.detail

      if (!unique.has(key)) unique.set(key, place)

      if (unique.size === 7) break
    }

    return [...unique.values()]
  }

  return Object.assign(lookup, { stations: places.map(row => row.place), visible: visible.map(row => row.place) })
}

const photon = z.object({
  features: z.array(z.object({
    geometry: z.object({ type: z.literal('Point'), coordinates }),
    properties: z.object({
      name: z.string().optional(), city: z.string().optional(), district: z.string().optional(),
      state: z.string().optional(), county: z.string().optional(), postcode: z.string().optional(), osm_key: z.string().optional(),
      street: z.string().optional(), housenumber: z.string().optional(), countrycode: z.string().optional(),
    }),
  })),
})

export async function photonFeatures(query: string, signal: AbortSignal) {
  const url = new URL('https://photon.komoot.io/api/')

  // Photon의 기본값은 브라우저 언어에 따라 달라진다. default는 현지어 이름이다.
  url.search = new URLSearchParams({ q: query, lang: 'default', limit: '16', bbox: '124,32,132,39' }).toString()
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'origin' })

  if (!response.ok) throw new Error('장소 검색 오류')

  return photon.parse(await response.json()).features
}

export async function searchPlaces(query: string, signal: AbortSignal): Promise<Place[]> {
  const results = new Map<string, Place>()

  for (const { geometry, properties: p } of await photonFeatures(query, signal)) {
    if (p.countrycode && p.countrycode !== 'KR') continue
    const point = geometry.coordinates
    const address = []

    for (const field of [p.city, p.district, p.street]) {
      if (field && hangul.test(field)) address.push(localName(field))
    }

    if (p.housenumber && p.street && hangul.test(p.street)) address.push(p.housenumber)
    const detail = [...new Set(address)].join(' ')
    const name = localName(p.name || detail)

    if (!name || (hangul.test(query) && !hangul.test(name))) continue
    const key = name + '|' + (detail || pointText(point))

    if (!results.has(key)) results.set(key, { point, name, ...(detail && name !== detail && { detail }) })
  }

  return [...results.values()].sort((a, b) => Number(hangul.test(b.name)) - Number(hangul.test(a.name))).slice(0, 7)
}
