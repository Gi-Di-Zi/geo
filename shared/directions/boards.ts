import { z } from 'zod'
import type { Board } from './network.ts'
import type { LiveData, Train } from './arrivals.ts'

export const boardResponse = z.object({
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

export function busArrivals(input: z.infer<typeof boardResponse>, stop: string, checked: number): LiveData {
  const { resultList } = input.ResponseVO.data
  const buses = []

  for (const row of resultList) {
    const result = busRow.safeParse(row)

    if (!result.success) continue
    const item = result.data

    if (String(item.stnid) !== stop || checked - item.mktm > 120000 || item.mktm > checked + 30000) continue
    const messages = []

    for (const value of [item.avgs1, item.avgs2]) {
      const message = value?.split('[')[0]?.trim()

      if (!message) continue
      const minutes = message.match(/^(\d+)분/)

      if (minutes) messages.push(Number(minutes[1]) ? minutes[1] + '분 후' : '곧 도착')
      else if (message.includes('곧 도착') || /^\d+초/.test(message)) messages.push('곧 도착')
      else messages.push(message)
    }

    if (messages.length) buses.push({ line: item.rtnm, order: item.ord, direction: item.adirection ?? '', messages })
  }

  return { kind: 'bus', checked, buses }
}

const trainRow = z.object({
  subwayId: z.int(), arvlDt: z.number(), updnLineSe: z.union([z.literal(0), z.literal(1)]),
  statnNm: z.string().trim().min(1).max(60), trainLineNm: z.string().trim().min(1).max(60),
  trainSttus: z.enum(['진입', '도착', '출발', '전역출발']), directAt: z.literal(0),
})

function track(line: number, destination: string, direction: number) {
  if (line === 1002) {
    if (destination === '성수지선') return 3

    if (destination === '신설동') return 4

    if (destination === '까치산') return 5

    if (destination === '신도림지선') return 6
  }

  return direction
}

export function railPositions(input: z.infer<typeof boardResponse>, line: number, checked: number): LiveData {
  const trains: Train[] = []

  for (const row of input.ResponseVO.data.resultList) {
    const result = trainRow.safeParse(row)

    if (!result.success) continue
    const item = result.data

    if (item.subwayId !== line || checked - item.arvlDt > 180000 || item.arvlDt > checked + 30000) continue
    const terminal = item.trainLineNm.replace('성수지선', '성수').replace('신도림지선', '신도림')

    trains.push({
      track: track(line, item.trainLineNm, item.updnLineSe),
      observed: item.arvlDt, station: item.statnNm, status: item.trainSttus, destination: terminal + '행',
    })
  }

  return { kind: 'rail', checked, trains }
}

export function boardKey(board: Board) {
  if (board.kind === 'bus' && /^\d{9}$/.test(board.stopId)) return 'selectBusArrive.do?stopId=' + board.stopId

  if (board.kind === 'rail' && /^[1-9]호선$/.test(board.line)) return 'selectLcByRoute.do?subwayId=100' + board.line[0]
  throw new Error('지원하지 않는 노선 또는 정류소')
}

async function readBoard(board: Board, key: string) {
  const response = await fetch('https://bus.go.kr/sbus/bus/' + key, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    cache: 'no-store', signal: AbortSignal.timeout(8000),
  })

  if (!response.ok) throw new Error('실시간 정보 조회 실패')
  const input = boardResponse.parse(await response.json())
  const now = Date.now()

  return board.kind === 'bus' ? busArrivals(input, board.stopId, now) : railPositions(input, 1000 + Number(board.line[0]), now)
}

// 같은 정류소나 호선의 동시 요청은 합친다. 실패 후에는 바로 다시 조회할 수 있다.
const boards = new Map<string, { expires: number; result: Promise<LiveData> }>()

export function loadBoard(board: Board, force = false) {
  const key = boardKey(board)
  const now = Date.now()
  const cached = boards.get(key)

  if (!force && cached && cached.expires > now) return cached.result

  for (const [id, entry] of boards) {
    if (entry.expires <= now) boards.delete(id)
  }

  const entry = { expires: now + 25000, result: readBoard(board, key) }

  boards.set(key, entry)
  entry.result.catch(() => {
    if (boards.get(key) === entry) boards.delete(key)
  })

  return entry.result
}
