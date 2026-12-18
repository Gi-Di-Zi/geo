import TopoJSON from 'ol/format/TopoJSON.js'
import VectorSource from 'ol/source/Vector.js'
import { fromLonLat } from 'ol/proj.js'
import raw from '../../scripts/reference/korea-business.topojson?raw'
import type { Position } from '../../shared/workbench/table.ts'

export function regions() {
  const features = new TopoJSON().readFeatures(raw, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' })
  const source = new VectorSource({ features, wrapX: false })

  function region(point: Position) {
    const list = source.getFeaturesAtCoordinate(fromLonLat(point))

    return list.length === 1 ? String(list[0]!.getId()) : ''
  }

  return { region, source }
}
