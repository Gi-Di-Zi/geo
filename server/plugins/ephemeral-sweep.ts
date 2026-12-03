// 공개 배포의 업로드 정리: 내려받은 뒤·시간이 지난 원본·결과를 지운다 (server/utils/ephemeral.ts). 로컬 실행에서는 돌지 않는다.
// 지울 때는 변환 잠금을 바로 잡을 수 있을 때만(배포·백업·변환 중이면 다음 차례로), 이 작업자가 뜨기 전부터 있던 항목은 한동안 남긴다
import { join } from 'node:path'

export default defineNitroPlugin(nitro => {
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
