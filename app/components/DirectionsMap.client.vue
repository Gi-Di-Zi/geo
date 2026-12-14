<script setup lang="ts">
import 'ol/ol.css'
import Map from 'ol/Map'
import View from 'ol/View'
import Feature from 'ol/Feature'
import { defaults } from 'ol/control'
import { LineString, Point } from 'ol/geom'
import { directionsBase, placeName } from '../utils/directions-base'
import VectorLayer from 'ol/layer/Vector'
import { trafficLayer, trafficExtent } from '../utils/traffic-layer'
import VectorSource from 'ol/source/Vector'
import { Circle, Fill, Stroke, Style, Text } from 'ol/style'
import { fromLonLat, toLonLat, transformExtent } from 'ol/proj'
import { boundingExtent, getCenter, intersects } from 'ol/extent'
import { coordinates } from '#shared/directions/network'
import type { Coordinates, Place } from '#shared/directions/network'
import { busColor, railColors } from '#shared/directions/transit'
import type { Journey } from '#shared/directions/transit'
import { journeyStyle, stopSymbol } from '../utils/journey-style'

type Origin = { place: Place; label: string; route?: Journey; active: boolean }

const props = defineProps<{ starts?: Origin[]; stations?: Place[]; collapsed: boolean; drawer: boolean; start?: Place; end?: Place; place?: Place; journey?: Journey; transit: boolean; traffic: boolean; focus: number }>()
const emit = defineEmits<{ pick: [value: Place]; resetFocus: [] }>()
const target = ref<HTMLDivElement>()
const unavailable = ref(false)
const source = new VectorSource()
const nearby = new VectorSource<Feature<Point>>()
const markers = new VectorLayer({ source: nearby, declutter: 'labels' })
const showPlaces = ref(true), showRail = ref(true), showBus = ref(true)
const base = directionsBase(() => showPlaces.value)
const locating = ref(false)
const message = ref('')
const trafficStatus = ref('')
const inSeoul = ref(true)
const speeds = trafficLayer(text => { trafficStatus.value = text })
const position = new VectorSource<Feature<Point>>()
let refresh: ReturnType<typeof setInterval> | undefined
let dismiss: ReturnType<typeof setTimeout> | undefined
const modes = computed(() => new Set(props.journey?.legs.map(leg => leg.mode)))
const lightMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const leftGap = () => target.value ? Number.parseInt(getComputedStyle(target.value).getPropertyValue('--left-gap')) || 0 : 0
const view = new View({ center: fromLonLat([126.992, 37.553]), zoom: 13, minZoom: 5, maxZoom: 19, enableRotation: false })
let map: Map | undefined

function drawStops() {
  nearby.clear()
  const zoom = view.getZoom() ?? 0

  if (!map) return
  inSeoul.value = intersects(trafficExtent, view.calculateExtent(map.getSize()))

  if (!props.stations || zoom < 12 || (!showBus.value && !showRail.value)) return
  const [west, south, east, north] = transformExtent(view.calculateExtent(map.getSize()), 'EPSG:3857', 'EPSG:4326')

  const pinned = [props.start, props.end, props.place, ...(props.starts?.map(origin => origin.place) ?? [])]

  for (const place of props.stations) {
    const [x, y] = place.point

    if (x < west! || x > east! || y < south! || y > north!) continue
    const bus = place.board?.kind === 'bus' || place.detail?.startsWith('버스 ') === true

    if (bus ? !showBus.value || zoom < 16 : !showRail.value) continue

    if (pinned.some(p => p?.point[0] === x && p.point[1] === y)) continue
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

function notify(text: string) {
  clearTimeout(dismiss)
  message.value = text
  dismiss = setTimeout(() => { message.value = '' }, 3000)
}

function toggle(type: 'places' | 'rail' | 'bus') {
  const [visible, name, level] = ({
    places: [showPlaces, '장소', 14], rail: [showRail, '지하철역', 12], bus: [showBus, '버스 정류장', 16],
  } as const)[type]

  visible.value = !visible.value

  if (visible.value && (view.getZoom() ?? 0) < level) notify('지도를 확대하면 ' + name + ' 표시')
  else notify(name + (visible.value ? ' 표시' : ' 숨김'))
}

function zoom(delta: number) {
  view.animate({ zoom: (view.getZoom() ?? 13) + delta, duration: lightMotion() ? 0 : 200 })
}

function locate() {
  if (!navigator.geolocation) return notify('현재 위치를 지원하지 않는 브라우저입니다.')
  locating.value = true
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    locating.value = false

    if (!map) return
    const point: Coordinates = [coords.longitude, coords.latitude]
    const dot = new Feature(new Point(fromLonLat(point)))

    dot.setStyle([new Style({ image: new Circle({ radius: 17, fill: new Fill({ color: '#1765ec33' }) }) }),
      new Style({ image: new Circle({ radius: 7, fill: new Fill({ color: '#1262ec' }), stroke: new Stroke({ color: 'white', width: 3 }) }) })])
    position.clear()
    position.addFeature(dot)
    fit([point])
    notify('현재 위치')
  }, () => {
    locating.value = false

    if (map) notify('현재 위치를 확인할 수 없습니다. 위치 권한을 확인해 주세요.')
  }, { timeout: 10000 })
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
  message.value = ''
  source.clear()
  drawStops()
  const points: Coordinates[] = []

  if (props.place) {
    pin(props.place.point, '선택', '#1d5bd6')
    fit([props.place.point])

    return
  }

  for (const origin of props.starts ?? []) {
    pin(origin.place.point, origin.label, origin.active ? '#00694e' : '#495e79')

    if (props.focus >= 0) continue
    points.push(origin.place.point)

    if (origin.active) continue

    for (const leg of origin.route?.legs ?? []) {
      const path = new LineString(leg.path.map(point => fromLonLat(point)))
      const line = new Feature(path)

      line.setStyle(journeyStyle(path, leg, true, false, 0))
      source.addFeature(line)
      points.push(...leg.path)
    }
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

  fit(points)
}

function placeAt(pixel: number[]): Place | undefined {
  return map?.forEachFeatureAtPixel<Place | undefined>(pixel, (feature, layer) => {
    if (layer === markers) return feature.get('stop')

    if (layer !== base || !showPlaces.value || feature.get('layer') !== 'pois') return
    const name = placeName(feature)
    const geometry = feature.getGeometry()

    if (!name || !geometry) return
    const point = coordinates.safeParse(toLonLat(getCenter(geometry.getExtent())))

    if (point.success) return { name, point: point.data }
  }, { hitTolerance: 5 })
}

// 직접 진입 시 Nuxt가 클라이언트 전용 요소를 마운트 훅 이후에 연결할 수 있다.
watch(target, element => {
  if (!element) return

  if (map) {
    map.setTarget(element)

    return
  }

  const tiles = base.getSource()!

  tiles.on('tileloaderror', () => { unavailable.value = true })
  tiles.on('tileloadend', () => { unavailable.value = false })
  map = new Map({
    target: element, view,
    controls: defaults({ attributionOptions: { collapsible: false }, rotate: false, zoom: false }),
    layers: [base, speeds, markers, new VectorLayer({ source, declutter: 'labels' }), new VectorLayer({ source: position })],
  })
  map.on('change:size', draw)
  map.on('moveend', drawStops)
  map.on('pointermove', event => {
    target.value?.classList.toggle('over-place', !event.dragging && Boolean(placeAt(event.pixel)))
  })
  map.on('singleclick', event => {
    const place = placeAt(event.pixel)

    if (place) emit('pick', place)
  })
  draw()
}, { flush: 'post' })

watch(() => [props.starts, props.start, props.end, props.place, props.journey, props.focus, props.collapsed, props.drawer], draw, { flush: 'post' })

watch([() => props.stations, showRail, showBus], drawStops)

watch(showPlaces, () => base.changed())

watch(() => props.traffic, enabled => {
  clearInterval(refresh)
  speeds.setVisible(enabled)

  if (!enabled) return

  const update = () => {
    if (!document.hidden) speeds.getSource()?.updateParams({ t: Math.floor(Date.now() / 60000) })
  }

  update()
  refresh = setInterval(update, 60000)
}, { immediate: true })

onBeforeUnmount(() => {
  clearInterval(refresh)
  clearTimeout(dismiss)
  map?.dispose()
  map = undefined
})
</script>

<template>
  <section class="canvas" aria-label="경로 지도">
    <div ref="target" class="map" tabindex="0" aria-label="지도를 드래그해 이동하세요. 표시된 장소를 누르면 출발지나 도착지로 지정할 수 있습니다." />
    <p v-if="message || unavailable" class="hint" role="status">{{ message || '배경지도를 불러올 수 없습니다.' }}</p>
    <div class="tools" role="group" aria-label="지도 도구">
      <button title="확대" aria-label="확대" @click="zoom(1)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg></button>
      <button title="축소" aria-label="축소" @click="zoom(-1)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" /></svg></button>
      <hr>
      <button title="현재 위치로 이동" aria-label="현재 위치로 이동" :aria-busy="locating" :disabled="locating" @click="locate">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3"/></svg>
      </button>
      <button v-if="journey" title="전체 경로" aria-label="전체 경로" @click="emit('resetFocus'); draw()">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 8V4h4M12 4h4v4M16 12v4h-4M8 16H4v-4" /></svg>
      </button>
      <hr>
      <button title="장소 표시" aria-label="장소 표시" :aria-pressed="showPlaces" @click="toggle('places')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
      </button>
      <button title="지하철역 표시" aria-label="지하철역 표시" :aria-pressed="showRail" @click="toggle('rail')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="15" rx="4"/><path d="M5 11h14M8 15h1m6 0h1M6 21l3-3m9 3-3-3"/></svg>
      </button>
      <button title="버스 정류장 표시 · 확대 시" aria-label="버스 정류장 표시" :aria-pressed="showBus" @click="toggle('bus')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="16" rx="3"/><path d="M4 12h16M4 6h16M7 16h1m8 0h1M7 19v2m10-2v2M2 8v3m20-3v3"/></svg>
      </button>
    </div>
    <div v-if="props.traffic" class="legend traffic" role="status">
      <template v-if="!inSeoul">서울 지역만 교통 정보 제공</template>
      <template v-else-if="trafficStatus">{{ trafficStatus }}</template>
      <template v-else><span>실시간</span><span>원활</span><span>서행</span><span>정체</span></template>
    </div>
    <div v-if="journey && transit" class="legend" role="group" aria-label="경로 기호">
      <span v-if="modes.has('rail')" class="rail"><i aria-hidden="true" />지하철</span>
      <span v-if="modes.has('bus')" class="bus"><svg aria-hidden="true" viewBox="0 0 30 12"><path d="M0 6h6m18 0h6" /><rect x="11" y="2" width="8" height="8" rx="1" /></svg>버스</span>
      <span v-if="modes.has('walk')" class="walk"><i aria-hidden="true" />도보</span>
    </div>
  </section>
</template>

<style scoped>
.canvas { container-type: size; position: relative; min-width: 0; height: 100%; background: var(--stage); }
.map { position: absolute; inset: 0; cursor: grab; }
.map.over-place { cursor: pointer; }
.map:active { cursor: grabbing; }
.map:focus-visible { outline-offset: -3px; }
.legend { position: absolute; top: 18px; left: max(18px, var(--left-gap)); display: flex; flex-wrap: wrap; gap: 4px 12px; max-width: calc(100% - var(--left-gap) - 124px); padding: 9px 12px; border-radius: 10px; background: white; box-shadow: 0 2px 10px #14294530; color: #182f4b; font-size: .8125rem; font-weight: 600; pointer-events: none; }
.legend span { display: inline-flex; align-items: center; gap: 5px; }
.legend i { position: relative; width: 25px; border-top: 4px solid; }
.legend i::after { content: ''; position: absolute; top: -2px; left: 50%; translate: -50% -50%; width: 10px; height: 10px; border: 2px solid; border-radius: 50%; background: white; }
.legend .bus svg { width: 30px; height: 12px; color: v-bind(busColor); stroke-linecap: butt; }
.legend .bus path { stroke-width: 4px; }
.legend .walk i { width: 20px; border-top-style: dotted; color: #384858; }
.legend .walk i::after { content: none; }
.hint { position: absolute; font: 600 .875rem/1.5 var(--font); padding: 10px 15px; border: 0; border-radius: 24px; box-shadow: 0 2px 10px #14294530; }
.hint { left: calc(50% + var(--left-gap) / 2); bottom: 30px; translate: -50%; text-align: center; width: max-content; max-width: calc(100% - var(--left-gap) - 128px); background: #182f4b; color: white; pointer-events: none; }
.tools { position: absolute; right: 12px; top: 12px; display: grid; padding: 3px; gap: 2px; border-radius: var(--r-panel); background: var(--surface); border: 1px solid var(--rule); box-shadow: 0 4px 16px rgb(22 32 42 / .16); }
.tools button { width: 34px; height: 34px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--ink); cursor: pointer; }
.tools button:hover:not(:disabled, [aria-pressed=true]) { background: var(--paper); }
.tools button:disabled { opacity: .5; cursor: wait; }
.tools button[aria-pressed=true] { background: var(--ink); color: var(--surface); }
.tools hr { margin: 2px 4px; border: 0; border-top: 1px solid var(--rule); }
svg { width: 18px; height: 18px; stroke: currentColor; stroke-width: 1.8; fill: none; stroke-linecap: round; stroke-linejoin: round; }
.traffic span + span::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: #19923c; }
.traffic span:nth-child(3)::before { background: #eda800; }
.traffic span:last-child::before { background: #da352b; }
@container (height < 300px) {
  .tools { grid-auto-flow: column; grid-template-rows: repeat(4, auto); top: 6px; right: 6px; }
  .tools hr { display: none; }
}
@container (height < 183px) {
  .tools { grid-template-rows: repeat(3, auto); }
  .tools button { width: 30px; height: 30px; }
  .hint { bottom: 18px; }
}
:deep(.ol-attribution) { background: #fffffff2; }
@media (min-width: 801px) {
  .legend { left: max(18px, var(--left-gap)); max-width: calc(100% - var(--left-gap) - 119px); }
}
@media (max-width: 800px) {
  .legend { top: 12px; left: 10px; max-width: calc(100% - 114px); gap: 4px 9px; padding: 9px; }
  .legend span { gap: 4px; }
  .legend i { width: 21px; }
  .hint { bottom: 24px; font-size: .8125rem; padding: 8px 10px; }
}
</style>
