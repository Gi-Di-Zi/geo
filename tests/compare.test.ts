import type { JSONType } from 'zod/mini'
import assert from 'node:assert/strict'
import test from 'node:test'
import { changeLabel, compareFiles, matches } from '../shared/compare/changes.ts'
import { featureId, fileLimit, parseDataset, readDataset } from '../shared/compare/input.ts'
import { csvReport, geoReport } from '../shared/compare/export.ts'
import { readDelimited } from '../shared/link/delimited.ts'

const table = (data: string) => parseDataset('sheet.CSV', 'id,경도,위도,name\n' + data)

const geoFeature = (type: string, coordinates: number[] | number[][] | number[][][], properties: JSONType = {}) =>
  parseDataset('f.json', JSON.stringify({ type: 'Feature', id: 3, geometry: { type, coordinates }, properties }))

const compare = (a: string, b: string, m = 0) => compareFiles(table(a), table(b), 'p:id', 'p:id', m)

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
  const csv = csvReport(result, 2)
  const rows = readDelimited(csv.slice(1), ',', { rows: 3, columns: 20, uncompressedBytes: 4096 })

  assert.equal(csv.charCodeAt(0), 0xfeff)
  assert.equal(rows[1]?.[0], "'=1+1")
  assert.equal(rows[1]?.[9], JSON.stringify({ id: '=1+1', name: '"a"' }))
  const report = JSON.parse(geoReport(result, 2))

  assert.equal(rows[1]?.at(-1), '2')
  assert.equal(report.features[0].properties.tolerance_m, 2)
  assert.equal(report.type, 'FeatureCollection')
  assert.deepEqual(report.features[0].geometry.coordinates, [127, 37])
  assert.equal(report.features[0].properties.after, null)
  assert.deepEqual(report.features[1].geometry.coordinates, [127, 38])
  assert.deepEqual(report.features[1].properties.before_geometry.coordinates, [126, 38])
  assert.equal(report.features[1].properties.after.name, 'new')
  assert.equal(report.features[2].properties.before, null)
})
