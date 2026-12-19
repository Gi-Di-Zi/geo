import assert from 'node:assert/strict'
import test from 'node:test'
import Feature from 'ol/Feature.js'
import { LineString, MultiLineString, MultiPoint, Point } from 'ol/geom.js'
import { walkStyle, type WalkSection } from '../../app/utils/walk-style.ts'
import TopoJSON from 'ol/format/TopoJSON.js'
import { nationalData } from '../../scripts/national-data.ts'
import { rentLimits } from '../../shared/directions/regions.ts'
import { areaScale, boroughScale, nationalScale } from '../../app/utils/area-comparison.ts'
import { conditionDistances, courseSurfaces, grades, routePaint, surface } from '../../app/utils/walk-conditions.ts'
import { heightAt, terrainSamples } from '../../app/utils/walk-tiles.ts'
import { Circle } from 'ol/style.js'
import { badge } from '../../app/utils/map-symbols.ts'
import View from 'ol/View.js'
import ViewHint from 'ol/ViewHint.js'
import VectorTile from 'ol/VectorTile.js'
import TileState from 'ol/TileState.js'
import GeoJSON from 'ol/format/GeoJSON.js'
import { directionsBase, walkPlaces } from '../../app/utils/directions-base.ts'
import { mapZoom, wheelSteps } from '../../app/utils/map-zoom.ts'
import { journeyStyle, stopSymbol } from '../../app/utils/journey-style.ts'
import { networkSchema } from '../../shared/directions/network.ts'
import type { Coordinates, Network, Stop } from '../../shared/directions/network.ts'
import { stationIndex } from '../../shared/directions/search.ts'
import { railColors, transitPlanner } from '../../shared/directions/transit.ts'
import { footTrack } from '../../shared/directions/walk-router.ts'
import { nearbyLandmarks, rankWalks, walkCandidate, walkCourses, walkSurfaces } from '../../shared/directions/walk.ts'
import { activeDirections } from '../../shared/directions/active.ts'
import { roadDirections } from '../../shared/directions/road.ts'
import { addressQuery, locateAddress, searchAddresses } from '../../shared/directions/addresses.ts'

const stop = (name: string, lon: number, code = ''): Stop => ({ name, point: [lon, 37.55], code })
const a = stop('가', 127), b = stop('나', 127.03), c = stop('다', 127.06)
const d = stop('나역앞', 127.031, '03456')

const sample: Network = {
  stops: [a, b, c, d],
  lines: [
    { name: '101', kind: 'bus', stops: [0, 1, 2], times: [800, 800] },
    { name: '2호선', kind: 'rail', stops: [0, 1], times: [90] },
    { name: '102', kind: 'bus', stops: [3, 2], times: [120] },
  ],
}

test('정류장·호선·정류소 번호를 구별하고 깨진 노선은 거부한다', () => {
  const lookup = stationIndex(networkSchema.parse(sample))

  assert.equal(lookup('가역')[0]?.name, '가역')
  assert.match(lookup('03456')[0]!.detail!, /102/)
  assert.equal(lookup('   ').length, 0)
  assert.equal(networkSchema.safeParse({ ...sample, stops: [a, b] }).success, false)
  assert.equal(networkSchema.safeParse({ ...sample, lines: [{ ...sample.lines[0], times: [1] }] }).success, false)
})

test('빠른 환승과 무환승 대안, 경유 순서와 소요 시간을 복원한다', () => {
  const plan = transitPlanner(sample)
  const choices = plan(a, c, 'all')

  assert.equal(choices.length, 3)
  const [fast, direct, shortWalk] = choices
  const [bus] = plan(a, c, 'bus')

  assert.deepEqual(fast!.criteria, ['최적 경로'])
  assert.deepEqual(direct!.criteria, ['최소 환승'])
  assert.deepEqual(shortWalk!.criteria, ['최소 도보'])
  assert.deepEqual(shortWalk!.legs.map(leg => leg.line), ['2호선', '101'])
  assert.ok(shortWalk!.seconds < direct!.seconds)

  assert.deepEqual(fast!.legs.map(l => l.mode), ['rail', 'walk', 'bus'])
  assert.equal(fast!.legs[2]!.wait, 420)
  assert.equal(fast!.seconds, fast!.legs.reduce((sum, l) => sum + l.seconds, 0))
  assert.ok(fast!.seconds < direct!.seconds)
  assert.deepEqual(bus!.legs.map(l => l.line), ['101', undefined, '102'])
  assert.ok(fast!.seconds < bus!.seconds && bus!.seconds < direct!.seconds)
  assert.equal(direct!.seconds, 1900)
  assert.deepEqual(direct!.legs[0]!.via, ['나'])
  assert.deepEqual(direct!.legs[0]!.path, [a.point, b.point, c.point])
  assert.deepEqual(plan(c, a, 'all'), [])
  assert.deepEqual(plan(a, c, 'rail'), [])
  assert.deepEqual(plan(a, stop('외부', 128), 'all'), [])
  assert.equal(plan(a, c, 'bus')[0]?.legs[0]?.mode, 'bus')
})

test('버스와 전철을 모두 타려면 같은 정류장의 단일 수단 후보도 따로 보존한다', () => {
  const plan = transitPlanner({
    stops: [a, b, c],
    lines: [
      { name: '1호선', kind: 'rail', stops: [0, 1], times: [300] },
      { name: '111', kind: 'bus', stops: [0, 1], times: [30] },
      { name: '222', kind: 'bus', stops: [1, 2], times: [60] },
      { name: '333', kind: 'bus', stops: [0, 2], times: [50] },
    ],
  })

  assert.deepEqual(plan(a, c, 'all')[0]?.legs.map(l => l.line), ['333'])
  assert.deepEqual(plan(a, c, 'mixed').map(r => r.legs.map(l => l.line)), [['1호선', '222']])
  assert.deepEqual(plan(a, b, 'mixed'), [])
  assert.deepEqual(plan(a, c, 'rail'), [])

  const reverse = transitPlanner({
    stops: [a, b, c],
    lines: [
      { name: '111', kind: 'bus', stops: [0, 1], times: [100] },
      { name: '1호선', kind: 'rail', stops: [1, 2], times: [100] },
    ],
  })

  assert.deepEqual(reverse(a, c, 'mixed')[0]?.legs.map(l => l.mode), ['bus', 'rail'])
})

test('최소 도보는 같은 노선에서 더 오래 걸리더라도 덜 걷는 승차 지점을 찾는다', () => {
  const plan = transitPlanner({
    stops: [a, stop('가동', 127.004), c],
    lines: [{ name: '111', kind: 'bus', stops: [0, 1, 2], times: [600, 120] }],
  })

  const routes = plan(a, c, 'bus')

  assert.equal(routes.length, 2)
  assert.deepEqual(routes[0]?.criteria, ['최적 경로', '최소 환승'])
  assert.equal(routes[0]?.legs[0]?.mode, 'walk')
  assert.deepEqual(routes[1]?.criteria, ['최소 도보'])
  assert.deepEqual(routes[1]?.legs.map(leg => leg.mode), ['bus'])
  assert.ok(routes[0]!.seconds < routes[1]!.seconds)
})

test('최소 도보는 출발과 도착뿐 아니라 환승 보행까지 합산한다', () => {
  const plan = transitPlanner({
    stops: [a, b, c, stop('나동', 127.032), stop('가동', 127.001)],
    lines: [
      { name: '1호선', kind: 'rail', stops: [0, 1], times: [30] },
      { name: '222', kind: 'bus', stops: [3, 2], times: [30] },
      { name: '333', kind: 'bus', stops: [4, 2], times: [1200] },
      { name: '444', kind: 'bus', stops: [0, 1, 2], times: [1400, 1400] },
    ],
  })

  assert.deepEqual(plan(a, c, 'all').map(r => [r.criteria, r.legs.flatMap(l => l.line ? [l.line] : [])]), [
    [['최적 경로'], ['1호선', '222']], [['최소 환승'], ['333']], [['최소 도보'], ['1호선', '444']],
  ])
})

test('같은 승하차 지점에서도 다른 노선 세 개를 찾고 중복은 제외한다', () => {
  const lines = ['101', '101', '102', '103', '104'].map((name, i) => ({
    name, kind: 'bus' as const, stops: [0, 1], times: [100 + i],
  }))

  const plan = transitPlanner({ stops: [a, c], lines })

  assert.deepEqual(plan(a, c, 'bus').map(r => r.legs[0]!.line), ['101', '102', '103'])
  assert.deepEqual(plan(a, c, 'rail'), [])
  assert.equal(transitPlanner({ stops: [a, c], lines: lines.slice(0, 2) })(a, c, 'all').length, 1)
})

test('출발 노선이 하나라도 환승 지점에서 갈리는 노선을 비교한다', () => {
  const plan = transitPlanner({
    stops: [a, b, c],
    lines: [
      { name: '1호선', kind: 'rail', stops: [0, 1], times: [100] },
      ...['101', '102', '103'].map((name, i) => ({ name, kind: 'bus' as const, stops: [1, 2], times: [100 + i] })),
    ],
  })

  assert.deepEqual(plan(a, c, 'all').map(r => r.legs.map(l => l.line)), [['1호선', '101'], ['1호선', '102'], ['1호선', '103']])
})

test('같은 정류장을 두 번 지나는 순환 방향과 환승 한도를 지킨다', () => {
  const loop = transitPlanner({ stops: [a, b, c], lines: [{ name: '순환', kind: 'rail', stops: [0, 1, 2, 0, 1], times: [90, 100, 120, 90] }] })

  assert.deepEqual(loop(c, b, 'all')[0]?.legs[0]?.via, ['가'])
  const stops = Array.from({ length: 6 }, (_, i) => stop(String(i), 127 + i * .03))
  const plan = transitPlanner({ stops, lines: stops.slice(1).map((s, i) => ({ name: s.name, kind: 'bus', stops: [i, i + 1], times: [60] })) })

  assert.equal(plan(stops[0]!, stops[4]!, 'all')[0]?.legs.length, 4)
  assert.deepEqual(plan(stops[0]!, stops[5]!, 'all'), [])
})

test('도로 안내는 선택한 프로필과 실제 선형을 사용하고 초당 재호출을 막는다', async t => {
  const response = { code: 'Ok', routes: [{
    distance: 2300, duration: 900, geometry: { type: 'LineString', coordinates: [a.point, b.point, c.point] },
    legs: [{ steps: [{ name: '도로', distance: 200, maneuver: { type: 'turn', modifier: 'right' } }] }],
  }] }

  const original = response.routes[0]!

  const other = (duration: number, via: Stop[]) => ({
    ...original, duration, geometry: { ...original.geometry, coordinates: [a.point, ...via.map(s => s.point), c.point] },
  })

  response.routes.unshift(other(940, [d]), other(960, [b]), other(980, []), other(970, [b, d]))
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(response))
  const signal = new AbortController().signal
  const routes = await roadDirections('bike', a, c, signal)
  const [route] = routes

  assert.match(String(request.mock.calls[0]!.arguments[0]), /routed-bike/)
  assert.match(String(request.mock.calls[0]!.arguments[0]), /alternatives=2/)
  assert.deepEqual(routes.map(r => r.seconds), [900, 940, 970])
  assert.deepEqual(route!.legs[0]!.path, [a.point, b.point, c.point])
  assert.deepEqual(route!.legs[0]!.via, ['우회전 · 도로 · 200m'])
  await assert.rejects(roadDirections('car', a, c, signal), /잠시 뒤/)
  assert.equal(request.mock.callCount(), 1)
})

test('지번과 도로명은 상세주소를 빼고 조회하고 다른 필지와 중복을 제외한다', async t => {
  assert.equal(addressQuery('시청역'), undefined)
  assert.equal(addressQuery('중앙로12길 5 (상세주소)')?.text, '중앙로12길 5')
  assert.equal(addressQuery('가리 산 3-1')?.text, '가리 산3-1')
  const lot = addressQuery('서울시 중구 가동7 - 1번지 101동 201호')!

  assert.deepEqual(lot, { text: '서울시 중구 가동 7-1', kind: '지번' })
  const row = { ko_common: '서울특별시 중구', ko_doro: '중앙로 12', ko_jibeon: '가동 7-1', postcode5: '00000' }
  const results = [row, row, { ...row, ko_doro: '중앙로 12-1', ko_jibeon: '가동 7-11' }]
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({ error: '', results }))
  const signal = new AbortController().signal
  const lots = await searchAddresses(lot, signal)
  const roads = await searchAddresses(addressQuery('중앙로12, 2층')!, signal)

  assert.equal(new URL(String(request.mock.calls[0]!.arguments[0])).searchParams.get('q'), lot.text)
  assert.deepEqual(lots.map(r => r.name), ['서울특별시 중구 가동 7-1'])
  assert.deepEqual(roads.map(r => r.name), ['서울특별시 중구 중앙로 12'])
  assert.equal(roads[0]!.detail, '지번 가동 7-1')
  assert.equal(lots[0]!.detail, '도로명 중앙로 12')
})

test('선택한 주소와 다른 구, 건물번호, 도로 중심점을 거르고 건물 위치를 우선한다', async t => {
  const address = { kind: '지번' as const, name: '서울특별시 중구 가동 7', detail: '도로명 중앙로 12', region: '서울특별시 중구', road: '중앙로 12', postcode: '00000' }

  const feature = (s: Stop, extra: Record<string, string>) => ({
    geometry: { type: 'Point', coordinates: s.point },
    properties: { countrycode: 'KR', state: '서울특별시', city: '중구', street: '중앙로', ...extra },
  })

  const features = [feature(a, {}), feature(a, { housenumber: '12-1' }), feature(a, { city: '강남구', housenumber: '12', postcode: '00000' })]

  t.mock.method(globalThis, 'fetch', async () => Response.json({ features }))
  const signal = new AbortController().signal

  assert.equal(await locateAddress(address, signal), undefined)
  features.push(feature(b, { housenumber: '12' }), feature(c, { housenumber: '12', osm_key: 'building' }))
  assert.deepEqual(await locateAddress(address, signal), { name: address.name, shortName: '가동 7', detail: address.detail, point: c.point })
})

test('경로는 노선색과 함께 실선·원, 긴 파선·네모, 도보 점선을 사용한다', () => {
  const [rail, walk, bus] = transitPlanner(sample)(a, c, 'all')[0]!.legs
  const line = new LineString([[0, 0], [12, 0], [48, 0], [90, 0]])
  const feature = new Feature(line)
  const railStyle = journeyStyle(line, rail!, true, true, 45)(feature, 1)
  const walkStyle = journeyStyle(line, walk!, true, true, 45)(feature, 1)
  const busStyle = journeyStyle(line, bus!, true, true, 45)
  const route = busStyle(feature, 1)

  assert.ok(Array.isArray(railStyle) && Array.isArray(walkStyle) && Array.isArray(route))
  assert.equal(railStyle[1]!.getStroke()!.getColor(), '#10a643')
  assert.deepEqual(railStyle[1]!.getStroke()!.getLineDash(), [])
  assert.deepEqual(route[1]!.getStroke()!.getLineDash(), [14, 6])
  assert.deepEqual(walkStyle[1]!.getStroke()!.getLineDash(), [0.1, 8])
  assert.equal(railStyle.find(s => s.getText())?.getText()?.getText(), '지하철 2호선')
  assert.equal(route.find(s => s.getText())?.getText()?.getText(), '버스 102번')
  assert.ok(railStyle.at(-1)!.getImage() instanceof Circle)
  assert.equal(stopSymbol(true, '#000').getPoints(), 4)
  assert.equal(stopSymbol(true, '#000').getAngle(), Math.PI / 4)
  const stops = route.at(-1)!.getGeometry()

  assert.ok(stops instanceof MultiPoint)
  assert.deepEqual(stops.getCoordinates(), [[0, 0], [48, 0], [90, 0]])
  busStyle(feature, .4)
  assert.deepEqual(stops.getCoordinates(), line.getCoordinates())
  const inactive = journeyStyle(line, bus!, true, false, 45)(feature, 1)

  assert.ok(Array.isArray(inactive))
  assert.deepEqual(inactive[1]!.getStroke()!.getLineDash(), [14, 6])
  assert.ok(inactive.every(s => !s.getText()))
  assert.equal(railColors.size, 18)
  assert.equal(new Set(railColors.values()).size, railColors.size)
})

test('환승 없이에서는 최적·최소 도보와 대안도 한 번만 탑승한다', () => {
  const plan = transitPlanner(sample)

  assert.deepEqual(plan(a, c, 'all', true).map(route => route.legs.map(leg => leg.line)), [['101']])
  assert.deepEqual(plan(a, c, 'rail', true), [])
  assert.deepEqual(plan(a, c, 'mixed', true), [])
  assert.ok(plan(a, c, 'mixed').length)
})

test('경사는 도보와 자전거 프로필에 별도로 적용하고 자전거길은 모든 구간을 검증한다', async t => {
  const signal = new AbortController().signal
  const messages = [['WayTags'], ['highway=cycleway'], ['highway=path bicycle=designated']]

  const feature = {
    properties: { 'total-time': '1510', 'track-length': '5300', 'filtered ascend': '32', messages, voicehints: [[3, 2, 0, 100]] },
    geometry: { type: 'LineString', coordinates: [[...a.point, 12], [...c.point, 44]] },
  }

  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({ features: [feature] }))
  const options = { hills: true, cycleways: true }
  const [bike] = await activeDirections('bike', a, c, options, signal)

  assert.match(String(request.mock.calls[0]!.arguments[0]), /profile%3Auphillcost=80/)
  assert.match(String(request.mock.calls[0]!.arguments[0]), /profile%3Astick_to_cycleroutes=1/)
  assert.equal(bike?.legs[0]?.climb, 32)
  assert.deepEqual(bike?.legs[0]?.path, [a.point, c.point])
  assert.deepEqual(bike?.legs[0]?.via, ['좌회전 · 100m 이동'])
  messages.push(['highway=primary route_bicycle_rcn=yes'])
  await assert.rejects(activeDirections('bike', a, c, options, signal), /자전거길로만/)
  const [walk] = await activeDirections('foot', a, c, options, signal)

  assert.match(String(request.mock.calls[2]!.arguments[0]), /profile%3Auphillcostvalue=80/)
  assert.doesNotMatch(String(request.mock.calls[2]!.arguments[0]), /stick_to_cycleroutes/)
  assert.equal(walk?.legs[0]?.mode, 'walk')
  messages.pop()
  await assert.rejects(activeDirections('bike', b, c, options, signal), /자전거길로만/)
  messages[0] = ['NodeTags']
  await assert.rejects(activeDirections('bike', a, c, options, signal), /자전거길로만/)
})

function rent(name: string, monthly: number, contracts = 30) {
  return { legal: [name], monthly, contracts, deposit: 1000 }
}

test('도착지 추천은 승차 대기와 도보를 포함한 시간, 환승과 수단을 지킨다', () => {
  const { suggest } = transitPlanner({
    ...sample, stops: [a, { ...b, district: 'b' }, { ...c, district: 'c' }, d],
    districts: {
      b: { name: '나동', borough: '나구', satisfaction: 7, rent: rent('나동', 55), workers: 3000, employers: 30 },
      c: { name: '다동', borough: '다구', satisfaction: 8, rent: rent('다동', 75), workers: 1500, employers: 15 },
    },
  })

  const { stations } = stationIndex(sample)
  const options = { filter: 'all', minutes: 15, order: 'home', direct: true } as const

  assert.deepEqual(suggest(stations, [a], options).map(item => item.place.name), ['나역'])
  assert.deepEqual(suggest(stations, [a], { ...options, minutes: 4 }), [])
  assert.deepEqual(suggest(stations, [a], { ...options, filter: 'bus' }), [])
  const connected = suggest(stations, [a], { ...options, direct: false })

  assert.equal(connected[0]?.place.name, '다역')
  assert.deepEqual(connected[0]?.routes[0]?.legs.map(leg => leg.mode), ['rail', 'walk', 'bus'])
  assert.equal(connected[0]?.longest, connected[0]?.routes[0]?.seconds)
  assert.equal(suggest(stations, [a], { ...options, minutes: 32 })[0]?.place.name, '다역')
  assert.equal(suggest(stations, [a], { ...options, minutes: 32, order: 'work' })[0]?.place.name, '나역')
})

test('모임 후보는 전원이 도달 가능해야 하며 최장 시간과 합계 순위를 따로 비교한다', () => {
  const net: Network = {
    stops: [a, b, c, stop('라', 127.09), stop('마', 127.12)],
    lines: [
      { kind: 'rail', name: '1호선', stops: [0, 2], times: [300] },
      { kind: 'rail', name: '2호선', stops: [1, 2], times: [300] },
      { kind: 'rail', name: '3호선', stops: [0, 3], times: [60] },
      { kind: 'rail', name: '4호선', stops: [1, 3], times: [420] },
      { kind: 'rail', name: '5호선', stops: [1, 4], times: [10] },
    ],
  }

  const { suggest } = transitPlanner(net)
  const { stations } = stationIndex(net)
  const options = { filter: 'rail', minutes: 10, direct: true, order: 'longest' } as const
  const balanced = suggest(stations, [a, b], options)

  assert.deepEqual(balanced.map(item => item.place.name), ['다역', '라역'])
  assert.deepEqual(balanced[0]?.routes.map(route => route?.seconds), [480, 480])
  assert.equal(balanced[1]?.total, 840)
  assert.equal(balanced[1]?.longest, 600)
  assert.equal(suggest(stations, [a, b], { ...options, order: 'total' })[0]?.place.name, '라역')
  assert.deepEqual(suggest(stations, [a, b], { ...options, minutes: 7 }), [])
  assert.deepEqual(suggest(stations, [a, b, c], options), [])
})

test('정한 도착지에 대해서는 출발지별 도착·도보·대중교통·연결 실패를 구분한다', () => {
  const { fixed } = transitPlanner(sample)
  const options = { filter: 'all', minutes: 1, order: 'longest', direct: false } as const

  assert.equal(fixed(a, a, options)?.seconds, 0)
  assert.equal(fixed(d, b, options)?.legs[0]?.mode, 'walk')
  assert.deepEqual(fixed(a, c, options)?.legs.map(leg => leg.mode), ['rail', 'walk', 'bus'])
  assert.equal(fixed(c, a, options), undefined)
  assert.equal(fixed(a, c, { ...options, filter: 'rail' }), undefined)
})

test('도착지는 구 만족도와 월세 중앙값으로 비교하고 같은 동의 가장 빠른 지점만 남긴다', () => {
  const net: Network = {
    stops: [a, { ...b, district: 'b' }, { ...c, district: 'c' }, { ...stop('라', 127.09), district: 'c' }, { ...stop('마', 127.12), district: 'e' }, stop('바', 127.15)],
    lines: [{ kind: 'rail', name: '2호선', stops: [0, 1, 2, 3, 4, 5], times: [60, 60, 60, 60, 60] }],
    districts: {
      b: { name: '나동', borough: '가구', satisfaction: 7, rent: rent('나동', 78), workers: 5000, employers: 50 },
      c: { name: '다동', borough: '가구', satisfaction: 7, rent: rent('다동', 61) },
      e: { name: '마동', borough: '마구', satisfaction: 6, rent: rent('마동', 48) },
    },
  }

  const { suggest } = transitPlanner(net)
  const { stations } = stationIndex(net)
  const options = { filter: 'rail', minutes: 20, order: 'home', direct: true } as const

  assert.deepEqual(suggest(stations, [a], options).map(x => x.place.name), ['다역', '마역', '나역'])
  assert.deepEqual(suggest(stations, [a], { ...options, maxRent: 61 }).map(x => x.place.name), ['다역', '마역'])
  assert.deepEqual(suggest(stations, [a], { ...options, maxRent: 47 }), [])
  assert.deepEqual(suggest(stations, [a], { ...options, order: 'work' }).map(x => x.place.name), ['나역'])
  assert.deepEqual(suggest(stations, [a], { ...options, peak: 'morning' }), [])
})

test('출퇴근 혼잡을 피할 때만 방향별 구간과 버스 승차 지점을 검사하고 우회편을 찾는다', () => {
  const net: Network = {
    stops: [{ ...a, boardings: [10, 100] }, { ...b, boardings: [300, 300] }, { ...c, district: 'c' }],
    lines: [
      { kind: 'rail', name: '1호선', stops: [0, 1, 2], times: [30, 30], occupancy: [[20, 90], [100, 60]] },
      { kind: 'rail', name: '2호선', stops: [0, 2], times: [120], occupancy: [[50, 20]] },
      { kind: 'bus', name: '123', stops: [0, 1, 2], times: [60, 60] },
    ],
    districts: { c: { name: '다동', borough: '다구', satisfaction: 7, workers: 200, employers: 2 } },
    busyStop: [20, 100],
  }

  const { suggest } = transitPlanner(net)
  const { stations } = stationIndex(net)
  const options = { filter: 'rail', minutes: 15, order: 'work', direct: true } as const
  const morning = suggest(stations, [a], { ...options, peak: 'morning' })
  const evening = suggest(stations, [a], { ...options, peak: 'evening' })

  assert.equal(suggest(stations, [a], options)[0]?.longest, 240)
  assert.equal(morning[0]?.longest, 300)
  assert.equal(morning[0]?.routes[0]?.legs[0]?.occupancy, 50)
  assert.equal(evening[0]?.routes[0]?.legs[0]?.occupancy, 90)
  const busNet = { ...net, stops: [net.stops[0]!, net.stops[1]!, { ...net.stops[2]!, code: '01001' }] }
  const buses = transitPlanner(busNet)
  const bus = { ...options, filter: 'bus' } as const

  assert.equal(buses.suggest(stations, [a], { ...bus, peak: 'morning' })[0]?.routes[0]?.legs[0]?.boardings, 10)
  assert.deepEqual(buses.suggest(stations, [a], { ...bus, peak: 'evening' }), [])
})


test('월세 중앙값이 같은 동네는 표본이 많은 곳을 고르고, 동일한 법정동과 표본 부족 지역을 중복 추천하지 않는다', () => {
  const net: Network = {
    stops: [a, { ...b, district: 'b' }, { ...c, district: 'c' }, { ...stop('라', 127.09), district: 'd' }, { ...stop('마', 127.12), district: 'e' }],
    lines: [{ kind: 'rail', name: '2호선', stops: [0, 1, 2, 3, 4], times: [90, 50, 80, 90] }],
    districts: {
      b: { name: '나1동', borough: '가구', satisfaction: 7, rent: rent('나동', 55, 16) },
      c: { name: '다동', borough: '가구', satisfaction: 7, rent: rent('다동', 55, 75) },
      d: { name: '나2동', borough: '가구', satisfaction: 7, rent: rent('나동', 55, 16) },
      e: { name: '마동', borough: '나구', satisfaction: 9 },
    },
  }

  const result = transitPlanner(net).suggest(stationIndex(net).stations, [a], { filter: 'rail', minutes: 20, order: 'home', direct: true })

  assert.deepEqual(result.map(row => row.place.name), ['다역', '나역'])
  assert.equal(networkSchema.safeParse({ ...net, districts: { b: { ...net.districts?.b, rent: rent('나동', 55, 9) } } }).success, false)
})

test('인기 상권은 두 탭에서 점포 수, 주말 결제 건수와 증감률을 비교하며 전원이 도달해야 한다', () => {
  const net: Network = {
    stops: [a, b, { ...c, district: 'c' }, { ...stop('라', 127.09), district: 'd' }, { ...stop('마', 127.12), district: 'e' }],
    lines: [
      { kind: 'rail', name: '1호선', stops: [0, 2, 3, 4], times: [60, 60, 60] },
      { kind: 'rail', name: '2호선', stops: [1, 2, 3, 4], times: [60, 360, 60] },
    ],
    districts: {
      c: { name: '다동', borough: '가구', satisfaction: 8, social: { shops: 25, weekends: 900, previous: 1200 } },
      d: { name: '라동', borough: '나구', satisfaction: 7, social: { shops: 25, weekends: 900, previous: 700 } },
      e: { name: '마동', borough: '나구', satisfaction: 7 },
    },
  }

  const { suggest } = transitPlanner(net)
  const { stations } = stationIndex(net)
  const options = { filter: 'rail', minutes: 11, order: 'popular', direct: true } as const

  assert.deepEqual(suggest(stations, [a], options).map(row => row.place.name), ['라역', '다역'])
  const together = suggest(stations, [a, b], options)

  assert.deepEqual(together.map(row => row.place.name), ['라역', '다역'])
  assert.deepEqual(together[0]?.routes.map(route => route?.seconds), [300, 600])
  assert.deepEqual(suggest(stations, [a, b], { ...options, minutes: 9 }).map(row => row.place.name), ['다역'])
  assert.deepEqual(suggest(stations, [a, b], { ...options, filter: 'bus' }), [])
})

test('직장 후보는 직장인구와 사업체 수의 순위를 합산하고 누락과 0을 구분한다', () => {
  const net: Network = {
    stops: [a, { ...b, district: 'b' }, { ...c, district: 'c' }, { ...stop('라', 127.09), district: 'd' }, { ...stop('마', 127.12), district: 'e' }],
    lines: [{ kind: 'rail', name: '1호선', stops: [0, 1, 2, 3, 4], times: [60, 60, 60, 60] }],
    districts: {
      b: { name: '나동', borough: '가구', satisfaction: 8, workers: 6000, employers: 0 },
      c: { name: '다동', borough: '나구', satisfaction: 7, workers: 5000, employers: 100 },
      d: { name: '라동', borough: '나구', satisfaction: 7, workers: 4000, employers: 50 },
      e: { name: '마동', borough: '나구', satisfaction: 7, workers: 8000 },
    },
  }

  const { stations } = stationIndex(net)
  const options = { filter: 'rail', minutes: 15, order: 'work', direct: true } as const
  const results = () => transitPlanner(networkSchema.parse(net)).suggest(stations, [a], options).map(row => row.place.name)

  assert.deepEqual(results(), ['다역', '나역', '라역'])
  net.districts!.b!.employers = 50
  assert.deepEqual(results(), ['나역', '다역', '라역'])
  net.districts!.b!.employers = -1
  assert.equal(networkSchema.safeParse(net).success, false)
})

test('이동과 애니메이션이 모두 끝나면 공유 타일의 도로명과 지명만 복원한다', () => {
  const view = new View({ center: [0, 0], zoom: 13 })
  const { base, names, disconnect } = directionsBase(view, () => true)
  const road = new Feature({ layer: 'streets', kind: 'primary' })
  const draw = base.getStyleFunction()
  const label = names.getStyleFunction()

  assert.equal(base.getSource(), names.getSource())
  assert.ok(draw && label)
  assert.ok(draw(road, 12))
  assert.equal(label(road, 12), undefined)

  for (const layer of ['place_labels', 'street_labels']) {
    const text = new Feature({ layer, kind: 'primary', name: '세종대로' })

    assert.equal(draw(text, 12), undefined)
    assert.ok(label(text, 12))
  }

  view.beginInteraction()
  assert.equal(names.getVisible(), false)
  assert.equal(base.getVisible(), true)
  view.setHint(ViewHint.ANIMATING, 1)
  view.setHint(ViewHint.INTERACTING, -1)
  assert.equal(names.getVisible(), false)
  view.setHint(ViewHint.ANIMATING, -1)
  assert.equal(names.getVisible(), true)
  disconnect()
  view.beginInteraction()
  assert.equal(names.getVisible(), true)
  view.endInteraction(0)
})

test('산책을 열면 이전 타일도 한 번씩만 읽고 같은 위치의 갱신과 최근 24장만 반영한다', t => {
  const places = walkPlaces()

  function tile(x: number, name: string, z = 14) {
    const item = new VectorTile([z, x, 0], TileState.IDLE, '', new GeoJSON(), () => {})
    const point = new Point([126.98, 37.55]).transform('EPSG:4326', 'EPSG:3857')

    item.setFeatures([new Feature({ layer: 'pois', name, amenity: 'library', geometry: point })])

    return item
  }

  const first = tile(0, '처음')
  const read = t.mock.method(first, 'getFeatures')

  assert.equal(places.remember(tile(1, '낮은 배율', 13)), false)
  assert.equal(places.remember(first), true)
  assert.equal(read.mock.callCount(), 0)
  assert.deepEqual(places.read().map(p => p.name), ['처음'])
  places.read()
  assert.equal(read.mock.callCount(), 1)
  places.remember(tile(0, '변경'))
  assert.deepEqual(places.read().map(p => p.name), ['변경'])

  for (let x = 1; x <= 24; x++) places.remember(tile(x, '도서관 ' + x))
  assert.deepEqual(places.read().map(p => p.name), Array.from({ length: 24 }, (_, i) => '도서관 ' + (i + 1)))
})

test('지도 휠은 입력 단위를 구분하고 트랙패드의 작은 움직임과 연속 스크롤을 보존한다', () => {
  const wheel = (deltaY: number, deltaMode = 0, ctrlKey = false) => wheelSteps({ deltaY, deltaMode, ctrlKey })

  assert.equal(wheel(-100), 1)
  assert.equal(wheel(3, 1), -1)
  assert.equal(wheel(-1, 2), 1)
  assert.equal(wheel(-1), .01)
  assert.equal(wheel(60, 0, true), -1)
  assert.equal(wheel(800), -2)
  assert.equal(wheel(0), 0)
})

test('지도 도구와 지도에 쓰는 전동차, 버스, 장소 그림이 서로 다르고 노선색을 유지한다', () => {
  const train = badge('rail', '#10a643')

  assert.match(decodeURIComponent(train), /#10a643/)
  assert.notEqual(train, badge('bus', '#10a643'))
  assert.notEqual(train, badge('pin', '#10a643'))
  assert.notEqual(badge('cafe', '#000'), badge('food', '#000'))
})

test('확대 입력을 한 프레임 흐름으로 누적하고 반대 방향과 중단, 한계, 포인터 중심을 유지한다', () => {
  const view = new View({ center: [0, 0], zoom: 13, minZoom: 5, maxZoom: 19 })
  let next: FrameRequestCallback | undefined
  let now = performance.now()
  let motion = true

  const { zoom, stop } = mapZoom(view, () => motion, {
    requestAnimationFrame(callback) {
      assert.equal(next, undefined)
      next = callback

      return 1
    },
    cancelAnimationFrame() { next = undefined },
  })

  function tick() {
    const callback = next

    assert.ok(callback)
    next = undefined
    now += 16
    callback(now)

    return view.getZoom()!
  }

  function settle(expected: number) {
    for (let count = 0; next && count < 40; count++) tick()
    assert.equal(next, undefined)
    assert.equal(view.getInteracting(), false)
    assert.ok(Math.abs(view.getZoom()! - expected) < 1e-8)
  }

  const anchor = [100, 200]
  const pixel = () => (anchor[0]! - view.getCenter()![0]!) / view.getResolution()!
  const before = pixel()

  zoom(1, anchor)
  const first = tick()

  assert.ok(first > 13 && first < 13.3)
  zoom(1, anchor)
  assert.ok(tick() > first)
  settle(15)
  assert.ok(Math.abs(pixel() - before) < 1e-8)

  zoom(-1)
  const partial = tick()

  assert.ok(partial > 14 && partial < 15)
  zoom(1)
  assert.ok(tick() > partial)
  settle(partial + 1)
  zoom(-1)
  tick()
  stop()
  assert.equal(next, undefined)
  assert.equal(view.getInteracting(), false)
  zoom(-20)
  settle(5)
  zoom(20)
  settle(19)
  motion = false
  zoom(-1)
  assert.ok(Math.abs(view.getZoom()! - 18) < 1e-8)
  assert.equal(next, undefined)
})

const corner: Coordinates = [127.006, 37.556]
const block: Coordinates[] = [a.point, [127.006, 37.55], corner, [127, 37.556], a.point]

const walkTags = [
  ['WayTags', 'Distance'],
  ['highway=footway surface=asphalt', '600'],
  ['highway=pedestrian', '900'],
  ['highway=residential surface=asphalt', '900'],
]

const walkTrack = { path: block, seconds: 1800, distance: 2400, climb: 9, messages: walkTags, via: [] }

test('지역 비교는 구별 만족도와 동별 지표를 구분하고 상한 이하와 자료 누락을 따로 처리한다', () => {
  const rent = { monthly: 64, deposit: 3000, contracts: 30, legal: ['가동'] }
  const first = { name: '가동', borough: '가구', satisfaction: 5, employers: 400, rent, social: { shops: 40, weekends: 100, previous: 50 } }

  const areas = {
    a: first,
    b: { ...first, name: '나동', employers: 20, rent: { ...rent, monthly: 88 }, social: { shops: 20, weekends: 50, previous: 80 } },
    c: { name: '다동', borough: '나구', satisfaction: 7, employers: 18 },
    d: { name: '라동', borough: '다구', satisfaction: 8, employers: 19 },
  }

  assert.equal(areaScale(areas, 'satisfaction').cutoff, 7)
  assert.equal(areaScale(areas, 'rent').cutoff, 76)
  const limit = areaScale(areas, 'rent', 64)

  assert.equal(limit.read('a').band, 'lower')
  assert.equal(limit.read('b').band, 'upper')
  assert.equal(limit.read('d').band, 'unknown')
  assert.equal(limit.read('d').level, -1)
  assert.equal(limit.read('a').difference, '동일')
  assert.equal(limit.read('b').difference, '+24만 원')
  assert.equal(limit.read('b').level, 5)
  assert.equal(limit.read('a').rank, 1)
  assert.equal(areaScale(areas, 'satisfaction').count, 3)
  assert.equal(areaScale(areas, 'satisfaction').read('b').rank, 3)
  assert.equal(areaScale(areas, 'shops').read('b').label, '적음')
  assert.equal(areaScale(areas, 'popularity').read('a').label, '높음')
  assert.equal(areaScale(areas, 'employers').read('c').label, '적음')
})

test('지역 비교는 같은 수치에 같은 색과 순위를 주고 월세는 상한에서 멀수록 진해진다', () => {
  const rows = [50, 80, 95, 100, 101, 120, 150, 150].map(monthly => ({
    name: '동', borough: '구', satisfaction: 7, rent: { monthly, deposit: 1000, contracts: 10, legal: ['동'] },
  }))

  const scale = areaScale(Object.fromEntries(rows.entries()), 'rent', 100)
  const values = rows.map((_, i) => scale.read(String(i)))

  assert.deepEqual(values.map(e => e.level), [0, 1, 2, 2, 3, 4, 5, 5])
  assert.deepEqual(values.map(e => e.rank), [1, 2, 3, 4, 5, 6, 7, 7])
})

test('노면은 반환점 전후의 기록을 순서대로 연결하고 고도 누락은 평지로 표시하지 않는다', () => {
  const path = [a.point, corner, a.point]
  const messages = [['Longitude', 'Latitude', 'WayTags'], ['127006000', '37556000', 'highway=footway surface=asphalt'], ['127000000', '37550000', 'surface=gravel']]
  const leg = walkCandidate(a, { turn: { name: '쉼터', point: corner } }, { ...walkTrack, path, messages })!.journey.legs[0]!

  assert.deepEqual(courseSurfaces(leg), ['paved', 'gravel'])
  assert.deepEqual(routePaint(leg, 'grade'), ['unknown', 'unknown'])
  assert.deepEqual(routePaint(leg, 'surface', () => 'unknown'), ['paved', 'gravel'])
  assert.deepEqual(['paving_stones', 'concrete', 'ground', 'fine_gravel', ''].map(surface), ['blocks', 'paved', 'unpaved', 'gravel', 'unknown'])
  assert.deepEqual([...conditionDistances(leg, courseSurfaces(leg), 'out').keys()], ['paved'])
  assert.deepEqual([...conditionDistances(leg, courseSurfaces(leg), 'back').keys()], ['gravel'])
  assert.ok(conditionDistances(leg, courseSurfaces(leg), 'all').get('gravel')! > 500)
  const samples = terrainSamples([[0, 0], [120, 0]], 1)

  assert.deepEqual(grades(samples, [0, 3, 4, 3, 0], 1), ['steepUp', 'up', 'down', 'steepDown'])
  assert.deepEqual(grades([[0, 0], [50, 0], [100, 0], [150, 0], [200, 0]], [10, 13, 13, 10, undefined], 1), ['up', 'flat', 'down', 'unknown'])
  assert.equal(heightAt(new Uint8ClampedArray([128, 27, 128, 255]), 0, 0), 27.5)
  assert.equal(heightAt(new Uint8ClampedArray(4), 0, 0), undefined)
})

test('고도 없는 좌표가 섞인 도보 경로를 읽고 잘못된 경위도는 거부한다', async t => {
  const coords = [[...a.point, 12], corner, [...c.point, null]]

  t.mock.method(globalThis, 'fetch', async () => Response.json({ features: [{
    geometry: { type: 'LineString', coordinates: coords },
    properties: { messages: walkTags, 'total-time': '1800', 'track-length': '2400', 'filtered ascend': '9' },
  }] }))
  const options = { hills: false, cycleways: false }
  const signal = new AbortController().signal
  const [walk] = await activeDirections('foot', a, c, options, signal)

  assert.deepEqual(walk?.legs[0]?.path, [a.point, corner, c.point])
  coords[1] = [127, 100]
  await assert.rejects(activeDirections('foot', a, c, options, signal), /거리와 고도/)
})

test('보행로는 구간의 거리로 계산하며 노면 미상과 차도는 포장 보행로로 추정하지 않는다', () => {
  assert.deepEqual(walkSurfaces(walkTags, 2400), { foot: 63, paved: 25, unknown: 38, stairs: 0 })
  assert.equal(walkSurfaces([['WayTags'], ['highway=footway']], 900), undefined)
  assert.equal(walkSurfaces(walkTags, 3500), undefined)
  assert.equal(walkSurfaces([['Distance', 'WayTags'], ['50', 'highway=steps foot=designated']], 50)?.stairs, 50)
})

test('시간을 지정한 코스는 닫힌 도보 순환 경로이며 반환점 지정 시 실제 통과한 왕복도 허용한다', () => {
  const target = { minutes: 30 }
  const course = walkCandidate(a, target, walkTrack)

  assert.ok(course?.loop)
  const leg = course.journey.legs[0]!

  assert.equal(leg.mode, 'walk')
  assert.equal(leg.turnIndex, 2)
  assert.deepEqual(course.turnaround, { name: '반환점', point: corner })
  assert.deepEqual(leg.from, leg.to)
  assert.deepEqual(leg.path[0], leg.path.at(-1))
  assert.equal(walkCandidate(a, target, { ...walkTrack, path: block.slice(0, -1) }), undefined)
  assert.equal(walkCandidate(b, target, walkTrack), undefined)
  assert.equal(walkCandidate(a, { turn: c }, walkTrack), undefined)
  assert.equal(walkCandidate(a, target, { ...walkTrack, messages: [['WayTags'], ['foot=no']] }), undefined)
  const back = { ...walkTrack, path: [a.point, corner, a.point] }

  assert.equal(walkCandidate(a, target, back), undefined)
  const via = { turn: { name: '공원', point: corner } }
  const round = walkCandidate(a, via, back)

  assert.ok(round && !round.loop)
  assert.equal(rankWalks([round, course], via, 'default')[0], course)
  assert.deepEqual(rankWalks([{ ...course, seconds: 2500 }], target, 'default'), [])
})

test('목표 시간이 같을 때 포장 보행로와 조깅 선호가 각기 다른 코스를 우선한다', () => {
  const target = { minutes: 30 }
  const flat = walkCandidate(a, target, walkTrack)!
  const steep = { ...flat, climb: 80, surface: { foot: 90, paved: 90, unknown: 0, stairs: 115 } }

  assert.equal(rankWalks([flat, steep], target, 'paved')[0], steep)
  assert.equal(rankWalks([steep, flat], target, 'jog')[0], flat)
})

test('진입로만 되짚는 순환 구간은 대안으로 남기고 왕복과 짧은 유턴은 제외한다', () => {
  const target = { minutes: 30 }
  const entry: Coordinates = [127.014, 37.55]
  const path: Coordinates[] = [a.point, entry, [127.018, 37.55], [127.018, 37.554], [127.014, 37.554], entry, a.point]
  const part = walkCandidate(a, target, { ...walkTrack, path })
  const loop = walkCandidate(a, target, { ...walkTrack, seconds: 2100 })!

  assert.ok(part && !part.loop && part.overlap > .5)
  assert.deepEqual(rankWalks([part, loop], target, 'default'), [loop, part])
  assert.equal(walkCandidate(a, target, { ...walkTrack, path: [a.point, entry, [127.0141, 37.55], [127.014, 37.5501], entry, a.point] }), undefined)
  assert.equal(walkCandidate(a, target, { ...walkTrack, path: [a.point, entry, [127.02, 37.55], a.point] }), undefined)
})

test('역방향과 중간점만 다른 길은 한 번만 표시하고 다른 코스는 세 개까지 비교한다', () => {
  const target = { minutes: 30 }
  const course = (path: Coordinates[]) => walkCandidate(a, target, { ...walkTrack, path })!
  const first = course(block)
  const reverse = course(block.toReversed())
  const same = course([a.point, [127.003, 37.55001], ...block.slice(1)])
  const second = course([a.point, [127, 37.544], [127.006, 37.544], block[1]!, a.point])
  const third = course([a.point, [126.994, 37.55], [126.994, 37.556], block[3]!, a.point])
  const fourth = course([a.point, [126.994, 37.55], [126.994, 37.544], [127, 37.544], a.point])

  assert.deepEqual(rankWalks([first, reverse, same, second, third, fourth], target, 'default'), [first, second, third])
  const turn = { name: '쉼터', point: block[1]! }

  for (const result of [walkCandidate(a, { turn }, walkTrack), walkCandidate(a, target, walkTrack, turn)]) {
    assert.equal(result?.journey.legs[0]?.turnIndex, 1)
    assert.equal(result?.turnaround, turn)
  }
})

test('왕복 구간은 확대해도 일정 간격으로 나누고 화살표와 방향 필터는 실제 진행 순서를 따른다', () => {
  const path = new LineString([[0, 0], [200, 0], [0, 0]])
  const feature = new Feature(path)
  let section: WalkSection = 'all'
  const style = walkStyle(path, 1, () => section)

  for (const resolution of [1, 2]) {
    const styles = style(feature, resolution)

    assert.ok(Array.isArray(styles))
    assert.equal(styles.filter(item => item.getZIndex() === -1).length, 1)
    assert.ok(styles.every(item => !item.getStroke()?.getLineDash()?.length))

    for (const [index, direction] of [[0, 1], [4, -1]] as const) {
      const line = styles[index + 1]!.getGeometry()
      const heads = styles[index + 2]!.getGeometry()

      assert.ok(line instanceof LineString && heads instanceof MultiLineString)
      assert.equal(line.getFirstCoordinate()[1]! / resolution, -4.5 * direction)
      const [wing, tip] = heads.getCoordinates()[0]!

      assert.equal(Math.sign(tip![0]! - wing![0]!), direction)
    }
  }

  for (const key of ['out', 'back'] as const) {
    section = key
    const styles = style(feature, 2)

    assert.ok(Array.isArray(styles))
    assert.equal(styles.length, 4)
    const line = styles[1]!.getGeometry()

    assert.ok(line instanceof LineString)
    assert.deepEqual(line.getCoordinates(), key === 'out' ? [[0, 0], [200, 0]] : [[200, 0], [0, 0]])
  }
})

test('기본 탐색이 전부 같은 길 왕복일 때 새 방향을 시도하고 코스를 찾으면 멈춘다', async t => {
  const queries = new Set<string>()

  t.mock.method(globalThis, 'fetch', async url => {
    if (new URL(String(url)).hostname === 'routing.openstreetmap.de') return new Response('', { status: 503 })
    const points = new URL(String(url)).searchParams.get('lonlats')!

    assert.ok(!queries.has(points))
    queries.add(points)
    const path = points.split('|').length === 4 ? block : [a.point, corner, a.point]

    return Response.json({ features: [{
      geometry: { type: 'LineString', coordinates: path },
      properties: { messages: walkTags, 'total-time': '1560', 'track-length': '2140', 'filtered ascend': '9' },
    }] })
  })
  const list = await walkCourses(a, { minutes: 30 }, 'default', new AbortController().signal)

  assert.equal(queries.size, 4)
  assert.equal(list.length, 1)
  assert.deepEqual(list[0]?.journey.legs[0]?.path, block)
})

test('산책 코스는 출발점을 끝에 다시 넣고 보행 프로필만 쓰며 중복 경로를 제거한다', async t => {
  const request = t.mock.method(globalThis, 'fetch', async (url: URL) => url.hostname === 'routing.openstreetmap.de'
    ? new Response('', { status: 503 }) : Response.json({ features: [{
      geometry: { type: 'LineString', coordinates: block.map(point => [...point, 0]) },
      properties: { messages: walkTags, 'total-time': '1800', 'track-length': '2400', 'filtered ascend': '9' },
    }] }))

  const signal = new AbortController().signal

  await assert.rejects(walkCourses(a, { minutes: 0 }, 'default', signal), /산책 시간/)
  await assert.rejects(walkCourses(a, { turn: a }, 'default', signal), /반환점/)
  assert.equal(request.mock.callCount(), 0)
  const list = await walkCourses(a, { minutes: 30 }, 'jog', signal)

  assert.equal(list.length, 1)
  const detailed = request.mock.calls.filter(call => call.arguments[0].hostname === 'brouter.de')

  assert.equal(detailed.length, 3)
  assert.equal(request.mock.callCount(), 4)

  for (const call of detailed) {
    const params = new URL(String(call.arguments[0])).searchParams
    const points = params.get('lonlats')!.split('|')

    assert.equal(params.get('profile'), 'hiking-beta')
    assert.equal(params.get('profile:consider_elevation'), '1')
    assert.equal(points.length, 5)
    assert.equal(points[0], points.at(-1))
  }
})

test('흥미로운 반환점은 주변의 서로 다른 장소를 고르고 실제 방문과 시간, 순환 여부를 모두 확인한다', () => {
  const library = { name: '도서관', point: corner, detail: '도서관' }
  const park = { name: '공원', point: block[1]!, detail: '공원' }
  const far = { name: '다른 공원', point: c.point, detail: '공원' }
  const target = { minutes: 30 }
  const course = walkCandidate(a, target, walkTrack, library)!

  assert.deepEqual(nearbyLandmarks(a, 30, [far, a, park, park, library]), [library, park])
  assert.equal(course.landmark, library)
  assert.equal(walkCandidate(a, target, walkTrack, far), undefined)
  assert.equal(walkCandidate(a, target, { ...walkTrack, path: [a.point, corner, a.point] }, library), undefined)
  assert.deepEqual(rankWalks([course, { ...course, seconds: 1650 }], target, 'interest'), [course])
  assert.deepEqual(rankWalks([{ ...course, seconds: 2500 }], target, 'interest'), [])
})

function footResponse(mode: string) {
  const steps = [{ mode, distance: 120, maneuver: { type: 'depart' } }]

  return Response.json({
    code: 'Ok',
    routes: [{
      distance: 2130, duration: 1729.8, geometry: { type: 'LineString', coordinates: block },
      legs: [{ steps }, { steps }, { steps }],
    }],
  })
}

test('보조 도보 서비스의 비보행 구간과 누락된 경유 구간을 거절한다', async t => {
  const signal = new AbortController().signal
  const request = t.mock.method(globalThis, 'fetch', async () => footResponse('driving'))

  await assert.rejects(footTrack(block, signal), /경로 정보/)
  request.mock.mockImplementation(async () => footResponse('walking'))
  await assert.rejects(footTrack(block, signal), /경유지/)
})

test('다른 서비스가 실패해도 검증된 반환점 코스를 최종 결과로 한 번만 제공한다', async t => {
  const started = Promise.withResolvers<void>()
  const routed = Promise.withResolvers<void>()
  const signal = new AbortController().signal
  const library = { name: '도서관', point: corner, detail: '도서관' }

  const request = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.hostname === 'brouter.de') {
      started.resolve()
      await routed.promise
      throw new DOMException('timeout', 'TimeoutError')
    }

    await started.promise
    assert.equal(url.hostname, 'routing.openstreetmap.de')
    assert.match(url.pathname, /routed-foot\/route\/v1\/foot\/127\.000000,37\.550000;127\.006000,37\.556000;.*;127\.000000,37\.550000$/)

    routed.resolve()

    return footResponse('walking')
  })

  await assert.rejects(walkCourses(a, { minutes: 30 }, 'interest', signal), /주변 지도/)
  assert.equal(request.mock.callCount(), 0)

  const courses = await walkCourses(a, { minutes: 30 }, 'interest', signal, {
    places: [library],
  })

  assert.equal(courses[0]?.seconds, 1730)
  assert.equal(courses.length, 1)
  assert.equal(courses[0]?.landmark, library)
  assert.equal(courses[0]?.surface, undefined)
  assert.equal(courses[0]?.climb, undefined)
})

test('검색 취소와 도보 서비스 연결 실패를 구분한다', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('offline') })

  await assert.rejects(walkCourses(a, { minutes: 30 }, 'default', AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(request.mock.callCount(), 0)
  await assert.rejects(walkCourses(a, { minutes: 30 }, 'default', new AbortController().signal), /도보 경로 서비스에 연결/)
  assert.equal(request.mock.callCount(), 2)
})

test('전국 비교는 해당 시점의 경계에만 연결하고 섬과 시군구별 고유 이름을 보존한다', async () => {
  for (const [dataset, count] of [['housing', 17], ['business', 229], ['visits', 230]] as const) {
    const { topology, values } = await nationalData(dataset)
    const features = new TopoJSON().readFeatures(topology)
    const ids = features.map(feature => feature.getId())

    assert.equal(features.length, count)
    assert.equal(new Set(ids).size, count)
    assert.deepEqual(ids.sort(), Object.keys(values).sort())
    assert.ok(features.every(f => f.getGeometry()!.getExtent().every(Number.isFinite)))
    assert.ok(Math.max(...features.map(f => f.getGeometry()!.getExtent()[2]!)) > 131.86)
    assert.ok(Math.min(...features.map(f => f.getGeometry()!.getExtent()[1]!)) < 33.2)
  }
})

test('전국 주거 지표는 시도별 응답률과 보증부 월세 누적 비율로 비교한다', async () => {
  const { values } = await nationalData('housing')
  const housing = nationalScale(values, 'satisfaction', 50)

  assert.equal(housing.count, 17)
  assert.equal(housing.read('서울특별시').value, '90.2%')
  assert.equal(housing.read('서울특별시 강남구').band, 'unknown')
  assert.match(housing.read('전북특별자치도').difference!, /%p$/)
  assert.equal(nationalScale(values, 'rent', 50).read('서울특별시').value, '64.9%')
  assert.equal(nationalScale(values, 'rent', 30).read('서울특별시').value, '27.2%')

  for (const row of Object.values(values)) {
    const shares = rentLimits.map(limit => row.rentShares![limit]!)

    assert.ok(shares.every((value, i) => value >= (shares[i - 1] ?? 0) && value <= 100))
  }
})

test('전국 사업체와 방문 연인원은 각 조사 시점의 시군구로 순위를 정한다', async () => {
  const business = (await nationalData('business')).values
  const visits = (await nationalData('visits')).values
  const jobs = nationalScale(business, 'employers', 50)
  const places = nationalScale(business, 'shops', 50)
  const visitors = nationalScale(visits, 'popularity', 50)

  assert.equal(jobs.count, 229)
  assert.equal(jobs.read('서울특별시 강남구').value, '11,076곳')
  assert.equal(places.read('서울특별시 강남구').value, '7,271곳')
  assert.equal(jobs.read('인천광역시 제물포구').band, 'unknown')
  assert.equal(visitors.count, 230)
  assert.equal(visitors.read('인천광역시 제물포구').value, '2,284,583명')
  assert.equal(visitors.read('서울특별시 강남구').rank, 1)
  assert.equal(visitors.read('인천광역시 중구').band, 'unknown')
})

test('서울 자치구 집계는 동 개수에 따라 중복 가중하지 않는다', () => {
  const areas = {
    a: { name: '가동', borough: '한구', satisfaction: 6.1 },
    b: { name: '나동', borough: '한구', satisfaction: 6.1 },
    c: { name: '다동', borough: '두구', satisfaction: 7.1 },
  }

  const boroughs = { 한구: { shops: 44, visitors: 91 }, 두구: { shops: 20, visitors: 170 } }
  const home = boroughScale(areas, boroughs, 'satisfaction')

  assert.equal(home.count, 2)
  assert.equal(home.cutoff, 6.6)
  assert.equal(home.read('두구').rank, 1)
  assert.equal(boroughScale(areas, boroughs, 'shops').read('한구').value, '44곳')
  assert.equal(boroughScale(areas, boroughs, 'popularity').read('두구').value, '170명')
  assert.throws(() => boroughScale(areas, {}, 'satisfaction'), /누락/)
})

test('경유 노선은 유지하고 서울 외부 정류장은 검색과 모임 후보에서 제외한다', () => {
  const net: Network = {
    ...sample,
    stops: [{ ...a, district: 'in' }, b, { ...c, district: 'in' }, d],
    districts: { in: { name: '서울동', borough: '가구', satisfaction: 7 } },
  }

  const lookup = stationIndex(net)
  const plan = transitPlanner(net)

  assert.equal(lookup.stations.length, 4)
  assert.deepEqual(lookup.visible.map(p => p.name), ['가역', '다역'])
  assert.deepEqual(lookup('나역'), [])
  assert.ok(plan(a, c, 'all').length)
  const choices = plan.suggest(lookup.stations, [a, c], { order: 'total', filter: 'all', direct: false, minutes: 45 })

  assert.ok(choices.length)
  assert.ok(choices.every(choice => lookup.visible.includes(choice.place)))
})
