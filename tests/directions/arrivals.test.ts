import assert from 'node:assert/strict'
import test from 'node:test'
import { arrivals, approach } from '../../shared/directions/arrivals.ts'
import { localName, searchPlaces, stationIndex } from '../../shared/directions/search.ts'
import { boardKey, boardResponse, busArrivals, loadBoard, railPositions } from '../../shared/directions/boards.ts'
import type { Line, Stop } from '../../shared/directions/network.ts'

const stops: Stop[] = ['서울역', '강남', '사당'].map((name, i) => ({ name, code: '', point: [127, 37 + i / 10] }))
const line: Line = { name: '4호선', kind: 'rail', stops: [0, 1, 2], times: [100, 100], track: 1 }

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

test('주소와 이름이 같거나 설명이 없는 장소는 좌표를 설명으로 표시하지 않는다', async t => {
  const geometry = { type: 'Point', coordinates: [127, 37] }
  const features = [{ street: '중앙로', housenumber: '12' }, { name: '중앙공원' }].map(properties => ({ properties, geometry }))

  t.mock.method(globalThis, 'fetch', async () => Response.json({ features }))
  const places = await searchPlaces('중앙', new AbortController().signal)

  assert.deepEqual(places, [{ name: '중앙로 12', point: [127, 37] }, { name: '중앙공원', point: [127, 37] }])
})

test('버스 도착 안내는 승차 정류소와 노선, 순번이 일치하고 최신일 때만 노출한다', () => {
  const now = Date.now()
  const row = { stnid: 101000005, rtnm: '402', ord: 59, avgs1: '곧 도착', avgs2: '7분[2번째 전]', mktm: now }
  const resultList = [row, { ...row, ord: 36 }, { ...row, rtnm: '405' }, { ...row, stnid: 101000004 }, { ...row, mktm: now - 121000 }]
  const data = busArrivals({ ResponseVO: { code: 0, data: { resultList } } }, '101000005', now)

  assert.equal(arrivals({ kind: 'bus', stopId: '101000005' }, data).length, 3)
  assert.deepEqual(arrivals({ kind: 'bus', stopId: '101000005', line: '402', order: 59 }, data),
    [{ title: '402번', text: '곧 도착' }])
  assert.throws(() => boardResponse.parse({}))
})

test('버스 도착은 첫 차의 남은 분만 표시하고 초 단위는 곧 도착으로 줄인다', () => {
  const now = Date.now()
  const row = { stnid: 101000005, rtnm: '402', ord: 59, mktm: now }
  const resultList = ['3분[2번째 전]', '48초[0번째 전]', '0분', null].map(avgs1 => ({ ...row, avgs1, avgs2: '11분' }))
  const data = busArrivals({ ResponseVO: { code: 0, data: { resultList } } }, '101000005', now)

  assert.deepEqual(arrivals({ kind: 'bus', stopId: '101000005' }, data).map(r => r.text),
    ['3분 후', '곧 도착', '곧 도착', '11분 후'])
})

test('열차 방면과 승차역 이전 위치를 확인하고 이미 떠난 열차와 회차 열차를 제외한다', () => {
  const paths = approach(line, stops, 1)!
  const now = Date.now()
  const row = { subwayId: 1004, updnLineSe: 1, statnNm: '서울', trainSttus: '출발', trainLineNm: '사당', arvlDt: now, directAt: 0 }

  const resultList = [
    row, { ...row, updnLineSe: 0 }, { ...row, statnNm: '강남' }, { ...row, trainLineNm: '강남' },
    { ...row, arvlDt: now - 181000 }, { ...row, directAt: 1 }, { ...row, subwayId: 1002 },
  ]

  const input = { ResponseVO: { code: 0 as const, data: { resultList } } }
  const data = railPositions(input, 1004, now)

  assert.deepEqual(arrivals({ kind: 'rail', line: '4호선', approaches: [paths] }, data),
    [{ title: '사당 방면 · 사당행', text: '약 2분 후' }])
})

test('지하철은 역간 시간과 관측 시각으로 방면별 다음 열차 한 대의 도착을 추정한다', () => {
  const path = approach(line, stops, 1)!
  const checked = Date.now()
  const train = { station: '서울', track: 1, status: '출발', destination: '사당행', observed: checked }
  const board = { kind: 'rail' as const, line: line.name, approaches: [path] }
  const next = (observed: number) => arrivals(board, { kind: 'rail', checked, trains: [{ ...train, observed }, train] }, true)

  assert.deepEqual(next(checked - 45000), [{ title: '사당행', text: '곧 도착' }])
  assert.deepEqual(next(checked - 95000), [{ title: '사당행', text: '곧 도착' }])
  assert.deepEqual(next(checked - 105000), [{ title: '사당행', text: '약 2분 후' }])
  assert.deepEqual(arrivals(board, { kind: 'rail', checked, trains: [{ ...train, station: '강남', status: '진입' }] }, true),
    [{ title: '사당행', text: '곧 도착' }])
})

test('2호선 본선과 지선의 방면을 구분한다', () => {
  const now = Date.now()
  const row = { subwayId: 1002, updnLineSe: 1, statnNm: '성수', trainSttus: '도착', trainLineNm: '성수', arvlDt: now, directAt: 0 }
  const resultList = ['성수', '성수지선', '신설동', '까치산', '신도림지선'].map(trainLineNm => ({ ...row, trainLineNm }))
  const data = railPositions({ ResponseVO: { code: 0, data: { resultList } } }, 1002, now)

  assert.equal(data.kind, 'rail')
  assert.deepEqual(data.trains.map(train => train.track), [1, 3, 4, 5, 6])
})

test('서울대중교통에 호선이나 정류소만 보내고 같은 동시 요청을 한 번으로 합친다', async t => {
  const board = { kind: 'rail' as const, line: '9호선', approaches: [] }

  assert.throws(() => boardKey({ ...board, line: '11호선' }))
  assert.throws(() => boardKey({ kind: 'bus', stopId: '101000005&x=1' }))
  assert.equal(boardKey({ kind: 'bus', stopId: '101000005', line: '402', order: 59 }), 'selectBusArrive.do?stopId=101000005')
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ ResponseVO: { code: 0, data: { resultList: [] } } }))
  const [a, b] = await Promise.all([loadBoard(board), loadBoard(board)])

  assert.equal(a, b)
  assert.equal(mock.mock.callCount(), 1)
  const [url, options] = mock.mock.calls[0]!.arguments

  assert.equal(url, 'https://bus.go.kr/sbus/bus/selectLcByRoute.do?subwayId=1009')
  assert.equal(options?.credentials, 'omit')
  assert.equal(options?.referrerPolicy, 'no-referrer')
  await loadBoard(board, true)
  assert.equal(mock.mock.callCount(), 2)
})
