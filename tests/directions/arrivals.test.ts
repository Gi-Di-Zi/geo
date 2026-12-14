import assert from 'node:assert/strict'
import test from 'node:test'
import { arrivals, approach, liveData } from '../../shared/directions/arrivals.ts'
import { localName, searchPlaces, stationIndex } from '../../shared/directions/search.ts'
import { busArrivals, busResponse, loadBoard, railPositions, requestSchema } from '../../server/services/arrivals.ts'
import type { Line, Stop } from '../../shared/directions/network.ts'

const stops: Stop[] = ['서울역', '강남', '사당'].map((name, i) => ({ name, code: '', point: [127, 37 + i / 10] }))
const line: Line = { name: '4호선', kind: 'rail', stops: [0, 1, 2], times: [100, 100], track: 2 }

test('로마자와 한글 병기를 한글로 정리하고 고유 상호와 노선은 보존한다', () => {
  const lookup = stationIndex({ stops, lines: [line] })

  assert.equal(lookup('Seoul Station')[0]?.name, '서울역')
  assert.equal(lookup('Gangnam')[0]?.name, '강남역')
  assert.equal(lookup('강남')[0]?.board?.kind, 'rail')
  assert.equal(localName('강남역 (Gangnam Station)'), '강남역')
  assert.equal(localName('Gwanghwamun (광화문)'), '광화문')
  assert.equal(localName('현대APT.KTX'), '현대아파트.KTX')
  assert.equal(localName('서울역 Seoul Station'), '서울역')
  assert.equal(localName('Captain'), 'Captain')
})

test('한글 검색에는 국내 현지어 장소를 중복 없이 보여준다', async t => {
  const geometry = { type: 'Point', coordinates: [127, 37] }
  const properties = { name: '서울역 (Seoul Station)', city: '서울특별시', district: 'Jung-gu', street: '한강대로', countrycode: 'KR' }
  const features = [properties, properties, { name: 'Seoul' }, { name: '서울역', countrycode: 'JP' }].map(p => ({ geometry, properties: p }))

  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ features }))
  const places = await searchPlaces('서울', new AbortController().signal)

  assert.match(String(mock.mock.calls[0]!.arguments[0]), /lang=default/)
  assert.equal(places.length, 1)
  assert.equal(places[0]!.name, '서울역')
  assert.equal(places[0]!.detail, '서울특별시 한강대로')
})

test('버스 도착 안내는 승차 정류소와 노선, 순번이 일치하고 최신일 때만 노출한다', () => {
  const now = Date.now()
  const row = { stnid: 101000005, rtnm: '402', ord: 59, avgs1: '곧 도착', avgs2: '7분[2번째 전]', mktm: now }
  const resultList = [row, { ...row, ord: 36 }, { ...row, rtnm: '405' }, { ...row, stnid: 101000004 }, { ...row, mktm: now - 121000 }]
  const data = busArrivals({ ResponseVO: { code: 0, data: { resultList } } }, '101000005', now)

  assert.equal(arrivals({ kind: 'bus', stopId: '101000005' }, data).length, 3)
  assert.deepEqual(arrivals({ kind: 'bus', stopId: '101000005', line: '402', order: 59 }, data),
    [{ title: '402번', text: '곧 도착 / 7분 · 2정류장 전' }])
  assert.throws(() => busResponse.parse({}))
})

test('열차 방면과 승차역 이전 위치를 확인하고 이미 떠난 열차와 회차 열차를 제외한다', () => {
  const paths = approach(line, stops, 1)!
  const train = (track: number, title: string) => '<div class="T0426_Y_' + track + '_v2 tip" title="1234열차  ' + title + '"></div>'

  const html = '<div class="4line">' + train(1, '서울 도착 진접행') + train(2, '서울 출발 사당행') +
    train(2, '강남 출발 사당행') + train(2, '서울 접근 강남행') + '</div>'

  const data = liveData.parse(railPositions(html, '4', Date.now()))

  assert.deepEqual(arrivals({ kind: 'rail', line: '4호선', approaches: [paths] }, data),
    [{ title: '사당 방면 · 사당행', text: '서울 출발' }])
  assert.throws(() => railPositions(html, '2', Date.now()))
  assert.throws(() => railPositions('오류', '4', Date.now()))
})

test('조회 대상은 1~8호선 또는 정류소 ID로 한정하며 동시 요청을 병합한다', async t => {
  for (const query of [{ line: '9' }, { line: '2', stop: '101000005' }, { stop: '02005' }, { stop: '101000005&x=1' }]) {
    assert.equal(requestSchema.safeParse(query).success, false)
  }

  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('<div class="2line"></div>'))
  const [a, b] = await Promise.all([loadBoard({ line: '2' }), loadBoard({ line: '2' })])

  assert.equal(a, b)
  assert.equal(mock.mock.callCount(), 1)
})
