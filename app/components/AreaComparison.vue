<script setup lang="ts">
import type OlMap from 'ol/Map'
import type { Coordinate } from 'ol/coordinate'
import type { FeatureLike } from 'ol/Feature'
import GeoJSON from 'ol/format/GeoJSON'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import { Fill, Stroke, Style, Text } from 'ol/style'
import { unByKey } from 'ol/Observable'
import type { District } from '#shared/directions/network'
import { areaScale, metrics, type Metric } from '../utils/area-comparison'

const props = defineProps<{
  map: OlMap
  purpose: 'home' | 'employers' | 'shops' | 'popularity'
  budget?: number
  areas: Record<string, District>
  motion: boolean
  inset: () => number
}>()

const emit = defineEmits<{ expand: [] }>()
const home = props.purpose === 'home'
const metric = ref<Metric>(props.purpose === 'home' ? 'satisfaction' : props.purpose)
const scale = computed(() => areaScale(props.areas, metric.value, props.budget))
const enabled = ref(true)
const ready = ref(false)
const failed = ref(false)
const code = ref('')
const current = computed(() => props.areas[code.value])
const detail = computed(() => scale.value.read(code.value))
const source = new VectorSource({ attributions: '<a href="https://data.seoul.go.kr/dataList/OA-22160/S/1/datasetView.do" target="_blank" rel="noopener">서울특별시 행정동 경계</a>' })
const colors = { positive: '#00796b', negative: '#b74d23', unknown: '#64748b' }
const low = computed(() => metric.value === 'rent' ? colors.positive : colors.negative)
const high = computed(() => metric.value === 'rent' ? colors.negative : colors.positive)
const styles = new Map<string, Style>()

function paint(feature: FeatureLike, resolution: number) {
  const id = String(feature.getId())
  const area = props.areas[id]

  if (!area) return
  const label = resolution < 15
  const key = id + (label ? 'label' : '')
  const cached = styles.get(key)

  if (cached) return cached
  const entry = scale.value.read(id)
  const color = entry.band === 'unknown' ? colors.unknown : entry.band === 'lower' ? low.value : high.value

  const style = new Style({
    fill: new Fill({ color: color + (resolution > 15 ? '57' : '38') }),
    stroke: new Stroke({ color: color + 'ac', width: 1 }),
    text: label ? new Text({
      text: area.name + '\n' + entry.value, font: 'bold 12px "IBM Plex Sans KR", sans-serif',
      fill: new Fill({ color: '#192f42' }), stroke: new Stroke({ color: 'white', width: 4 }), padding: [4, 8, 4, 8],
      overflow: true,
    }) : undefined,
  })

  styles.set(key, style)

  return style
}

const layer = new VectorLayer({ source, declutter: 'labels', style: paint })
const controller = new AbortController()
const base = useRuntimeConfig().app.baseURL

function inspect(point: Coordinate) {
  if (!ready.value || !enabled.value) return
  code.value = String(source.getFeaturesAtCoordinate(point)[0]?.getId() ?? '')
}

function center() {
  const [width, height] = props.map.getSize() ?? []

  if (width && height) inspect(props.map.getCoordinateFromPixel([(width + props.inset()) / 2, height / 2]))
}

async function overview() {
  if (!ready.value) return
  enabled.value = true

  if (matchMedia('(max-width: 800px)').matches) {
    emit('expand')
    await nextTick()
    props.map.updateSize()
  }

  const view = props.map.getView()

  view.cancelAnimations()
  view.fit(source.getExtent()!, { padding: [132, 58, 34, props.inset() + 12], duration: props.motion ? 260 : 0 })
}

async function load() {
  failed.value = false

  try {
    const response = await fetch(base + 'seoul-areas-v1.json', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]) })

    if (!response.ok) throw new Error('경계 응답 오류')
    const features = new GeoJSON().readFeatures(await response.json(), { featureProjection: 'EPSG:3857' })

    if (controller.signal.aborted) return

    if (new Set(features.map(f => f.getId())).size !== Object.keys(props.areas).length || features.some(f => !props.areas[String(f.getId())])) {
      throw new Error('행정동 경계 불일치')
    }

    source.addFeatures(features)
    ready.value = true
    center()
  } catch {
    if (!controller.signal.aborted) failed.value = true
  }
}

watch(scale, () => {
  styles.clear()
  layer.changed()
})

watch(enabled, value => {
  layer.setVisible(value)

  if (value) center()
})

const events = [
  props.map.on('moveend', center),
  props.map.on('pointermove', e => {
    if (!e.dragging && e.originalEvent instanceof PointerEvent && e.originalEvent.pointerType === 'mouse') inspect(e.coordinate)
  }),
  props.map.on('singleclick', e => inspect(e.coordinate)),
]

onMounted(() => {
  props.map.getLayers().insertAt(1, layer)
  void load()
})

onBeforeUnmount(() => {
  controller.abort()
  unByKey(events)
  props.map.removeLayer(layer)
  layer.dispose()
})
</script>

<template>
  <section class="area-key" aria-label="지역 비교 지도">
    <div class="row">
      <template v-if="home">
        <button v-for="id in (['satisfaction', 'rent'] as const)" :key="id" :aria-pressed="enabled && metric === id" @click="metric = id; enabled = true">{{ metrics[id].name }}</button>
      </template>
      <strong v-else>{{ scale.spec.name }}</strong>
      <button class="overview" :disabled="!ready" @click="overview">서울 전체</button>
      <button class="toggle" :aria-label="enabled ? '지역 비교 끄기' : '지역 비교 켜기'" :aria-pressed="enabled" @click="enabled = !enabled">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M1 10Q10-3 19 10Q10 23 1 10Z"/><circle cx="10" cy="10" r="3"/><path v-if="!enabled" d="M2 2l16 16"/></svg>
      </button>
    </div>
    <template v-if="enabled">
      <button v-if="failed" @click="load">행정동 경계 다시 불러오기</button>
      <span v-else-if="!ready" role="status">지역 자료 불러오는 중…</span>
      <template v-else>
        <div class="scale">
          <span><i :style="{ background: low }" />{{ scale.spec.lower }}</span>
          <span><i :style="{ background: high }" />{{ scale.spec.upper }}</span>
          <span v-if="scale.missing"><i :style="{ background: colors.unknown }" />자료 없음</span>
        </div>
        <span class="reference">{{ scale.reference }}</span>
        <div class="readout" v-if="current">{{ current.borough }} {{ metric === 'satisfaction' ? '' : current.name }}
          <b>{{ detail.value }}</b></div>
        <div v-else class="readout">서울 지역만 비교해요</div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.area-key { position: absolute; top: 12px; left: max(10px, var(--left-gap)); display: grid; gap: 5px; min-width: 190px; max-width: calc(100% - max(10px, var(--left-gap)) - 68px); padding: 6px; color: #203956; background: white; border-radius: 12px; box-shadow: 0 2px 10px #14294530; font: 500 .8125rem/1.4 var(--font); font-variant-numeric: tabular-nums; }
.row, .scale, .scale span, .readout { display: flex; align-items: center; }
.row { gap: 2px; }
strong { padding: 0 5px; }
button { border-radius: 7px; min-height: 32px; padding: 0 7px; font: 600 .8125rem var(--font); cursor: pointer; color: inherit; background: transparent; border: none; }
button:hover { background: #eef4ff; }
button[aria-pressed=true]:not(.toggle) { color: white; background: #203956; }
.overview { margin-left: auto; color: var(--blue); }
.toggle { display: grid; place-items: center; }
svg { width: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; }
.scale { gap: 12px; margin: 1px 5px 0; font-weight: 700; }
.scale span { gap: 5px; }
i { width: 12px; height: 12px; border-radius: 3px; }
.reference { margin-inline: 5px; color: #536478; font-size: .75rem; }
.readout { border-top: 1px solid var(--rule); padding: 5px 5px 1px; justify-content: space-between; gap: 6px; }
@container (width < 390px) {
  .area-key { top: 6px; left: 6px; }
  button { padding-inline: 5px; }
}
@container (height < 290px) {
  .readout { display: none; }
}
@container (height < 258px) and (width < 390px) {
  .area-key { min-width: 0; width: calc(100% - 157px); gap: 3px; }
  .row, .scale { flex-wrap: wrap; }
  .scale { gap: 5px; }
  .row button, .row strong, .scale { font-size: .75rem; padding-inline: 3px; }
  .row button { min-height: 26px; }
  .row strong { width: 100%; }
}
</style>
