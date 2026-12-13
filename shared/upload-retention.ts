/** 공개 변환 작업을 정리할 때 적용하는 시간. 최초 다운로드가 끝나도 완료 기준 기한을 연장하지 않는다. */
export const RESULT_MINUTES = 30
export const DOWNLOAD_GRACE_MINUTES = 10

export function temporaryUploadNotice(graceMinutes: number, resultMinutes: number) {
  return `원본과 결과는 첫 다운로드 완료 ${graceMinutes}분 후 또는 변환 완료 ${resultMinutes}분 후 중 이른 시점부터 삭제 대상이 됩니다. 결과는 바로 내려받으세요.`
}

export const publicUploadNotice = temporaryUploadNotice(DOWNLOAD_GRACE_MINUTES, RESULT_MINUTES)
