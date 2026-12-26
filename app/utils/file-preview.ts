import { array, literal, minLength, never, object, optional, union } from 'zod/mini'
import { geometry, readCoordinateTable } from '#shared/spatial-file'
import type { FormatSpec } from '#shared/types'

// 원본 속성, 외부 스타일, 좌표계 지정은 뷰어에 전달하지 않는다.
const feature = object({ type: literal('Feature'), geometry })
const geoData = union([object({ type: literal('FeatureCollection'), features: array(feature).check(minLength(1)) }), feature, geometry])

function csvPoints(source: string) {
  const { rows, x, y } = readCoordinateTable(source, 1024 ** 2)

  return {
    type: 'FeatureCollection',
    features: rows.filter(row => row.some(cell => cell.trim())).map(row => {
      const coords = [x, y].map(index => row[index]?.trim() ? Number(row[index]) : NaN)

      return { type: 'Feature', geometry: { type: 'Point', coordinates: coords } }
    }),
  }
}

export function prepareFilePreview(source: string, csv: boolean) {
  const data: unknown = csv ? csvPoints(source) : JSON.parse(source)

  object({ crs: optional(never()) }).parse(data)
  const parsed = geoData.parse(data)

  const features = parsed.type === 'FeatureCollection' ? parsed.features
    : parsed.type === 'Feature' ? [parsed] : [{ type: 'Feature', geometry: parsed }]

  if (features.length > 10000) throw new Error('원본 미리보기는 최대 1만 개까지 지원합니다.')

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

  const output = { type: 'FeatureCollection', features: features.map(item => ({ ...item, properties: {} })) }

  return { view, blob: new Blob([JSON.stringify(output)], { type: 'application/geo+json' }) }
}
