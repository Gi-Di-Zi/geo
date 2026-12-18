<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import Map from 'ol/Map.js'
import View from 'ol/View.js'
import ScaleLine from 'ol/control/ScaleLine.js'
import Feature from 'ol/Feature.js'
import Point from 'ol/geom/Point.js'
import { circular } from 'ol/geom/Polygon.js'
import { fromLonLat, toLonLat } from 'ol/proj.js'
import VectorSource from 'ol/source/Vector.js'
import OSM from 'ol/source/OSM.js'
import VectorLayer from 'ol/layer/Vector.js'
import TileLayer from 'ol/layer/Tile.js'
import { Circle, Fill, Stroke, Style, Text } from 'ol/style.js'
import type { Entry, Position } from '../../shared/workbench/table.ts'
import type { regions } from './regions.ts'
import 'ol/ol.css'

const props = defineProps<{
  entries: Entry[]
  areas: ReturnType<typeof regions>
  center?: Entry
  radius: number
  inside: Set<number>
  roads: boolean
}>()

const emit = defineEmits<{ choose: [id: number]; place: [point: Position] }>()
const target = ref<HTMLDivElement>()
const view = new View({ center: fromLonLat([127.7, 36.3]), zoom: 6.8, maxZoom: 18 })
const dots = new VectorSource({ wrapX: false })
const ring = new VectorSource({ wrapX: false })
const base = new TileLayer({ source: new OSM(), visible: false })

const areas = new VectorLayer({
  source: props.areas.source,
  style: new Style({ fill: new Fill({ color: '#faf9f3' }), stroke: new Stroke({ color: '#b7c3bf', width: 1.2 }) }),
})

const points = new VectorLayer({ source: dots })
let map: Map | undefined

function dot(color: string, label = '') {
  const stroke = new Stroke({ color: '#fff', width: 2 })

  return new Style({
    zIndex: label ? 3 : 1,
    image: new Circle({ radius: label ? 8 : 5, fill: new Fill({ color }), stroke }),
    text: new Text({ text: label.slice(0, 28), offsetY: -22, font: 'bold 14px sans-serif', fill: new Fill({ color: '#16202a' }), stroke: new Stroke({ color: '#fff', width: 4 }) }),
  })
}

const other = dot('#53657a'), match = dot('#1164d4')

function draw() {
  ring.clear()
  dots.clear()

  if (props.center?.point) {
    const circle = circular(props.center.point, props.radius, 128).transform('EPSG:4326', 'EPSG:3857')

    ring.addFeature(new Feature(circle))
  }

  const features = props.entries.flatMap(row => {
    if (!row.point) return []
    const marker = new Feature(new Point(fromLonLat(row.point)))

    marker.setId(row.id)
    marker.setStyle(row.id === props.center?.id ? dot('#b83d0d', row.label) : props.inside.has(row.id) ? match : other)

    return [marker]
  })

  // 같은 위치의 점은 모두 표에 남긴다.
  dots.addFeatures(features)
}

function fit() {
  const extent = dots.getExtent()

  if (extent && Number.isFinite(extent[0])) view.fit(extent, { padding: [58, 44, 48, 44], maxZoom: 14 })
  else {
    const country = props.areas.source.getExtent()

    if (country) view.fit(country, { padding: [28, 16, 20, 16] })
  }
}

function focus() {
  const extent = ring.getExtent()

  if (extent && Number.isFinite(extent[0])) view.fit(extent, { padding: [44, 32, 32, 32], maxZoom: 18 })
}

watch(() => props.roads, visible => {
  base.setVisible(visible)
  areas.setVisible(!visible)
})

watch(() => [props.entries, props.inside, props.center, props.radius], draw)

watch(() => [props.entries, props.center?.id] as const, ([rows], [oldRows]) => {
  if (rows !== oldRows) fit()
  else if (props.center?.point) view.setCenter(fromLonLat(props.center.point))
})

onMounted(() => {
  const buffer = new VectorLayer({
    source: ring,
    style: new Style({ fill: new Fill({ color: 'rgba(29,91,214,.10)' }), stroke: new Stroke({ color: '#1D5BD6', width: 2, lineDash: [6, 4] }) }),
  })

  map = new Map({ target: target.value, view, layers: [base, areas, buffer, points] })
  map.addControl(new ScaleLine())
  map.on('change:size', () => {
    if (dots.isEmpty()) fit()
  })
  map.on('singleclick', e => {
    const id = map?.forEachFeatureAtPixel(e.pixel, f => f.getId(), { hitTolerance: 6, layerFilter: layer => layer === points })

    if (id !== undefined) emit('choose', Number(id))
    else {
      const [x, y] = toLonLat(e.coordinate)

      if (x !== undefined && y !== undefined) emit('place', [x, y])
    }
  })
  draw()
  fit()
})

onBeforeUnmount(() => map?.dispose())
</script>

<template>
  <div class="geo-plot">
    <div ref="target" class="geo-canvas" tabindex="0" aria-label="점 지도. 표에서 같은 지점을 선택할 수 있습니다." />
    <div class="geo-controls">
      <button type="button" @click="fit">전체 보기</button>
      <button v-if="center" type="button" @click="focus">반경 확대</button>
    </div>
  </div>
</template>
