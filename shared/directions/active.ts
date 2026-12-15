import { z } from 'zod'
import { coordinates, metres } from './network.ts'
import type { Coordinates, Place } from './network.ts'
import type { Journey } from './transit.ts'

export type ActiveOptions = { hills: boolean; cycleways: boolean }

const positive = z.string().regex(/^\d+$/).transform(Number).pipe(z.int().positive())

const track = z.object({
  geometry: z.object({
    type: z.literal('LineString'),
    // 같은 경로에서도 고도가 기록되지 않은 지점은 경위도 두 값만 온다.
    coordinates: z.array(z.tuple([z.number(), z.number(), z.number().nullish()])
      .transform(([x, y, height]) => ({ point: [x, y], height: height ?? null }))
      .pipe(z.object({ point: coordinates, height: z.number().nullable() }))).min(2),
  }),
  properties: z.object({
    'total-time': positive, 'track-length': positive,
    'filtered ascend': z.string().regex(/^\d+$/).transform(Number).pipe(z.int().nonnegative()),
    messages: z.array(z.array(z.string())).min(2),
    voicehints: z.array(z.array(z.number()).min(4)).optional(),
  }),
})

const responseSchema = z.object({ features: z.array(track).length(1) })

// 안내 노선으로 지정된 일반 도로는 자전거도로로 간주하지 않는다.
function cycleway(tags: string) {
  if (/(?:^| )(?:bicycle=no|bicycle=dismount|access=private)(?: |$)/.test(tags)) return false

  return /(?:^| )highway=cycleway(?: |$)/.test(tags)
    || (/(?:^| )highway=(path|footway)(?: |$)/.test(tags) && /(?:^| )bicycle=designated(?: |$)/.test(tags))
    || /(?:^| )cycleway(?::both)?=(lane|track)(?: |$)/.test(tags)
}

const turns = new Map([
  [1, '직진'], [2, '좌회전'], [3, '왼쪽으로'], [4, '크게 좌회전'], [5, '우회전'], [6, '오른쪽으로'],
  [7, '크게 우회전'], [8, '왼쪽 유지'], [9, '오른쪽 유지'], [10, '유턴'], [11, '유턴'], [13, '회전교차로'],
  [14, '회전교차로'], [15, '유턴'], [17, '왼쪽 출구'], [18, '오른쪽 출구'],
])

export class Unroutable extends Error {}

export async function activeTrack(mode: 'foot' | 'bike', points: Coordinates[], options: ActiveOptions, signal: AbortSignal) {
  const bike = mode === 'bike'
  const strict = bike && options.cycleways
  const url = new URL('https://brouter.de/brouter')
  const params = url.searchParams

  params.set('lonlats', points.map(p => p.map(n => n.toFixed(6)).join(',')).join('|'))
  params.set('profile', bike ? 'trekking' : 'hiking-beta')
  params.set('format', 'geojson')
  params.set('alternativeidx', '0')
  params.set('profile:turnInstructionMode', '2')
  params.set('profile:consider_elevation', options.hills ? '1' : '0')

  if (options.hills) {
    // 완만한 경사는 제외하고 오르막에 추가 비용을 준다. 원래 이동 시간은 그대로 쓴다.
    params.set(bike ? 'profile:uphillcost' : 'profile:uphillcostvalue', '80')
    params.set(bike ? 'profile:uphillcutoff' : 'profile:uphillcutoffvalue', '1')
  }

  if (strict) {
    params.set('profile:stick_to_cycleroutes', '1')
    params.set('profile:avoid_unsafe', '1')
  }

  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'origin' })

  if (response.status === 400 || response.status === 404 || response.status === 422) throw new Unroutable('선택한 옵션으로 경로를 찾지 못했습니다. 위치나 옵션을 바꿔 보세요.')

  if (!response.ok) throw new Error('경로 서비스가 응답하지 않습니다. 잠시 후 다시 시도해 주세요.')
  const data = responseSchema.safeParse(await response.json())

  if (!data.success) throw new Error('경로의 거리와 고도 정보를 확인할 수 없습니다.')
  const { properties, geometry } = data.data.features[0]!
  const path = geometry.coordinates.map(item => item.point)
  const heights = geometry.coordinates.map(item => item.height ?? undefined)
  const seconds = properties['total-time']
  const climb = properties['filtered ascend']

  const via = (properties.voicehints ?? []).flatMap(row => {
    const instruction = turns.get(row[1]!)

    return instruction ? [instruction + ' · ' + Math.round(row[3]!) + 'm 이동'] : []
  })

  return { seconds, climb, via, path, heights, distance: properties['track-length'], messages: properties.messages }
}

export async function activeDirections(mode: 'foot' | 'bike', from: Place, to: Place, options: ActiveOptions, signal: AbortSignal): Promise<Journey[]> {
  const bike = mode === 'bike'
  const strict = bike && options.cycleways
  const { path, seconds, climb, via, distance, messages } = await activeTrack(mode, [from.point, to.point], options, signal)
  const [header, ...segments] = messages
  const tags = header!.indexOf('WayTags')
  const offset = Math.max(metres(from.point, path[0]!), metres(to.point, path.at(-1)!))

  if (strict && (offset > 30 || tags < 0 || !segments.every(row => cycleway(row[tags] ?? '')))) {
    throw new Error('자전거길로만 이어지는 경로를 확인할 수 없습니다. 두 지점을 자전거길 위로 옮기거나 옵션을 꺼 주세요.')
  }

  if (offset > 300) throw new Error('출발지와 도착지를 길 가까이 지정해 주세요.')

  return [{
    seconds,
    legs: [{
      mode: bike ? 'bike' : 'walk', from, to, seconds, distance, climb, wait: 0,
      label: strict ? '자전거길' : bike ? '자전거' : '도보', path, via,
    }],
  }]
}
