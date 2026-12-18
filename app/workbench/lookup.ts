import type { LinkBatch } from '../../shared/link/types.ts'
import { locate, type Entry, type Fix, type Session } from '../../shared/workbench/table.ts'

export function pending(s: Session, entries: Entry[]) {
  const groups = new Map<string, number[]>()

  for (const row of entries) {
    const value = row.cells[s.address]?.trim()

    if (row.point || !value) continue
    const ids = groups.get(value) ?? []

    ids.push(row.id)
    groups.set(value, ids)
  }

  return groups
}

export async function resolvePoints(s: Session, groups: Map<string, number[]>, signal: AbortSignal) {
  const rows = Array.from(groups.keys(), (value, i) => ({ id: String(i), original: {}, value }))

  if (!rows.length || rows.length > 20) throw new Error('한 번에 서로 다른 주소 또는 PNU를 1~20개까지 조회할 수 있습니다.')
  const options = { target: 'location', inputType: s.mode === 'pnu' ? 'pnu' : 'address', outputCrs: 'EPSG:4326', details: false }

  const response = await fetch('/api/link/resolve', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows, options }), signal,
  })

  if (!response.ok) throw new Error('주소 조회가 중단됐습니다. 입력값과 조회 한도를 확인하고 다시 시도하세요.')
  const result: LinkBatch = await response.json()
  const fixes: Session['fixes'] = {}

  for (const [i, ids] of Array.from(groups.values()).entries()) {
    const row = result.rows.find(item => item.inputId === String(i))
    let fix: Fix = { note: row?.status === 'needs_selection' ? '후보 확인 필요' : '조회 실패' }

    if (row?.status === 'ok') {
      if (row.output.location_method === 'region_representative') fix = { note: '구역 대표점 · 직접 확인' }
      else {
        fix = locate(row.output.longitude ?? '', row.output.latitude ?? '', 'EPSG:4326')

        if (fix.point) fix.note = '주소 대표점'
      }
    }

    for (const id of ids) fixes[id] = fix
  }

  return fixes
}
