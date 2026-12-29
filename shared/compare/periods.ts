import { iso } from 'zod/mini'

export type DateOrder = 'auto' | 'mdy' | 'dmy'

const calendar = iso.date()
const names = new Intl.Collator('ko', { numeric: true })
const yearLast = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/
const filePrefix = /^.*[ _·](?=\d{4}(?:[./-]|\d{2}|년|$)|\d{1,2}[./-]\d{1,2}[./-]\d{4}$)/

export function byName(a: { label: string }, b: { label: string }) {
  return names.compare(a.label, b.label)
}

function dateKey(year: string, month: string, day: string) {
  const key = [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-')

  return calendar.safeParse(key).success ? key : ''
}

// 날짜가 아닌 시점 이름은 숫자를 고려한 이름순으로 비교한다.
function readPeriod(value: string) {
  const label = value.trim().replace(filePrefix, '')
  const end = yearLast.exec(label)

  if (end) return {
    mdy: dateKey(end[4]!, end[1]!, end[3]!),
    dmy: dateKey(end[4]!, end[3]!, end[1]!),
  }

  const start = /^(\d{4})[./-](\d{1,2})(?:[./-](\d{1,2}))?$/.exec(label)
    ?? /^(\d{4})년\s*(\d{1,2})월(?:\s*(\d{1,2})일)?$/.exec(label)
    ?? /^(\d{4})(\d{2})(\d{2})?$/.exec(label)

  if (start) {
    const key = dateKey(start[1]!, start[2]!, start[3] ?? '1')

    return { mdy: key, dmy: key }
  }

  if (/^\d{4}$/.test(label)) return { mdy: label, dmy: label }
}

// 같은 열의 12/31과 01/02를 각각 다른 형식으로 해석하지 않는다.
export function orderPeriods<T extends { label: string }>(items: T[], format: DateOrder = 'auto') {
  const dated = []

  for (const item of items) {
    const date = readPeriod(item.label)

    if (!date) {
      const months = items.every(entry => /^(?:0?[1-9]|1[0-2])월$/.test(entry.label.trim()))

      return { ordered: [...items].sort(byName), chronological: months, needsOrder: false, problem: '' }
    }

    dated.push({ item, date })
  }

  const needsOrder = dated.some(({ date }) => date.mdy !== date.dmy)
  const mdy = dated.every(({ date }) => date.mdy)
  const dmy = dated.every(({ date }) => date.dmy)
  const order = format === 'auto' ? (mdy ? 'mdy' : 'dmy') : format
  let problem = ''

  if (format === 'auto' && mdy && dmy && needsOrder) {
    problem = '월과 일을 구분할 수 없습니다. 날짜 형식을 선택하세요.'
  } else if (order === 'mdy' ? !mdy : !dmy) {
    problem = '날짜가 올바르지 않거나 형식이 섞여 있습니다. 날짜와 월·일 순서를 확인하세요.'
  }

  if (problem) return { ordered: items, chronological: false, needsOrder, problem }

  dated.sort((a, b) => names.compare(a.date[order], b.date[order]))

  return { ordered: dated.map(entry => entry.item), chronological: true, needsOrder, problem }
}
