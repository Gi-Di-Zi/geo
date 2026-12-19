import { z } from 'zod'
import { coordinates, type Place } from '../../shared/directions/network.ts'
import { toLonLat } from 'ol/proj.js'
import { getCenter } from 'ol/extent.js'
import { placeSymbol } from './map-symbols.ts'
import { Fill, Stroke, Style, Text } from 'ol/style.js'
import type { FeatureLike } from 'ol/Feature.js'
import type View from 'ol/View.js'
import type VectorTile from 'ol/VectorTile.js'
import MVT from 'ol/format/MVT.js'
import VectorTileLayer from 'ol/layer/VectorTile.js'
import VectorTileSource from 'ol/source/VectorTile.js'
import { ATTRIBUTION } from 'ol/source/OSM.js'

const area = (color: string) => new Style({ fill: new Fill({ color }) })
const line = (color: string, width: number, zIndex = 1) => new Style({ stroke: new Stroke({ color, width }), zIndex })
const water = area('#a6d6f5'), park = area('#c8e6c4'), building = area('#e3e6e9'), campus = area('#e8e4ef')
const stream = line('#a6d6f5', 2)
const arterialLine = [line('#e7cd98', 3.5, 3), line('#ffedbd', 2.5, 4)]
const mainRoad = [line('#e3cb97', 6, 3), line('#fff0bd', 4.5, 4)]
const road = [line('#d4dce3', 4), line('#fff', 2.5, 2)]
const minor = line('#fff', 1.5)
const rail = new Style({ stroke: new Stroke({ color: '#a8afba', width: 1.4, lineDash: [5, 3] }) })
const places = new Set(['park', 'forest', 'wood', 'grass', 'meadow', 'recreation_ground', 'garden', 'pitch', 'nature_reserve', 'cemetery'])
const arterial = new Set(['motorway', 'trunk', 'primary', 'secondary'])
const local = new Set(['tertiary', 'residential', 'unclassified', 'living_street'])
const landmark = new Set(['hospital', 'university', 'townhall', 'theatre', 'museum', 'attraction', 'library', 'stadium', 'arts_centre', 'mall'])

const koreanName = z.string()

export function placeName(feature: FeatureLike) {
  const value: unknown = feature.get('name_ko') || feature.get('name')

  if (!value) return ''
  const result = koreanName.safeParse(value)

  return result.success && /[가-힣]/.test(result.data) ? result.data : ''
}

const stops = new Map([
  ['library', '도서관'], ['museum', '박물관'], ['gallery', '미술관'], ['arts_centre', '문화센터'],
  ['theatre', '공연장'], ['attraction', '명소'], ['viewpoint', '전망대'], ['monument', '기념물'],
  ['park', '공원'], ['garden', '정원'], ['shelter', '쉼터'], ['picnic_site', '피크닉장'], ['cafe', '카페'],
])

function walkingLandmark(feature: FeatureLike): Place | undefined {
  if (feature.get('layer') !== 'pois') return
  const category = feature.get('amenity') || feature.get('leisure') || feature.get('tourism') || feature.get('historic')
  const detail = stops.get(category)

  if (!detail) return
  const name = placeName(feature)
  const geometry = feature.getGeometry()

  if (!name || !geometry || geometry.getType() !== 'Point') return
  const point = coordinates.safeParse(toLonLat(getCenter(geometry.getExtent())))

  if (point.success) return { name, detail, point: point.data }
}

// 지도에서 본 타일만 쓴다. 산책을 열기 전에는 타일의 수명을 늘리거나 장소를 검색하지 않는다.
export function walkPlaces() {
  const recent = new Map<string, WeakRef<VectorTile<FeatureLike>> | Place[]>()

  function remember(tile: VectorTile<FeatureLike>) {
    if (tile.getTileCoord()[0] !== 14) return false
    const key = tile.getTileCoord().join('/')

    recent.delete(key)
    recent.set(key, new WeakRef(tile))

    if (recent.size > 24) recent.delete(recent.keys().next().value!)

    return true
  }

  function read() {
    const result: Place[] = []

    for (const [key, item] of recent) {
      if (Array.isArray(item)) {
        result.push(...item)
        continue
      }

      const found: Place[] = []

      for (const feature of item.deref()?.getFeatures() ?? []) {
        const place = walkingLandmark(feature)

        if (place) found.push(place)
      }

      recent.set(key, found)
      result.push(...found)
    }

    return result
  }

  return { remember, read }
}

function label(text: string, color: string, size: number, onLine = false) {
  return new Text({
    text, font: '600 ' + size + 'px "IBM Plex Sans KR", sans-serif', placement: onLine ? 'line' : 'point',
    fill: new Fill({ color }), stroke: new Stroke({ color: '#ffffffeb', width: 3 }), padding: [3, 4, 3, 4],
  })
}

function draw(feature: FeatureLike, resolution: number, showPlaces: boolean) {
  const kind = feature.get('kind')
  const layer = feature.get('layer')

  switch (layer) {
    case 'ocean':
    case 'water_polygons': return water
    case 'water_lines': return stream
    case 'buildings': return resolution < 5 ? building : undefined
    case 'land':
    case 'sites':
      if (places.has(kind)) return park

      if (kind === 'school' || kind === 'university' || kind === 'hospital') return campus

      return
    case 'streets':
      if (feature.get('rail')) return kind === 'subway' ? undefined : rail

      if (arterial.has(kind)) return resolution > 9 ? arterialLine : mainRoad

      if (local.has(kind)) return resolution < 15 ? road : minor

      return resolution < 4 ? minor : undefined
    case 'pois': {
      if (!showPlaces) return
      const category = feature.get('amenity') || feature.get('tourism') || feature.get('shop') || feature.get('leisure')

      if (!category || (resolution > 2.5 && !landmark.has(category))) return
      const name = placeName(feature)

      if (!name || name.length > 22) return
      const text = label(name, '#5e437e', 12)

      text.setOffsetY(-19)

      return new Style({ image: placeSymbol(category, Boolean(feature.get('shop'))), text, zIndex: 5 })
    }
  }
}

function drawName(feature: FeatureLike, resolution: number) {
  const layer = feature.get('layer')
  const street = layer === 'street_labels'

  if (!street && layer !== 'place_labels') return
  const kind = feature.get('kind')

  if (street && !arterial.has(kind) && (resolution > 4 || !local.has(kind))) return
  const name = placeName(feature)

  if (name) return new Style({ text: label(name, street ? '#647481' : '#536878', street ? 11 : 14, street), zIndex: 6 })
}

export function directionsBase(view: View, showPlaces: () => boolean) {
  const source = new VectorTileSource({
    url: 'https://vector.openstreetmap.org/shortbread_v1/{z}/{x}/{y}.mvt',
    maxZoom: 14, attributions: ATTRIBUTION, attributionsCollapsible: false,
    format: new MVT({ layers: ['land', 'sites', 'buildings', 'streets', 'street_labels', 'place_labels', 'water_lines', 'water_polygons', 'ocean', 'pois'] }),
  })

  const base = new VectorTileLayer({
    source, zIndex: -1, background: '#f1f3f5', declutter: 'labels',
    style: (feature, resolution) => draw(feature, resolution, showPlaces()),
  })
  // 배경과 타일을 공유한다. 이동 중 도로명 배치만 쉬고 지형·장소와 경로는 유지한다.

  const names = new VectorTileLayer({ source, zIndex: -1, renderMode: 'vector', declutter: 'labels', style: drawName })

  function syncNames() {
    names.setVisible(!view.getInteracting() && !view.getAnimating())
  }

  syncNames()
  view.on('change', syncNames)

  return { base, names, source, disconnect: () => view.un('change', syncNames) }
}
