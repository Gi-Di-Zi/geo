// 미리보기가 열려 있지 않은 동안에도 같은 탭에서 기한을 적용한다.
export const storageKey = 'geo:workbench:1'
export const lifetime = 24 * 3600_000
const changed = 'geo-workbench-change'

export function persist(raw?: string) {
  if (raw) sessionStorage.setItem(storageKey, raw)
  else sessionStorage.removeItem(storageKey)

  window.dispatchEvent(new Event(changed))
}

export function observeExpiry() {
  let timer: number | undefined

  function check() {
    window.clearTimeout(timer)

    try {
      const raw = sessionStorage.getItem(storageKey)

      if (!raw) return
      const now = Date.now()
      const born = Number(JSON.parse(raw).born)
      const delay = born + lifetime - now

      if (Number.isSafeInteger(born) && born <= now && delay > 0) {
        timer = window.setTimeout(check, delay)

        return
      }

      sessionStorage.removeItem(storageKey)
    } catch {
      // 브라우저의 저장소 사용 차단은 지도 화면에서 안내한다.
    }
  }

  const events = [changed, 'pageshow', 'focus', 'visibilitychange']

  for (const event of events) window.addEventListener(event, check)
  check()

  return () => {
    window.clearTimeout(timer)

    for (const event of events) window.removeEventListener(event, check)
  }
}
