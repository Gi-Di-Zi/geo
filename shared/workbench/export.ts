import { status, type Entry, type Session } from './table.ts'

function quote(value: string) {
  // 스프레드시트에서 사용자 입력을 수식으로 실행하지 않도록 한다.
  const escape = /^\s*[=+@-]/.test(value) && !/^[+-]?\d+(\.\d+)?$/.test(value)

  return '"' + (escape ? "'" : '') + value.replaceAll('"', '""') + '"'
}

export function report(s: Session, rows: Entry[], distances: Map<number, number>) {
  const headers = s.table[0]!
  const fields = ['원본 행', '검사 결과', '경도', '위도', '시군구', '기준 행', '거리(m)', '반경(m)', '반경 안']

  const extras = fields.map(field => {
    let key = 'Geo_' + field

    while (headers.some(h => h.trim() === key)) key = '_' + key

    return key
  })

  const data = rows.map(row => {
    const distance = distances.get(row.id)
    const inside = distance === undefined ? '' : distance <= s.radius ? '예' : '아니요'

    return [...headers.map((_, i) => row.cells[i] ?? ''), String(row.id + 2), status(row),
      String(row.point?.[0] ?? ''), String(row.point?.[1] ?? ''), row.region,
      s.center >= 0 ? String(s.center + 2) : '', distance?.toFixed(2) ?? '', String(s.radius), inside]
  })

  return '\uFEFF' + [[...headers, ...extras], ...data].map(row => row.map(quote).join(',')).join('\r\n')
}

export function collection(s: Session, rows: Entry[]) {
  const features = rows.flatMap(row => row.point ? [{
    type: 'Feature', id: row.id + 2, geometry: { type: 'Point', coordinates: row.point },
    properties: Object.fromEntries(s.columns.map(i => [s.table[0]![i]!, row.cells[i] ?? ''])),
  }] : [])

  return JSON.stringify({ type: 'FeatureCollection', features })
}

export function localMap(tool: string, s: Session) {
  const slot = '<script type="application/json" id="geo-snapshot"></script>'

  if (!tool.includes(slot)) throw new Error('도구를 가져오지 못했습니다. 새로고침 후 다시 시도하세요.')
  const payload = JSON.stringify(s).replaceAll('<', '\\u003c')

  return tool.replace(slot, () => slot.replace('</script>', () => payload + '</script>'))
}
