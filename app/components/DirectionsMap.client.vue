<script setup lang="ts">
import 'ol/ol.css'
import Map from 'ol/Map'
import View from 'ol/View'
import Feature from 'ol/Feature'
import { defaults } from 'ol/control'
import { LineString, Point } from 'ol/geom'
import TileLayer from 'ol/layer/Tile'
import VectorLayer from 'ol/layer/Vector'
import OSM from 'ol/source/OSM'
import VectorSource from 'ol/source/Vector'
import { Circle, Fill, Stroke, Style, Text } from 'ol/style'
import { fromLonLat, toLonLat } from 'ol/proj'
import { boundingExtent } from 'ol/extent'
import { coordinates } from '#shared/directions/network'
import type { Coordinates, Place } from '#shared/directions/network'
import { legColor } from '#shared/directions/transit'
import type { Journey } from '#shared/directions/transit'
import { pointText } from '#shared/directions/search'

const props = defineProps<{ start?: Place; end?: Place; place?: Place; journey?: Journey; transit: boolean; focus: number; hint: string }>()
const emit = defineEmits<{ pick: [value: Place]; resetFocus: [] }>()
const target = ref<HTMLDivElement>()
const unavailable = ref(false)
const source = new VectorSource()
const view = new View({ center: fromLonLat([126.992, 37.553]), zoom: 13, minZoom: 5, maxZoom: 19, enableRotation: false })
let map: Map | undefined

function pin(point: Coordinates, label: string, color: string) {
  const feature = new Feature(new Point(fromLonLat(point)))

  feature.setStyle(new Style({
    zIndex: 5,
    image: new Circle({ radius: 7, fill: new Fill({ color }), stroke: new Stroke({ color: '#fff', width: 3 }) }),
    text: new Text({
      text: label, font: 'bold 13px "IBM Plex Sans KR", sans-serif', offsetY: -25, padding: [5, 8, 5, 8],
      fill: new Fill({ color: '#fff' }), backgroundFill: new Fill({ color }),
    }),
  }))
  source.addFeature(feature)
}

function fit(points: Coordinates[]) {
  if (!points.length) return
  view.fit(boundingExtent(points.map(point => fromLonLat(point))), {
    padding: [86, 56, 48, 56], maxZoom: points.length === 1 ? 16 : 17,
  })
}

function draw() {
  source.clear()
  const points: Coordinates[] = []

  if (props.place) {
    pin(props.place.point, '선택', '#1d5bd6')
    fit([props.place.point])

    return
  }

  for (const [i, leg] of (props.journey?.legs ?? []).entries()) {
    const line = new Feature(new LineString(leg.path.map(point => fromLonLat(point))))
    const active = props.focus < 0 || props.focus === i
    const connector = leg.mode === 'walk' && props.transit
    const color = connector ? '#384858' : legColor(leg)

    line.setStyle([
      new Style({ stroke: new Stroke({ color: 'white', width: connector ? 6 : 10 }) }),
      new Style({ stroke: new Stroke({ color: active ? color : '#8094ac', width: connector ? 4 : 6, lineDash: connector ? [3, 7] : [] }) }),
    ])
    source.addFeature(line)

    if (leg.mode === 'rail' || leg.mode === 'bus') {
      for (const point of leg.path) {
        const node = new Feature(new Point(fromLonLat(point)))

        node.setStyle(new Style({ zIndex: 2, image: new Circle({ radius: 3.5, fill: new Fill({ color: 'white' }), stroke: new Stroke({ color, width: 1.8 }) }) }))
        source.addFeature(node)
      }
    }

    if (active) points.push(...leg.path)
  }

  if (props.start) {
    pin(props.start.point, '출발', '#00694e')

    if (props.focus < 0) points.push(props.start.point)
  }

  if (props.end) {
    pin(props.end.point, '도착', '#ba3023')

    if (props.focus < 0) points.push(props.end.point)
  }

  const selected = props.journey?.legs[props.focus]

  if (selected && (selected.mode === 'rail' || selected.mode === 'bus')) {
    pin(selected.from.point, '승차', '#18449f')
    pin(selected.to.point, '하차', '#18449f')
  }

  if (points.length === 1 && (props.start ?? props.end)?.name === pointText(points[0]!)) return
  fit(points)
}

onMounted(() => {
  const tiles = new OSM()

  tiles.on('tileloaderror', () => { unavailable.value = true })
  tiles.on('tileloadend', () => { unavailable.value = false })
  map = new Map({
    target: target.value, view,
    controls: defaults({ attributionOptions: { collapsible: false }, rotate: false }),
    layers: [new TileLayer({ source: tiles }), new VectorLayer({ source })],
  })
  map.on('change:size', () => {
    if (props.journey) draw()
  })
  map.on('singleclick', event => {
    const result = coordinates.safeParse(toLonLat(event.coordinate))

    if (result.success) emit('pick', { name: pointText(result.data), point: result.data })
  })
  draw()
})

watch(() => [props.start, props.end, props.place, props.journey, props.focus], draw)

onBeforeUnmount(() => map?.dispose())
</script>

<template>
  <section class="canvas" aria-label="경로 지도">
    <div ref="target" class="map" tabindex="0" aria-label="지도 확대와 이동. 장소는 검색창에서도 지정할 수 있습니다." />
    <p v-if="unavailable || hint" class="hint">{{ unavailable ? '배경지도를 불러올 수 없습니다.' : hint }}</p>
    <button v-if="journey" type="button" @click="emit('resetFocus'); draw()">전체 경로</button>
  </section>
</template>

<style scoped>
.canvas { position: relative; min-width: 0; height: 100%; background: var(--stage); }
.map { position: absolute; inset: 0; cursor: crosshair; }
.map:focus-visible { outline-offset: -3px; }
.hint, button { position: absolute; top: 16px; font: 600 var(--fs-0)/1.5 var(--font); padding: 9px 14px; border: 0; border-radius: var(--r-control); box-shadow: 0 2px 10px #14294530; }
.hint { left: 50%; translate: -50%; text-align: center; width: max-content; max-width: calc(100% - 112px); background: var(--ink); color: white; pointer-events: none; }
button { right: 16px; cursor: pointer; background: white; color: var(--ink); }
button:hover { color: var(--link); }
:deep(.ol-zoom) { top: 16px; left: 14px; border: 0; padding: 0; background: white; box-shadow: 0 2px 10px #14294530; }
:deep(.ol-zoom button) { width: 36px; height: 36px; color: var(--ink); font-size: 20px; }
:deep(.ol-attribution) { background: #fffffff2; }
</style>
