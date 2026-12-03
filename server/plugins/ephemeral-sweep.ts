// 공개 배포의 업로드 정리: 내려받은 뒤·시간이 지난 원본·결과를 지운다 (server/utils/ephemeral.ts). 로컬 실행에서는 돌지 않는다
import { join } from 'node:path'

export default defineNitroPlugin(nitro => {
  if (!ephemeralUploads()) return
  let busy = false

  const sweep = async () => {
    if (busy) return
    busy = true

    try {
      await sweepEphemeral(JOBS_DIR, join(uploadDataRoot(), 'stage'))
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
