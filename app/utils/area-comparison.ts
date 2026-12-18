import { popularityRanks } from '../../shared/directions/transit.ts'
import type { District } from '../../shared/directions/network.ts'
import type { RegionalTable } from '../../shared/directions/regions.ts'

export type Metric = 'satisfaction' | 'rent' | 'employers' | 'shops' | 'popularity'

export const metrics = {
  satisfaction: { name: '주거 만족도', unit: '점', upper: '높음', lower: '낮음' },
  rent: { name: '월세', unit: '만 원', upper: '초과', lower: '이하' },
  employers: { name: '10인 이상 사업체', unit: '곳', upper: '많음', lower: '적음' },
  shops: { name: '외식업 점포', unit: '곳', upper: '많음', lower: '적음' },
  popularity: { name: '상권 인기', unit: '점', upper: '높음', lower: '낮음' },
}

const nationalMetrics = {
  satisfaction: { ...metrics.satisfaction, unit: '%' },
  rent: { name: '월세 이하 비율', unit: '%', upper: '높음', lower: '낮음' },
  employers: metrics.employers,
  shops: { ...metrics.shops, name: '숙박·음식점업' },
  popularity: { ...metrics.popularity, name: '외지인 방문', unit: '명' },
}

export function nationalScale(table: RegionalTable, metric: Metric, limit: number) {
  const values = new Map<string, number>()

  for (const [id, row] of Object.entries(table)) {
    const value = metric === 'rent' ? row.rentShares?.[limit] : metric === 'popularity' ? row.visitors : row[metric]

    if (value !== undefined) values.set(id, value)
  }

  const spec = metric === 'rent' ? { ...nationalMetrics.rent, name: '월세 ' + limit + '만 원 이하 비율' } : nationalMetrics[metric]
  const reference = metric === 'rent' || metric === 'satisfaction' ? '전국 시도별' : '전국 시군구별'

  return comparison(values, [...values.values()], spec, reference, Object.keys(table).length)
}

export function areaScale(areas: Record<string, District>, metric: Metric, budget?: number) {
  const districts = Object.values(areas)
  const ranks = popularityRanks(metric === 'popularity' ? districts : [])
  const values = new Map<string, number>()

  for (const [code, area] of Object.entries(areas)) {
    if (metric === 'popularity') {
      const rank = area.social && ranks.get(area.social)

      // 세 지표의 평균 순위를 0~100점으로 환산한다. 동점이면 같은 점수다.
      if (rank !== undefined) values.set(code, Math.round(100 * (1 - rank / (3 * Math.max(1, ranks.size - 1)))))
    } else {
      const value = metric === 'rent' ? area.rent?.monthly : metric === 'shops' ? area.social?.shops : area[metric]

      if (value !== undefined) values.set(code, value)
    }
  }

  const samples = metric === 'satisfaction' ? new Map(districts.map(d => [d.borough, d.satisfaction])) : values
  const reference = metric === 'satisfaction' ? '서울 25개 구' : '서울 동별'

  return comparison(values, [...samples.values()], metrics[metric], reference, districts.length, metric === 'rent', budget)
}

function comparison(values: Map<string, number>, samples: number[], spec: typeof metrics.rent, region: string, total: number, cheaper = false, budget?: number) {
  const sorted = samples.sort((a, b) => a - b)
  const median = ((sorted[Math.floor((sorted.length - 1) / 2)] ?? 0) + (sorted[Math.floor(sorted.length / 2)] ?? 0)) / 2
  const custom = cheaper && budget !== undefined && Number.isInteger(budget) && budget > 0
  const cutoff = custom ? budget : median
  const format = (n: number, unit = spec.unit) => n.toLocaleString('ko-KR', { maximumFractionDigits: 3 }) + unit
  const reference = (custom ? '상한 ' : region + ' 중앙값 ') + format(cutoff)
  // 중앙값 양쪽을 세 구간씩 나눈다. 같은 값은 동점으로 두고, 월세 상한은 입력 금액에 고정한다.
  const quantile = (part: number) => sorted[Math.floor(sorted.length * part / 6)] ?? cutoff
  const cuts = custom ? [.75, .9, 1.1, 1.25].map(n => n * cutoff) : [1, 2, 4, 5].map(quantile)
  const positions = new Map<number, number>()

  for (const [i, value] of sorted.entries()) {
    if (!cheaper || !positions.has(value)) positions.set(value, cheaper ? i + 1 : sorted.length - i)
  }

  function level(value: number, lower: boolean) {
    if (lower) return value < cuts[0]! ? 0 : value < cuts[1]! ? 1 : 2

    return value > cuts[3]! ? 5 : value > cuts[2]! ? 4 : 3
  }

  function read(code: string) {
    const value = values.get(code)

    if (value === undefined) return { band: 'unknown', value: '자료 없음', label: '자료 없음', level: -1 } as const
    const lower = cheaper ? value <= cutoff : value < cutoff
    const diff = Math.round((value - cutoff) * 1000) / 1000
    const difference = diff === 0 ? '동일' : (diff > 0 ? '+' : '−') + format(Math.abs(diff), spec.unit === '%' ? '%p' : spec.unit)

    return {
      band: lower ? 'lower' : 'upper', value: format(value), label: lower ? spec.lower : spec.upper,
      level: level(value, lower), difference, rank: positions.get(value),
    } as const
  }

  return { read, reference, spec, cutoff, cheaper, count: sorted.length, missing: values.size < total }
}

// 같은 구의 모든 동에 붙은 만족도를 자치구당 한 번만 집계한다.
export function boroughScale(districts: Record<string, District>, boroughs: Record<string, { shops: number; visitors: number }>, metric: 'satisfaction' | 'shops' | 'popularity') {
  const values = new Map<string, number>()

  for (const { borough, satisfaction } of Object.values(districts)) {
    const stats = boroughs[borough]

    if (!stats) throw new Error('서울 자치구 통계 누락')
    values.set(borough, metric === 'satisfaction' ? satisfaction : metric === 'shops' ? stats.shops : stats.visitors)
  }

  const spec = metric === 'satisfaction' ? metrics.satisfaction : nationalMetrics[metric]

  return comparison(values, [...values.values()], spec, '서울 25개 구', values.size)
}
