import { fileLimit } from '../spatial-quality.ts'
import type { vectorLayers } from './vector.ts'

type Layers = Awaited<ReturnType<typeof vectorLayers>>

type Reply = { layers: Layers } | { reason: string }

// 사용자 파일과 SQLite는 브라우저의 전용 작업자에서만 연다. 파일마다 실행 시간과 메모리 수명을 제한한다.
export async function readVector(file: File) {
  if (!file.size || file.size > fileLimit) throw new Error('비어 있지 않은 2MiB 이하 파일을 선택하세요.')

  if (typeof window === 'undefined') return (await import('./vector.ts')).vectorLayers(file)
  const worker = new Worker(new URL('./vector-worker.ts', import.meta.url), { type: 'module' })
  const result = Promise.withResolvers<Layers>()
  const timeout = setTimeout(() => result.reject(new Error('파일을 읽는 시간이 오래 걸립니다. 레이어를 나눠서 다시 시도하세요.')), 30000)

  try {
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if ('reason' in data) result.reject(new Error(data.reason))
      else result.resolve(data.layers)
    }

    worker.onerror = () => result.reject(new Error('파일 읽기 도구를 불러오지 못했습니다. 새로고침 후 다시 시도하세요.'))
    worker.postMessage(file)

    return await result.promise
  } finally {
    clearTimeout(timeout)
    worker.terminate()
  }
}
