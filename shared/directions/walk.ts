import { activeTrack, Unroutable } from './active.ts'
import { footTrack, waitForRouter } from './walk-router.ts'
import { metres } from './network.ts'
import type { Coordinates, Place } from './network.ts'
import type { Journey } from './transit.ts'

export type WalkPreference = 'default' | 'paved' | 'jog' | 'interest'

export type WalkTarget = { minutes: number } | { turn: Place }

type Track = Awaited<ReturnType<typeof activeTrack | typeof footTrack>>

// 각 구간의 길이로 가중한다. 보도 표시만 있고 노면 재질이 없으면 포장으로 추정하지 않는다.
export function walkSurfaces([header, ...rows]: string[][], length: number) {
  const tags = header?.indexOf('WayTags') ?? -1
  const distance = header?.indexOf('Distance') ?? -1
  let foot = 0, paved = 0, unknown = 0, stairs = 0, total = 0

  for (const row of rows) {
    const way = row[tags] ?? ''
    const size = Number(row[distance])

    if (!Number.isFinite(size) || size <= 0) continue
    total += size

    if (!/(?:^| )surface=\S+/.test(way)) unknown += size

    if (/(?:^| )highway=steps(?: |$)/.test(way)) stairs += size

    if (!/(?:^| )(?:highway=(?:footway|pedestrian)|foot=designated)(?: |$)/.test(way)) continue

    if (/(?:^| )highway=steps(?: |$)/.test(way)) continue
    foot += size

    if (/(?:^| )surface=(?:asphalt|concrete|concrete:plates|paved|paving_stones)(?: |$)/.test(way)) paved += size
  }

  if (!total || tags < 0 || Math.abs(total - length) > length * .1 || !rows.some(row => /(?:^| )highway=/.test(row[tags] ?? ''))) return
  const percent = (n: number) => Math.round(n / total * 100)

  return { foot: percent(foot), paved: percent(paved), unknown: percent(unknown), stairs: Math.round(stairs) }
}

function loopMetrics(path: Coordinates[]) {
  const [x, y] = path[0]!
  const scale = Math.cos(y * Math.PI / 180)
  const edges = new Set<string>()
  let length = 0, repeated = 0, area = 0

  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!
    const key = [a.join(','), b.join(',')].sort().join('|')
    const size = metres(a, b)

    if (edges.has(key)) repeated += size
    edges.add(key)
    length += size
    area += (a[0] - x) * (b[1] - y) - (b[0] - x) * (a[1] - y)
  }

  const overlap = length ? Math.min(1, 2 * repeated / length) : 1
  const twiceArea = Math.abs(area) * scale * 111195 ** 2
  const loop = overlap < .5 && twiceArea > .018 * length ** 2
  // 역 출입구처럼 진입로를 되짚어야 하는 곳은 순환 구간만으로도 면적을 확인한다.
  // 적어도 30%는 다른 길이어야 하며 일직선 왕복이나 짧은 유턴은 제외한다.
  const circuit = length * (1 - overlap)
  const partial = overlap > 0 && overlap <= .7 && circuit >= 100 && twiceArea > .003 * circuit ** 2

  return { overlap, loop, partial }
}

export function walkCandidate(start: Place, target: WalkTarget, track: Track, landmark?: Place) {
  const { path, seconds, distance, climb, messages, via } = track
  const first = path[0]!, last = path.at(-1)!
  const offset = metres(start.point, first)

  if (first[0] !== last[0] || first[1] !== last[1] || offset > 100 || distance < 100) return
  const tags = messages[0]?.indexOf('WayTags') ?? -1

  if (messages.some(row => /(?:^| )(?:foot=(?:no|private)|highway=motorway)(?: |$)/.test(row[tags] ?? ''))) return
  const { overlap, loop, partial } = loopMetrics(path)

  if ('minutes' in target && !loop && !partial) return
  const turn = 'turn' in target ? target.turn : landmark
  let turnIndex = 0, best = Infinity

  // 지정 장소가 없으면 출발지에서 가장 멀리 나간 보행로 지점을 반환점으로 삼는다.
  for (let i = 1; i < path.length - 1; i++) {
    const point = path[i]!
    const score = turn ? metres(turn.point, point) : -metres(first, point)

    if (score < best) {
      best = score
      turnIndex = i
    }
  }

  if (!turnIndex || (turn && best > Math.min(75, metres(start.point, turn.point) / 4))) return
  const turnOffset = turn ? best : 0
  const turnaround = turn ?? { point: path[turnIndex]!, name: '반환점' }
  const surface = walkSurfaces(messages, distance)

  const journey: Journey = {
    seconds,
    legs: [{ mode: 'walk', label: '산책', from: start, to: start, seconds, distance, path, turnIndex, via, climb, wait: 0 }],
  }

  return { journey, turnaround, landmark, seconds, distance, climb, surface, offset, turnOffset, overlap, loop }
}

export type Course = NonNullable<ReturnType<typeof walkCandidate>>

// 두 서비스가 같은 길의 꼭짓점을 서로 다르게 생략할 수 있어 보행 거리 간격으로 비교한다.
function samplePath(course: Course) {
  const path = course.journey.legs[0]!.path
  const lengths = [0]

  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1]! + metres(path[i - 1]!, path[i]!))
  const step = lengths.at(-1)! / 24
  let i = 1

  return Array.from({ length: 24 }, (_, index): Coordinates => {
    const position = (index + .5) * step

    while (lengths[i]! < position) i++
    const fraction = (position - lengths[i - 1]!) / Math.max(1, lengths[i]! - lengths[i - 1]!)
    const a = path[i - 1]!, b = path[i]!

    return [a[0] + fraction * (b[0] - a[0]), a[1] + fraction * (b[1] - a[1])]
  })
}

export function distinctWalks(sorted: Course[]) {
  const choices: Course[] = []
  const samples: Coordinates[][] = []

  for (const course of sorted) {
    if (course.landmark && choices.some(item => item.landmark?.name === course.landmark?.name)) continue
    const points = samplePath(course)
    const same = (other: Coordinates[]) => points.filter((point, i) => metres(point, other[i]!) <= 20).length >= 21

    if (samples.some(other => same(other) || same(other.toReversed()))) continue
    samples.push(points)
    choices.push(course)

    if (choices.length === 3) break
  }

  return choices
}

export function rankWalks(courses: Course[], target: WalkTarget, preference: WalkPreference) {
  const shortest = courses.reduce((min, c) => Math.min(c.distance, min), Infinity)
  const timed = 'minutes' in target
  const error = (c: Course) => timed ? Math.abs(c.seconds / (target.minutes * 60) - 1) : c.distance / shortest - 1

  const score = (c: Course) => {
    const retraceCost = c.overlap * (timed ? .12 : 1.1) + (c.loop ? 0 : .8)
    const base = error(c) * (timed ? 3 : .55) + retraceCost

    if (preference === 'default' || preference === 'interest') return base

    if (preference === 'paved') return base - (c.surface?.paved ?? 0) / 200
    const stairs = c.surface ? Math.min(.6, c.surface.stairs / 80) : .2

    return base + stairs + (c.climb === undefined ? .25 : Math.min(.5, c.climb / c.distance * 10)) - (c.surface?.foot ?? 0) / 300
  }

  const sorted = courses.filter(c => error(c) <= (timed ? .2 : .65)).sort((a, b) => {
    if (a.loop !== b.loop) return a.loop ? -1 : 1

    if (!timed && (a.overlap > .9) !== (b.overlap > .9)) return a.overlap > .9 ? 1 : -1

    if ((preference === 'paved' || preference === 'jog') && Boolean(a.surface) !== Boolean(b.surface)) return a.surface ? -1 : 1

    return score(a) - score(b)
  })

  return distinctWalks(sorted)
}

type Direction = number | 'west' | 'east' | 'south' | 'southeast' | 'north'

function waypoints(start: Coordinates, target: WalkTarget, attempt: Direction, size: number): Coordinates[] {
  if ('turn' in target) {
    const turn = target.turn.point

    if (!attempt) return [start, turn, start]
    const cos = Math.cos(start[1] * Math.PI / 180)

    // 두 길을 잇는 축 양옆에 경유점을 나누어 같은 골목으로 되돌아오는 것을 줄인다.
    const dx = turn[0] - start[0], dy = turn[1] - start[1]

    const bend = (progress: number, side: number): Coordinates => [
      start[0] + dx * progress - dy * side / cos,
      start[1] + dy * progress + dx * side * cos,
    ]

    if (attempt === 1 || attempt === 3) return [start, turn, bend(.5, attempt === 1 ? .32 : -.32), start]

    return [start, bend(.26, .23), bend(.74, .23), turn, bend(.74, -.23), bend(.26, -.23), start]
  }

  // 경유점은 길찾기 요청에만 쓰고, 화면에는 보행 네트워크에서 받은 선만 표시한다.
  const x = size / 111195 / Math.cos(start[1] * Math.PI / 180)
  const y = size / 111195

  // 큰 사각형이 하천이나 간선도로를 가로지르면 한쪽에 경유점을 모아 우회를 줄인다.
  if (attempt === 'west' || attempt === 'east') {
    const side = attempt === 'west' ? -1 : .7
    const lon = start[0] + x * side
    const dy = y * side * .55

    return [start, [lon, start[1] + dy], [lon, start[1] - dy], start]
  }

  if (attempt === 'south' || attempt === 'north') {
    const lat = start[1] + y * (attempt === 'south' ? -1.45 : 1.45)

    return [start, [start[0] - .55 * x, lat], [start[0] + .55 * x, lat], start]
  }

  if (attempt === 'southeast') return [start, [start[0] + .45 * x, start[1] - 1.6 * y], [start[0] - .2 * x, start[1] - .9 * y], start]
  const angle = attempt * Math.PI * 2 / 3
  const cos = Math.cos(angle), sin = Math.sin(angle)

  return [
    start, [start[0] + x * cos, start[1] + y * sin],
    [start[0] + x * (cos - sin), start[1] + y * (sin + cos)],
    [start[0] - x * sin, start[1] + y * cos], start,
  ]
}

// 왕복 보행 거리에서 골목과 우회 구간을 감안해 후보를 좁힌 뒤 실제 코스 시간으로 다시 확인한다.
export function nearbyLandmarks(start: Place, minutes: number, places: Place[]) {
  const radius = minutes * 60 * .39

  const candidates = places.flatMap(place => {
    const distance = metres(start.point, place.point)

    if (distance < Math.max(100, radius * .45) || distance > radius * 2) return []
    const score = Math.abs(distance / radius - 1) + (place.detail === '카페' ? .25 : 0)

    return [{ place, score }]
  }).sort((a, b) => a.score - b.score)

  const distinct: Place[] = []
  const more: Place[] = []

  for (const { place } of candidates) {
    if (distinct.some(p => p.name === place.name) || more.some(p => p.name === place.name)) continue

    if (distinct.some(p => p.detail === place.detail)) more.push(place)
    else distinct.push(place)

    if (distinct.length >= 3) break
  }

  return [...distinct, ...more].slice(0, 3)
}

function searchOrder(fast: boolean, timed: boolean, landmarks?: Place[]): (Direction | 'adjust')[] {
  if (landmarks) return landmarks.map(() => fast ? 1 : 2)

  if (!timed) return fast ? [1, 3, 2, 0] : [0, 1, 2]

  // 한 서비스는 한쪽에 모은 경유점부터, 다른 서비스는 넓은 순환 경로부터 비교한다.
  return fast ? ['west', 'south', 'southeast', 'east', 'north', 0, 1, 'adjust'] : [0, 1, 2, 'adjust', 'west', 'east']
}

type WalkOptions = {
  places?: Place[]
  onResults?: (courses: Course[]) => void
}

export async function walkCourses(start: Place, target: WalkTarget, preference: WalkPreference, signal: AbortSignal, options: WalkOptions = {}) {
  signal.throwIfAborted()

  if ('minutes' in target && (!Number.isInteger(target.minutes) || target.minutes < 10 || target.minutes > 180)) {
    throw new Error('산책 시간은 10분부터 180분까지 1분 단위로 입력해 주세요.')
  }

  if ('turn' in target && metres(start.point, target.turn.point) < 100) {
    throw new Error('반환점은 출발지에서 100m 이상 떨어진 곳으로 선택해 주세요.')
  }

  const goal = 'minutes' in target ? target.minutes * 60 : 0

  const landmarks = preference === 'interest' && 'minutes' in target
    ? nearbyLandmarks(start, target.minutes, options.places ?? []) : undefined

  if (landmarks && !landmarks.length) throw new Error('이 시간에 들를 만한 장소를 주변 지도에서 찾지 못했어요. 시간을 바꾸거나 반환점을 직접 선택해 주세요.')

  const courses: Course[] = []
  const stop = new AbortController()
  const limit = AbortSignal.timeout(12000)
  const search = AbortSignal.any([signal, limit, stop.signal])
  let finish: ReturnType<typeof setTimeout> | undefined
  let ranked: Course[] = []
  let timedOut = false, failed = false

  function collect(track: Track, landmark?: Place) {
    const course = walkCandidate(start, target, track, landmark)

    if (!course) return
    courses.push(course)
    const next = rankWalks(courses, target, preference)

    if (next.length && (ranked.length !== next.length || next.some((item, index) => ranked[index] !== item))) {
      ranked = next
      options.onResults?.(ranked)
      finish ??= setTimeout(() => stop.abort(), 4000)

      if (ranked.length === 3 && ranked.every(c => c.loop && (preference === 'default' || preference === 'interest' || c.surface))) stop.abort()
    }

    return course
  }

  async function compare(service: 'osrm' | 'brouter') {
    const fast = service === 'osrm'
    // 첫 경로는 초당 1.35m와 도로 굴곡을 가정하고 이후 실제 도보 시간으로 보정한다.
    const initial = goal * 1.35 / 5.5
    let size = initial, closest = Infinity
    let retry: number | undefined

    const attempts = searchOrder(fast, Boolean(goal), landmarks)

    for (const [index, attempt] of attempts.entries()) {
      const direction = attempt === 'adjust' ? retry : attempt

      if (direction === undefined || (attempt === 'adjust' && closest < .08)) continue
      const side = !Number.isInteger(direction)

      if (search.aborted || (!fast && side && ranked.length)) break
      const landmark = landmarks?.[(index + (fast ? 0 : 1)) % landmarks.length]
      const points = waypoints(start.point, landmark ? { turn: landmark } : target, direction, side ? initial : size)
      let track: Track

      try {
        await waitForRouter(service, search)
        const request = AbortSignal.any([search, AbortSignal.timeout(5000)])

        track = fast ? await footTrack(points, request)
          : await activeTrack('foot', points, { hills: preference === 'jog', cycleways: false }, request)
      } catch (error) {
        if (search.aborted) break

        if (error instanceof Unroutable) continue

        if (error instanceof Error && error.name === 'TimeoutError') timedOut = true
        else failed = true
        break
      }

      if (search.aborted) break
      const course = collect(track, landmark)

      if (!course?.loop || !goal || side || landmark) continue
      const diff = Math.abs(course.seconds / goal - 1)

      if (diff < closest) {
        closest = diff
        retry = Number(direction)
        size *= Math.max(.6, Math.min(1.5, goal / course.seconds))
      }
    }
  }

  try {
    await Promise.all([compare('osrm'), compare('brouter')])
  } finally {
    clearTimeout(finish)
    stop.abort()
  }

  signal.throwIfAborted()

  if (ranked.length) return ranked

  if (timedOut || limit.aborted) throw new Error('도보 경로 응답이 늦어지고 있어요. 다시 검색해 주세요.')

  if (failed) throw new Error('도보 경로 서비스에 연결하지 못했어요. 네트워크 연결을 확인하고 다시 검색해 주세요.')

  if (landmarks) throw new Error('주변 장소를 지나 시간에 맞게 돌아오는 길이 없어요. 시간을 바꾸거나 반환점을 직접 선택해 주세요.')

  throw new Error(goal
    ? '지정한 시간에 가까운 순환 코스를 찾지 못했어요. 시간을 늘리거나 출발지를 보행로 가까이 옮겨 주세요.'
    : '반환점을 지나는 도보 코스를 찾지 못했어요. 보행로에 가까운 장소를 선택해 주세요.')
}
