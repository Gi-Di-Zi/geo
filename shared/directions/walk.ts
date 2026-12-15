import { activeTrack, Unroutable } from './active.ts'
import { metres } from './network.ts'
import type { Coordinates, Place } from './network.ts'
import type { Journey } from './transit.ts'

export type WalkPreference = 'default' | 'paved' | 'jog'

export type WalkTarget = { minutes: number } | { turn: Place }

type Track = Awaited<ReturnType<typeof activeTrack>>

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

export function walkCandidate(start: Place, target: WalkTarget, track: Track) {
  const { path, seconds, distance, climb, messages, via } = track
  const first = path[0]!, last = path.at(-1)!
  const offset = metres(start.point, first)

  if (first[0] !== last[0] || first[1] !== last[1] || offset > 100 || distance < 100) return
  const tags = messages[0]?.indexOf('WayTags') ?? -1

  if (messages.some(row => /(?:^| )(?:foot=(?:no|private)|highway=motorway)(?: |$)/.test(row[tags] ?? ''))) return
  const { overlap, loop, partial } = loopMetrics(path)
  let turnOffset = 0

  if ('turn' in target) {
    turnOffset = path.reduce((min, point) => Math.min(min, metres(target.turn.point, point)), Infinity)

    if (turnOffset > Math.min(75, metres(start.point, target.turn.point) / 4)) return
  } else if (!loop && !partial) return
  const surface = walkSurfaces(messages, distance)

  const journey: Journey = {
    seconds,
    legs: [{ mode: 'walk', label: '산책', from: start, to: start, seconds, distance, path, via, climb, wait: 0 }],
  }

  return { journey, seconds, distance, climb, surface, offset, turnOffset, overlap, loop }
}

export type Course = NonNullable<ReturnType<typeof walkCandidate>>

export function rankWalks(courses: Course[], target: WalkTarget, preference: WalkPreference) {
  const shortest = courses.reduce((min, c) => Math.min(c.distance, min), Infinity)
  const timed = 'minutes' in target
  const error = (c: Course) => timed ? Math.abs(c.seconds / (target.minutes * 60) - 1) : c.distance / shortest - 1

  const score = (c: Course) => {
    const retraceCost = c.overlap * (timed ? .12 : 1.1) + (c.loop ? 0 : .8)
    const base = error(c) * (timed ? 3 : .55) + retraceCost

    if (preference === 'default') return base

    if (preference === 'paved') return base - (c.surface?.paved ?? 0) / 200
    const stairs = c.surface ? Math.min(.6, c.surface.stairs / 80) : .2

    return base + stairs + Math.min(.5, c.climb / c.distance * 10) - (c.surface?.foot ?? 0) / 300
  }

  return courses.filter(c => error(c) <= (timed ? .2 : .65)).sort((a, b) => {
    if (a.loop !== b.loop) return a.loop ? -1 : 1

    if (!timed && (a.overlap > .9) !== (b.overlap > .9)) return a.overlap > .9 ? 1 : -1

    return score(a) - score(b)
  }).slice(0, 3)
}

function waypoints(start: Coordinates, target: WalkTarget, attempt: number | 'west' | 'east', size: number): Coordinates[] {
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

    if (attempt === 1) return [start, turn, bend(.5, .32), start]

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

  const angle = attempt * Math.PI * 2 / 3
  const cos = Math.cos(angle), sin = Math.sin(angle)

  return [
    start, [start[0] + x * cos, start[1] + y * sin],
    [start[0] + x * (cos - sin), start[1] + y * (sin + cos)],
    [start[0] - x * sin, start[1] + y * cos], start,
  ]
}

async function waitForNext(signal: AbortSignal) {
  signal.throwIfAborted()
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, 1050)

    function cancel() {
      clearTimeout(timer)
      reject(signal.reason)
    }

    signal.addEventListener('abort', cancel, { once: true })
  })
}

export async function walkCourses(start: Place, target: WalkTarget, preference: WalkPreference, signal: AbortSignal) {
  if ('minutes' in target && (!Number.isInteger(target.minutes) || target.minutes < 10 || target.minutes > 180)) {
    throw new Error('산책 시간은 10분부터 180분까지 1분 단위로 입력해 주세요.')
  }

  if ('turn' in target && metres(start.point, target.turn.point) < 100) {
    throw new Error('반환점은 출발지에서 100m 이상 떨어진 곳으로 선택해 주세요.')
  }

  const goal = 'minutes' in target ? target.minutes * 60 : 0
  const courses: Course[] = []
  const seen = new Set<string>()
  // 첫 탐색은 초당 1.35m와 도로 굴곡을 가정하고, 이후 실제 응답의 도보 시간으로 보정한다.
  const initial = goal * 1.35 / 5.5
  let size = initial, closest = Infinity
  let retry: number | undefined
  const attempts = goal ? [0, 1, 2, 'adjust', 'west', 'east'] as const : [0, 1, 2]

  for (const attempt of attempts) {
    const direction = attempt === 'adjust' ? retry : attempt

    if (direction === undefined) continue

    if (attempt === 'adjust' && closest < .08) break

    const fallback = direction === 'west' || direction === 'east'

    if (fallback && rankWalks(courses, target, preference).length) break

    const points = waypoints(start.point, target, direction, fallback ? initial : size)
    const options = { hills: preference === 'jog', cycleways: false }
    let track: Track

    try {
      if (attempt !== 0) await waitForNext(signal)
      track = await activeTrack('foot', points, options, signal)
    } catch (error) {
      // 비교 중 제한 시간이 지나도 먼저 검증한 코스는 남긴다. 사용자 취소는 그대로 전달한다.
      if (signal.aborted && signal.reason?.name === 'TimeoutError' && rankWalks(courses, target, preference).length) break
      signal.throwIfAborted()

      if (error instanceof Unroutable) continue

      if (rankWalks(courses, target, preference).length) break
      throw error
    }

    signal.throwIfAborted()
    const course = walkCandidate(start, target, track)

    if (!course) continue
    const key = JSON.stringify(track.path)

    if (seen.has(key)) continue
    seen.add(key)
    courses.push(course)

    if (!goal || !course.loop || fallback) continue
    const diff = Math.abs(course.seconds / goal - 1)

    if (diff < closest) {
      closest = diff
      retry = direction
      size *= Math.max(.6, Math.min(1.5, goal / course.seconds))
    }
  }

  const ranked = rankWalks(courses, target, preference)

  if (!ranked.length) throw new Error(goal
    ? '지정한 시간에 가까운 순환 코스를 찾지 못했어요. 시간을 늘리거나 출발지를 보행로 가까이 옮겨 주세요.'
    : '반환점을 지나는 도보 코스를 찾지 못했어요. 보행로에 가까운 장소를 선택해 주세요.')

  return ranked
}
