import { metres } from './network.ts'
import { approach } from './arrivals.ts'
import type { Board, Coordinates, District, Line, Network, Place, Stop } from './network.ts'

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
  turnIndex?: number
  profile?: { messages: string[][]; overlap: number; heights?: (number | undefined)[] }
  via: string[]
  wait: number
  climb?: number
  occupancy?: number
  boardings?: number
}

type Criterion = '최적 경로' | '최소 환승' | '최소 도보'

export type Journey = { seconds: number; legs: Leg[]; criteria?: Criterion[] }

export type Filter = 'all' | 'mixed' | Line['kind']

export type TripOptions = {
  filter: Exclude<Filter, 'mixed'>
  direct: boolean
  minutes: number
  order: 'home' | 'work' | 'popular' | 'longest' | 'total'
  maxRent?: number | ''
  peak?: 'off' | 'morning' | 'evening'
}

export type TripChoice = {
  place: Place
  routes: (Journey | undefined)[]
  longest: number
  total: number
  district?: District
}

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

function ride(line: Line, stops: Stop[], start: number, end: number, previous: Arrival, seconds: number, wait: number, peakValue?: number): Arrival {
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
      ...(peakValue !== undefined && (line.kind === 'rail' ? { occupancy: peakValue } : { boardings: peakValue })),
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
function boardLine(net: Network, line: Line, previous: Reachable, arrived: Reachable, round: number, priority: Priority, peak?: 0 | 1) {
  const wait = (line.kind === 'bus' ? 300 : 180) + (round > 0 ? 120 : 0)
  let start = 0, time = Infinity
  let entry: Arrival | undefined
  let peakValue: number | undefined

  for (const [index, id] of line.stops.entries()) {
    // 하차 지점에서 새로 탈 수 있도록 혼잡한 구간만 끊는다.
    if (entry && line.kind === 'rail' && peak !== undefined) {
      const load = line.occupancy?.[index - 1]?.[peak]

      if (load === undefined || load >= 100) entry = undefined
      else peakValue = Math.max(peakValue ?? 0, load)
    }

    if (entry) {
      time += line.times[index - 1]!

      if (improves(priority, arrived.get(id), time, entry.walked)) {
        arrived.set(id, ride(line, net.stops, start, index, entry, time, wait, peakValue))
      }
    }

    const next = previous.get(id)

    if (next && improves(priority, entry, next.seconds + wait, next.walked, time)) {
      if (line.kind === 'bus' && peak !== undefined) {
        const riders = net.stops[id]!.boardings?.[peak]

        if (riders === undefined || !net.busyStop || riders >= net.busyStop[peak]) continue
        peakValue = riders
      } else peakValue = undefined

      entry = next
      start = index
      time = next.seconds + wait
    }
  }
}

// 혼합 경로는 버스만, 전철만, 둘 다 탄 상태를 분리해야 환승 전의 후보가 사라지지 않는다.
function board(net: Network, previous: Round, filter: Filter, round: number, priority: Priority, excluded: Set<string>, peak?: 0 | 1) {
  const arrivals: Round = new Map()

  for (const [used, ready] of previous) {
    for (const line of net.lines) {
      if (excluded.has(line.name) || (filter !== 'all' && filter !== 'mixed' && filter !== line.kind)) continue
      const state = filter !== 'mixed' ? 'all' : used === 'all' || used === line.kind ? line.kind : 'mixed'
      const arrived = arrivals.get(state) ?? new Map<number, Arrival>()

      boardLine(net, line, ready, arrived, round, priority, peak)

      if (arrived.size) arrivals.set(state, arrived)
    }
  }

  return arrivals
}

// 단위가 다른 지표는 서울 전체에서의 순위를 합산한다. 같은 값은 같은 순위로 둔다.
function combinedRanks<T>(places: T[], measures: ((place: T) => number)[]) {
  const scores = new Map<T, number>()

  for (const value of measures) {
    let rank = 0

    places.sort((a, b) => value(b) - value(a))

    for (const [i, place] of places.entries()) {
      if (i && value(place) !== value(places[i - 1]!)) rank = i
      scores.set(place, (scores.get(place) ?? 0) + rank)
    }
  }

  return scores
}

export function popularityRanks(districts: District[]) {
  return combinedRanks(districts.flatMap(area => area.social ?? []), [
    place => place.shops, place => place.weekends, place => place.weekends / place.previous,
  ])
}

export function transitPlanner(net: Network) {
  const districts = Object.values(net.districts ?? {})
  const popular = popularityRanks(districts)

  const work = combinedRanks(districts.filter(area => area.workers && area.employers !== undefined), [
    area => area.workers!, area => area.employers!,
  ])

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

  function access(from: Place) {
    const origins: Reachable = new Map()

    for (const { id, distance } of nearby(from.point, walkLimit)) {
      origins.set(id, walk(from, net.stops[id]!, distance))
    }

    return origins
  }

  // 한 라운드마다 정확히 한 번 탑승한다. 처음 도착한 라운드가 최소 환승이다.
  function* rounds(origins: Reachable, filter: Filter, direct: boolean, priority: Priority, excluded = new Set<string>(), peak?: 0 | 1) {
    const limit = direct ? 1 : 4
    const goal = filter === 'mixed' ? 'mixed' : 'all'
    let ready: Round = new Map([['all', origins]])

    for (let round = 0; round < limit && ready.size; round++) {
      const arrivals = board(net, ready, filter, round, priority, excluded, peak)
      const finished = arrivals.get(goal)

      if (finished) yield finished
      ready = new Map()

      if (round + 1 < limit) {
        for (const [used, reached] of arrivals) ready.set(used, change(reached, priority))
      }
    }
  }

  function finish(arrivals: Reachable, targets: Neighbor[], to: Place, priority: Priority, best?: Arrival) {
    for (const { id, distance } of targets) {
      const arrival = arrivals.get(id)

      if (arrival && improves(priority, best, arrival.seconds + walkTime(distance), arrival.walked + walkDistance(distance))) {
        best = walk(net.stops[id]!, to, distance, arrival)
      }
    }

    return best
  }

  function plan(from: Place, to: Place, filter: Filter, direct = false): Journey[] {
    const targets = nearby(to.point, walkLimit)
    const origins = access(from)

    if (!targets.length || !origins.size) return []

    function scan(priority: Priority, excluded = new Set<string>()) {
      const improvements: Arrival[] = []

      for (const finished of rounds(origins, filter, direct, priority, excluded)) {
        const previous = improvements.at(-1)
        const best = finish(finished, targets, to, priority, previous)

        if (best && best !== previous) improvements.push(best)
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

  // 목적지마다 노선망을 다시 탐색하지 않고, 출발지별 최단 시간표를 한 번씩 만든다.
  function reachable(from: Place, options: TripOptions) {
    const best: Reachable = new Map()

    const peak = options.peak === 'morning' ? 0 : options.peak === 'evening' ? 1 : undefined

    for (const reached of rounds(access(from), options.filter, options.direct, 'time', undefined, peak)) {
      for (const [id, arrival] of reached) {
        if (improves('time', best.get(id), arrival.seconds, arrival.walked)) best.set(id, arrival)
      }
    }

    return best
  }

  function fixed(from: Place, to: Place, options: TripOptions) {
    const distance = metres(from.point, to.point)

    if (distance < 10) return { seconds: 0, legs: [] }
    const foot = distance <= walkLimit && options.filter === 'all' ? walk(from, to, distance) : undefined
    const best = finish(reachable(from, options), nearby(to.point, walkLimit), to, 'time', foot)

    return best && journey(best)
  }

  function suggest(stations: Place[], starts: Place[], options: TripOptions): TripChoice[] {
    const first = starts[0]

    if (!first) return []
    const meeting = starts.length > 1
    const limit = options.minutes * 60

    const tables = starts.map(from => {
      const reached = reachable(from, options)

      if (!meeting) return reached
      // 길 건너 정류장이나 인접 노선에서도 같은 지점에 모일 수 있다.
      const table = change(reached, 'time')

      if (options.filter === 'all') {
        for (const [id, arrival] of access(from)) {
          if (arrival.seconds < (table.get(id)?.seconds ?? Infinity)) table.set(id, arrival)
        }
      }

      return table
    })

    const candidates = []

    for (const [id, arrival] of tables[0]!) {
      const place = stations[id]!

      if (arrival.seconds > limit || (options.filter !== 'all' && (net.stops[id]!.code === '') !== (options.filter === 'rail'))) continue
      const code = net.stops[id]!.district

      if (net.districts && !code) continue
      const district = code && (!meeting || options.order === 'popular') ? net.districts?.[code] : undefined

      if (!meeting && (metres(first.point, place.point) < 10 || !district)) continue

      if (options.order === 'home' && (!district?.rent || (options.maxRent && district.rent.monthly > options.maxRent))) continue

      if (options.order === 'popular' && !district?.social) continue

      if (options.order === 'work' && (!district || !work.has(district))) continue
      const times = tables.map(table => table.get(id)?.seconds ?? Infinity)
      const longest = Math.max(...times)

      if (longest > limit) continue
      const total = times.reduce((sum, time) => sum + time, 0)

      const rank = options.order === 'work' && district ? work.get(district) : district?.social && popular.get(district.social)

      candidates.push({ id, place, district, longest, total, rank })
    }

    candidates.sort((a, b) => {
      switch (options.order) {
        case 'home': return (b.district?.satisfaction ?? 0) - (a.district?.satisfaction ?? 0)
          || (a.district?.rent?.monthly ?? Infinity) - (b.district?.rent?.monthly ?? Infinity)
          || (b.district?.rent?.contracts ?? 0) - (a.district?.rent?.contracts ?? 0) || a.longest - b.longest
        case 'popular': return (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.longest - b.longest || a.total - b.total
        case 'work': return (a.rank ?? Infinity) - (b.rank ?? Infinity)
          || (b.district?.workers ?? 0) - (a.district?.workers ?? 0) || a.longest - b.longest
        case 'longest': return a.longest - b.longest || a.total - b.total
        case 'total': return a.total - b.total || a.longest - b.longest
      }
    })

    const choices: TripChoice[] = []

    // 만족도는 자치구 단위이므로 각 구의 대표 동을 먼저 비교한다.
    for (const distinct of options.order === 'home' ? [true, false] : [false]) {
      for (const candidate of candidates) {
        if (distinct && choices.some(item => item.district?.borough === candidate.district?.borough)) continue

        if (choices.some(item => (candidate.district && item.district === candidate.district)
          || (options.order === 'home' && item.district?.borough === candidate.district?.borough
            && item.district?.rent?.legal.join() === candidate.district?.rent?.legal.join())
          || metres(item.place.point, candidate.place.point) < transferLimit)) continue
        const routes = tables.map(table => journey(table.get(candidate.id)!))

        const { place, district, longest, total } = candidate

        choices.push({ place, district, longest, total, routes })

        if (choices.length === 5) return choices
      }
    }

    return choices
  }

  return Object.assign(plan, { suggest, fixed })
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
