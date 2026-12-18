import assert from 'node:assert/strict'
import test from 'node:test'
import { lifetime } from '../shared/workbench/expiry.ts'
import { compare, inspect, locate, prepare, restore, sheet, summary } from '../shared/workbench/table.ts'
import { collection, localMap, report } from '../shared/workbench/export.ts'
import { pending } from '../app/workbench/lookup.ts'
import { MAX_UPLOAD_BYTES } from '../shared/conversion.ts'

const table = () => prepare(sheet('이름,경도,위도,매출\n가,127,37,"1,200"\n나,127,37,500\n다,127.001,37,없음\n라,37,127,200\n마,,37,1\n바,128,37,2000', ','), 'table')

test('저장 시각에서 24시간이 지나면 편집과 새로고침으로 복원 기간을 늘릴 수 없다', () => {
  const s = table()
  const a = restore(JSON.stringify(s), s.born + lifetime - 1)

  a.radius = 300
  assert.equal(lifetime, 86400000)
  assert.throws(() => restore(JSON.stringify(a), s.born + lifetime))
  assert.throws(() => restore(JSON.stringify(a), s.born - 1))
  assert.throws(() => restore('{"born":1}'))
  assert.equal(MAX_UPLOAD_BYTES, 20 * 1024 ** 2)
})

test('좌표 검사와 반경 집계는 중복을 보존하고 누락·뒤집힌 좌표와 비숫자를 구분한다', () => {
  const s = table()
  const items = inspect(s, () => '지역')
  const result = compare(items, [127, 37], 100)

  assert.deepEqual(items.map(row => row.duplicate), [true, true, false, false, false, false])
  assert.match(items[3]!.note, /순서/)
  assert.match(items[4]!.note, /누락/)
  assert.equal(result.nearest?.label, '다')
  assert.deepEqual(result.inside.map(row => row.id), [0, 1, 2])
  assert.deepEqual(summary(result.inside, 3), { sum: 1700, count: 2 })
  assert.deepEqual(locate('1000000', '2000000', 'EPSG:5179').point?.map(Math.round), [128, 38])
  assert.equal(locate('0', '', 'EPSG:4326').point, undefined)
  s.fixes[3] = { point: [127, 37], note: '직접 수정' }
  assert.equal(inspect(s, () => '')[3]?.point?.[0], 127)
  assert.deepEqual(s.table[4], ['라', '37', '127', '200'])
})

test('CSV 원본 행·따옴표·한글·긴 번호 보존과 수식 처리, GeoJSON 열 선택', () => {
  const s = prepare(sheet('매장명,주소,PNU\r\n"가, ""나""",서울,1111111111111111111\r\n=1+1,서울,\r\n다,,', ','), '주소')
  const groups = pending(s, inspect(s, () => ''))

  assert.deepEqual([...groups], [['서울', [0, 1]]])
  s.fixes[0] = { point: [127, 37], note: '주소 대표점' }
  const items = inspect(s, () => '지역')
  const records = sheet(report(s, items, new Map()), ',')

  assert.equal(records.length, 4)
  assert.equal(records[1]?.[0], '가, "나"')
  assert.equal(records[1]?.[2], '1111111111111111111')
  assert.equal(records[2]?.[0], "'=1+1")
  const data = JSON.parse(collection(s, items))

  assert.equal(data.features.length, 1)
  assert.deepEqual(data.features[0].properties, { 매장명: '가, "나"' })
  assert.ok(!collection(s, items).includes('1111111111111111111'))
})

test('빈 머리글, 열 이름 충돌, 잘못된 구분, 초과 행은 잘라내지 않고 중단한다', () => {
  for (const text of ['x,x\n1,2', 'x,\n1,2', 'x,y\n1,2,3', 'x,y\n"1,2']) {
    assert.throws(() => prepare(sheet(text, ','), '표'))
  }

  assert.throws(() => sheet('x,y\n' + '1,2\n'.repeat(2001), ','))
  assert.throws(() => sheet('이름\n' + '가'.repeat(350000), ','), /1MiB/)
  assert.throws(() => prepare([['긴 문자열'], ...Array(220).fill(['a'.repeat(5000)])], '시트'), /전체 셀/)
})

test('결과 CSV를 다시 수정하면 최신 경도와 위도 열을 사용한다', () => {
  const s = prepare([['Geo_경도', 'Geo_위도'], ['127', '37']], '결과')

  s.fixes[0] = { point: [128, 36], note: '직접 수정' }
  const csv = report(s, inspect(s, () => ''), new Map())
  const next = prepare(sheet(csv, ','), '다시 열기')

  assert.deepEqual(inspect(next, () => '')[0]?.point, [128, 36])
})

test('내 지도에 넣은 표는 HTML의 스크립트나 치환 패턴으로 해석되지 않는다', () => {
  const s = table()

  s.table[1]![0] = '</script><img src=x> $&'
  const text = localMap('<script type="application/json" id="geo-snapshot"></script>', s)

  assert.equal(text.split('</script>').length, 2)
  assert.ok(!text.includes('<img'))
  assert.deepEqual(JSON.parse(text.slice(text.indexOf('>') + 1, text.lastIndexOf('<'))), s)
})
