import { changeLabel, type Change } from './changes.ts'
import type { Period } from './timeline.ts'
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
