import { easeOut } from 'ol/easing.js'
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

export function mapZoom(view: View, motion: () => boolean) {
  let pending: { zoom: number; direction: number } | undefined

  function cancel() {
    pending = undefined
    view.cancelAnimations()
  }

  function zoom(delta: number, anchor?: Coordinate) {
    const current = view.getZoom()

    if (current === undefined || !delta) return
    const direction = Math.sign(delta)
    // 같은 방향은 아직 도달하지 않은 단계까지 누적하고 반대 방향은 현재 화면에서 즉시 시작한다.
    const start = view.getAnimating() && pending?.direction === direction ? pending.zoom : current
    const target = { zoom: view.getConstrainedZoom(start + delta) ?? current, direction }

    cancel()
    pending = target
    view.animate({ zoom: target.zoom, anchor, duration: motion() ? 135 : 0, easing: easeOut }, () => {
      if (pending === target) pending = undefined
    })
  }

  return { zoom, cancel }
}
