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
  climb?: number
}

type Criterion = '최적 경로' | '최소 환승' | '최소 도보'

export type Journey = { seconds: number; legs: Leg[]; criteria?: Criterion[] }

export type Filter = 'all' | 'mixed' | Line['kind']

type Arrival = { seconds: number; walked: number; previous?: Arrival; leg: () => Leg }

type Reachable = Map<number, Arrival>

type Round = Map<Filter, Reachable>

type Priority = 'time' | 'walk'

type Neighbor = { id: number; distance: number }

const walkLimit = 850
const transferLimit = 300

// 직선 거리의 1.25배를 시속 4.5km로 걷는다고 가정한다.
const walkTime = (distance: number) => Math.round(distance * 1.25 * 3.6 / 4.5)
const address = (point: Coordinates) => point.map(value => Math.floor(value * 150))

const walkDistance = (distance: number) => Math.round(distance * 1.25)

function improves(priority: Priority, current: Arrival | undefined, seconds: number, walked: number, currentTime = current?.seconds ?? Infinity) {
  if (!current) return true

  if (priority === 'walk' && walked !== current.walked) return walked < current.walked

  return seconds < currentTime || (seconds === currentTime && walked < current.walked)
}

function walk(from: Place, to: Place, distance: number, previous?: Arrival): Arrival {
  const seconds = walkTime(distance)

  return {
    previous, seconds: (previous?.seconds ?? 0) + seconds, walked: (previous?.walked ?? 0) + walkDistance(distance),
    leg: () => ({ mode: 'walk', label: '도보', from, to, seconds, distance: walkDistance(distance), path: [from.point, to.point], via: [], wait: 0 }),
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

  return { previous, seconds, walked: previous.walked, leg }
}

function journey(last: Arrival): Journey {
  const legs: Leg[] = []

  for (let node: Arrival | undefined = last; node; node = node.previous) {
    const part = node.leg()

    if (part.mode !== 'walk' || part.distance > 0) legs.push(part)
  }

  return { seconds: last.seconds, legs: legs.reverse() }
}

// 같은 정류장까지 더 늦게 도착해도 보행 거리가 짧은 탑승 지점을 따로 탐색한다.
function boardLine(stops: Stop[], line: Line, previous: Reachable, arrived: Reachable, round: number, priority: Priority) {
  const wait = (line.kind === 'bus' ? 300 : 180) + (round > 0 ? 120 : 0)
  let start = 0, time = Infinity
  let entry: Arrival | undefined

  for (const [index, id] of line.stops.entries()) {
    if (entry) {
      time += line.times[index - 1]!

      if (improves(priority, arrived.get(id), time, entry.walked)) {
        arrived.set(id, ride(line, stops, start, index, entry, time, wait))
      }
    }

    const next = previous.get(id)

    if (next && improves(priority, entry, next.seconds + wait, next.walked, time)) {
      entry = next
      start = index
      time = next.seconds + wait
    }
  }
}

// 혼합 경로는 버스만, 전철만, 둘 다 탄 상태를 분리해야 환승 전의 후보가 사라지지 않는다.
function board(net: Network, previous: Round, filter: Filter, round: number, priority: Priority, excluded: Set<string>) {
  const arrivals: Round = new Map()

  for (const [used, ready] of previous) {
    for (const line of net.lines) {
      if (excluded.has(line.name) || (filter !== 'all' && filter !== 'mixed' && filter !== line.kind)) continue
      const state = filter !== 'mixed' ? 'all' : used === 'all' || used === line.kind ? line.kind : 'mixed'
      const arrived = arrivals.get(state) ?? new Map<number, Arrival>()

      boardLine(net.stops, line, ready, arrived, round, priority)

      if (arrived.size) arrivals.set(state, arrived)
    }
  }

  return arrivals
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

  function change(arrived: Reachable, priority: Priority) {
    const ready = new Map(arrived)

    for (const [id, arrival] of arrived) {
      const from = net.stops[id]!
      const neighbors = transfers.get(id) ?? nearby(from.point, transferLimit)

      transfers.set(id, neighbors)

      for (const link of neighbors) {
        if (improves(priority, ready.get(link.id), arrival.seconds + walkTime(link.distance), arrival.walked + walkDistance(link.distance))) {
          ready.set(link.id, walk(from, net.stops[link.id]!, link.distance, arrival))
        }
      }
    }

    return ready
  }

  return (from: Place, to: Place, filter: Filter, direct = false): Journey[] => {
    const rounds = direct ? 1 : 4
    const origins: Reachable = new Map()
    const targets = nearby(to.point, walkLimit)

    if (!targets.length) return []

    for (const { id, distance } of nearby(from.point, walkLimit)) {
      origins.set(id, walk(from, net.stops[id]!, distance))
    }

    if (!origins.size) return []
    const goal = filter === 'mixed' ? 'mixed' : 'all'

    // 한 라운드마다 정확히 한 번 탑승한다. 처음 도착한 라운드가 최소 환승이다.
    function scan(priority: Priority, excluded = new Set<string>()) {
      let ready: Round = new Map([['all', origins]])
      const improvements: Arrival[] = []
      let best: Arrival | undefined

      for (let round = 0; round < rounds && ready.size; round++) {
        const arrivals = board(net, ready, filter, round, priority, excluded)
        const finished = arrivals.get(goal)

        if (finished) {
          for (const { id, distance } of targets) {
            const arrival = finished.get(id)

            if (arrival && improves(priority, best, arrival.seconds + walkTime(distance), arrival.walked + walkDistance(distance))) {
              best = walk(net.stops[id]!, to, distance, arrival)
            }
          }
        }

        if (best && best !== improvements.at(-1)) improvements.push(best)

        ready = new Map()

        if (round + 1 < rounds) {
          for (const [used, reached] of arrivals) ready.set(used, change(reached, priority))
        }
      }

      return improvements.map(journey)
    }

    const timed = scan('time')
    const fastest = timed.at(-1)

    if (!fastest) return []
    const leastWalking = scan('walk').at(-1)!
    const lines = (route: Journey) => route.legs.flatMap(leg => leg.line ? [leg.line] : [])
    const winners = new Map<string, Journey>()

    // 같은 기준을 충족한 경로는 하나로 합치고, 승하차 지점이 실제로 다르면 구별한다.
    function mark(route: Journey, criterion: Criterion) {
      const key = JSON.stringify(route.legs.map(leg => [leg.mode, leg.line, leg.from.point, leg.to.point]))
      const existing = winners.get(key)

      if (existing) existing.criteria?.push(criterion)
      else winners.set(key, { ...route, criteria: [criterion] })
    }

    mark(fastest, '최적 경로')
    mark(timed[0]!, '최소 환승')
    mark(leastWalking, '최소 도보')
    const chosen = [...winners.values()]
    const covered = new Set(chosen.map(route => lines(route).join('|')))
    const alternatives = new Map<string, Journey>()

    function add(routes: Journey[]) {
      for (const route of routes) {
        const key = lines(route).join('|')

        if (!covered.has(key) && route.seconds < (alternatives.get(key)?.seconds ?? Infinity)) alternatives.set(key, route)
      }
    }

    add(timed)

    // 기준이 겹치면 다른 노선을 이용하는 대안을 빈 자리만큼 보충한다.
    for (const [index, line] of lines(fastest).entries()) {
      if (chosen.length + alternatives.size >= 3) break
      const others = scan('time', new Set([line]))

      add(others)
      const other = others.at(-1)
      const alternate = other && lines(other)[index]

      if (alternate && chosen.length + alternatives.size < 3) add(scan('time', new Set([line, alternate])))
    }

    return chosen.concat([...alternatives.values()].sort((a, b) => a.seconds - b.seconds)).slice(0, 3)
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
