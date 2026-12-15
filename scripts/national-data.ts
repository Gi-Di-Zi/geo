import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { regions, rentLimits, type Coverage, type RegionalStats, type RegionalTable } from '../shared/directions/regions.ts'

const percent = z.number().min(0).max(100)
const count = z.int().positive()

function statistics(dataset: Coverage, row: number[]): RegionalStats {
  if (dataset === 'business') {
    const [employers, shops, workers] = z.tuple([count, count, count]).parse(row)

    return { employers, shops, workers }
  }

  if (dataset === 'visits') {
    const [visitors] = z.tuple([count]).parse(row)

    return { visitors }
  }

  const [satisfaction, ...bins] = z.array(percent).length(rentLimits.length + 2).parse(row)
  const total = bins.reduce((sum, n) => sum + n, 0)

  if (Math.abs(total - 100) > .3) throw new Error('월세 구간 합계가 다릅니다.')
  const rentShares: Record<number, number> = {}
  let cumulative = 0

  for (const [index, limit] of rentLimits.entries()) {
    cumulative += bins[index]!
    // 반올림된 비율을 합산하므로 마지막 구간은 공표된 50만 원 초과 비율의 여집합을 쓴다.
    rentShares[limit] = Math.round((limit === 50 ? 100 - bins.at(-1)! : cumulative) * 10) / 10
  }

  return { satisfaction, rentShares }
}

export async function nationalData(dataset: Coverage) {
  const prefix = 'scripts/reference/korea-' + dataset
  const csv = await readFile(prefix + '.csv', 'utf8')
  const topology = JSON.parse(await readFile(prefix + '.topojson', 'utf8'))
  const geometries = z.array(z.object({ id: z.string() })).length(regions[dataset].count).parse(topology.objects.regions.geometries)
  const remaining = new Set(geometries.map(feature => feature.id))
  const values: RegionalTable = {}

  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const [name, ...cells] = line.split(',')

    if (!name || !remaining.delete(name) || cells.some(cell => !cell.trim())) throw new Error('전국 지표 중복 또는 경계 불일치 ' + line)
    values[name] = statistics(dataset, cells.map(Number))
  }

  if (remaining.size || Object.keys(values).length !== geometries.length) throw new Error('전국 지표 누락 ' + dataset)

  return { topology, values }
}
