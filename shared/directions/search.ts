import { z } from 'zod'
import { coordinates } from './network.ts'
import type { Coordinates, Network, Place } from './network.ts'

export const pointText = ([lon, lat]: Coordinates) => lat.toFixed(5) + ', ' + lon.toFixed(5)
const simplify = (name: string) => name.replace(/[.·\s]/g, '').toLowerCase()

export function stationIndex(net: Network) {
  const names = net.stops.map(() => new Set<string>())

  for (const line of net.lines) {
    for (const id of line.stops) names[id]!.add(line.name)
  }

  const places = net.stops.map((stop, id) => {
    const lines = names[id]!
    const rail = stop.code === ''
    const name = rail && !stop.name.endsWith('역') ? stop.name + '역' : stop.name
    const detail = rail ? [...lines].join(' · ') : '버스 ' + stop.code + ' · ' + [...lines].slice(0, 4).join(', ') + (lines.size > 4 ? ' 외' : '')

    return { place: { name, detail, point: stop.point }, key: simplify(name), code: stop.code }
  })

  return (query: string): Place[] => {
    const term = simplify(query)

    if (!term) return []
    const exact: Place[] = [], prefix: Place[] = [], other: Place[] = []

    for (const { key, code, place } of places) {
      if (key === term || key === term + '역' || code === term) exact.push(place)
      else if (key.startsWith(term)) prefix.push(place)
      else if (key.includes(term)) other.push(place)
    }

    return [...exact, ...prefix, ...other].slice(0, 7)
  }
}

const photon = z.object({
  features: z.array(z.object({
    geometry: z.object({ type: z.literal('Point'), coordinates }),
    properties: z.object({
      name: z.string().optional(), city: z.string().optional(), district: z.string().optional(),
      street: z.string().optional(), housenumber: z.string().optional(), country: z.string().optional(),
    }),
  })),
})

export async function searchPlaces(query: string, signal: AbortSignal): Promise<Place[]> {
  const url = new URL('https://photon.komoot.io/api/')

  url.search = new URLSearchParams({ q: query, limit: '7', bbox: '124,32,132,39' }).toString()
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'origin' })

  if (!response.ok) throw new Error('장소 검색 오류')

  return photon.parse(await response.json()).features.map(({ geometry, properties: p }) => {
    const point = geometry.coordinates
    const detail = [p.city, p.district, p.street, p.housenumber].filter(Boolean).join(' ')

    return { point, name: p.name || detail || pointText(point), detail: detail && p.name ? detail : pointText(point) }
  })
}
