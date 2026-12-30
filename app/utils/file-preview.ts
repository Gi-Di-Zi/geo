import type { Entry } from '#shared/spatial-quality'
import type { FormatSpec } from '#shared/types'

// 선택한 위경도 도형만 미리보기로 전달한다.
export function prepareFilePreview(rows: Entry[]) {
  const features = rows.map(item => ({ type: 'Feature', geometry: item.geometry, properties: {} }))

  // 지도와 같은 웹 메르카토르 좌표로 범위를 계산해 좁은 화면에도 맞춘다.
  let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity
  const rad = Math.PI / 180

  for (const item of features) {
    const values = item.geometry.coordinates.flat(3)

    for (let i = 0; i < values.length; i += 2) {
      const x = values[i]! * rad, y = Math.asinh(Math.tan(values[i + 1]! * rad))

      left = Math.min(left, x)
      right = Math.max(right, x)
      bottom = Math.min(bottom, y)
      top = Math.max(top, y)
    }
  }

  const span = Math.max(right - left, top - bottom)

  const view: FormatSpec['view'] = {
    center: [(left + right) / (2 * rad), Math.atan(Math.sinh((top + bottom) / 2)) / rad],
    zoom: Math.max(0, Math.min(15, Math.log2(2 * Math.PI * Math.min(innerWidth, innerHeight) * 0.65 / (512 * span)))),
  }

  if (left < 124 * rad || right > 132 * rad || bottom < Math.asinh(Math.tan(33 * rad)) || top > Math.asinh(Math.tan(39 * rad))) {
    view.basemap = 'osm'
  }

  const output = { type: 'FeatureCollection', features }

  return { view, blob: new Blob([JSON.stringify(output)], { type: 'application/geo+json' }) }
}
