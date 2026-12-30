import { compareFiles, countChanges, type Change } from './changes.ts'
import { keyValue, type Dataset, type Entry } from './input.ts'
import { orderPeriods, type DateOrder } from './periods.ts'

import type { SpatialIssue } from '../spatial-quality.ts'

export const maxPeriods = 60
export const maxRows = 50000
export const maxBytes = 20 * 1024 ** 2

export interface Frame {
  data: Dataset
  label: string
  field: string
}

export interface TimelineFile extends Frame {
  id: number
  size: number
  projection?: string
}

export interface Period {
  before: string
  after: string
  ignored?: string[]
}

export interface IntervalSummary {
  before: string
  after: string
  counts: ReturnType<typeof countChanges>
}

export function summarizeIntervals(frames: Frame[], anchor: 'previous' | 'start', tolerance: number, ignored: string[]): IntervalSummary[] {
  return frames.slice(1).map((after, index) => {
    const before = frames[anchor === 'start' ? 0 : index]!
    const counts = countChanges(changesAt(before, after, tolerance, ignored))

    return { before: before.label, after: after.label, counts }
  })
}

export function timeline(files: TimelineFile[], timeField: string, format: DateOrder = 'auto'): Frame[] {
  const first = files[0]

  if (!first || files.some(item => !item.field)) throw new Error('각 파일의 식별자를 선택하세요.')

  if (files.length > 1) {
    const frames = files.map(({ label, data, field }) => ({ label: label.trim(), data, field }))

    if (frames.some(frame => !frame.label) || new Set(frames.map(frame => frame.label)).size !== frames.length) {
      throw new Error('시점 이름은 비워 두거나 중복해서 사용할 수 없습니다. 이름을 수정하세요.')
    }

    return frames
  }

  if (!timeField || first.field === timeField) throw new Error('식별자와 다른 시점 열을 선택하거나 파일을 더 넣어 주세요.')
  const groups = new Map<string, Entry[]>()

  for (const entry of first.data.rows) {
    const label = keyValue(entry, timeField)

    if (!label) throw new Error('원본 순번 ' + entry.row + '의 시점 값이 비어 있거나 문자·정수가 아닙니다.')
    const rows = groups.get(label) ?? []
    const fields = new Map(entry.fields)

    if (timeField.startsWith('p:')) fields.delete(timeField.slice(2))
    rows.push({ ...entry, fields })
    groups.set(label, rows)

    if (groups.size > maxPeriods) throw new Error('시점은 최대 ' + maxPeriods + '개입니다. 시점 열과 범위를 확인하세요.')
  }

  if (groups.size < 2) throw new Error('서로 다른 시점이 두 개 이상 있는 열을 선택하세요.')

  const rejected = new Map<string, SpatialIssue[]>()

  for (const issue of first.data.issues) {
    const label = keyValue(issue, timeField)

    if (!groups.has(label)) throw new Error('원본 순번 ' + issue.row + '의 시점을 확인하세요. 시점마다 정상 좌표가 하나 이상 필요합니다.')
    const items = rejected.get(label) ?? []

    items.push(issue)
    rejected.set(label, items)
  }

  const frames = Array.from(groups, ([label, rows]) => ({
    data: { ...first.data, rows, issues: rejected.get(label) ?? [] }, label, field: first.field,
  }))

  const result = orderPeriods(frames, format)

  if (result.problem) throw new Error(result.problem)

  return result.ordered
}

// 첫 시점은 원본 항목 그대로 보여 준다. 비교 대상이 생기기 전에는 추가·삭제로 세지 않는다.
export function changesAt(before: Frame | undefined, after: Frame, tolerance: number, ignored: string[] = []): Change[] {
  if (before) return compareFiles(before.data, after.data, before.field, after.field, tolerance, new Set(ignored))

  return after.data.rows.map(entry => ({
    key: keyValue(entry, after.field), after: entry, before: undefined,
    kind: 'initial', distance: null, fields: [], reason: '',
  }))
}

export function timelineExtent(frames: Frame[]) {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity

  for (const frame of frames) {
    for (const item of frame.data.rows) {
      const numbers = item.geometry.coordinates.flat(3)

      for (let i = 0; i < numbers.length; i += 2) {
        const x = numbers[i]!, y = numbers[i + 1]!

        west = Math.min(west, x)
        east = Math.max(east, x)
        south = Math.min(south, y)
        north = Math.max(north, y)
      }
    }
  }

  return [west, south, east, north]
}
