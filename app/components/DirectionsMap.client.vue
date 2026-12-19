<script setup lang="ts">
import 'ol/ol.css'
import Map from 'ol/Map'
import VectorTile from 'ol/VectorTile'
import View from 'ol/View'
import Feature from 'ol/Feature'
import { defaults } from 'ol/control'
import Interaction from 'ol/interaction/Interaction'
import { defaults as interactions } from 'ol/interaction/defaults'
import { easeOut } from 'ol/easing'
import { badge, mapPin, symbol } from '../utils/map-symbols'
import { mapZoom, wheelSteps } from '../utils/map-zoom'
import { LineString, Point } from 'ol/geom'
import { directionsBase, placeName, walkPlaces } from '../utils/directions-base'
import VectorLayer from 'ol/layer/Vector'
import { trafficLayer, trafficExtent } from '../utils/traffic-layer'
import VectorSource from 'ol/source/Vector'
import { Circle, Fill, Stroke, Style, Text } from 'ol/style'
import { fromLonLat, toLonLat, transformExtent } from 'ol/proj'
import { boundingExtent, getCenter, intersects } from 'ol/extent'
import type { AreaTopic } from '#shared/directions/regions'
import { coordinates } from '#shared/directions/network'
import type { Coordinates, Place } from '#shared/directions/network'
import { busColor, railColors } from '#shared/directions/transit'
import type { Journey } from '#shared/directions/transit'
import { journeyStyle } from '../utils/journey-style'
import WalkLayers from './WalkLayers.vue'
import type { Paint } from '../utils/walk-conditions'
import { walkStyle, type WalkSection } from '../utils/walk-style'

type Origin = { place: Place; label: string; route?: Journey; active: boolean }

const props = defineProps<{
  starts?: Origin[]; stations?: Place[]; collapsed: boolean; drawer: boolean; loop?: boolean; overview: boolean
  start?: Place; end?: Place; place?: Place; journey?: Journey; transit: boolean; traffic: boolean; focus: number
  area?: AreaTopic
  comparison?: 'home' | 'employers' | 'shops' | 'popularity'; budget?: number
}>()

const AreaComparison = defineAsyncComponent(() => import('./AreaComparison.vue'))
const comparing = ref(false)
const regional = ref<{ target?: Place }>()

defineExpose({ destination: computed(() => regional.value?.target) })

const readyMap = shallowRef<Map>()
const emit = defineEmits<{ pick: [value: Place]; resetFocus: []; spots: [places: Place[]]; expandMap: []; directions: [target: Place]; requestStations: [] }>()
const motion = defineModel<boolean>('motion', { required: true })
const target = ref<HTMLDivElement>()
const unavailable = ref(false)
const source = new VectorSource()
const routes = new VectorLayer({ source, declutter: 'labels' })
const section = ref<WalkSection>('all')
const routePaint = shallowRef<Paint>([])
const nearby = new VectorSource<Feature<Point>>()
const markers = new VectorLayer({ source: nearby, declutter: 'labels' })
const showPlaces = ref(true), showRail = ref(!props.overview), showBus = ref(false)
const locating = ref(false)
const message = ref('')
const trafficStatus = ref('')
const inSeoul = ref(true)
const speeds = trafficLayer(text => { trafficStatus.value = text })
const position = new VectorSource<Feature<Point>>()
let refresh: ReturnType<typeof setInterval> | undefined
let dismiss: ReturnType<typeof setTimeout> | undefined
const modes = computed(() => new Set(props.journey?.legs.map(leg => leg.mode)))

const layers = [
  { key: 'places', name: '장소', visible: showPlaces, level: 14, src: badge('pin', '#7850ae') },
  { key: 'rail', name: '지하철역', visible: showRail, level: 12, src: badge('rail', '#1b59c5') },
  { key: 'bus', name: '버스 정류장', visible: showBus, level: 16, src: badge('bus', busColor) },
] as const

const leftGap = () => target.value ? Number.parseInt(getComputedStyle(target.value).getPropertyValue('--left-gap')) || 0 : 0
const view = new View({ center: fromLonLat([126.992, 37.553]), zoom: props.loop && props.overview ? 15 : 13, minZoom: 5, maxZoom: 19, enableRotation: false })
const { base, names, source: tiles, disconnect } = directionsBase(view, () => showPlaces.value)
const places = walkPlaces()
const { zoom, cancel, stop } = mapZoom(view, () => motion.value)

function navigation() {
  const smoothZoom = new Interaction({
    handleEvent(event) {
      const wheel = event.originalEvent

      if (event.type === 'pointerdown' || event.type === 'keydown') stop()

      if (event.type === 'dblclick' && wheel instanceof MouseEvent) {
        event.preventDefault()
        zoom(wheel.shiftKey ? -1 : 1, event.coordinate)

        return false
      }

      if (!(wheel instanceof WheelEvent) || !wheel.deltaY) return true
      event.preventDefault()
      zoom(wheelSteps(wheel), event.coordinate)

      return false
    },
  })

  return interactions({ mouseWheelZoom: false, doubleClickZoom: false, zoomDuration: motion.value ? 240 : 0 }).extend([smoothZoom])
}

let map: Map | undefined

const busStop = (place: Place) => place.board?.kind === 'bus' || place.detail?.startsWith('버스 ') === true
const railStops = computed(() => props.stations?.filter(place => !busStop(place)))
let stopFeatures = new globalThis.Map<Place, Feature<Point>>()

function stopFeature(place: Place) {
  const bus = busStop(place)
  const color = bus ? busColor : railColors.get(place.detail?.split(' · ')[0] ?? '') ?? '#40546c'
  const feature = new Feature(new Point(fromLonLat(place.point)))

  feature.set('stop', place)
  feature.setStyle(new Style({
    image: symbol(bus ? 'bus' : 'rail', color),
    text: new Text({
      text: place.name, offsetY: -21, padding: [4, 6, 4, 6], font: 'bold 12px "IBM Plex Sans KR", sans-serif',
      fill: new Fill({ color: '#182d46' }), stroke: new Stroke({ color: 'white', width: 3.5 }),
    }),
  }))

  return feature
}

function drawStops() {
  const previous = stopFeatures

  stopFeatures = new globalThis.Map()
  nearby.clear(true)
  const zoom = view.getZoom() ?? 0

  if (!map) return
  inSeoul.value = intersects(trafficExtent, view.calculateExtent(map.getSize()))

  if (!props.stations || zoom < 12) return
  const stations = showBus.value && zoom >= 16 ? props.stations : showRail.value ? railStops.value : undefined

  if (!stations) return
  const [west, south, east, north] = transformExtent(view.calculateExtent(map.getSize()), 'EPSG:3857', 'EPSG:4326')

  const pinned = [props.start, props.end, props.place, ...(props.starts?.map(origin => origin.place) ?? [])]

  for (const place of stations) {
    const [x, y] = place.point

    if (x < west! || x > east! || y < south! || y > north!) continue

    if (!showRail.value && !busStop(place)) continue

    if (pinned.some(p => p?.point[0] === x && p.point[1] === y)) continue
    stopFeatures.set(place, previous.get(place) ?? stopFeature(place))
  }

  nearby.addFeatures([...stopFeatures.values()])
}

function notify(text: string) {
  clearTimeout(dismiss)
  message.value = text
  dismiss = setTimeout(() => { message.value = '' }, 3000)
}

function toggle({ key, visible, name, level }: typeof layers[number]) {
  visible.value = !visible.value

  if (visible.value && key !== 'places' && !props.stations) emit('requestStations')

  if (visible.value && (view.getZoom() ?? 0) < level) notify('지도를 확대하면 ' + name + ' 표시')
  else notify(name + (visible.value ? ' 표시' : ' 숨김'))
}

watch(motion, enabled => {
  if (!map) return
  cancel()
  const controls = map.getInteractions()

  controls.clear()
  controls.extend(navigation().getArray())
  notify(enabled ? '지도 애니메이션 켜짐' : '지도 애니메이션 꺼짐')
})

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
    image: mapPin(color),
    text: new Text({
      declutterMode: 'obstacle', text: label, font: 'bold 13px "IBM Plex Sans KR", sans-serif', offsetY: -42, padding: [5, 8, 5, 8],
      fill: new Fill({ color }), stroke: new Stroke({ color: '#fff', width: 4 }),
    }),
  }))
  source.addFeature(feature)
}

function fit(points: Coordinates[]) {
  cancel()

  if (!points.length) return
  const mobile = matchMedia('(max-width: 800px)').matches

  view.fit(boundingExtent(points.map(point => fromLonLat(point))), {
    duration: motion.value ? 280 : 0, easing: easeOut,
    padding: mobile ? [props.journey && props.loop ? 124 : props.journey && props.transit ? 102 : 85, 55, 38, 41] : [props.loop ? 146 : 105, 94, 78, leftGap() + 45], maxZoom: points.length === 1 ? 16 : 17,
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

    line.setStyle(props.loop && leg.turnIndex !== undefined
      ? walkStyle(path, leg.turnIndex, () => section.value, () => routePaint.value)
      : journeyStyle(path, leg, props.transit, active, centerX))
    source.addFeature(line)

    if (active) points.push(...leg.path)
  }

  if (props.journey && props.focus < 0) {
    const rides = props.journey.legs.filter(leg => leg.mode === 'rail' || leg.mode === 'bus')

    for (const leg of rides.slice(1)) pin(leg.from.point, leg.from.name + ' 환승', '#203956')
  }

  if (props.start) {
    pin(props.start.point, props.loop ? '출발·도착' : '출발', '#00694e')

    if (props.focus < 0) points.push(props.start.point)
  }

  if (props.end) {
    const label = props.end.name.length <= 12 ? props.end.name : props.end.name.slice(0, 11) + '…'

    const turn = label === '반환점' ? label : '반환점 · ' + label

    pin(props.end.point, props.loop ? turn : '도착', '#ba3023')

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
  }, { hitTolerance: 5, layerFilter: layer => layer === markers || layer === base })
}

let spotsFrame: number | undefined
const planningWalk = computed(() => props.loop && !props.overview)

function scheduleSpots() {
  if (!planningWalk.value || spotsFrame !== undefined) return
  spotsFrame = requestAnimationFrame(() => {
    spotsFrame = undefined

    if (planningWalk.value) emit('spots', places.read())
  })
}

watch(planningWalk, scheduleSpots)

// 직접 진입 시 Nuxt가 클라이언트 전용 요소를 마운트 훅 이후에 연결할 수 있다.
watch(target, element => {
  if (!element) return

  if (map) {
    map.setTarget(element)

    return
  }

  tiles.on('tileloaderror', () => { unavailable.value = true })
  tiles.on('tileloadend', ({ tile }) => {
    unavailable.value = false

    if (tile instanceof VectorTile && places.remember(tile)) scheduleSpots()
  })
  map = new Map({
    target: element, view, interactions: navigation(),
    controls: defaults({ attributionOptions: { collapsible: false }, rotate: false, zoom: false }),
    layers: [base, names, speeds, markers, routes, new VectorLayer({ source: position })],
  })
  map.on('change:size', draw)
  readyMap.value = map
  map.on('moveend', drawStops)
  map.on('pointermove', event => {
    target.value?.classList.toggle('over-place', !event.dragging && !view.getAnimating() && !view.getInteracting() && Boolean(props.area || placeAt(event.pixel)))
  })
  map.on('singleclick', event => {
    if (props.area) return
    const place = placeAt(event.pixel)

    if (place) emit('pick', place)
  })
  draw()
}, { flush: 'post' })

watch(() => [props.loop, props.starts, props.start, props.end, props.place, props.journey, props.focus, props.collapsed, props.drawer], draw, { flush: 'post' })

watch(() => props.overview, overview => {
  if (!overview && !props.stations) showRail.value = true
})

watch(() => props.loop, loop => {
  if (loop && props.overview && (view.getZoom() ?? 0) < 15) view.setZoom(15)
})

watch(() => props.comparison, () => { comparing.value = false })

watch(() => props.journey, () => {
  section.value = 'all'
  routePaint.value = []
})

watch([section, routePaint], () => routes.changed())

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

  if (spotsFrame !== undefined) cancelAnimationFrame(spotsFrame)
  disconnect()
  cancel()
  map?.dispose()
  map = undefined
})
</script>

<template>
  <section class="canvas" :class="{ walking: loop }" :aria-label="area ? '지역별 통계 지도' : overview ? (loop ? '산책로 지도' : '도로 혼잡도 지도') : '경로 지도'">
    <div ref="target" class="map" tabindex="0" :aria-label="area ? '지역을 누르거나 지역 선택 목록에서 수치를 확인하세요.' : '지도를 드래그해 이동하세요. 표시된 장소를 누르면 출발지나 도착지로 지정할 수 있습니다.'" />
    <Teleport v-if="readyMap" to="#region-key">
      <KeepAlive :max="1">
        <AreaComparison v-if="area" :key="area" ref="regional" :map="readyMap" :purpose="area" :motion="motion"
          :inset="leftGap" example @overview="stop" @directions="emit('directions', $event)" />
      </KeepAlive>
    </Teleport>
    <template v-if="readyMap && comparison">
      <AreaComparison v-if="comparing" :key="comparison" :map="readyMap"
        :purpose="comparison" :budget="budget" :motion="motion" :inset="leftGap"
        @close="comparing = false" @overview="stop" @expand="emit('expandMap')" />
      <button v-else class="compare" aria-label="지역 비교 켜기" aria-pressed="false" @click="comparing = true">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m2 6 8-4 8 4-8 4zM2 10l8 4 8-4M2 14l8 4 8-4"/></svg>
        지역 비교
      </button>
    </template>
    <p v-if="message || unavailable" :key="message" class="hint" role="status">{{ message || '배경지도를 불러올 수 없습니다.' }}</p>
    <div class="tools" role="group" aria-label="지도 도구">
      <button title="확대" aria-label="확대" @click="zoom(1)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg></button>
      <button title="축소" aria-label="축소" @click="zoom(-1)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" /></svg></button>
      <hr>
      <button title="현재 위치로 이동" aria-label="현재 위치로 이동" :aria-busy="locating" :disabled="locating" @click="locate">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3"/></svg>
      </button>
      <button v-if="journey" title="전체 경로" aria-label="전체 경로" @click="section = 'all'; emit('resetFocus'); draw()">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 8V4h4M12 4h4v4M16 12v4h-4M8 16H4v-4" /></svg>
      </button>
      <button title="지도 애니메이션" aria-label="지도 애니메이션" :aria-pressed="motion" class="motion" @click="motion = !motion">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h5M2 12h4m-2 4h4"/><circle cx="15" cy="12" r="6"/><path v-if="!motion" d="M4 3l16 18"/></svg>
      </button>
    </div>
    <div class="tools layers" role="group" aria-label="지도에 표시할 항목">
      <button v-for="item in layers" :key="item.key" :title="item.name + ' 표시'" :aria-label="item.name + ' 표시'"
        :aria-pressed="item.visible.value" @click="toggle(item)">
        <img :src="item.src" width="26" height="26" alt="" draggable="false">
      </button>
    </div>
    <Teleport to="#road-key" :disabled="!overview">
      <WalkLayers v-if="readyMap && loop" :overview="overview" v-model:section="section" :map="readyMap" :leg="journey?.legs[0]"
        @zoom-in="zoom(15 - (view.getZoom() ?? 15))" @paint="routePaint = $event" />
      <div v-if="props.traffic" class="legend traffic" :class="{ inline: overview }" role="status">
        <template v-if="!inSeoul">서울 지역만 교통 정보 제공</template>
        <template v-else-if="trafficStatus">{{ trafficStatus }}</template>
        <template v-else><span>실시간</span><span>원활</span><span>서행</span><span>정체</span></template>
      </div>
    </Teleport>
    <div v-if="journey && transit" class="legend" :class="{ regional: comparison }" role="group" aria-label="경로 기호">
      <span v-if="modes.has('rail')" class="rail"><i aria-hidden="true" />지하철</span>
      <span v-if="modes.has('bus')" class="bus"><svg aria-hidden="true" viewBox="0 0 30 12"><path d="M0 6h6m18 0h6" /><rect x="11" y="2" width="8" height="8" rx="1" /></svg>버스</span>
      <span v-if="modes.has('walk')" class="walk"><i aria-hidden="true" />도보</span>
    </div>
  </section>
</template>

<style scoped>
.canvas { container-type: size; position: relative; min-width: 0; height: 100%; background: var(--stage); }
.map { position: absolute; inset: 0; cursor: grab; }
.compare { position: absolute; top: 12px; left: max(10px, var(--left-gap)); display: flex; gap: 6px; align-items: center; min-height: 38px; padding: 0 12px; color: var(--ink); font: 600 .8125rem var(--font); border-radius: 10px; border: 1px solid var(--rule); background: var(--surface); box-shadow: 0 2px 10px #14294530; cursor: pointer; }
.compare:hover { background: #eef4ff; }
.compare svg { width: 18px; fill: none; stroke: var(--blue); stroke-width: 1.75; stroke-linejoin: round; }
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
.legend.regional { top: auto; bottom: 28px; }
.hint { position: absolute; font: 600 .875rem/1.5 var(--font); padding: 10px 15px; border: 0; border-radius: 24px; box-shadow: 0 2px 10px #14294530; }
.hint { left: calc(50% + var(--left-gap) / 2); bottom: 30px; translate: -50%; text-align: center; width: max-content; max-width: calc(100% - var(--left-gap) - 128px); background: #182f4b; color: white; pointer-events: none; }
.tools { --tool-size: 36px; position: absolute; right: 12px; top: 12px; display: grid; padding: 3px; gap: 2px; border-radius: var(--r-panel); background: var(--surface); border: 1px solid var(--rule); box-shadow: 0 4px 16px rgb(22 32 42 / .16); }
.tools button { width: var(--tool-size); height: var(--tool-size); display: grid; place-items: center; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--ink); cursor: pointer; }
.tools button:hover:not(:disabled, [aria-pressed=true]) { background: var(--paper); }
.tools button:disabled { opacity: .5; cursor: wait; }
.tools button { transition: color .15s, background-color .15s, transform .14s; }
.tools button:active { transform: scale(.9); }
.tools .motion[aria-pressed=true] { color: var(--blue); background: #edf4ff; }
.layers { top: auto; bottom: 32px; }
.layers img { transition: filter .16s, opacity .16s, transform .22s var(--ease); }
.layers [aria-pressed=false] img { filter: grayscale(1); opacity: .65; transform: scale(.88); }
.layers button:hover img { transform: scale(1.09); }
.layers [aria-pressed=true] { background: #edf4ff; }
.legend, .hint { animation: appear .18s cubic-bezier(.16,1,.3,1); }
@keyframes appear { from { opacity: .35; transform: translateY(5px); } }
.tools hr { margin: 2px 4px; border: 0; border-top: 1px solid var(--rule); }
svg { width: 18px; height: 18px; stroke: currentColor; stroke-width: 1.8; fill: none; stroke-linecap: round; stroke-linejoin: round; }
.traffic.inline { position: static; max-width: none; padding: 12px; color: var(--ink); box-shadow: none; background: var(--paper); }
.traffic span + span::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: #19923c; }
.traffic span:nth-child(3)::before { background: #eda800; }
.traffic span:last-child::before { background: #da352b; }
@container (height < 380px) {
  .tools { --tool-size: 32px; right: 8px; top: 6px; }
  .layers { top: auto; bottom: 23px; }
  .tools hr { display: none; }
}
:deep(.ol-attribution) { background: #fffffff2; }
:deep(.ol-attribution ul) { line-height: 16px; }
@container (width < 520px) {
  .canvas.walking .layers { bottom: 40px; }
  .canvas:has(.guide.colored) .tools { --tool-size: 30px; }
}
@media (min-width: 801px) {
  .legend { left: max(18px, var(--left-gap)); max-width: calc(100% - var(--left-gap) - 119px); }
}
@media (max-width: 800px) {
  .legend { top: 12px; left: 10px; max-width: calc(100% - 114px); gap: 4px 9px; padding: 9px; }
  .legend span { gap: 4px; }
  .legend i { width: 21px; }
  .hint { bottom: 24px; font-size: .8125rem; padding: 8px 10px; }
}
@container (height < 324px) {
  .layers { grid-auto-flow: column; bottom: 22px; }
  .hint { left: 12px; translate: none; max-width: calc(100% - 140px); font-size: .75rem; padding: 7px 10px; }
}
@container (height < 258px) {
  .tools { --tool-size: 30px; grid-auto-flow: column; }
  .legend { top: 6px; max-width: calc(100% - 196px); padding: 6px; font-size: .75rem; }
}
</style>
