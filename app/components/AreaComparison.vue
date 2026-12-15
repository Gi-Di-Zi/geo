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

const emit = defineEmits<{ expand: []; overview: [] }>()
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
const palette = ['#a23019', '#e6682e', '#ffc480', '#80dfbf', '#12a389', '#006259']
const shades = computed(() => metric.value === 'rent' ? [...palette].reverse() : palette)

const context = computed(() => {
  const area = current.value

  if (!area) return ''

  if (metric.value === 'satisfaction') return area.rent ? '월세 중앙값 ' + area.rent.monthly + '만 원' : ''

  if (metric.value === 'rent') {
    return area.rent ? '보증금 ' + area.rent.deposit.toLocaleString('ko-KR') + '만 원 · 계약 ' + area.rent.contracts + '건' : ''
  }

  if (metric.value === 'employers') return area.workers === undefined ? '' : '직장인구 ' + area.workers.toLocaleString('ko-KR') + '명'

  if (!area.social) return ''
  const prefix = metric.value === 'popularity' ? '외식업 ' + area.social.shops + '곳 · ' : ''

  return prefix + '주말 추정 결제 ' + area.social.weekends.toLocaleString('ko-KR') + '건'
})

const styles = new Map<string, Style>()

function paint(feature: FeatureLike, resolution: number) {
  const id = String(feature.getId())
  const area = props.areas[id]

  if (!area) return
  const label = resolution < 17
  const close = resolution < 7
  const key = id + (close ? 'detail' : label ? 'label' : '')
  const cached = styles.get(key)

  if (cached) return cached
  const entry = scale.value.read(id)
  const color = shades.value[entry.level] ?? '#64748b'
  const difference = close && entry.difference ? ' (' + entry.difference + ')' : ''

  const style = new Style({
    fill: new Fill({ color: color + (close ? '50' : label ? '74' : '99') }),
    stroke: new Stroke({ color: color + 'c0', width: 1 }),
    text: label ? new Text({
      text: area.name + '\n' + entry.value + difference, font: 'bold 12px "IBM Plex Sans KR", sans-serif',
      fill: new Fill({ color: '#192f42' }), stroke: new Stroke({ color: 'white', width: 4 }), padding: [4, 8, 4, 8],
      overflow: true,
    }) : undefined,
  })

  styles.set(key, style)

  return style
}

const layer = new VectorLayer({ source, declutter: 'labels', style: paint })
const selected = new VectorSource()

const outline = new VectorLayer({
  source: selected,
  style: [
    new Style({ stroke: new Stroke({ color: '#ffffffde', width: 4 }) }),
    new Style({ stroke: new Stroke({ color: '#173958', width: 2 }) }),
  ],
})

const controller = new AbortController()
const base = useRuntimeConfig().app.baseURL

function inspect(point: Coordinate) {
  if (!ready.value || !enabled.value) return
  const feature = source.getFeaturesAtCoordinate(point)[0]
  const id = String(feature?.getId() ?? '')

  if (id === code.value) return
  code.value = id
  selected.clear(true)

  if (feature) selected.addFeature(feature)
}

function center() {
  const [width, height] = props.map.getSize() ?? []

  if (width && height) inspect(props.map.getCoordinateFromPixel([(width + props.inset()) / 2, height / 2]))
}

async function overview() {
  if (!ready.value) return
  emit('overview')
  enabled.value = true

  if (matchMedia('(max-width: 800px)').matches) {
    emit('expand')
    await nextTick()
    props.map.updateSize()
  }

  const view = props.map.getView()

  view.cancelAnimations()
  view.fit(source.getExtent()!, { padding: [180, 58, 34, props.inset() + 12], duration: props.motion ? 320 : 0 })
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
  outline.setVisible(value)

  if (value) center()
})

const events = [
  props.map.on('moveend', center),
  props.map.on('pointermove', e => {
    const view = props.map.getView()

    if (!e.dragging && !view.getInteracting() && !view.getAnimating() && e.originalEvent instanceof PointerEvent && e.originalEvent.pointerType === 'mouse') inspect(e.coordinate)
  }),
  props.map.on('singleclick', e => inspect(e.coordinate)),
]

onMounted(() => {
  props.map.getLayers().insertAt(1, layer)
  props.map.getLayers().insertAt(2, outline)
  void load()
})

onBeforeUnmount(() => {
  controller.abort()
  unByKey(events)
  props.map.removeLayer(layer)
  props.map.removeLayer(outline)
  outline.dispose()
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
          <span>{{ scale.spec.lower }}</span>
          <div class="ramp" role="img" :aria-label="scale.spec.name + ' 6단계'">
            <i v-for="(color, index) in shades" :key="color" :style="{ background: color }"
              :class="{ active: detail.level === index }" />
          </div>
          <span>{{ scale.spec.upper }}</span>
          <span v-if="scale.missing"><i class="empty" />자료 없음</span>
        </div>
        <span class="reference">{{ scale.reference }} <b v-if="detail.difference">{{ detail.difference }}</b></span>
        <div class="readout" v-if="current">
          <strong>{{ current.borough }} {{ current.name }}</strong><b>{{ detail.value }}</b>
          <span v-if="detail.rank">{{ metric === 'rent' ? '낮은' : '높은' }} 순 {{ detail.rank }}위 / {{ scale.count }}{{ metric === 'satisfaction' ? '개 구' : '개 동' }}</span>
          <span v-if="context">{{ context }}</span>
        </div>
        <div v-else class="readout">서울 지역만 비교해요</div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.area-key { position: absolute; top: 12px; left: max(10px, var(--left-gap)); display: grid; gap: 5px; width: 264px; max-width: calc(100% - max(10px, var(--left-gap)) - 68px); padding: 6px; color: #203956; background: white; border-radius: 12px; box-shadow: 0 2px 10px #14294530; font: 500 .8125rem/1.4 var(--font); font-variant-numeric: tabular-nums; }
.row, .scale, .scale span, .reference { display: flex; align-items: center; }
.row { gap: 2px; }
strong { padding: 0 5px; }
button { border-radius: 7px; min-height: 32px; padding: 0 7px; font: 600 .8125rem var(--font); cursor: pointer; color: inherit; background: transparent; border: none; }
button:hover { background: #eef4ff; }
button[aria-pressed=true]:not(.toggle) { color: white; background: #203956; }
.overview { margin-left: auto; color: var(--blue); }
.toggle { display: grid; place-items: center; }
svg { width: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; }
.scale { gap: 7px; margin: 2px 5px; font-weight: 700; font-size: .75rem; }
.scale span { gap: 5px; }
.ramp { display: flex; flex: 1; gap: 1px; }
i { flex: 1; height: 10px; border-radius: 2px; }
i:nth-child(3) { margin-right: 3px; }
i.active { outline: 2px solid #203956; outline-offset: 1px; z-index: 1; }
i.empty { background: #64748b; width: 10px; flex: none; }
.reference { justify-content: space-between; margin-inline: 5px; color: #536478; font-size: .75rem; }
.readout { display: grid; grid-template-columns: 1fr auto; border-top: 1px solid var(--rule); padding: 5px 5px 1px; gap: 2px; }
.readout strong { padding: 0; }
.readout span { grid-column: 1 / -1; color: #536478; font-size: .75rem; }
@container (width < 390px) {
  .area-key { top: 6px; left: 6px; }
  button { padding-inline: 5px; }
}
@container (height < 290px) {
  .readout { display: none; }
}
@container (height < 258px) and (width < 450px) {
  .area-key { top: 6px; left: 6px; max-width: calc(100% - 160px); gap: 3px; }
  .row, .scale { flex-wrap: wrap; }
  .scale { gap: 5px; margin-inline: 2px; }
  .ramp { min-width: 60px; }
  .row button, .row strong, .scale { font-size: .75rem; padding-inline: 3px; }
  .row button { min-height: 26px; }
}
@container (height < 258px) and (width < 365px) {
  .row strong { width: 100%; }
  .scale span:last-child:has(i.empty) { width: 100%; }
}
</style>
