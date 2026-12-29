import { changeLabel, changeTypes, countChanges, type Change } from './changes.ts'
import type { IntervalSummary, Period } from './timeline.ts'
import type { Entry } from './input.ts'

function properties(entry?: Entry) {
  return entry ? Object.fromEntries(entry.fields) : null
}

function cell(value: string) {
  // 스프레드시트가 파일에서 온 식별자를 수식으로 해석하지 않게 한다.
  const safe = /^[\s\uFEFF]*[=+\-@]/.test(value) ? "'" + value : value

  return '"' + safe.replaceAll('"', '""') + '"'
}

export function csvReport(items: Change[], tolerance: number, period: Period) {
  const rows = [['식별자', '구분', '확인 사유', '이전 순번', '이후 순번', '점 이동 거리(m)', '변경 항목', '이전 도형', '이후 도형', '이전 속성', '이후 속성', '점 이동 허용 오차(m)', '기준 시점', '선택 시점']]

  if (period.ignored?.length) rows[0]!.push('비교 제외 열')

  for (const row of items) {
    rows.push([
      row.key, changeLabel(row), row.reason, String(row.before?.row ?? ''), String(row.after?.row ?? ''), String(row.distance ?? ''),
      row.fields.join(', '), JSON.stringify(row.before?.geometry ?? null), JSON.stringify(row.after?.geometry ?? null),
      JSON.stringify(properties(row.before)), JSON.stringify(properties(row.after)), String(tolerance), period.before, period.after,
    ])

    if (period.ignored?.length) rows.at(-1)!.push(JSON.stringify(period.ignored))
  }

  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

export function geoReport(items: Change[], tolerance: number, period: Period) {
  return JSON.stringify({
    type: 'FeatureCollection',
    features: items.map(row => ({
      type: 'Feature',
      geometry: row.after?.geometry ?? row.before?.geometry,
      properties: {
        ignored_fields: period.ignored, before_time: period.before || null, after_time: period.after,
        id: row.key, change: changeLabel(row), reason: row.reason, fields: row.fields, distance_m: row.distance, tolerance_m: tolerance,
        before: properties(row.before), after: properties(row.after),
        before_row: row.before?.row ?? null, after_row: row.after?.row ?? null,
        before_geometry: row.before?.geometry ?? null,
      },
    })),
  })
}

function checkedCell(text: string) {
  if (text.length > 32767) throw new Error('엑셀 셀에 담기 어려운 긴 값이 있습니다. CSV나 GeoJSON으로 저장하세요.')

  return text
}

export async function excelReport(items: Change[], tolerance: number, period: Period, filter: string, search: string, intervals?: IntervalSummary[]) {
  if (items.length > 10000) throw new Error('엑셀 보고서는 1만 건까지 지원합니다. 목록을 좁히거나 CSV로 저장하세요.')
  const { default: ExcelJS } = await import('exceljs-community')
  const book = new ExcelJS.Workbook()
  const summary = book.addWorksheet('비교 요약')
  const list = book.addWorksheet('항목별 변경', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] })
  const counts = countChanges(items)

  summary.columns = [{ width: 26 }, { width: 68 }]
  summary.addRows([
    ['공간 파일 비교', '현재 목록 기준'],
    ['기준 시점', checkedCell(period.before || '첫 시점')],
    ['선택 시점', checkedCell(period.after)],
    ['유형 필터', filter],
    ['식별자 검색', checkedCell(search || '전체')],
    ['점 이동 허용 오차 (m)', tolerance],
    ['비교 제외 열', checkedCell(period.ignored?.join(', ') || '없음')],
    ['목록 (건)', items.length],
    ['변경 전체 (건)', counts.changed],
    ['추가', counts.added], ['삭제', counts.removed],
    ['위치·형상', counts.moved], ['속성', counts.edited],
    ['동일', counts.same], ['확인 필요', counts.review], ['첫 시점', counts.initial],
    ['집계 기준', '위치와 속성이 함께 바뀐 항목은 변경 전체에서 한 번만 셉니다.'],
  ])
  summary.getColumn(2).alignment = { wrapText: true, vertical: 'middle' }
  list.columns = [24, 23, 36, 14, 14, 21, 28, 32, 32].map(width => ({ width }))
  list.addRow(['식별자', '구분', '확인 사유', '이전 순번', '이후 순번', '점 이동 거리 (m)', '변경 속성', '이전 값', '이후 값'])

  if (intervals?.length) {
    summary.addRow(['시점별 변화', '전체 자료 기준입니다. 현재 목록의 유형 필터와 식별자 검색은 적용하지 않습니다.'])
    const series = book.addWorksheet('시점별 변화', { views: [{ state: 'frozen', ySplit: 1, xSplit: 2 }] })

    series.columns = [26, 26, 16, 12, 12, 16, 12, 12, 16].map(width => ({ width }))
    series.addRow(['기준 시점', '비교 시점', '변경 전체', '추가', '삭제', '위치·형상', '속성', '동일', '확인 필요'])

    for (const { before, after, counts } of intervals) {
      series.addRow([checkedCell(before), checkedCell(after), counts.changed, counts.added, counts.removed, counts.moved, counts.edited, counts.same, counts.review])
    }

    series.autoFilter = 'A1:I' + series.rowCount
  }

  for (const sheet of book.worksheets) {
    const heading = sheet.getRow(1)

    heading.height = 26
    heading.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    heading.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF153B69' } }
    heading.alignment = { vertical: 'middle' }
  }

  for (const item of items) {
    const values = (entry?: Entry) => checkedCell(item.fields.map(field => JSON.stringify(entry?.fields.get(field)) ?? '—').join('\n'))

    // ExcelJS의 문자열 셀을 사용해 식별자의 앞자리 0을 유지하고 수식은 실행하지 않는다.
    const row = list.addRow([
      checkedCell(item.key), changeLabel(item), checkedCell(item.reason), item.before?.row, item.after?.row, item.distance,
      checkedCell(item.fields.join('\n')), values(item.before), values(item.after),
    ])

    row.alignment = { wrapText: true, vertical: 'top' }
    row.getCell(2).font = { bold: true, color: { argb: 'FF' + changeTypes[item.kind].color.slice(1) } }
  }

  list.autoFilter = 'A1:I' + list.rowCount

  return new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
