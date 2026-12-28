/** 입력은 고정된 공개 자료만 사용한다. 원본은 로컬 캐시, 결과는 지도 메뉴에서만 내려받는 정적 파일이다. */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import ExcelJS from 'exceljs-community'
import GeoJSON from 'ol/format/GeoJSON.js'
import Polygon from 'ol/geom/Polygon.js'
import type { Coordinate } from 'ol/coordinate.js'
import { fromLonLat } from 'ol/proj.js'
import { z } from 'zod'
import { nationalData } from './national-data.ts'
import { overviewFile, overviewSchema } from '../shared/seoul-example.ts'
import { regions, seoulFile } from '../shared/directions/regions.ts'
import { activityTable, destinations, quarter } from './destination-data.ts'
import { localName } from '../shared/directions/search.ts'
import { metres, networkFile, networkSchema } from '../shared/directions/network.ts'
import type { Network, Stop, Line } from '../shared/directions/network.ts'

const cache = '.data/transit'
const net: Network = { stops: [], lines: [] }
const ids = new Map<string, number>()

function register(id: string, stop: Stop) {
  const existing = ids.get(id)

  if (existing !== undefined) return existing
  const index = net.stops.push(stop) - 1

  ids.set(id, index)

  return index
}

async function source(hash: string, url: string, body?: URLSearchParams, select?: (bytes: Buffer) => Buffer) {
  const file = cache + '/' + hash
  const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
  const local = await readFile(file).catch(() => null)

  if (local && digest(local) === hash) return local

  const response = await fetch(url, { method: body ? 'POST' : 'GET', body, signal: AbortSignal.timeout(select ? 180_000 : 45_000) })

  if (!response.ok) throw new Error('노선 자료 다운로드 오류 ' + response.status)
  const raw = Buffer.from(await response.arrayBuffer())
  const data = select ? select(raw) : raw

  if (digest(data) !== hash) throw new Error('노선 원본이 달라졌습니다. 자료와 열 구성을 확인하세요.')
  await writeFile(file, data)

  return data
}

function seoul(infId: string, infSeq: string, seq: string, hash: string) {
  return source(hash, 'https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false', new URLSearchParams({ infId, infSeq, seq }))
}

const railTimes = new Map<string, number>()

function readTimes(csv: Buffer) {
  let previous = ''

  for (const row of new TextDecoder('euc-kr').decode(csv).trim().split(/\r?\n/).slice(1)) {
    const [, number, name, time] = row.split(',')
    const [minutes, seconds] = time.split(':').map(Number)
    const duration = minutes * 60 + seconds

    if (previous && duration) {
      railTimes.set(number + ':' + previous + ':' + name, duration)
      railTimes.set(number + ':' + name + ':' + previous, duration)
    }

    previous = name
  }
}

// 고정된 OSM 추출본의 노선 순서. 일반 열차만 포함하며 지선은 본선과 분리한다.
const railPatterns: [string, number][] = [
  ['1', 381], ['1', 126], ['1', 129], ['2', 42], ['2', 38], ['2', 40], ['3', 0],
  ['4', 15], ['4', 301], ['5', 228], ['5', 1282], ['6', 218], ['7', 260], ['8', 17], ['9', 16],
  ['신분당선', 56], ['경강선', 58], ['신림선', 311], ['우이신설선', 94], ['김포골드라인', 145],
  ['인천1호선', 1280], ['인천2호선', 88], ['의정부경전철', 91], ['에버라인', 34],
]

// 서울대중교통의 상행·외선(0), 하행·내선(1). 2호선 지선은 본선과 구분한다.
const tracks = new Map<number, [number, number]>([
  [381, [1, 0]], [126, [1, 0]], [129, [1, 0]], [42, [1, 0]], [38, [3, 4]], [40, [5, 6]],
  [0, [1, 0]], [15, [1, 0]], [301, [1, 0]], [228, [1, 0]], [1282, [0, 1]],
  [218, [0, 1]], [260, [1, 0]], [17, [1, 0]], [16, [1, 0]],
])

function addLine(name: string, kind: Line['kind'], stops: number[], extra: Pick<Line, 'track' | 'firstOrder'>) {
  const times: number[] = []

  for (let i = 1; i < stops.length; i++) {
    const a = net.stops[stops[i - 1]], b = net.stops[stops[i]]
    const distance = metres(a.point, b.point)
    const official = kind === 'rail' && railTimes.get(name.replace('호선', '') + ':' + a.name + ':' + b.name)
    const estimate = kind === 'rail' ? Math.max(60, distance / 10) : Math.max(35, distance / 5)

    times.push(Math.round(official || estimate))
  }

  net.lines.push({ name, kind, stops, times, ...extra })
}

function addRail(data: Buffer) {
  const graph = z.object({
    lat: z.array(z.number()), lng: z.array(z.number()), name: z.array(z.string()),
    routes: z.array(z.object({ mode: z.string(), s: z.array(z.int()) })),
  }).parse(JSON.parse(data.toString()))

  for (const [number, index] of railPatterns) {
    const pattern = graph.routes[index]

    if (pattern.mode !== 'subway') throw new Error('전철 노선 순서 변경')
    const name = /^\d$/.test(number) ? number + '호선' : number
    const sequence = [...pattern.s]

    // 진접 연장 구간을 본선에 연결하고 응암 순환은 단방향으로만 통과한다.
    if (index === 301) sequence.splice(3, sequence.length - 3, ...graph.routes[15].s)

    if (index === 218) sequence.unshift(...graph.routes[207].s.slice(0, -1))

    const stops = sequence.map(i => {
      const station = graph.name[i].replace(/\s*\(.*/, '').replace(/^(신논현|봉은사)역$/, '$1')

      return register('r' + i, { name: station, point: [graph.lng[i], graph.lat[i]], code: '' })
    })

    if (index === 42) stops.push(...stops.slice(1, -1)) // 시청을 지나도 2호선에서 계속 탑승
    const track = tracks.get(index)

    addLine(name, 'rail', stops, track ? { track: track[0] } : {})

    if (index !== 218) addLine(name, 'rail', stops.toReversed(), track ? { track: track[1] } : {})
  }
}

async function addBus(data: Buffer) {
  const book = new ExcelJS.Workbook()
  const routes = new Map<string, { name: string; visits: { order: number; id: number }[] }>()

  await book.xlsx.load(data)
  book.worksheets[0].eachRow((row, i) => {
    if (i === 1) return
    const cell = (column: number) => row.getCell(column).text.trim()
    const route = cell(1), name = cell(2), order = Number(cell(3))

    // 기점·운행일이 다른 심야, 출퇴근 전용, 공항 리무진과 수상 노선은 제외한다.
    if (!name || /테스트|심야|한강버스|출근|퇴근|새벽|^N|^6(?:0\d\d|10\d|[2356]00|70\d)/.test(name)) return
    const id = register('b' + cell(4), { name: cell(6), point: [Number(cell(7)), Number(cell(8))], code: cell(5), stopId: cell(4) })
    const line = routes.get(route) ?? { name, visits: [] }

    line.visits.push({ order, id })
    routes.set(route, line)
  })

  for (const { name, visits } of routes.values()) {
    const sorted = visits.sort((a, b) => a.order - b.order)
    let stops: number[] = []
    let firstOrder = sorted[0].order

    for (const [i, visit] of sorted.entries()) {
      if (i && visit.order !== sorted[i - 1].order + 1) {
        if (stops.length > 1) addLine(name, 'bus', stops, { firstOrder })
        stops = []
        firstOrder = visit.order
      }

      stops.push(visit.id)
    }

    if (stops.length > 1) addLine(name, 'bus', stops, { firstOrder })
  }
}

await mkdir(cache, { recursive: true })

readTimes(await seoul('OA-12034', '1', '9', '45e83a8cad99f70445e386d1f817a3159be679b8f4cba6f83faa5fbc63b47ded'))

addRail(await source('b8b1cc32d5f10d334a00a6123b1c6c3029c6f3fffa9905cbf89c1b31e1241060',
  'https://raw.githubusercontent.com/helloGoni/korea-isochrone-map/5ba15ea15b611ea3fc6c13e42cb75256fc812171/data/transit-graph.json'))

await addBus(await seoul('OA-1095', '2', '61', 'f69a815276cc8208138f53e28f5a6b6a1de86d7cf3c604eec8bdcb2478d4c039'))

function statistics(infId: string, hash: string, series: 'sales' | 'stores' | 'workers') {
  return source(hash, 'https://datafile.seoul.go.kr/bigfile/iot/sheet/csv/download.do',
    new URLSearchParams({ infId, infSeq: '1', srvType: 'S', serviceKind: '1' }), raw => quarter(raw, series))
}

const activity = await readFile('scripts/reference/seoul-activity-2026-q2.csv')

if (createHash('sha256').update(activity).digest('hex') !== '958077b9171acd5e673d2bda1ea5d1454cbf64f26290fb6862942206631220b9') {
  throw new Error('서울시 상권 기준표가 변경됐습니다. 고정 분기 자료와 대조하세요.')
}

if (process.argv.includes('--verify-activity')) {
  const expected = await activityTable({
    stores: await statistics('OA-22172', '9ba9394b3d9e4112bda699ebba6eeda93fbee663554486a41dc71f03610830eb', 'stores'),
    sales: await statistics('OA-22175', 'a56e7aab289791b100258bea747c5dbab65216cbc5cade082430f9717f8f90eb', 'sales'),
    workers: await statistics('OA-22184', '1de80a197174f58e545d5ceeeae07cb8b36741a5959c93f305f819d673b6d708', 'workers'),
  })

  if (!activity.equals(expected)) throw new Error('서울시 상권 기준표가 원본 집계와 다릅니다.')
}

const boundaries = await destinations(net, {
  boundaries: await seoul('OA-22160', '3', '1', '969f7033bd3609a5fd586790f5b2cfedc638d7647ef45c78f9c75e1dabf79f68'),
  rent: await readFile('scripts/reference/seoul-monthly-rent-2026-09-11.csv'),
  establishments: await readFile('scripts/reference/seoul-establishments-2024.csv'),
  activity,
  trains: await seoul('OA-12928', '1', '24', '3de8b7bc6d78f9e10ecf553171b6b5fe4b099010dd4077763621bb96334a811b'),
  buses: await seoul('OA-12913', '3', '116', '0b688a4ffcbdec60a1b95365c52771905e29ab73f41407da0941404e38c61e2e'),
})

await writeFile('public/' + networkFile, JSON.stringify(networkSchema.parse(net)))

console.log('대중교통 정류장 %d개, 방향별 노선 %d개', net.stops.length, net.lines.length)

const business = await nationalData('business')
const visits = await nationalData('visits')

const nationwide = { housing: await nationalData('housing'), business, visits }

for (const dataset of ['housing', 'business', 'visits'] as const) {
  await writeFile('public/' + regions[dataset].file, JSON.stringify(nationwide[dataset]))
}

// 통계 열람에는 교통망 전체 대신 행정동별 실제 역·정류장 후보만 포함한다.
const districts = net.districts!

// 맞닿은 두 동의 공통 선분을 지운 뒤 한 바퀴 이어 자치구 외곽선을 만든다.
// 화면용 경계를 단순화하면서 남은 작은 틈은 구의 경계로 표시하지 않는다.
function boroughOutline(polygons: Polygon[]) {
  const links = new Map<string, Map<string, Coordinate>>()

  function toggle(a: Coordinate, b: Coordinate) {
    const key = a.join()
    const neighbors = links.get(key) ?? new Map<string, Coordinate>()

    if (!neighbors.delete(b.join())) neighbors.set(b.join(), b)

    if (neighbors.size) links.set(key, neighbors)
    else links.delete(key)
  }

  for (const polygon of polygons) {
    const ring = polygon.getCoordinates()[0]!

    for (let i = 1; i < ring.length; i++) {
      toggle(ring[i - 1]!, ring[i]!)
      toggle(ring[i]!, ring[i - 1]!)
    }
  }

  const rings: Coordinate[][] = []

  while (links.size) {
    const start = links.keys().next().value!
    let node = start
    const path = []

    do {
      const edge = links.get(node)?.entries().next().value

      if (!edge) throw new Error('서울 자치구 경계 연결 실패')
      const [next, point] = edge

      path.push(point)
      links.get(node)!.delete(next)
      links.get(next)!.delete(node)

      if (!links.get(node)!.size) links.delete(node)
      node = next
    } while (node !== start)

    if (!links.get(start)?.size) links.delete(start)
    path.push(path[0]!)
    rings.push(path)
  }

  rings.sort((a, b) => b.length - a.length)
  const border = rings[0]

  if (!border || border.length < 4 || (rings[1]?.length ?? 0) > 5) throw new Error('서울 자치구 외곽선 확인 필요')

  return border
}

const polygons = new Map<string, Polygon[]>()

for (const feature of new GeoJSON().readFeatures(boundaries)) {
  const name = districts[String(feature.getId())]!.borough
  const group = polygons.get(name) ?? []
  const geometry = feature.getGeometry()

  if (!(geometry instanceof Polygon)) throw new Error('서울 경계 형식 확인 필요')
  group.push(geometry)
  polygons.set(name, group)
}

const boroughs = Object.fromEntries([...polygons].map(([name, group]) => {
  const key = '서울특별시 ' + name
  const shops = business.values[key]?.shops
  const visitors = visits.values[key]?.visitors

  if (shops === undefined || visitors === undefined) throw new Error(name + ' 자치구 지표 누락')

  return [name, { shops, visitors, border: boroughOutline(group) }]
}))

const boroughBorders = new Map(Object.entries(boroughs).map(([name, { border }]) => [name, new Polygon([border])]))
const lines = net.stops.map(() => new Set<string>())

for (const line of net.lines) {
  for (const id of line.stops) lines[id]!.add(line.name)
}

const byDistrict = new Map<string, number[]>()
const outlines = new GeoJSON().readFeatures(boundaries, { featureProjection: 'EPSG:3857' })
const districtBorders = new Map(outlines.map(feature => [feature.getId(), feature.getGeometry()]))

for (const [id, stop] of net.stops.entries()) {
  if (!stop.district || !lines[id]!.size) continue

  // 경계 근처에서는 원본과 화면용 경계에서 모두 같은 동에 속하는 지점만 표시한다.
  if (!districtBorders.get(stop.district)?.intersectsCoordinate(fromLonLat(stop.point))) continue

  if (!boroughBorders.get(districts[stop.district]!.borough)?.intersectsCoordinate(stop.point)) continue
  const group = byDistrict.get(stop.district) ?? []

  group.push(id)
  byDistrict.set(stop.district, group)
}

const destinationsByDistrict = Object.fromEntries(Object.keys(districts).map(code => {
  const group = byDistrict.get(code) ?? []
  const seen = new Set<string>()
  const targets = []

  // 지하철역 우선, 같은 종류에서는 연결 노선이 많은 순으로 최대 세 곳.
  group.sort((a, b) => Number(!!net.stops[a]!.code) - Number(!!net.stops[b]!.code) || lines[b]!.size - lines[a]!.size)

  for (const id of group) {
    const stop = net.stops[id]!
    const name = stop.code || stop.name.endsWith('역') ? localName(stop.name) : stop.name + '역'

    if (seen.has(name)) continue
    seen.add(name)
    const detail = stop.code ? '버스 ' + stop.code : [...lines[id]!].join(' · ')

    targets.push({ name, point: stop.point, detail })

    if (targets.length === 3) break
  }

  if (!targets.length) throw new Error(code + ' 도착지 누락')

  return [code, targets]
}))

await writeFile('public/' + seoulFile, JSON.stringify({ ...boundaries, districts, boroughs, targets: destinationsByDistrict }))

// 홈과 체험 파일에는 자치구별 두 분기 합계와 화면용 경계만 쓴다.
// 같은 425개 행정동을 비교하기 위해 누락된 지표를 0으로 합산하지 않는다.
const overview = [...boroughBorders].map(([name, polygon]) => {
  let first = 0, second = 0

  for (const district of Object.values(districts)) {
    if (district.borough !== name) continue

    if (!district.social) throw new Error(name + ' 외식업 분기 자료 누락')
    first += district.social.previous
    second += district.social.weekends
  }

  const center = polygon.getInteriorPoint().getCoordinates().slice(0, 2)
  const simplified = polygon.simplify(0.0004)

  if (!(simplified instanceof Polygon)) throw new Error(name + ' 자치구 경계 형식 오류')
  const ring = simplified.getCoordinates()[0]!.map(point => point.map(n => Number(n.toFixed(5))))

  return { name, center, ring, sales: [first, second] }
})

await writeFile('public/' + overviewFile, JSON.stringify(overviewSchema.parse(overview.sort((a, b) => a.name.localeCompare(b.name, 'ko')))))
