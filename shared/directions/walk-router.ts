import { z } from 'zod'
import { Unroutable } from './active.ts'
import { coordinates } from './network.ts'
import type { Coordinates } from './network.ts'

const step = z.object({
  mode: z.literal('walking'),
  distance: z.number().nonnegative(),
  maneuver: z.object({ type: z.string(), modifier: z.string().optional() }),
})

const responseSchema = z.object({
  code: z.literal('Ok'),
  routes: z.array(z.object({
    distance: z.number().positive(),
    duration: z.number().positive(),
    geometry: z.object({ type: z.literal('LineString'), coordinates: z.array(coordinates).min(2) }),
    legs: z.array(z.object({ steps: z.array(step).min(1) })).min(2),
  })).min(1),
})

const turns = new Map([
  ['straight', '직진'], ['left', '좌회전'], ['right', '우회전'], ['uturn', '유턴'],
  ['slight left', '왼쪽으로'], ['slight right', '오른쪽으로'], ['sharp left', '크게 좌회전'], ['sharp right', '크게 우회전'],
])

// 같은 탭에서 조건을 바꾸거나 검색을 취소해도 각 서비스의 요청 간격을 지킨다.
const nextRequest = new Map<string, number>()

export async function waitForRouter(service: 'osrm' | 'brouter', signal: AbortSignal) {
  signal.throwIfAborted()

  while ((nextRequest.get(service) ?? 0) > performance.now()) {
    const delay = nextRequest.get(service)! - performance.now()

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', cancel)
        resolve()
      }, delay)

      function cancel() {
        clearTimeout(timer)
        reject(signal.reason)
      }

      signal.addEventListener('abort', cancel, { once: true })
    })
    signal.throwIfAborted()
  }

  nextRequest.set(service, performance.now() + 1050)
}

export async function footTrack(points: Coordinates[], signal: AbortSignal) {
  const coords = points.map(p => p.map(value => value.toFixed(6)).join(',')).join(';')
  const url = new URL('https://routing.openstreetmap.de/routed-foot/route/v1/foot/' + coords)

  url.search = 'overview=full&geometries=geojson&steps=true'
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'origin' })

  if (response.status === 400 || response.status === 422) throw new Unroutable('보행로에 연결되지 않는 경유지예요.')

  if (!response.ok) throw new Error('도보 경로 서비스가 응답하지 않아요.')
  const parsed = responseSchema.safeParse(await response.json())

  if (!parsed.success) throw new Error('도보 경로 정보를 확인할 수 없어요.')
  const route = parsed.data.routes[0]!

  if (route.legs.length !== points.length - 1) throw new Unroutable('경유지 연결을 확인할 수 없어요.')

  const via = route.legs.flatMap(leg => leg.steps.flatMap(({ maneuver, distance }) => {
    const action = maneuver.type === 'depart' ? '출발' : turns.get(maneuver.modifier ?? '')

    return action && distance >= 1 ? [action + ' · ' + Math.round(distance) + 'm 이동'] : []
  }))

  // OSRM 도보 응답에 없는 고도와 노면은 미확인 상태로 둔다.
  return {
    path: route.geometry.coordinates, seconds: Math.round(route.duration), distance: Math.round(route.distance),
    climb: undefined, via, messages: [],
  }
}
