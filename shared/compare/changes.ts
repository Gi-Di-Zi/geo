import { getDistance } from 'ol/sphere.js'
import type { JSONType } from 'zod/mini'
import { keyValue, type Dataset, type Entry, type Geometry } from './input.ts'

export const changeTypes = {
  added: { title: '추가', color: '#08794E' },
  removed: { title: '삭제', color: '#C32F3D' },
  moved: { title: '위치·형상', color: '#B55300' },
  edited: { title: '속성', color: '#1D5BD6' },
  review: { title: '확인 필요', color: '#7140A0' },
  same: { title: '동일', color: '#546475' },
  initial: { title: '첫 시점', color: '#235b99' },
}

export type ChangeType = keyof typeof changeTypes

export interface Change {
  key: string
  before: Entry | undefined
  after: Entry | undefined
  kind: ChangeType
  fields: string[]
  distance: number | null
  reason: string
}

// 같은 다각형의 꼭짓점 시작 위치와 순서가 달라도 같은 경계로 본다.
function ringKey(ring: [number, number][]) {
  const points = ring.slice(0, -1).map(pair => pair.join(','))
  const first = points.reduce((best, point, i) => point < points[best]! ? i : best, 0)
  const ordered = points.slice(first).concat(points.slice(0, first))
  const forward = ordered.join(';')
  const reverse = [ordered[0], ...ordered.slice(1).reverse()].join(';')

  return forward < reverse ? forward : reverse
}

function boundary(polygon: [number, number][][]) {
  return [ringKey(polygon[0]!), ...polygon.slice(1).map(ringKey).sort()].join('|')
}

function geometryKey(g: Geometry) {
  switch (g.type) {
    case 'Polygon': return boundary(g.coordinates)
    case 'MultiPolygon': return JSON.stringify(g.coordinates.map(boundary).sort())
    case 'MultiPoint':
    case 'MultiLineString': return JSON.stringify(g.coordinates.map(part => JSON.stringify(part)).sort())
    default: return JSON.stringify(g.coordinates)
  }
}

function stable(value: JSONType): string {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'

  if (value instanceof Object) {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key]!)).join(',') + '}'
  }

  return JSON.stringify(value)
}

function changedFields(before: Entry, after: Entry, oldKey: string, newKey: string, ignored: Set<string>) {
  const fields = new Set([...before.fields.keys(), ...after.fields.keys()])

  return [...fields].filter(name => {
    if (ignored.has(name)) return false
    const a = 'p:' + name === oldKey ? undefined : before.fields.get(name)
    const b = 'p:' + name === newKey ? undefined : after.fields.get(name)

    if (a === undefined || b === undefined) return a !== b

    return stable(a) !== stable(b)
  })
}

function indexByKey(data: Dataset, field: string) {
  const index = new Map<string, Entry[]>()

  for (const item of data.rows) {
    const key = keyValue(item, field)
    const rows = index.get(key)

    if (rows) rows.push(item)
    else index.set(key, [item])
  }

  return index
}

export function compareFiles(before: Dataset, after: Dataset, oldKey: string, newKey: string, tolerance: number, ignored = new Set<string>()) {
  const oldRows = indexByKey(before, oldKey), newRows = indexByKey(after, newKey)
  const changes: Change[] = []

  const invalid = new Set([
    ...before.issues.map(issue => keyValue(issue, oldKey)),
    ...after.issues.map(issue => keyValue(issue, newKey)),
  ])

  // 식별자가 없는 오류 행이 있으면 한쪽에만 남은 대상을 추가·삭제로 확정할 수 없다.
  const unknownId = invalid.has('')

  for (const key of new Set([...oldRows.keys(), ...newRows.keys()])) {
    const left = oldRows.get(key) ?? [], right = newRows.get(key) ?? []

    const uncertain = invalid.has(key) || (unknownId && (!left.length || !right.length))

    if (!key || left.length > 1 || right.length > 1 || uncertain) {
      const reason = !key ? '식별자 누락' : uncertain ? '좌표·도형 오류 항목 확인 필요' : '식별자 중복'
      const review: Change = { key, before: undefined, after: undefined, kind: 'review', fields: [], distance: null, reason }

      for (const before of left) changes.push({ ...review, before })

      for (const after of right) changes.push({ ...review, after })
      continue
    }

    const a = left[0], b = right[0]
    const row: Change = { key, before: a, after: b, kind: a ? 'removed' : 'added', fields: [], distance: null, reason: '' }

    if (a && b) {
      const g = a.geometry, h = b.geometry

      if (g.type === 'Point' && h.type === 'Point') row.distance = getDistance(g.coordinates, h.coordinates)
      const moved = row.distance !== null ? row.distance > tolerance : g.type !== h.type || geometryKey(g) !== geometryKey(h)

      row.fields = changedFields(a, b, oldKey, newKey, ignored)
      row.kind = moved ? 'moved' : row.fields.length ? 'edited' : 'same'
    }

    changes.push(row)
  }

  return changes
}

export function changeLabel(change: Change) {
  return changeTypes[change.kind].title + (change.kind === 'moved' && change.fields.length ? ' + 속성' : '')
}

export function matches(change: Change, filter: ChangeType | 'changes') {
  if (filter === 'changes') return change.kind !== 'initial' && change.kind !== 'same' && change.kind !== 'review'

  if (filter === 'edited') return change.fields.length > 0

  return change.kind === filter
}

export function countChanges(items: Change[]) {
  const result = { added: 0, removed: 0, moved: 0, edited: 0, same: 0, review: 0, initial: 0, changed: 0 }

  for (const item of items) {
    result[item.kind]++

    if (matches(item, 'changes')) result.changed++

    if (item.kind === 'moved' && matches(item, 'edited')) result.edited++
  }

  return result
}

export function locationText(entry: Entry | undefined) {
  if (!entry) return '—'
  const g = entry.geometry

  return g.type === 'Point' ? g.coordinates.join(', ') : g.type
}
