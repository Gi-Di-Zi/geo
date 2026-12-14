import { z } from 'zod'
import { activeDirections, type ActiveOptions } from './active.ts'
import { coordinates } from './network.ts'
import type { Place } from './network.ts'
import type { Journey } from './transit.ts'

export type RoadMode = 'foot' | 'car' | 'bike'

const step = z.object({
  distance: z.number().nonnegative(), name: z.string(),
  maneuver: z.object({ type: z.string(), modifier: z.string().optional(), exit: z.number().optional() }),
})

const osrm = z.object({
  code: z.literal('Ok'),
  routes: z.array(z.object({
    duration: z.number().positive(), distance: z.number().positive(),
    geometry: z.object({ type: z.literal('LineString'), coordinates: z.array(coordinates).min(2) }),
    legs: z.array(z.object({ steps: z.array(step) })).length(1),
  })).min(1),
})

export const distanceText = (n: number) => n >= 1000 ? (n / 1000).toFixed(1) + 'km' : Math.round(n) + 'm'

const turns = new Map([
  ['left', '좌회전'], ['right', '우회전'], ['slight left', '왼쪽으로'], ['slight right', '오른쪽으로'],
  ['sharp left', '크게 좌회전'], ['sharp right', '크게 우회전'], ['straight', '직진'], ['uturn', '유턴'],
])

function instruction({ name, maneuver, distance }: z.infer<typeof step>) {
  let action = turns.get(maneuver.modifier ?? '') ?? '계속 이동'

  if (maneuver.type === 'depart') action = '출발'

  if (maneuver.type === 'arrive') return '도착'

  if (maneuver.type === 'roundabout') action = maneuver.exit ? '회전교차로 ' + maneuver.exit + '번째 출구' : '회전교차로 진입'

  return [action, name, distanceText(distance)].filter(Boolean).join(' · ')
}

let lastRequest = -Infinity

export async function roadDirections(mode: RoadMode, from: Place, to: Place, signal: AbortSignal, options?: ActiveOptions): Promise<Journey[]> {
  // 공개 서비스의 초당 1회 한도. 버튼을 누른 경우에만 호출한다.
  if (Date.now() - lastRequest < 1050) throw new Error('잠시 뒤 경로를 다시 찾아주세요.')
  lastRequest = Date.now()

  if (mode !== 'car' && options && (options.hills || (mode === 'bike' && options.cycleways))) {
    return activeDirections(mode, from, to, options, signal)
  }

  const points = [from, to].map(p => p.point.map(n => n.toFixed(6)).join(',')).join(';')
  const url = 'https://routing.openstreetmap.de/routed-' + mode + '/route/v1/driving/' + points

  const response = await fetch(url + '?steps=true&overview=full&geometries=geojson&alternatives=2&radiuses=300;300', {
    signal, credentials: 'omit', referrerPolicy: 'origin',
  })

  if (!response.ok) throw new Error('경로를 찾지 못했습니다. 출발지와 도착지를 도로 가까이 지정해 주세요.')
  const data = osrm.safeParse(await response.json())

  if (!data.success) throw new Error('이동 가능한 경로가 없습니다. 다른 지점을 선택해 주세요.')

  // 같은 도로 선형이 여러 번 온 경우에는 소요 시간이 가장 짧은 하나만 표시한다.
  const unique = new Map<string, z.infer<typeof osrm>['routes'][number]>()

  for (const route of data.data.routes.toSorted((a, b) => a.duration - b.duration)) {
    const key = JSON.stringify(route.geometry.coordinates)

    if (!unique.has(key)) unique.set(key, route)

    if (unique.size === 3) break
  }

  return [...unique.values()].map(route => ({
    seconds: route.duration,
    legs: [{
      from, to, mode: mode === 'foot' ? 'walk' : mode, seconds: route.duration, distance: route.distance, wait: 0,
      label: { foot: '도보', car: '자동차', bike: '자전거' }[mode],
      path: route.geometry.coordinates, via: route.legs[0]!.steps.map(instruction),
    }],
  }))
}
