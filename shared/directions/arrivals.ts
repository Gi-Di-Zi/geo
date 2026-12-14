import { z } from 'zod'
import type { Approach, Board, Line, Stop } from './network.ts'

const train = z.object({
  station: z.string(), track: z.int(), status: z.string(), destination: z.string(),
})

const bus = z.object({
  line: z.string(), order: z.int(), direction: z.string(), messages: z.array(z.string()),
})

export const liveData = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('rail'), checked: z.number(), trains: z.array(train) }),
  z.object({ kind: z.literal('bus'), checked: z.number(), buses: z.array(bus) }),
])

export type LiveData = z.infer<typeof liveData>

export type Train = z.infer<typeof train>

export type Arrival = { title: string; text: string }

export function approach(line: Line, stops: Stop[], index: number): Approach | undefined {
  if (line.track === undefined || index + 1 >= line.stops.length) return
  const station = (i: number) => stops[line.stops[i]!]!.name
  const ring = line.name === '2호선' && line.track <= 2
  const turn = line.name === '6호선' && index >= line.stops.lastIndexOf(line.stops.find(id => stops[id]!.name === '응암')!)
  const stations: string[] = []

  for (let i = index; i >= index - 12; i--) {
    if (i < 0 && !ring) break
    stations.push(station(i < 0 ? i + line.stops.length / 2 : i))
  }

  return { track: turn ? 1 : line.track, stations, heading: station(index + 1) }
}

export function boardKey(board: Board) {
  return board.kind === 'bus' ? 'stop=' + board.stopId : 'line=' + board.line[0]
}

const stationKey = (name: string) => name.replace(/\(.*/, '').replace(/역$/, '').replaceAll(' ', '')

function nearest(trains: Train[], path: Approach) {
  const stations = path.stations.map(stationKey)
  const matches: { distance: number; train: Train }[] = []

  for (const item of trains) {
    if (item.track !== path.track) continue
    const distance = stations.indexOf(stationKey(item.station))

    if (distance < 0 || (!distance && item.status === '출발')) continue
    const terminal = stations.indexOf(stationKey(item.destination.replace(/행$/, '')))

    if (terminal >= 0 && terminal <= distance) continue
    matches.push({ distance, train: item })
  }

  return matches.sort((a, b) => a.distance - b.distance).slice(0, 2).map(({ train: item }) => ({
    title: path.heading + ' 방면 · ' + item.destination,
    text: item.station + ' ' + item.status,
  }))
}

export function arrivals(board: Board, data: LiveData): Arrival[] {
  if (board.kind === 'bus' && data.kind === 'bus') {
    return data.buses.filter(item => !board.line || (item.line === board.line && item.order === board.order))
      .map(item => ({ title: item.line + '번' + (item.direction ? ' · ' + item.direction + ' 방면' : ''), text: item.messages.join(' / ') }))
  }

  if (board.kind === 'rail' && data.kind === 'rail') {
    return board.approaches.flatMap(path => nearest(data.trains, path))
  }

  return []
}
