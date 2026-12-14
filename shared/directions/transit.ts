import { metres } from './network.ts'
import { approach } from './arrivals.ts'
import type { Board, Coordinates, Line, Network, Place, Stop } from './network.ts'

export type Leg = {
  mode: 'walk' | 'rail' | 'bus' | 'car' | 'bike'
  board?: Board
  label: string
  line?: string
  from: Place
  to: Place
  seconds: number
  distance: number
  path: Coordinates[]
  via: string[]
  wait: number
}

export type Journey = { seconds: number; legs: Leg[] }

export type Filter = 'all' | Line['kind']

type Arrival = { seconds: number; previous?: Arrival; leg: () => Leg }

type Reachable = Map<number, Arrival>

type Neighbor = { id: number; distance: number }

const walkLimit = 850
const transferLimit = 300

// 직선 거리의 1.25배를 시속 4.5km로 걷는다고 가정한다.
const walkTime = (distance: number) => Math.round(distance * 1.25 * 3.6 / 4.5)
const address = (point: Coordinates) => point.map(value => Math.floor(value * 150))

function walk(from: Place, to: Place, distance: number, previous?: Arrival): Arrival {
  const seconds = walkTime(distance)

  return {
    previous, seconds: (previous?.seconds ?? 0) + seconds,
    leg: () => ({ mode: 'walk', label: '도보', from, to, seconds, distance: Math.round(distance * 1.25), path: [from.point, to.point], via: [], wait: 0 }),
  }
}

function ride(line: Line, stops: Stop[], start: number, end: number, previous: Arrival, seconds: number, wait: number): Arrival {
  function leg(): Leg {
    const section = line.stops.slice(start, end + 1).map(id => stops[id]!)
    const from = section[0]!, to = section.at(-1)!
    const direction = approach(line, stops, start)

    const board: Board | undefined = direction
      ? { kind: 'rail', line: line.name, approaches: [direction] }
      : from.stopId && line.firstOrder !== undefined
        ? { kind: 'bus', line: line.name, stopId: from.stopId, order: line.firstOrder + start }
        : undefined

    const heading = section[1]!.name
    const label = (line.kind === 'bus' ? line.name + '번 버스' : line.name) + ' · ' + heading + ' 방면'
    let distance = 0

    for (let i = 1; i < section.length; i++) distance += metres(section[i - 1]!.point, section[i]!.point)

    return {
      ...(board && { board }), mode: line.kind, line: line.name, label, from, to, distance, seconds: seconds - previous.seconds, wait,
      path: section.map(stop => stop.point), via: section.slice(1, -1).map(stop => stop.name),
    }
  }

  return { previous, seconds, leg }
}

function journey(last: Arrival): Journey {
  const legs: Leg[] = []

  for (let node: Arrival | undefined = last; node; node = node.previous) {
    const part = node.leg()

    if (part.mode !== 'walk' || part.distance > 0) legs.push(part)
  }

  return { seconds: last.seconds, legs: legs.reverse() }
}

// 각 라운드는 정확히 한 번 더 탑승한다. 이전 라운드 도착과 이번 하차를 분리해 무제한 환승을 막는다.
function board(net: Network, previous: Reachable, filter: Filter, round: number, excluded: Set<string>) {
  const arrived: Reachable = new Map()

  for (const line of net.lines) {
    if (excluded.has(line.name) || (filter !== 'all' && filter !== line.kind)) continue
    const wait = (line.kind === 'bus' ? 300 : 180) + (round > 0 ? 120 : 0)
    let start = 0, time = Infinity
    let entry: Arrival | undefined

    for (const [index, id] of line.stops.entries()) {
      if (entry) {
        time += line.times[index - 1]!

        if (time < (arrived.get(id)?.seconds ?? Infinity)) {
          arrived.set(id, ride(line, net.stops, start, index, entry, time, wait))
        }
      }

      const next = previous.get(id)

      if (next && next.seconds + wait < time) {
        entry = next
        start = index
        time = next.seconds + wait
      }
    }
  }

  return arrived
}

export function transitPlanner(net: Network) {
  const blocks = new Map<string, number[]>()
  const transfers = new Map<number, Neighbor[]>()

  for (const [i, stop] of net.stops.entries()) {
    const key = address(stop.point).join(',')
    const block = blocks.get(key) ?? []

    block.push(i)
    blocks.set(key, block)
  }

  function nearby(point: Coordinates, limit: number) {
    const [x = 0, y = 0] = address(point)
    const radius = Math.ceil(limit / 550)
    const matches: Neighbor[] = []

    for (let a = x - radius; a <= x + radius; a++) {
      for (let b = y - radius; b <= y + radius; b++) {
        for (const id of blocks.get(a + ',' + b) ?? []) {
          const distance = metres(point, net.stops[id]!.point)

          if (distance <= limit) matches.push({ id, distance })
        }
      }
    }

    return matches
  }

  function change(arrived: Reachable) {
    const ready = new Map(arrived)

    for (const [id, arrival] of arrived) {
      const from = net.stops[id]!
      const neighbors = transfers.get(id) ?? nearby(from.point, transferLimit)

      transfers.set(id, neighbors)

      for (const link of neighbors) {
        if (arrival.seconds + walkTime(link.distance) < (ready.get(link.id)?.seconds ?? Infinity)) {
          ready.set(link.id, walk(from, net.stops[link.id]!, link.distance, arrival))
        }
      }
    }

    return ready
  }

  return (from: Place, to: Place, filter: Filter): Journey[] => {
    const origins: Reachable = new Map()
    const targets = nearby(to.point, walkLimit)

    if (!targets.length) return []

    for (const { id, distance } of nearby(from.point, walkLimit)) {
      origins.set(id, walk(from, net.stops[id]!, distance))
    }

    // 같은 노선 조합의 승하차 지점만 달라지는 경우에는 가장 빠른 경로만 남긴다.
    const choices = new Map<string, Journey>()
    const lines = (route: Journey) => route.legs.flatMap(leg => leg.line ? [leg.line] : [])
    const byTime = () => [...choices.values()].sort((a, b) => a.seconds - b.seconds)

    function scan(excluded: Set<string>) {
      let ready = origins
      let fastest = Infinity

      for (let round = 0; round < 4 && ready.size; round++) {
        const arrivals = board(net, ready, filter, round, excluded)
        let best: Arrival | undefined

        for (const { id, distance } of targets) {
          const arrival = arrivals.get(id)

          if (!arrival || arrival.seconds + walkTime(distance) >= fastest) continue
          best = walk(net.stops[id]!, to, distance, arrival)
          fastest = best.seconds
        }

        if (best) {
          const route = journey(best)
          const key = lines(route).join('|')

          if (route.seconds < (choices.get(key)?.seconds ?? Infinity)) choices.set(key, route)
        }

        if (round < 3) ready = change(arrivals)
      }
    }

    scan(new Set())
    const first = byTime()[0]

    if (!first) return []

    // 먼저 다른 노선으로 출발해 본다. 출발 노선이 하나뿐이면 환승 이후의 대안을 찾는다.
    for (const [index, line] of lines(first).entries()) {
      if (choices.size >= 3) break
      scan(new Set([line]))

      if (choices.size === 2) {
        const other = byTime().find(route => route !== first)
        const alternate = other && lines(other)[index]

        if (alternate && alternate !== line) scan(new Set([line, alternate]))
      }
    }

    const sorted = byTime()
    const fewest = sorted.toSorted((a, b) => lines(a).length - lines(b).length)[0]!
    const top = sorted.slice(0, 3)

    if (!top.includes(fewest)) top[2] = fewest

    return top
  }
}

// 서울교통공사 사이버스테이션 노선도 data-color (https://www.seoulmetro.co.kr/kr/getLineData.do)
export const railColors = new Map([
  ['1호선', '#052f93'], ['2호선', '#10a643'], ['3호선', '#de6d00'], ['4호선', '#0099d1'],
  ['5호선', '#a95094'], ['6호선', '#d08d1a'], ['7호선', '#657931'], ['8호선', '#e74e6d'],
  ['9호선', '#b58600'], ['신분당선', '#cd2234'], ['경강선', '#004ea7'], ['신림선', '#0781fa'],
  ['우이신설선', '#878787'], ['김포골드라인', '#a18f57'], ['인천1호선', '#6496df'], ['인천2호선', '#cf843c'],
  ['의정부경전철', '#d9750d'], ['에버라인', '#36a805'],
])

export const busColor = '#1262b1'

export function legColor(leg: Leg) {
  if (leg.mode === 'rail') return railColors.get(leg.line ?? '') ?? '#40546c'

  return leg.mode === 'bus' ? busColor : '#194fd4'
}
