import ExcelJS from 'exceljs-community'
import { parseString } from 'fast-csv'
import JSZip from 'jszip'
import GeoJSON from 'ol/format/GeoJSON.js'
import VectorSource from 'ol/source/Vector.js'
import shp from 'shpjs'
import { z } from 'zod'
import type { District, Line, Network } from '../shared/directions/network.ts'

// 서울특별시 2025 서울서베이 가구주 통계표 <표1> 주거환경 열, 자치구별 가중 평균(10점).
// https://data.seoul.go.kr/dataList/OA-15564/F/1/datasetView.do (공공누리 제1유형)
const survey = new Map<string, [string, number]>([
  ['11110', ['종로구', 6.14]], ['11140', ['중구', 6.70]], ['11170', ['용산구', 6.95]],
  ['11200', ['성동구', 7.44]], ['11215', ['광진구', 6.55]], ['11230', ['동대문구', 6.92]],
  ['11260', ['중랑구', 6.85]], ['11290', ['성북구', 6.55]], ['11305', ['강북구', 6.26]],
  ['11320', ['도봉구', 7.68]], ['11350', ['노원구', 6.93]], ['11380', ['은평구', 7.43]],
  ['11410', ['서대문구', 7.58]], ['11440', ['마포구', 7.52]], ['11470', ['양천구', 6.93]],
  ['11500', ['강서구', 7.05]], ['11530', ['구로구', 7.76]], ['11545', ['금천구', 7.09]],
  ['11560', ['영등포구', 5.85]], ['11590', ['동작구', 7.49]], ['11620', ['관악구', 6.82]],
  ['11650', ['서초구', 7.47]], ['11680', ['강남구', 7.53]], ['11710', ['송파구', 7.20]],
  ['11740', ['강동구', 6.93]],
])

type Sources = { boundaries: Buffer; rent: Buffer; activity: Buffer; establishments: Buffer; trains: Buffer; buses: Buffer }

type Peaks = [number, number]

const decode = (raw: Buffer) => new TextDecoder('euc-kr', { fatal: true }).decode(raw)

// 분기가 추가돼도 대상 분기와 필드명은 동일한 해시로 검증한다.
export function quarter(raw: Buffer, series: 'workers' | 'sales' | 'stores' = 'workers') {
  const [header, ...rows] = decode(raw).split(/\r?\n/)

  return Buffer.from([header, ...rows.filter(row => {
    const current = row.startsWith('"20262"')

    if (series === 'workers') return current
    // CS1은 음식점, 카페, 주점 등 외식업. 매출은 전분기와 함께 고정한다.

    return (current || (series === 'sales' && row.startsWith('"20261"'))) && row.includes('"CS1')
  }).sort()].join('\n'))
}

async function readCsv(content: string, visit: (row: string[]) => void) {
  await new Promise<void>((resolve, reject) => {
    parseString<string[], string[]>(content, { skipRows: 1 })
      .on('error', reject).on('data', visit).on('end', () => resolve())
  })
}

// 서울시 상권분석서비스의 고정 분기 자료에서 지도에 쓰는 행정동별 수치만 남긴다.
export async function activityTable(sources: { stores: Buffer; sales: Buffer; workers: Buffer }) {
  const counts = new Map<string, { shops: number; weekends: number; previous: number }>()

  await readCsv(sources.stores.toString(), row => {
    const code = row[1]!
    const stats = counts.get(code) ?? { shops: 0, weekends: 0, previous: 0 }

    stats.shops += Number(row[5])
    counts.set(code, stats)
  })

  const weekend = sources.sales.toString().split('\n', 1)[0]!.split(',').indexOf('"주말_매출_건수"')

  if (weekend < 0) throw new Error('주말 매출 건수 열 누락')
  await readCsv(sources.sales.toString(), row => {
    const stats = counts.get(row[1]!)

    if (stats) stats[row[0] === '20262' ? 'weekends' : 'previous'] += Number(row[weekend])
  })

  const workers = new Map<string, string>()

  await readCsv(sources.workers.toString(), row => workers.set(row[1]!, row[3]!))
  const codes = new Set([...counts.keys(), ...workers.keys()])
  const lines = ['행정동_코드,직장인구,외식업_점포,주말_매출_건수,전분기_주말_매출_건수']

  for (const code of [...codes].sort()) {
    const stats = counts.get(code)

    lines.push([code, workers.get(code), stats?.shops, stats?.weekends, stats?.previous].join(','))
  }

  return Buffer.from(lines.join('\n') + '\n')
}

async function neighborhoods(net: Network, sources: Sources) {
  const boundaries = await shp(sources.boundaries)

  if (Array.isArray(boundaries) || boundaries.features.length !== 425) throw new Error('행정동 경계 개수 변경')
  const format = new GeoJSON()
  const areas = new VectorSource({ features: format.readFeatures(boundaries) })
  const districts: Record<string, District> = {}
  const fields = z.object({ ADSTRD_CD: z.string().regex(/^11\d{6}$/), ADSTRD_NM: z.string() })

  for (const feature of areas.getFeatures()) {
    const { ADSTRD_CD: code, ADSTRD_NM: name } = fields.parse(feature.getProperties())
    const [borough, satisfaction] = survey.get(code.slice(0, 5))!

    districts[code] = { name, borough, satisfaction }
    feature.setId(code)
  }

  await readCsv(sources.rent.toString(), row => {
    const area = districts[row[0]!]

    if (area) area.rent = { legal: row[1]!.split(' '), monthly: Number(row[2]), deposit: Number(row[3]), contracts: Number(row[4]) }
  })

  await readCsv(sources.activity.toString(), ([code, workers, shops, weekends, previous]) => {
    const area = districts[code!]

    if (!area) return

    if (workers) area.workers = Number(workers)

    if (Number(shops) && Number(weekends) && Number(previous)) {
      area.social = { shops: Number(shops), weekends: Number(weekends), previous: Number(previous) }
    }
  })

  // 서울특별시 기본통계 DT_201004_O040003_2015. 지도 경계에 맞춰 상일1·2동은 상일동으로 합산한다.
  await readCsv(sources.establishments.toString(), ([code, borough, , total, small, medium]) => {
    const area = districts[code!]
    const employers = Number(total) - Number(small) - Number(medium)

    if (!area || area.borough !== borough || !Number.isInteger(employers) || employers < 0) throw new Error('사업체 집계 자료 오류')
    area.employers = (area.employers ?? 0) + employers
  })

  const all = Object.values(districts)

  if (all.some(d => d.employers === undefined) || all.reduce((sum, d) => sum + d.employers!, 0) !== 74983) throw new Error('서울시 10인 이상 사업체 합계 불일치')

  if (all.filter(d => d.social).length < 350 || all.filter(d => d.rent).length < 350) throw new Error('월세 또는 상권 자료 연결 부족')
  net.districts = districts

  for (const stop of net.stops) {
    const district = areas.getFeaturesAtCoordinate(stop.point)[0]?.getId()

    if (district) stop.district = String(district)
  }

  // 노선과 같은 경계 판본을 쓰되 비교 지도를 열 때만 내려받는다.
  const outlines = areas.getFeatures().map(feature => {
    const geometry = feature.getGeometry()

    if (!geometry || geometry.getType() !== 'Polygon') throw new Error('서울 행정동 경계 형식 변경')

    // 정류장 판정은 원본을 유지하고 화면용 경계만 같은 격자에 맞춰 단순화한다.
    const outline = format.writeGeometryObject(geometry.simplify(.00005), { decimals: 5 })

    return { type: 'Feature', id: feature.getId(), properties: {}, geometry: outline }
  })

  return { type: 'FeatureCollection', features: outlines }
}

async function busDemand(net: Network, data: Buffer) {
  const counts = new Map<string, Peaks>()

  await readCsv(decode(data), row => {
    const id = row[3]!
    const count = counts.get(id) ?? [0, 0]

    // 2026년 11월, 노선별 승차만 정류장 ID로 합산한다. 하차와 정원 대비 혼잡률은 포함하지 않는다.
    count[0] += Number(row[20]) + Number(row[22])
    count[1] += Number(row[42]) + Number(row[44])
    counts.set(id, count)
  })

  const observed: Peaks[] = []

  for (const stop of net.stops) {
    const count = stop.stopId && counts.get(stop.stopId)

    if (count) {
      stop.boardings = count
      observed.push(count)
    }
  }

  if (observed.length < 8000) throw new Error('버스 승차 자료 연결 부족')
  const topFifth = (index: 0 | 1) => observed.map(values => values[index]).sort((a, b) => b - a)[Math.ceil(observed.length / 5) - 1]!

  net.busyStop = [topFifth(0), topFifth(1)]
}

// 본선과 지선의 역명이 겹치는 구간은 별도 역번호를 사용한다.
function sectionKey(line: Line, index: number, net: Network) {
  const station = (i: number) => net.stops[line.stops[i]!]!.name
  const name = station(index)
  const track = line.track

  if (line.name === '2호선') {
    if (name === '성수' && track === 0) return '9001외선'

    if (name === '성수' && track === 4) return '9002외선'

    if (name === '신도림' && track === 5) return '9003내선'

    return line.name + name + (track === 1 || track === 3 || track === 5 ? '내선' : '외선')
  }

  if (line.name === '5호선' && name === '강동' && station(index + 1) === '둔촌동') return '9005하선'

  if (line.name === '6호선') {
    if (name === '응암' && station(index + 1) === '역촌') return '9006하선'

    return line.name + name + (index < line.stops.findIndex(id => net.stops[id]!.name === '응암') ? '상선' : '하선')
  }

  return line.name + name + (track === 0 ? '상선' : '하선')
}

async function trainLoads(net: Network, data: Buffer) {
  // 한셀의 x: 접두사를 ExcelJS가 읽을 수 있도록 표준 요소 이름으로 바꾼다.
  const archive = await JSZip.loadAsync(data)

  for (const file of archive.file(/^xl\/.*\.xml$/)) {
    archive.file(file.name, (await file.async('string')).replace(/(<\/?)x:/g, '$1'))
  }

  archive.remove('docProps')
  const book = new ExcelJS.Workbook()

  await book.xlsx.load(await archive.generateAsync({ type: 'nodebuffer' }))
  const sheet = book.getWorksheet('평일')

  if (!sheet || sheet.getCell('H1').text !== '07:00~07:30' || sheet.getCell('AD1').text !== '18:00~18:30') throw new Error('혼잡도 시간대 변경')
  const values = new Map<string, Peaks>()

  sheet.eachRow((row, index) => {
    if (index === 1) return
    const cell = (column: number) => row.getCell(column).text
    const average = (start: number) => Math.floor([0, 1, 2, 3].reduce((sum, i) => sum + Number(cell(start + i)), 0) * 10 / 4) / 10
    const key = Number(cell(2)) >= 9000 ? cell(2) + cell(4) : cell(1) + cell(3).replace(/\(.*/, '') + cell(4)

    values.set(key, [average(8), average(30)])
  })

  for (const line of net.lines) {
    if (line.kind !== 'rail' || !/^[1-8]호선$/.test(line.name)) continue
    line.occupancy = line.times.map((_, i) => values.get(sectionKey(line, i, net)) ?? null)
  }
}

export async function destinations(net: Network, sources: Sources) {
  const boundaries = await neighborhoods(net, sources)
  await busDemand(net, sources.buses)
  await trainLoads(net, sources.trains)

  return boundaries
}
