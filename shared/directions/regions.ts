// 국토교통부 주거실태조사 표 18의 월세 구간 상한(만 원).
export const rentLimits = [10, 15, 20, 25, 30, 35, 40, 50]

export const regions = {
  housing: { file: 'korea-housing-v1.json', count: 17 },
  business: { file: 'korea-business-v1.json', count: 229 },
  visits: { file: 'korea-visits-v1.json', count: 230 },
}

export type Coverage = keyof typeof regions

export type RegionalStats = {
  satisfaction?: number
  rentShares?: Record<number, number>
  employers?: number
  shops?: number
  workers?: number
  visitors?: number
}

export type RegionalTable = Record<string, RegionalStats>
