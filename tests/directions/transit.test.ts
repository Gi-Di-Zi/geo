import assert from 'node:assert/strict'
import test from 'node:test'
import { networkSchema } from '../../shared/directions/network.ts'
import type { Network, Stop } from '../../shared/directions/network.ts'
import { stationIndex } from '../../shared/directions/search.ts'
import { transitPlanner } from '../../shared/directions/transit.ts'
import { roadDirections } from '../../shared/directions/road.ts'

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

  assert.equal(choices.length, 2)
  const [fast, direct] = choices

  assert.deepEqual(fast!.legs.map(l => l.mode), ['rail', 'walk', 'bus'])
  assert.equal(fast!.legs[2]!.wait, 420)
  assert.equal(fast!.seconds, fast!.legs.reduce((sum, l) => sum + l.seconds, 0))
  assert.ok(fast!.seconds < direct!.seconds)
  assert.equal(direct!.seconds, 1900)
  assert.deepEqual(direct!.legs[0]!.via, ['나'])
  assert.deepEqual(direct!.legs[0]!.path, [a.point, b.point, c.point])
  assert.deepEqual(plan(c, a, 'all'), [])
  assert.deepEqual(plan(a, c, 'rail'), [])
  assert.deepEqual(plan(a, stop('외부', 128), 'all'), [])
  assert.equal(plan(a, c, 'bus')[0]?.legs[0]?.mode, 'bus')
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

  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(response))
  const signal = new AbortController().signal
  const [route] = await roadDirections('bike', a, c, signal)

  assert.match(String(request.mock.calls[0]!.arguments[0]), /routed-bike/)
  assert.deepEqual(route!.legs[0]!.path, [a.point, b.point, c.point])
  assert.deepEqual(route!.legs[0]!.via, ['우회전 · 도로 · 200m'])
  await assert.rejects(roadDirections('car', a, c, signal), /잠시 뒤/)
  assert.equal(request.mock.callCount(), 1)
})
