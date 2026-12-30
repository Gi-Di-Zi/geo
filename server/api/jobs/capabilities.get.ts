// 업로드 화면이 제공 방식 카드를 그릴 때 묻는다: 이 실행 환경이 48시간 임시 공간 서비스 발행을 허용하는지 (공개 배포는 파일만),
// 결과를 서버에 남기는지 (공개 배포는 내려받은 뒤·시간이 지나면 지움).
// 공개 배포에서도 작업자가 답한다(service: false). 응답이 없으면 화면은 서비스 미제공으로 본다
import { SERVICE_HOURS } from '#shared/conversion'
import { basemapKey, serveBasemapTile } from '../../services/basemap'

export default defineEventHandler(async event => {
  if ('basemap' in getQuery(event)) return serveBasemapTile(event)

  const configured = conversionConfigured()
  const headroom = configured ? await uploadHeadroom().catch(() => 0) : 0

  return {
    conversionConfigured: configured,
    queue: conversions.status,
    uploadBytes: Math.min(headroom, UPLOAD_LIMIT),
    vworld: !!basemapKey(),
    service: serviceEnabled(), serviceHours: SERVICE_HOURS, retention: fileRetention(),
    ephemeral: ephemeralUploads(), resultMinutes: RESULT_MINUTES, downloadGraceMinutes: DOWNLOAD_GRACE_MINUTES,
  }
})
