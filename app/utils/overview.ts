import { overviewFile, overviewSchema } from '#shared/seoul-example'

export async function loadOverview() {
  const url = useRuntimeConfig().app.baseURL + overviewFile
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) })

  if (!response.ok) throw new Error('자치구 자료를 읽을 수 없습니다.')

  return overviewSchema.parse(await response.json())
}
