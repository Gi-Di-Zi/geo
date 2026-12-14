import { z } from 'zod'
import type { LiveData, Train } from '../../shared/directions/arrivals.ts'

export const busResponse = z.object({
  ResponseVO: z.object({
    code: z.literal(0),
    data: z.object({ resultList: z.array(z.unknown()).max(300) }),
  }),
})

const busRow = z.object({
  stnid: z.number().int(), ord: z.number().int(), rtnm: z.string().trim().min(1).max(40),
  adirection: z.string().max(80).nullish(), mktm: z.number(),
  avgs1: z.string().max(60).nullish(), avgs2: z.string().max(60).nullish(),
})

export function busArrivals(input: z.infer<typeof busResponse>, stop: string, checked: number): LiveData {
  const { resultList } = input.ResponseVO.data
  const buses = []

  for (const row of resultList) {
    const result = busRow.safeParse(row)

    if (!result.success) continue
    const item = result.data

    if (String(item.stnid) !== stop || checked - item.mktm > 120000 || item.mktm > checked + 30000) continue
    const messages = []

    for (const value of [item.avgs1, item.avgs2]) {
      if (value?.trim()) messages.push(value.trim().replace('[0번째 전]', '').replace(/\[(\d+)번째 전\]/, ' · $1정류장 전'))
    }

    if (messages.length) buses.push({ line: item.rtnm, order: item.ord, direction: item.adirection ?? '', messages })
  }

  return { kind: 'bus', checked, buses }
}

// 공개 노선도에서 열차의 접근성 문구와 방면만 읽는다. HTML과 차량 식별자는 전달하지 않는다.
export function railPositions(html: string, line: string, checked: number): LiveData {
  if (!html.includes('class="' + line + 'line"')) throw new Error('노선도 확인 실패')
  const trains: Train[] = []
  const pattern = /class="T\w+?_[A-Z0-9]_([0-6])_v2 tip"\s+title="[^"<>]{1,25}열차\s+([^"<>]{1,45}?) (출발|도착|접근|이동) ([^"<>]{1,40})"/g

  for (const [, track, station, status, destination] of html.matchAll(pattern)) {
    trains.push({ track: Number(track), station: station!.trim(), status: status!, destination: destination!.trim() })
  }

  if (!trains.length && html.includes('열차  ')) throw new Error('운행 정보 형식 변경')

  return { kind: 'rail', checked, trains }
}

export const requestSchema = z.union([
  z.strictObject({ line: z.string().regex(/^[1-8]$/) }),
  z.strictObject({ stop: z.string().regex(/^\d{9}$/) }),
])

type Query = z.infer<typeof requestSchema>

async function readBoard(query: Query): Promise<LiveData> {
  const options = { signal: AbortSignal.timeout(5500), redirect: 'error' } as const

  if ('line' in query) {
    const response = await fetch('https://smss.seoulmetro.co.kr/traininfo/traininfoUserMap.do', {
      ...options, method: 'POST', body: new URLSearchParams({ line: query.line, isCb: '' }),
    })

    if (!response.ok) throw new Error('운행 정보 조회 실패')

    return railPositions(await response.text(), query.line, Date.now())
  }

  const response = await fetch('https://bus.go.kr/sbus/bus/selectBusArrive.do?stopId=' + query.stop, options)

  if (!response.ok) throw new Error('도착 정보 조회 실패')

  return busArrivals(busResponse.parse(await response.json()), query.stop, Date.now())
}

// 동일 정류소나 같은 노선의 요청은 합치고, 오류도 잠시 보관해 장애 시 재시도를 제한한다.
const boards = new Map<string, { expires: number; result: Promise<LiveData> }>()

export function loadBoard(query: Query) {
  const key = 'line' in query ? query.line : query.stop
  const now = Date.now()
  const cached = boards.get(key)

  if (cached && cached.expires > now) return cached.result

  for (const [id, entry] of boards) {
    if (entry.expires <= now) boards.delete(id)
  }

  if (boards.size >= 120) throw new Error('조회량 초과')
  const entry = { expires: now + 25000, result: readBoard(query) }

  boards.set(key, entry)
  entry.result.catch(() => { entry.expires = Date.now() + 5000 })

  return entry.result
}
