import type { Approach, Board, Line, Stop } from './network.ts'

export type Train = { observed: number; station: string; track: number; status: string; destination: string }

type Bus = { line: string; order: number; direction: string; messages: string[] }

export type LiveData = { kind: 'rail'; checked: number; trains: Train[] }
  | { kind: 'bus'; checked: number; buses: Bus[] }

export type Arrival = { title: string; text: string }

export function approach(line: Line, stops: Stop[], index: number): Approach | undefined {
  if (line.track === undefined || index + 1 >= line.stops.length) return
  const station = (i: number) => stops[line.stops[i]!]!.name
  const ring = line.name === '2호선' && line.track <= 2
  const turn = line.name === '6호선' && index >= line.stops.lastIndexOf(line.stops.find(id => stops[id]!.name === '응암')!)
  const stations: string[] = []
  const travelSeconds: number[] = []
  let seconds = 0

  for (let i = index; i >= index - 12; i--) {
    if (i < 0 && !ring) break
    const at = i < 0 ? i + line.stops.length / 2 : i

    if (i < index) seconds += line.times[at]!
    stations.push(station(at))
    travelSeconds.push(seconds)
  }

  return { track: turn ? 1 : line.track, stations, travelSeconds, heading: station(index + 1) }
}

const stationKey = (name: string) => name.replace(/\(.*/, '').replace(/역$/, '').replaceAll(' ', '')

function nearest(trains: Train[], path: Approach, checked: number, compact: boolean): Arrival[] {
  const stations = path.stations.map(stationKey)
  let soonest: Train | undefined
  let seconds = Infinity

  for (const item of trains) {
    if (item.track !== path.track) continue
    const distance = stations.indexOf(stationKey(item.station))

    if (distance < 0 || (!distance && item.status === '출발')) continue
    const terminal = stations.indexOf(stationKey(item.destination.replace(/행$/, '')))

    if (terminal >= 0 && terminal <= distance) continue
    const travel = path.travelSeconds[distance + (item.status === '전역출발' ? 1 : 0)]

    if (travel === undefined) continue
    const remaining = travel - Math.max(0, checked - item.observed) / 1000

    if (remaining >= seconds || (travel && remaining < 0)) continue
    seconds = remaining
    soonest = item
  }

  if (!soonest) return []
  const text = seconds < 60 ? '곧 도착' : '약 ' + Math.ceil(seconds / 60) + '분 후'

  return [{ title: compact ? soonest.destination : path.heading + ' 방면 · ' + soonest.destination, text }]
}

export function arrivals(board: Board, data: LiveData, compact = false): Arrival[] {
  if (board.kind === 'bus' && data.kind === 'bus') {
    return data.buses.filter(item => !board.line || (item.line === board.line && item.order === board.order))
      .map(item => ({ title: compact ? '다음 버스' : item.line + '번' + (item.direction ? ' · ' + item.direction + ' 방면' : ''), text: item.messages[0]! }))
  }

  if (board.kind === 'rail' && data.kind === 'rail') {
    return board.approaches.flatMap(path => nearest(data.trains, path, data.checked, compact))
  }

  return []
}
