import type View from 'ol/View.js'
import type { Coordinate } from 'ol/coordinate.js'

// 한 눈금(보통 100px 또는 3줄)을 한 단계로 보고 트랙패드의 작은 입력은 그대로 누적한다.
export function wheelSteps(event: Pick<WheelEvent, 'deltaMode' | 'deltaY' | 'ctrlKey'>) {
  const amount = event.deltaY

  if (!amount) return 0

  if (event.deltaMode === 2) return -Math.sign(amount)
  const scale = event.deltaMode === 1 ? 3 : event.ctrlKey ? 60 : 100

  return -Math.sign(amount) * Math.min(Math.abs(amount) / scale, 2)
}

export function mapZoom(view: View, motion: () => boolean, frames: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'> = window) {
  let frame: number | undefined
  let target = 0
  let velocity = 0
  let previous = 0
  let anchor: Coordinate | undefined

  function stop() {
    if (frame === undefined) return
    frames.cancelAnimationFrame(frame)
    frame = undefined
    velocity = 0
    view.endInteraction(0)
  }

  function cancel() {
    stop()
    view.cancelAnimations()
  }

  function advance(now: number) {
    const current = view.getZoom()

    if (current === undefined || view.getAnimating()) return stop()
    // 줌 단계에서 임계 감쇠를 계산한다. 입력이 더 오면 남은 거리만 바뀌고 속도는 이어진다.
    const dt = Math.max(0, Math.min(48, now - previous)) / 1000
    const gap = target - current
    const rate = 28
    const decay = Math.exp(-rate * dt)
    const step = (rate * gap - velocity) * dt
    const remaining = (gap + step) * decay
    const done = Math.abs(remaining) < .001 || remaining * gap <= 0

    previous = now
    velocity = (velocity + rate * step) * decay
    view.adjustZoom(done ? gap : gap - remaining, anchor)

    if (done) stop()
    else frame = frames.requestAnimationFrame(advance)
  }

  function zoom(delta: number, point?: Coordinate) {
    const current = view.getZoom()

    if (current === undefined || !delta) return

    if (view.getAnimating()) cancel()
    const continuing = frame !== undefined && (target - current) * delta > 0

    if (!continuing) velocity = 0
    target = view.getConstrainedZoom((continuing ? target : current) + delta) ?? current
    anchor = point

    if (!motion() || target === current) {
      stop()
      view.adjustZoom(target - current, anchor)

      return
    }

    if (frame !== undefined) return
    view.beginInteraction()
    previous = performance.now()
    frame = frames.requestAnimationFrame(advance)
  }

  return { zoom, cancel, stop }
}
