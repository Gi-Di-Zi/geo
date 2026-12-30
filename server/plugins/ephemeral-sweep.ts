// 공개 배포의 업로드 정리: 내려받은 뒤·시간이 지난 원본·결과를 지운다 (server/utils/ephemeral.ts). 로컬 실행에서는 돌지 않는다.
// 지울 때는 변환 잠금을 바로 잡을 수 있을 때만(배포·백업·변환 중이면 다음 차례로), 이 작업자가 뜨기 전부터 있던 항목은 한동안 남긴다
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Job } from '#shared/types'

// 재시작 전 대기열은 재실행하지 않는다. 대기 표시가 있는 작업만 종료해 기존 결과와 실행 중인 작업은 건드리지 않는다.
async function closeOldQueue() {
  const folders = await readdir(JOBS_DIR, { withFileTypes: true }).catch(() => [])

  for (const folder of folders) {
    if (!folder.isDirectory() || !/^[0-9a-f-]{36}$/.test(folder.name)) continue
    const dir = join(JOBS_DIR, folder.name)
    const job: Job | null = await readFile(join(dir, 'job.json'), 'utf8').then(JSON.parse).catch(() => null)

    if (job?.waiting && job.id === folder.name) await markInterrupted(dir, '서버 재시작으로 대기가 끝났습니다. 파일을 다시 올려 주세요.')
  }
}

export default defineNitroPlugin(async nitro => {
  if (conversionConfigured()) await closeOldQueue()

  if (!ephemeralUploads()) return
  const startedAt = Date.now()
  const remove = lockedRemove(join(JOBS_DIR, '.conversion.lock'))
  let busy = false

  const sweep = async () => {
    if (busy) return
    busy = true

    try {
      await sweepEphemeral(JOBS_DIR, join(uploadDataRoot(), 'stage'), Date.now(), { remove, startedAt })
    } catch (e) {
      console.error('업로드 정리 오류:', e)
    } finally {
      busy = false
    }
  }

  const timer = setInterval(sweep, 60_000)

  timer.unref()
  void sweep()
  nitro.hooks.hook('close', () => clearInterval(timer))
})
