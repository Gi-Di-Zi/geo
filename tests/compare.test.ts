import { candidates } from '../shared/compare/sheets.ts'
import { packageExample, shpExample } from './vector-fixtures.ts'
import JSZip from 'jszip'
import { readWorkbook } from '../shared/sheets.ts'
import { coordinateFile, groupAddresses, tableGeoJSON } from '../shared/table-location.ts'
import ExcelJS from 'exceljs-community'
import type { JSONType } from 'zod/mini'
import assert from 'node:assert/strict'
import test from 'node:test'
import { changeLabel, compareFiles, matches } from '../shared/compare/changes.ts'
import { featureId, fileLimit, parseDataset, readDataset } from '../shared/compare/input.ts'
import { csvReport, excelReport, geoReport } from '../shared/compare/export.ts'
import { orderPeriods } from '../shared/compare/periods.ts'
import { changesAt, maxPeriods, summarizeIntervals, timeline, timelineExtent } from '../shared/compare/timeline.ts'
import { inspectSpatial, issueCsv } from '../shared/spatial-quality.ts'
import { readDelimited } from '../shared/link/delimited.ts'

const table = (data: string) => parseDataset('sheet.CSV', 'id,경도,위도,name\n' + data)

const geoFeature = (type: string, coordinates: number[] | number[][] | number[][][], properties: JSONType = {}) =>
  parseDataset('f.json', JSON.stringify({ type: 'Feature', id: 3, geometry: { type, coordinates }, properties }))

const compare = (a: string, b: string, m = 0) => compareFiles(table(a), table(b), 'p:id', 'p:id', m)

test('SHP와 국내 투영좌표 GeoPackage를 위경도로 맞추고 같은 식별자로 연결한다', async () => {
  const zip = new File([await shpExample()], '2024.ZIP')
  const gpkg = new File([await packageExample(['지점 "서울"'])], '2025.gpkg')
  const [first, second] = await candidates([zip, gpkg])

  assert.ok(first?.data && second?.data)
  assert.equal(second.projection, 'EPSG:5186')
  const a = await readDataset(first.data, first.name)
  const b = await readDataset(second.data, second.name)

  assert.equal(a.rows[0]?.fields.get('id'), '001')
  assert.equal(compareFiles(a, b, 'p:id', 'p:id', 1)[0]?.kind, 'same')
})

test('GeoPackage 레이어 이름, 지원하지 않는 좌표계, 잘못된 헤더와 파일 한도를 확인한다', async () => {
  const file = (data: ArrayBuffer) => new File([data], '행정구역.gpkg')
  const layers = await candidates([file(await packageExample())])

  assert.deepEqual(layers.map(item => item.label), ['2025', '2026'])
  assert.match((await candidates([file(await packageExample(['미정'], 0))]))[0]?.reason ?? '', /좌표계/)
  assert.match((await candidates([file(await packageExample(['오류'], 5186, 4326))]))[0]?.reason ?? '', /레이어/)
  await assert.rejects(candidates([file(new ArrayBuffer(64))]), /GeoPackage/)
  await assert.rejects(candidates([file(new ArrayBuffer(fileLimit + 1))]), /2MiB/)
})

test('SHP 단독 입력과 .prj가 빠진 묶음, 압축 한도를 넘는 묶음을 차단한다', async () => {
  await assert.rejects(candidates([new File(['x'], 'a.shp')]), /ZIP/)
  const bundle = await JSZip.loadAsync(await shpExample())
  const file = async () => new File([await bundle.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })], '자료.zip')

  bundle.remove('places.prj')
  await assert.rejects(candidates([await file()]), /prj/)
  bundle.file('large', new Uint8Array(16 * 1024 ** 2))
  await assert.rejects(candidates([await file()]), /16MiB/)
})

test('열 이름과 순서가 달라도 고유한 식별자로 연결하고 앞자리 0을 보존한다', () => {
  const a = table('001,127,37,"서울, 본점"\n1,127,37,분점\n2,127,37,정류장')
  const b = parseDataset('new.csv', '\uFEFFlat;code;lon;name\r\n37; 1 ;127;분점\r\n37;2;127;역\r\n37;3;127;학교')
  const result = compareFiles(a, b, 'p:id', 'p:code', 0)

  assert.deepEqual(result.map(item => [item.key, item.kind]), [['001', 'removed'], ['1', 'same'], ['2', 'edited'], ['3', 'added']])
  assert.equal(result[0]?.before?.fields.get('name'), '서울, 본점')
  assert.deepEqual(result[2]?.fields, ['name'])
  assert.equal(result[1]?.after?.row, 2)
})

test('중복과 누락은 한쪽에만 있어도 해당 식별자의 원본 전체를 따로 검토한다', () => {
  const result = compare('a,11,2,A\na,12,2,B\n ,12,2,C\nc,11,2,D', 'a,13,2,A\n,12,2,B\nb,11,2,C\nb,14,2,D')

  assert.deepEqual(result.filter(item => item.kind === 'review').map(item => item.key), ['a', 'a', 'a', '', '', 'b', 'b'])
  assert.equal(result.filter(item => item.reason === '식별자 누락').length, 2)
  assert.deepEqual(result.filter(item => matches(item, 'changes')).map(item => item.key), ['c'])
  assert.ok(result.every(item => !item.before || !item.after))
})

test('점 이동 거리가 허용값을 넘고 속성도 바뀌면 두 유형에 표시하되 한 건으로 센다', () => {
  const a = '3,127,37,old', b = '3,127,37.00001,new'
  const result = compare(a, b, 1)
  const row = result[0]!

  assert.equal(result.length, 1)
  assert.ok(row.distance !== null && row.distance > 1.1 && row.distance < 1.12)
  assert.equal(changeLabel(row), '위치·형상 + 속성')
  assert.ok(matches(row, 'changes') && matches(row, 'moved') && matches(row, 'edited'))
  assert.equal(compare(a, b, row.distance)[0]?.kind, 'edited')
  assert.equal(compare(a, b.replace('new', 'old'), 2)[0]?.kind, 'same')
})

test('GeoJSON 객체 ID와 CSV 문자열을 연결하고 속성의 자료형과 중첩 값을 비교한다', () => {
  const a = geoFeature('Point', [127, 37], { name: '매장' })
  const b = geoFeature('Point', [127, 37], { name: { a: 1, b: [true, null] } })
  const c = geoFeature('Point', [127, 37], { name: { b: [true, null], a: 1 } })
  const d = geoFeature('Point', [127, 37], { name: { a: '1', b: [true, null] }, added: null })

  assert.equal(compareFiles(table('3,127,37,매장'), a, 'p:id', featureId, 0)[0]?.kind, 'same')
  assert.equal(compareFiles(b, c, featureId, featureId, 0)[0]?.kind, 'same')
  assert.deepEqual(compareFiles(b, d, featureId, featureId, 0)[0]?.fields, ['name', 'added'])
})

test('다각형 시작점과 방향 차이는 무시하고 꼭짓점 변경과 선 방향은 감지한다', () => {
  const a = [10, 20], b = [10, 21], c = [11, 21], d = [11, 20]
  const first = geoFeature('Polygon', [[a, b, c, a]])
  const second = geoFeature('Polygon', [[b, a, c, b]])
  const changed = geoFeature('Polygon', [[b, a, d, b]])

  assert.equal(compareFiles(first, second, featureId, featureId, 0)[0]?.kind, 'same')
  assert.equal(compareFiles(first, changed, featureId, featureId, 9999)[0]?.kind, 'moved')
  assert.equal(compareFiles(geoFeature('LineString', [a, b]), geoFeature('LineString', [b, a]), featureId, featureId, 0)[0]?.kind, 'moved')
  assert.throws(() => geoFeature('Polygon', [[a, b, c, d]]), /시작점/)
})

test('파일 크기와 행 수, 좌표, 열 이름, 도형, 좌표계와 식별자 제한을 지킨다', async () => {
  await assert.rejects(readDataset(new File(['a'], 'x.zip')), /CSV/)
  await assert.rejects(readDataset(new File([new Uint8Array(fileLimit + 1)], 'x.csv')), /2MiB/)
  await assert.rejects(readDataset(new File(['{'], 'bad.geojson')), /JSON 문법/)
  assert.throws(() => table('1,127,37,n\n'.repeat(10001)), /행 수/)
  assert.throws(() => table('1,,37,n'), /2행/)
  assert.throws(() => table('1,200000,450000,n'), /2행/)
  assert.throws(() => parseDataset('a.csv', 'id,x,y,id\n1,1,1,1'), /중복/)
  assert.throws(() => parseDataset('a.csv', 'x,y\n1,1'), /식별자/)
  assert.throws(() => parseDataset('a.csv', 'id,address\n1,2'), /경도/)
  assert.throws(() => geoFeature('Point', [127, 37, 0]), /2D/)
  assert.throws(() => parseDataset('a.json', '{"type":"Feature","id":"a","crs":{},"geometry":{"type":"Point","coordinates":[1,2]}}'), /좌표계/)
})

test('CSV는 수식 식별자를 보호하고 GeoJSON은 삭제된 도형과 변경 전후 속성을 보존한다', () => {
  const result = compare('=1+1,127,37,"""a"""\na,126,38,old', 'a,127,38,new\nb,126,39,added')
  const csv = csvReport(result, 2, { before: '2024', after: '2025' })
  const rows = readDelimited(csv.slice(1), ',', { rows: 3, columns: 20, uncompressedBytes: 4096 })

  assert.equal(csv.charCodeAt(0), 0xfeff)
  assert.equal(rows[1]?.[0], "'=1+1")
  assert.equal(rows[1]?.[9], JSON.stringify({ id: '=1+1', name: '"a"' }))
  const report = JSON.parse(geoReport(result, 2, { before: '2024', after: '2025' }))

  assert.deepEqual(rows[1]?.slice(-3), ['2', '2024', '2025'])
  assert.equal(report.features[0].properties.before_time, '2024')
  assert.equal(report.features[0].properties.after_time, '2025')
  assert.equal(report.features[0].properties.tolerance_m, 2)
  assert.equal(report.type, 'FeatureCollection')
  assert.deepEqual(report.features[0].geometry.coordinates, [127, 37])
  assert.equal(report.features[0].properties.after, null)
  assert.deepEqual(report.features[1].geometry.coordinates, [127, 38])
  assert.deepEqual(report.features[1].properties.before_geometry.coordinates, [126, 38])
  assert.equal(report.features[1].properties.after.name, 'new')
  assert.equal(report.features[2].properties.before, null)
})

const source = (id: number, label: string, values: string) => ({
  id, label, size: values.length, data: table(values), field: 'p:id',
})

test('시계열은 숫자 순서로 정렬한 목록과 수동 순서를 지키고 첫 시점을 추가로 세지 않는다', () => {
  const files = [
    source(1, '10월', 'a,127,37,기존'),
    source(2, '2월', 'a,127,37,기존'),
    source(3, '7월', 'a,128,38,변경'),
  ]

  const ordered = orderPeriods(files).ordered
  const frames = timeline(ordered, '')
  const [first, middle, last] = frames

  assert.ok(first && middle && last)
  assert.deepEqual(frames.map(frame => frame.label), ['2월', '7월', '10월'])
  assert.deepEqual(timelineExtent(frames), [127, 37, 128, 38])
  const initial = changesAt(undefined, first, 0)[0]!

  assert.equal(initial.kind, 'initial')
  assert.equal(matches(initial, 'changes'), false)
  assert.equal(changesAt(middle, last, 0)[0]?.kind, 'moved')
  assert.equal(changesAt(first, last, 0)[0]?.kind, 'same')
  assert.equal(timeline(ordered.reverse(), '')[0]?.label, '10월')
  assert.throws(() => timeline([files[0]!, files[0]!], ''), /중복/)
})

test('연말과 연초 날짜는 열 전체에서 같은 형식으로 읽고 표시값과 원본 순번을 보존한다', () => {
  const item = source(1, '기록', 'A,127,37,01/01/2026\nA,126,37,12/31/2025\nA,128,37,02/01/2026')
  const frames = timeline([item], 'p:name')

  assert.deepEqual(frames.map(frame => frame.label), ['12/31/2025', '01/01/2026', '02/01/2026'])
  assert.equal(frames[0]?.data.rows[0]?.row, 3)
  assert.equal(changesAt(frames[0], frames[1]!, 0)[0]?.kind, 'moved')
  const european = source(2, '기록', 'A,127,37,31.12.2025\nA,126,37,02.01.2026')

  assert.equal(timeline([european], 'p:name')[0]?.label, '31.12.2025')
  const filenames = ['점포_01-02-2026', '점포_12-31-2025'].map(label => ({ label }))

  assert.equal(orderPeriods(filenames).ordered[0]?.label, '점포_12-31-2025')
})

test('월·일 순서가 모호하면 선택을 요청하고 없는 날짜나 상충하는 형식을 거절한다', () => {
  const item = source(1, '기록', 'A,127,37,01/02/2026\nA,126,37,02/01/2026')

  assert.throws(() => timeline([item], 'p:name'), /날짜 형식/)
  assert.equal(timeline([item], 'p:name', 'mdy')[0]?.label, '01/02/2026')
  assert.equal(timeline([item], 'p:name', 'dmy')[0]?.label, '02/01/2026')

  for (const dates of [['12/31/2025', '31/01/2026'], ['2025-02-29', '2026-03-01'], ['2024-13-01', '2025-03-02']]) {
    assert.match(orderPeriods(dates.map(label => ({ label }))).problem, /날짜/)
  }
})

test('한국어·숫자·연월 표기와 날짜로 끝나는 파일을 정렬해도 원래 이름과 순서는 변하지 않는다', () => {
  const files = ['매장_2026-2', '2024년 2월 29일', '2025.12.31', '20241101', '2024/3/1'].map(label => ({ label }))
  const result = orderPeriods(files)

  assert.equal(result.chronological, true)
  assert.deepEqual(result.ordered.map(file => file.label), ['2024년 2월 29일', '2024/3/1', '20241101', '2025.12.31', '매장_2026-2'])
  assert.equal(files[0]?.label, '매장_2026-2')
  assert.deepEqual(orderPeriods([{ label: '조사10' }, { label: '조사2' }]).ordered, [{ label: '조사2' }, { label: '조사10' }])
})

test('파일 안의 시점 열을 나눌 때 원본과 원본 순번을 보존하고 시간 자체를 속성 변경으로 세지 않는다', () => {
  const item = source(1, '기록', 'A,127,37,2026-11\nA,127,37,2026-2\nB,126,37,2026-2\nA,127,37,2026-8')
  const frames = timeline([item], 'p:name')

  assert.deepEqual(frames.map(frame => frame.label), ['2026-2', '2026-8', '2026-11'])
  assert.equal(frames[0]?.data.rows[0]?.row, 3)
  assert.deepEqual(changesAt(frames[0], frames[1]!, 0).map(row => row.kind), ['same', 'removed'])
  assert.equal(item.data.rows[0]?.fields.get('name'), '2026-11')
  assert.throws(() => timeline([item], 'p:id'), /식별자와 다른/)
  assert.throws(() => timeline([source(1, '기록', 'A,126,37,\nA,127,37,2')], 'p:name'), /원본 순번 2/)
  assert.throws(() => timeline([source(1, '기록', 'A,126,37,1')], 'p:name'), /두 개 이상/)
  const rows = Array.from({ length: maxPeriods + 1 }, (_, i) => 'A,126,37,' + i)

  assert.throws(() => timeline([source(1, '기록', rows.join('\n'))], 'p:name'), /최대/)
})

test('좌표 오류를 원본 순번별로 분리하고, 정상 CSV의 따옴표·줄바꿈·앞자리 0을 유지한다', () => {
  const source = 'id;lon;lat;명칭\r\n001;127;37;"a;""b""\n가"\r\n002;127;;=private\r\n003;127;가;나\r\n004;127;91;다\r\n005;127;37\r\n006;0;0;라'
  const result = inspectSpatial('data.csv', source)

  assert.deepEqual(result.rows.map(r => r.row), [2, 7])
  assert.deepEqual(result.issues.map(r => r.row), [3, 4, 5, 6])
  assert.match(issueCsv(result.issues), /위도 누락/)
  assert.doesNotMatch(issueCsv(result.issues), /private/)
  assert.ok(result.filtered)
  const cleaned = parseDataset('data.csv', result.filtered)

  assert.equal(cleaned.rows[0]?.fields.get('명칭'), 'a;"b"\n가')
  assert.equal(cleaned.rows[0]?.fields.get('id'), '001')
  assert.deepEqual(cleaned.rows[1]?.geometry.coordinates, [0, 0])
  assert.equal(cleaned.issues.length, 0)
})

test('GeoJSON 오류가 정상 객체를 가리지 않고, 도형 오류로 빠진 항목은 신규·삭제로 판단하지 않는다', () => {
  const valid = { type: 'Feature', id: 1, properties: { label: '유지' }, geometry: { type: 'Point', coordinates: [127, 37] } }
  const broken = { ...valid, id: 2, geometry: null }
  const full = JSON.stringify({ type: 'FeatureCollection', features: [valid, broken] })
  const inspected = inspectSpatial('data.json', full)

  assert.equal(inspected.issues[0]?.row, 2)
  assert.ok(inspected.filtered)
  assert.deepEqual(JSON.parse(inspected.filtered).features, [valid])
  const previous = table('1,127,37,a\n2,127,38,b\n3,127,39,c')
  const next = parseDataset('data.json', full)
  const changes = compareFiles(previous, next, 'p:id', featureId, 0)

  assert.equal(changes.find(row => row.key === '2')?.kind, 'review')
  assert.equal(changes.find(row => row.key === '3')?.kind, 'removed')
  assert.equal(compareFiles(next, previous, featureId, 'p:id', 0).find(row => row.key === '2')?.kind, 'review')
  assert.equal(compareFiles(previous, table('1,127,37,a\n,,37,x'), 'p:id', 'p:id', 0)[1]?.kind, 'review')
})

test('시점별 파일에서도 기준일을 제외하면 요금 변경만 남고 원본 속성과 제외 조건은 저장된다', () => {
  const snapshots = ['10', '11', '12'].map(month => ({
    label: month, field: 'p:id',
    data: parseDataset(month + '.csv', 'id,x,y,요금,데이터기준일자\nA,127,37,100,' + month + '\nB,127,38,' + (month === '12' ? 200 : 100) + ',' + month),
  }))

  const ignored = ['데이터기준일자']

  assert.equal(changesAt(snapshots[0], snapshots[1]!, 0).filter(item => matches(item, 'changes')).length, 2)
  assert.equal(changesAt(snapshots[0], snapshots[1]!, 0, ignored).filter(item => matches(item, 'changes')).length, 0)
  const items = changesAt(snapshots[1], snapshots[2]!, 0, ignored)
  const period = { before: '11', after: '12', ignored }

  assert.deepEqual(items.map(item => item.fields), [[], ['요금']])
  assert.match(csvReport(items, 0, period), /비교 제외 열/)
  const saved = JSON.parse(geoReport(items, 0, period)).features[1].properties

  assert.equal(saved.after.데이터기준일자, '12')
  assert.deepEqual(saved.ignored_fields, ignored)
})

test('시점 열로 나눌 때 오류 행의 소속과 시점 누락을 확인한다', () => {
  const frames = timeline([source(1, '자료', 'A,127,37,1\nA,127,,2\nB,127,37,2\nA,127,37,3')], 'p:name')

  assert.deepEqual(frames.map(frame => frame.data.issues.length), [0, 1, 0])
  assert.equal(changesAt(frames[0], frames[1]!, 0)[0]?.kind, 'review')
  assert.throws(() => timeline([source(1, '자료', 'A,127,37,1\nA,127,,2\nA,127,37,3')], 'p:name'), /정상 좌표/)
})

test('엑셀에서 숨긴 시트·행·열과 수식을 빼고 날짜와 자릿수를 유지한다', async () => {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('2025')

  sheet.addRows([
    ['id', 'lon', 'lat', '날짜', '숨김', '합계'],
    [1, 127, 37, new Date('2025-05-06'), '비공개', { formula: '1+1', result: 2 }],
    [2, 128, 36, undefined, '비공개', '숨김'],
    ['003', 128, null],
  ])
  sheet.getCell('A2').numFmt = '000'
  sheet.getRow(3).hidden = true
  sheet.getColumn(5).hidden = true
  book.addWorksheet('비공개', { state: 'veryHidden' }).addRow(['비공개'])
  book.addWorksheet('안내').addRows([['내용'], ['설명']])
  const file = new File([await book.xlsx.writeBuffer()], '시설.xlsx')
  const result = await readWorkbook(file)

  assert.deepEqual(result.map(item => item.name), ['2025', '안내'])
  assert.deepEqual(result[0]?.rows[1], ['001', '127', '37', '2025-05-06', ''])
  assert.ok(!JSON.stringify(result).includes('비공개'))
  const [valid, note] = await candidates([file])

  assert.equal(valid?.label, '2025')
  assert.match(note?.reason ?? '', /경도/)
  assert.ok(valid?.data)
  const data = await readDataset(valid.data, valid.name)

  assert.equal(data.rows[0]?.fields.get('id'), '001')
  assert.equal(data.issues[0]?.row, 4)
  await assert.rejects(readWorkbook(new File(['x'], '잘못된.xlsx')), /엑셀/)
  await assert.rejects(readWorkbook(new File([new Uint8Array(fileLimit + 1)], '큰.xlsx')), /2MiB/)
})

test('수동 좌표 열과 주소 열의 원본 속성, 미확인 행과 중복 검색어를 구분한다', async () => {
  const rows = [['id', '가로', '세로', '주소'], ['001', '127', '37', '중앙로 12, 4층'], ['002', '128', '38', '중앙로 12 (상가)'], ['003', '129', '39', '']]

  assert.throws(() => coordinateFile('a.xlsx', rows, 1, 1), /다르게/)
  assert.throws(() => coordinateFile('a.xlsx', [['id', 'id'], ['1', '2']], 0, 1), /중복/)
  const manual = await readDataset(coordinateFile('a.xlsx', rows, 1, 2))

  assert.equal(manual.rows[0]?.fields.get('주소'), '중앙로 12, 4층')
  assert.deepEqual(manual.rows[2]?.geometry.coordinates, [129, 39])
  const groups = groupAddresses(rows, 3)

  assert.equal(groups.length, 1)
  assert.deepEqual(groups[0]?.rows, [1, 2])
  assert.equal(groups[0]?.query?.text, '중앙로 12')
  const matched = await readDataset(coordinateFile('a.xlsx', rows, -1, -1, new Map([[1, ['126', '36']], [2, ['126', '36']]])))

  assert.deepEqual(matched.rows[0]?.geometry.coordinates, [126, 36])
  assert.deepEqual(matched.issues.map(item => item.row), [4])
  const saved = parseDataset('다시.geojson', await tableGeoJSON(matched.rows).text())

  assert.equal(saved.rows[1]?.fields.get('id'), '002')
  assert.equal(saved.rows.length, 2)
  assert.throws(() => groupAddresses([['주소'], ...Array.from({ length: 21 }, (_, i) => ['중앙로 ' + i])], 0), /20개/)
})

test('시점별 집계는 비교 기준과 오차 및 제외 열을 따르고 엑셀에서 현재 목록 필터와 구분된다', async () => {
  const frames = timeline([
    source(1, '1월', 'A,127,37,원본'),
    source(2, '2월', 'A,127.001,37,변경\nB,128,38,신규'),
    source(3, '3월', 'A,127,37,원본'),
  ], '')

  const previous = summarizeIntervals(frames, 'previous', 0, [])
  const first = summarizeIntervals(frames, 'start', 0, [])

  assert.equal(previous.length, 2)
  assert.equal(previous[0]?.counts.changed, 2)
  assert.equal(previous[0]?.counts.edited, 1)
  assert.equal(previous[0]?.counts.moved, 1)
  assert.equal(previous[1]?.counts.removed, 1)
  assert.equal(first[1]?.before, '1월')
  assert.equal(first[1]?.counts.changed, 0)
  assert.equal(summarizeIntervals(frames, 'previous', 200, ['name'])[0]?.counts.changed, 1)
  const selected = changesAt(frames[0], frames[1]!, 0).filter(item => item.key === 'B')
  const report = await excelReport(selected, 0, { before: '1월', after: '2월' }, '추가', 'B', previous)
  const book = new ExcelJS.Workbook()

  await book.xlsx.load(await report.arrayBuffer())
  assert.equal(book.getWorksheet('비교 요약')?.getCell('B8').value, 1)
  const overview = book.getWorksheet('시점별 변화')

  assert.equal(overview?.rowCount, 3)
  assert.equal(overview?.getCell('C2').value, 2)
  assert.equal(overview?.getCell('A3').text, '2월')
  assert.equal(overview?.getCell('E3').value, 1)
})

test('엑셀 보고서에서 이동·속성 중복 집계와 식별자, 필터 및 확인 필요 사유를 검증한다', async () => {
  const items = compare('001,127,37,이전\n=2+3,127,37,점\n,127,37,점', '001,127.1,37,이후\n=2+3,127,37,점')
  const period = { before: '1분기', after: '2분기', ignored: ['기준일'] }
  const result = await excelReport(items, 0, period, '전체', '')
  const book = new ExcelJS.Workbook()

  await book.xlsx.load(await result.arrayBuffer())
  const summary = book.getWorksheet('비교 요약')!
  const list = book.getWorksheet('항목별 변경')!

  assert.equal(summary.getCell('B7').text, '기준일')
  assert.equal(summary.getCell('B8').value, 3)
  assert.equal(summary.getCell('B9').value, 1)
  assert.equal(summary.getCell('B12').value, 1)
  assert.equal(summary.getCell('B13').value, 1)
  assert.equal(summary.getCell('B15').value, 1)
  assert.equal(list.getCell('A2').value, '001')
  assert.equal(list.getCell('B2').value, '위치·형상 + 속성')
  assert.equal(list.getCell('I2').value, '"이후"')
  assert.equal(list.getCell('A3').value, '=2+3')
  assert.equal(list.getCell('A3').type, ExcelJS.ValueType.String)
  assert.match(list.getCell('C4').text, /식별자/)
  await assert.rejects(excelReport(items, 0, period, '전체', 'a'.repeat(32768)), /엑셀 셀/)
  await assert.rejects(excelReport(Array(10001).fill(items[0]), 0, period, '전체', ''), /1만 건/)
})
