import { packageLayers } from './geopackage.ts'
import { shpLayers } from './shapefile.ts'

export type VectorLayer = { label: string; projection: string; features: unknown[] } | { label: string; reason: string }

export async function vectorLayers(file: File, wasm?: string) {
  const layers = await (/\.gpkg$/i.test(file.name) ? packageLayers(file, wasm) : shpLayers(file))
  let bytes = 0

  return layers.map(layer => {
    if ('reason' in layer) return layer
    const data = new File([JSON.stringify({ type: 'FeatureCollection', features: layer.features })], layer.label + '.geojson', { type: 'application/geo+json' })

    bytes += data.size

    if (bytes > 20 * 1024 ** 2) throw new Error('변환한 레이어의 크기 합이 20MiB를 넘습니다. 레이어를 나눠 주세요.')

    if (data.size > 2 * 1024 ** 2 || layer.features.length > 10000) {
      return { label: layer.label, reason: '위경도 변환 후 레이어당 2MiB, 1만 개 항목까지 비교할 수 있습니다.' }
    }

    return { label: layer.label, projection: layer.projection, data }
  })
}
