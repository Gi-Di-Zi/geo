import { popularityRanks } from '../../shared/directions/transit.ts'
import type { District } from '../../shared/directions/network.ts'

export type Metric = 'satisfaction' | 'rent' | 'employers' | 'shops' | 'popularity'

export const metrics = {
  satisfaction: { name: '주거 만족도', unit: '점', upper: '높음', lower: '낮음' },
  rent: { name: '월세', unit: '만 원', upper: '초과', lower: '이하' },
  employers: { name: '10인 이상 사업체', unit: '곳', upper: '많음', lower: '적음' },
  shops: { name: '외식업 점포', unit: '곳', upper: '많음', lower: '적음' },
  popularity: { name: '상권 인기', unit: '점', upper: '높음', lower: '낮음' },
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
  const sorted = [...samples.values()].sort((a, b) => a - b)
  const median = ((sorted[Math.floor((sorted.length - 1) / 2)] ?? 0) + (sorted[Math.floor(sorted.length / 2)] ?? 0)) / 2
  const custom = metric === 'rent' && budget !== undefined && Number.isInteger(budget) && budget > 0
  const cutoff = custom ? budget : median
  const spec = metrics[metric]
  const format = (n: number) => n.toLocaleString('ko-KR', { maximumFractionDigits: 3 }) + spec.unit
  const reference = (custom ? '상한 ' : metric === 'satisfaction' ? '서울 25개 구 중앙값 ' : '서울 동별 중앙값 ') + format(cutoff)
  // 중앙값 양쪽을 세 구간씩 나눈다. 같은 값은 동점으로 두고, 월세 상한은 입력 금액에 고정한다.
  const quantile = (part: number) => sorted[Math.floor(sorted.length * part / 6)] ?? cutoff
  const cuts = custom ? [.75, .9, 1.1, 1.25].map(n => n * cutoff) : [1, 2, 4, 5].map(quantile)
  const positions = new Map<number, number>()

  for (const [i, value] of sorted.entries()) {
    if (metric !== 'rent' || !positions.has(value)) positions.set(value, metric === 'rent' ? i + 1 : sorted.length - i)
  }

  function level(value: number, lower: boolean) {
    if (lower) return value < cuts[0]! ? 0 : value < cuts[1]! ? 1 : 2

    return value > cuts[3]! ? 5 : value > cuts[2]! ? 4 : 3
  }

  function read(code: string) {
    const value = values.get(code)

    if (value === undefined) return { band: 'unknown', value: '자료 없음', label: '자료 없음', level: -1 } as const
    const lower = metric === 'rent' ? value <= cutoff : value < cutoff
    const diff = value - cutoff
    const difference = diff === 0 ? '동일' : (diff > 0 ? '+' : '−') + format(Math.abs(diff))

    return {
      band: lower ? 'lower' : 'upper', value: format(value), label: lower ? spec.lower : spec.upper,
      level: level(value, lower), difference, rank: positions.get(value),
    } as const
  }

  return { read, reference, spec, cutoff, count: sorted.length, missing: values.size < districts.length }
}
