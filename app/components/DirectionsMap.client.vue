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
import { fromLonLat, toLonLat, transformExtent } from 'ol/proj'
import { boundingExtent, getCenter } from 'ol/extent'
import { coordinates } from '#shared/directions/network'
import type { Coordinates, Place } from '#shared/directions/network'
import { busColor, railColors } from '#shared/directions/transit'
import type { Journey } from '#shared/directions/transit'
import { journeyStyle, stopSymbol } from '../utils/journey-style'
import { pointText } from '#shared/directions/search'

const props = defineProps<{ stations?: Place[]; collapsed: boolean; start?: Place; end?: Place; place?: Place; journey?: Journey; transit: boolean; focus: number; hint: string }>()
const emit = defineEmits<{ pick: [value: Place]; resetFocus: [] }>()
const target = ref<HTMLDivElement>()
const unavailable = ref(false)
const source = new VectorSource()
const nearby = new VectorSource<Feature<Point>>()
const markers = new VectorLayer({ source: nearby, declutter: true })
const showStops = ref(true)
const modes = computed(() => new Set(props.journey?.legs.map(leg => leg.mode)))
const busesVisible = ref(false)
const lightMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const leftGap = () => target.value ? Number.parseInt(getComputedStyle(target.value).getPropertyValue('--left-gap')) || 0 : 0
const view = new View({ center: fromLonLat([126.992, 37.553]), zoom: 13, minZoom: 5, maxZoom: 19, enableRotation: false })
let map: Map | undefined

function drawStops() {
  nearby.clear()
  const zoom = view.getZoom() ?? 0

  busesVisible.value = zoom >= 16

  if (props.journey || !props.stations || !map || !showStops.value || zoom < 12) return
  const [west, south, east, north] = transformExtent(view.calculateExtent(map.getSize()), 'EPSG:3857', 'EPSG:4326')

  for (const place of props.stations) {
    const [x, y] = place.point

    if (x < west! || x > east! || y < south! || y > north!) continue
    const bus = place.board?.kind === 'bus'

    if (bus && !busesVisible.value) continue

    if ([props.start, props.end, props.place].some(p => p?.point[0] === x && p.point[1] === y)) continue
    const color = bus ? busColor : railColors.get(place.detail?.split(' · ')[0] ?? '') ?? '#40546c'
    const feature = new Feature(new Point(fromLonLat(place.point)))

    feature.set('stop', place)
    feature.setStyle(new Style({
      image: stopSymbol(bus, color, true),
      text: new Text({
        text: place.name, offsetY: -17, padding: [4, 6, 4, 6], font: 'bold 12px "IBM Plex Sans KR", sans-serif',
        fill: new Fill({ color: '#182d46' }), stroke: new Stroke({ color: 'white', width: 3.5 }),
      }),
    }))
    nearby.addFeature(feature)
  }
}

function pin(point: Coordinates, label: string, color: string) {
  const feature = new Feature(new Point(fromLonLat(point)))

  feature.setStyle(new Style({
    zIndex: 5,
    image: new Circle({ declutterMode: 'obstacle', radius: 7, fill: new Fill({ color }), stroke: new Stroke({ color: '#fff', width: 3 }) }),
    text: new Text({
      declutterMode: 'obstacle', text: label, font: 'bold 13px "IBM Plex Sans KR", sans-serif', offsetY: -25, padding: [5, 8, 5, 8],
      fill: new Fill({ color: '#fff' }), backgroundFill: new Fill({ color }),
    }),
  }))
  source.addFeature(feature)
}

function fit(points: Coordinates[]) {
  view.cancelAnimations()

  if (!points.length) return
  const mobile = matchMedia('(max-width: 800px)').matches

  view.fit(boundingExtent(points.map(point => fromLonLat(point))), {
    duration: lightMotion() ? 0 : 340,
    padding: mobile ? [props.journey && props.transit ? 102 : 85, 55, 38, 41] : [105, 94, 78, leftGap() + 45], maxZoom: points.length === 1 ? 16 : 17,
  })
}

function draw() {
  if (!map || !map.getSize()?.[0]) return
  source.clear()
  drawStops()
  const points: Coordinates[] = []

  if (props.place) {
    pin(props.place.point, '선택', '#1d5bd6')
    fit([props.place.point])

    return
  }

  const legs = props.journey?.legs ?? []
  const selected = legs[props.focus]
  const extent = boundingExtent(selected?.path ?? legs.flatMap(leg => leg.path))
  const centerX = legs.length ? fromLonLat(getCenter(extent))[0]! : 0

  for (const [i, leg] of legs.entries()) {
    const path = new LineString(leg.path.map(point => fromLonLat(point)))
    const line = new Feature(path)
    const active = props.focus < 0 || props.focus === i

    line.setStyle(journeyStyle(path, leg, props.transit, active, centerX))
    source.addFeature(line)

    if (active) points.push(...leg.path)
  }

  if (props.journey && props.focus < 0) {
    const rides = props.journey.legs.filter(leg => leg.mode === 'rail' || leg.mode === 'bus')

    for (const leg of rides.slice(1)) pin(leg.from.point, leg.from.name + ' 환승', '#203956')
  }

  if (props.start) {
    pin(props.start.point, '출발', '#00694e')

    if (props.focus < 0) points.push(props.start.point)
  }

  if (props.end) {
    pin(props.end.point, '도착', '#ba3023')

    if (props.focus < 0) points.push(props.end.point)
  }

  if (selected && (selected.mode === 'rail' || selected.mode === 'bus')) {
    pin(selected.from.point, '승차', '#18449f')
    pin(selected.to.point, '하차', '#18449f')
  }

  if (points.length === 1 && (props.start ?? props.end)?.name === pointText(points[0]!)) return
  fit(points)
}

// 직접 진입 시 Nuxt가 클라이언트 전용 요소를 마운트 훅 이후에 연결할 수 있다.
watch(target, element => {
  if (!element) return

  if (map) {
    map.setTarget(element)

    return
  }

  const tiles = new OSM()

  tiles.on('tileloaderror', () => { unavailable.value = true })
  tiles.on('tileloadend', () => { unavailable.value = false })
  map = new Map({
    target: element, view,
    controls: defaults({ attributionOptions: { collapsible: false }, rotate: false, zoomOptions: { duration: lightMotion() ? 0 : 200 } }),
    layers: [new TileLayer({ source: tiles, opacity: .78 }), markers, new VectorLayer({ source, declutter: true })],
  })
  map.on('change:size', draw)
  map.on('moveend', drawStops)
  map.on('pointermove', event => {
    if (!event.dragging && target.value) {
      target.value.style.cursor = map?.hasFeatureAtPixel(event.pixel, { layerFilter: layer => layer === markers }) ? 'pointer' : 'crosshair'
    }
  })
  map.on('singleclick', event => {
    const stop = map?.forEachFeatureAtPixel(event.pixel, (feature, layer) => layer === markers ? feature.get('stop') : undefined, { hitTolerance: 5 })

    if (stop) {
      emit('pick', stop)

      return
    }

    const result = coordinates.safeParse(toLonLat(event.coordinate))

    if (result.success) emit('pick', { name: pointText(result.data), point: result.data })
  })
  draw()
}, { flush: 'post' })

watch(() => [props.start, props.end, props.place, props.journey, props.focus, props.collapsed], draw, { flush: 'post' })

watch([() => props.stations, showStops], drawStops)

onBeforeUnmount(() => map?.dispose())
</script>

<template>
  <section class="canvas" aria-label="경로 지도">
    <div ref="target" class="map" tabindex="0" aria-label="지도 확대와 이동. 장소는 검색창에서도 지정할 수 있습니다." />
    <p v-if="unavailable || hint" class="hint">{{ unavailable ? '배경지도를 불러올 수 없습니다.' : hint }}</p>
    <button v-if="!journey" type="button" class="stops" :aria-pressed="showStops" title="확대하면 버스 정류장도 표시됩니다" @click="showStops = !showStops">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="15" rx="4"/><path d="M5 11h14M8 15h1m6 0h1M6 21l3-3m9 3-3-3"/></svg>{{ busesVisible ? '역·정류장' : '지하철역' }}
    </button>
    <div v-if="journey && transit" class="legend" role="group" aria-label="경로 기호">
      <span v-if="modes.has('rail')" class="rail"><i aria-hidden="true" />지하철</span>
      <span v-if="modes.has('bus')" class="bus"><svg aria-hidden="true" viewBox="0 0 30 12"><path d="M0 6h6m18 0h6" /><rect x="11" y="2" width="8" height="8" rx="1" /></svg>버스</span>
      <span v-if="modes.has('walk')" class="walk"><i aria-hidden="true" />도보</span>
    </div>
    <button v-if="journey" type="button" @click="emit('resetFocus'); draw()">전체 경로</button>
  </section>
</template>

<style scoped>
.canvas { position: relative; min-width: 0; height: 100%; background: var(--stage); }
.map { position: absolute; inset: 0; cursor: crosshair; }
.map:focus-visible { outline-offset: -3px; }
.legend { position: absolute; top: 18px; left: max(18px, var(--left-gap)); display: flex; flex-wrap: wrap; gap: 4px 12px; max-width: calc(100% - var(--left-gap) - 124px); padding: 9px 12px; border-radius: 10px; background: white; box-shadow: 0 2px 10px #14294530; color: #182f4b; font-size: .8125rem; font-weight: 600; pointer-events: none; }
.legend span { display: inline-flex; align-items: center; gap: 5px; }
.legend i { position: relative; width: 25px; border-top: 4px solid; }
.legend i::after { content: ''; position: absolute; top: -2px; left: 50%; translate: -50% -50%; width: 10px; height: 10px; border: 2px solid; border-radius: 50%; background: white; }
.legend .bus svg { width: 30px; height: 12px; color: v-bind(busColor); stroke-linecap: butt; }
.legend .bus path { stroke-width: 4px; }
.legend .walk i { width: 20px; border-top-style: dotted; color: #384858; }
.legend .walk i::after { content: none; }
.hint, button { position: absolute; font: 600 .875rem/1.5 var(--font); padding: 10px 15px; border: 0; border-radius: 24px; box-shadow: 0 2px 10px #14294530; }
.hint { left: calc(50% + var(--left-gap) / 2); bottom: 30px; translate: -50%; text-align: center; width: max-content; max-width: calc(100% - var(--left-gap) - 128px); background: #182f4b; color: white; pointer-events: none; }
button { display: flex; align-items: center; gap: 5px; top: 18px; right: 18px; cursor: pointer; background: white; color: var(--ink); }
button:hover, button[aria-pressed=true] { color: #1450ac; }
button[aria-pressed=true] { box-shadow: inset 0 0 0 1.5px #2763ca, 0 2px 10px #14294530; }
svg { width: 18px; height: 18px; stroke: currentColor; stroke-width: 2; fill: none; }
:deep(.ol-zoom) { top: auto; left: auto; bottom: 46px; right: 18px; border: 0; padding: 0; background: white; box-shadow: 0 2px 10px #14294530; border-radius: 12px; overflow: hidden; }
:deep(.ol-zoom button) { width: 40px; height: 40px; color: var(--ink); font-size: 21px; }
:deep(.ol-zoom-out) { border-top: 1px solid #e3e8ed; }
:deep(.ol-attribution) { background: #fffffff2; }
@media (max-width: 800px) {
  .legend { top: 12px; left: 10px; max-width: calc(100% - 114px); gap: 4px 9px; padding: 9px; }
  .legend span { gap: 4px; }
  .legend i { width: 21px; }
  .hint { bottom: 24px; font-size: .8125rem; padding: 8px 10px; }
  button { right: 12px; top: 12px; }
  :deep(.ol-zoom) { right: 12px; bottom: 25px; }
}
</style>
