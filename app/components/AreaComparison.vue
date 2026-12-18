<script setup lang="ts">
import type OlMap from 'ol/Map'
import type { Coordinate } from 'ol/coordinate'
import type { FeatureLike } from 'ol/Feature'
import MultiPolygon from 'ol/geom/MultiPolygon'
import TopoJSON from 'ol/format/TopoJSON'
import GeoJSON from 'ol/format/GeoJSON'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import { Fill, Stroke, Style, Text } from 'ol/style'
import { unByKey } from 'ol/Observable'
import type { District } from '#shared/directions/network'
import { regions, rentLimits, type RegionalTable } from '#shared/directions/regions'
import { areaScale, metrics, nationalScale, type Metric } from '../utils/area-comparison'

const props = defineProps<{
  map: OlMap
  purpose: 'home' | 'employers' | 'shops' | 'popularity'
  budget?: number
  example?: boolean
  local: boolean
  areas?: Record<string, District>
  motion: boolean
  inset: () => number
}>()

const emit = defineEmits<{ expand: []; overview: []; close: [] }>()
const home = props.purpose === 'home'
const metric = ref<Metric>(props.purpose === 'home' ? 'satisfaction' : props.purpose)
const dataset = home ? 'housing' : props.purpose === 'popularity' ? 'visits' : 'business'
const national = ref(!props.local || !props.areas)
const table = shallowRef<RegionalTable>({})
const limit = ref(props.budget && rentLimits.includes(props.budget) ? props.budget : 50)

const scale = computed(() => national.value
  ? nationalScale(table.value, metric.value, limit.value)
  : areaScale(props.areas ?? {}, metric.value, props.budget))

const unit = computed(() => national.value ? home ? '개 시도' : '개 시군구' : metric.value === 'satisfaction' ? '개 구' : '개 동')

const notes = {
  housing: '2025 주거환경 만족 응답률',
  business: '2024 사업체노동실태현황',
  visits: '2026년 11월 외지인 연인원 추정',
}

const ready = ref(false)
const failed = ref(false)
const code = ref('')
const current = computed(() => props.areas?.[code.value])
const name = computed(() => national.value ? code.value.replace('세종특별자치시 세종시', '세종특별자치시') : current.value ? current.value.borough + ' ' + current.value.name : '')
const detail = computed(() => scale.value.read(code.value))
const names = computed(() => Object.keys(table.value).sort((a, b) => a.localeCompare(b, 'ko')))

const leaders = computed(() => names.value.map(id => ({ id, ...scale.value.read(id) }))
  .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity)).slice(0, 5))

const source = new VectorSource()
const seoulCredit = '<a href="https://data.seoul.go.kr/dataList/OA-22160/S/1/datasetView.do" target="_blank" rel="noopener">서울특별시 행정동 경계</a>'
const boundaryCredit = '<a href="https://sgis.kostat.go.kr" target="_blank" rel="noopener">통계청 SGIS</a> · <a href="https://github.com/vuski/admdongkor" target="_blank" rel="noopener">vuski 경계 가공</a> <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>'

const credit = {
  housing: '<a href="https://stat.molit.go.kr/portal/cate/statMetaView.do?hRsId=327&hFormId=5403&hSelectId=5403&sFormId=5403" target="_blank" rel="noopener">국토교통부</a>',
  business: '<a href="https://kosis.kr/statHtml/statHtml.do?orgId=118&tblId=DT_118N_SAUPM75" target="_blank" rel="noopener">고용노동부</a>',
  visits: '<a href="https://datalab.visitkorea.or.kr/datalab/portal/bda/getInquiryBySexAndAge.do" target="_blank" rel="noopener">한국관광공사</a>',
}

const palette = ['#a23019', '#e6682e', '#ffc480', '#80dfbf', '#12a389', '#006259']
const shades = computed(() => scale.value.cheaper ? [...palette].reverse() : palette)

const context = computed(() => {
  if (national.value) {
    const workers = table.value[code.value]?.workers

    return workers ? '전체 종사자 ' + workers.toLocaleString('ko-KR') + '명' : ''
  }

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

const styles = new Map<string, Style[]>()

// 여러 섬이 포함된 지역도 가장 넓은 영역에 이름을 한 번만 쓴다.
function labelGeometry(feature: FeatureLike) {
  const geometry = feature.getGeometry()

  if (!(geometry instanceof MultiPolygon)) return

  return geometry.getPolygons().reduce((largest, part) => part.getArea() > largest.getArea() ? part : largest)
}

function paint(feature: FeatureLike, resolution: number) {
  const id = String(feature.getId())
  const area = national.value ? id.split(' ').at(-1) : props.areas?.[id]?.name

  if (!area) return
  const label = resolution < (national.value ? home ? 1600 : 640 : 17)
  const close = resolution < (national.value ? home ? 500 : 140 : 7)
  const key = id + (close ? 'detail' : label ? 'label' : '')
  const cached = styles.get(key)

  if (cached) return cached
  const entry = scale.value.read(id)
  const color = shades.value[entry.level] ?? '#64748b'
  const difference = close && entry.difference ? ' (' + entry.difference + ')' : ''

  const style = [new Style({
    fill: new Fill({ color: color + (close ? '50' : label ? '74' : '99') }),
    stroke: new Stroke({ color: color + 'c0', width: 1 }),
  })]

  if (label) style.push(new Style({
    geometry: labelGeometry(feature),
    text: new Text({
      text: area + '\n' + entry.value + difference, font: 'bold 12px "IBM Plex Sans KR", sans-serif',
      fill: new Fill({ color: '#192f42' }), stroke: new Stroke({ color: 'white', width: 4 }), padding: [4, 8, 4, 8],
      overflow: true,
    }),
  }))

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

let controller: AbortController | undefined
const base = useRuntimeConfig().app.baseURL

function inspect(point: Coordinate) {
  if (!ready.value) return
  const feature = source.getFeaturesAtCoordinate(point)[0]
  const id = String(feature?.getId() ?? '')

  if (props.example && !id) return
  code.value = id
}

watch(code, id => {
  selected.clear(true)
  const feature = source.getFeatureById(id)

  if (feature && !Array.isArray(feature)) selected.addFeature(feature)
})

function focusRegion(id: string) {
  code.value = id

  if (!id) return overview()
  const feature = source.getFeatureById(id)
  const extent = feature && !Array.isArray(feature) ? feature.getGeometry()?.getExtent() : undefined

  if (extent) props.map.getView().fit(extent, { padding: [54, 48, 68, 48], maxZoom: 12 })
}

function center() {
  const [width, height] = props.map.getSize() ?? []

  if (!props.example && width && height) inspect(props.map.getCoordinateFromPixel([(width + props.inset()) / 2, height / 2]))
}

async function overview() {
  if (!ready.value) return

  if (props.example) {
    const extent = source.getExtent()

    if (extent) props.map.getView().fit(extent, { padding: [20, 24, 52, 24] })

    return
  }

  emit('overview')

  if (matchMedia('(max-width: 800px)').matches) {
    emit('expand')
    await nextTick()
    props.map.updateSize()
  }

  if (!ready.value || controller?.signal.aborted) return
  const view = props.map.getView()

  const inset = props.inset()
  const wide = national.value && (props.map.getSize()?.[0] ?? 0) - inset > 880
  const padding = wide ? [64, 58, 48, inset + 162] : [national.value ? 214 : 190, 58, 46, inset + 12]

  view.cancelAnimations()
  view.fit(source.getExtent()!, { padding, duration: props.motion ? 320 : 0 })
}

async function load(country = national.value, fit = false) {
  if (ready.value && country === national.value) return overview()
  controller?.abort()
  const active = new AbortController()

  controller = active
  national.value = country
  ready.value = false
  failed.value = false
  code.value = ''
  selected.clear(true)
  source.clear(true)
  source.setAttributions(undefined)
  table.value = {}

  try {
    const file = country ? regions[dataset].file : 'seoul-areas-v1.json'
    const response = await fetch(base + file, { signal: AbortSignal.any([active.signal, AbortSignal.timeout(12000)]) })

    if (!response.ok) throw new Error('경계 응답 오류')
    const data = await response.json()

    if (active.signal.aborted) return
    const options = { featureProjection: 'EPSG:3857' }

    const features = country
      ? new TopoJSON().readFeatures(data.topology, options)
      : new GeoJSON().readFeatures(data, options)

    const areas = country ? data.values : props.areas
    const expected = country ? regions[dataset].count : Object.keys(areas).length

    if (features.length !== expected || new Set(features.map(f => f.getId())).size !== expected || features.some(f => !areas[String(f.getId())])) {
      throw new Error('지역 경계 불일치')
    }

    if (country) table.value = data.values
    source.setAttributions(country ? [credit[dataset], boundaryCredit] : seoulCredit)
    source.addFeatures(features)
    ready.value = true

    if (fit || props.example) await overview()
    else center()
  } catch {
    if (!active.signal.aborted) failed.value = true
  }
}

watch(scale, () => {
  styles.clear()
  layer.changed()
})

const events = [
  props.map.on('moveend', center),
  props.map.on('change:size', () => {
    if (props.example) void overview()
  }),
  props.map.on('pointermove', e => {
    const view = props.map.getView()

    if (!props.example && !e.dragging && !view.getInteracting() && !view.getAnimating() && e.originalEvent instanceof PointerEvent && e.originalEvent.pointerType === 'mouse') inspect(e.coordinate)
  }),
  props.map.on('singleclick', e => inspect(e.coordinate)),
]

onMounted(() => {
  const position = props.example ? 0 : 1

  props.map.getLayers().insertAt(position, layer)
  props.map.getLayers().insertAt(position + 1, outline)
  void load()
})

onBeforeUnmount(() => {
  controller?.abort()
  ready.value = false
  unByKey(events)
  props.map.removeLayer(layer)
  props.map.removeLayer(outline)
  outline.dispose()
  layer.dispose()
})
</script>

<template>
  <section class="area-key" :class="{ example }" aria-label="지역 비교 지도">
    <div v-if="!example" class="row">
      <button :aria-pressed="!national" :disabled="!areas" @click="load(false, true)">서울 전체</button>
      <button :aria-pressed="national" @click="load(true, true)">전국 보기</button>
      <button class="toggle" aria-label="지역 비교 끄기" aria-pressed="true" @click="emit('close')">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M1 10Q10-3 19 10Q10 23 1 10Z"/><circle cx="10" cy="10" r="3"/></svg>
      </button>
    </div>
    <div v-if="home" class="row">
      <button v-for="id in (['satisfaction', 'rent'] as const)" :key="id" :aria-pressed="metric === id" @click="metric = id">{{ metrics[id].name }}</button>
      <select v-if="national && metric === 'rent'" v-model="limit" aria-label="전국 월세 기준">
        <option v-for="n in rentLimits" :key="n" :value="n">{{ n }}만 원 이하</option>
      </select>
    </div>
    <strong v-else-if="!example">{{ scale.spec.name }}</strong>
    <button v-if="failed" @click="load()">지역 자료 다시 불러오기</button>
    <span v-else-if="!ready" role="status">지역 자료 불러오는 중…</span>
    <template v-else>
      <span v-if="national" class="reference">{{ metric === 'rent' ? '2025 보증금 있는 월세 · 아파트 포함' : notes[dataset] }}</span>
      <div class="scale">
        <span>{{ national && metric === 'rent' ? '비율 낮음' : scale.spec.lower }}</span>
        <div class="ramp" role="img" :aria-label="scale.spec.name + ' 6단계'">
          <i v-for="(color, index) in shades" :key="color" :style="{ background: color }"
            :class="{ active: detail.level === index }" />
        </div>
        <span>{{ scale.spec.upper }}</span>
        <span v-if="scale.missing"><i class="empty" />자료 없음</span>
      </div>
      <span class="reference">{{ scale.reference }} <b v-if="detail.difference">{{ detail.difference }}</b></span>
      <div v-if="example" class="choose">
        <select v-model="code" aria-label="지역 선택" @change="focusRegion(code)">
          <option value="">지역 선택</option>
          <option v-for="id in names" :key="id" :value="id">{{ id }}</option>
        </select>
        <button @click="overview">전국 보기</button>
      </div>
      <div v-if="name" class="readout">
        <strong>{{ name }}</strong><b>{{ detail.value }}</b>
        <span v-if="detail.rank">{{ scale.cheaper ? '낮은' : '높은' }} 순 {{ detail.rank }}위 / {{ scale.count }}{{ unit }}</span>
        <span v-if="context">{{ context }}</span>
      </div>
      <div v-else class="readout">{{ national ? '지역을 누르면 수치와 순위가 보여요' : '서울 밖은 전국 보기로 비교하세요' }}</div>
      <div v-if="example" class="leaders">
        <h3>{{ scale.spec.name }} 상위 지역</h3>
        <button v-for="item in leaders" :key="item.id" :aria-pressed="item.id === code" @click="focusRegion(item.id)">
          <span>{{ item.rank }}위</span>{{ item.id }}<b>{{ item.value }}</b>
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.area-key { position: absolute; top: 12px; left: max(10px, var(--left-gap)); display: grid; gap: 5px; width: 264px; max-width: calc(100% - max(10px, var(--left-gap)) - 68px); padding: 6px; color: #203956; background: white; border-radius: 12px; box-shadow: 0 2px 10px #14294530; font: 500 .8125rem/1.4 var(--font); font-variant-numeric: tabular-nums; }
.row, .scale, .scale span, .reference { display: flex; align-items: center; }
.row { gap: 2px; flex-wrap: wrap; }
strong { padding: 0 5px; }
button { border-radius: 7px; min-height: 32px; padding: 0 7px; font: 600 .8125rem var(--font); cursor: pointer; color: inherit; background: transparent; border: none; }
button:hover { background: #eef4ff; }
button[aria-pressed=true]:not(.toggle) { color: white; background: #203956; }
.row select { padding: 3px 0; background: white; font: inherit; color: inherit; border: 1px solid var(--rule); border-radius: 6px; }
.toggle { margin-left: auto; display: grid; place-items: center; }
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
  .row select { font-size: .75rem; }
  .scale span:last-child:has(i.empty) { width: 100%; }
}
.area-key.example { position: static; width: auto; max-width: none; padding: 0; margin-top: 14px; box-shadow: none; gap: 10px; font-size: .9rem; }
.example .reference, .example .scale { margin: 0; font-size: .8125rem; flex-wrap: wrap; }
.example .ramp { min-width: 90px; }
.example .readout { background: var(--paper); padding: 10px 12px; border: 0; border-radius: 6px; }
.example .row { gap: 6px; }
.example .row button, .choose button, .choose select { min-height: 36px; padding-inline: 9px; border: 1px solid #acb9c7; border-radius: 6px; }
.choose { display: flex; gap: 8px; }
.choose select { flex: 1; min-width: 0; color: var(--ink); background: white; font: inherit; }
.leaders h3 { font-size: 1rem; margin-block: 10px; }
.leaders button { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 40px; border-radius: 0; border-top: 1px solid var(--rule); text-align: left; }
.leaders b { margin-left: auto; white-space: nowrap; }
.leaders span { flex: none; font-weight: 400; }
</style>
