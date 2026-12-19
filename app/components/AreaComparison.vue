<script setup lang="ts">
import type OlMap from 'ol/Map'
import type { Coordinate } from 'ol/coordinate'
import type { FeatureLike } from 'ol/Feature'
import Point from 'ol/geom/Point'
import { fromLonLat } from 'ol/proj'
import VectorLayer from 'ol/layer/Vector'
import VectorImageLayer from 'ol/layer/VectorImage'
import { containsExtent } from 'ol/extent'
import VectorSource from 'ol/source/Vector'
import { Circle, Fill, Stroke, Style, Text } from 'ol/style'
import { unByKey } from 'ol/Observable'
import type { Place } from '#shared/directions/network'
import { seoulTopics, type AreaTopic } from '#shared/directions/regions'
import { seoulAreas, type SeoulAreas } from '../utils/seoul-areas'
import { areaScale, boroughScale, metrics, type Metric } from '../utils/area-comparison'

const props = defineProps<{
  map: OlMap
  purpose: AreaTopic
  budget?: number
  example?: boolean
  motion: boolean
  inset: () => number
}>()

const emit = defineEmits<{ expand: []; overview: []; close: []; directions: [target: Place] }>()
const home = props.purpose === 'home'
const metric = ref<Metric>(home ? 'satisfaction' : props.purpose === 'social' ? 'popularity' : props.purpose)
const data = shallowRef<SeoulAreas>()
const failed = ref(false)

// 외지인 방문은 구별 연인원, 상권 인기는 추천에도 쓰는 행정동별 상대 점수다.
const boroughMetric = computed(() => {
  const id = metric.value

  if (props.example && props.purpose !== 'social' && id !== 'rent' && id !== 'employers') return id
})

const byBorough = computed(() => Boolean(boroughMetric.value))

const scale = computed(() => {
  const area = data.value
  const id = metric.value

  if (area && boroughMetric.value) return boroughScale(area.districts, area.boroughs, boroughMetric.value)

  return areaScale(area?.districts ?? {}, id, props.budget)
})

const unit = computed(() => byBorough.value || metric.value === 'satisfaction' ? '개 구' : '개 동')

const note = computed(() => metric.value === 'rent'
  ? '2026년 9~11월 서울시 · 신규 월세 중앙값 (아파트 제외)'
  : seoulTopics.find(item => item.id === props.purpose)?.note)

const code = ref('')
const current = computed(() => data.value?.districts[code.value])

function regionName(id: string) {
  const area = data.value?.districts[id]

  return area ? area.borough + ' ' + area.name : id
}

const detail = computed(() => scale.value.read(code.value))

const names = computed(() => Object.keys((byBorough.value ? data.value?.boroughs : data.value?.districts) ?? {})
  .sort((a, b) => regionName(a).localeCompare(regionName(b), 'ko')))

const leaders = computed(() => names.value.map(id => ({ id, ...scale.value.read(id) }))
  .filter(item => item.rank !== undefined).sort((a, b) => a.rank! - b.rank!).slice(0, 5))

const targets = computed(() => {
  const areas = data.value

  if (!areas || !code.value || !props.example) return []
  const ids = areas.codes.get(code.value) ?? [code.value]

  return ids.flatMap(id => areas.targets[id] ?? []).sort((a, b) =>
    Number(a.detail.startsWith('버스 ')) - Number(b.detail.startsWith('버스 ')) || a.name.localeCompare(b.name, 'ko'))
})

const targetIndex = ref(0)
const target = computed(() => targets.value[targetIndex.value])
const source = new VectorSource()
const seoulCredit = '<a href="https://data.seoul.go.kr/dataList/OA-22160/S/1/datasetView.do" target="_blank" rel="noopener">서울특별시 행정동 경계</a>'

const palette = ['#a23019', '#e6682e', '#ffc480', '#80dfbf', '#12a389', '#006259']
const shades = computed(() => scale.value.cheaper ? [...palette].reverse() : palette)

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

  const change = (area.social.weekends / area.social.previous - 1) * 100

  return prefix + '주말 추정 결제 ' + area.social.weekends.toLocaleString('ko-KR') + '건'
    + (props.purpose === 'social' ? ' · 전 분기 대비 ' + (change > 0 ? '+' : '') + change.toFixed(1) + '%' : '')
})

const styles = new Map<string, Style[]>()

function paint(feature: FeatureLike, resolution: number) {
  const id = String(feature.getId())
  const area = byBorough.value ? id : data.value?.districts[id]?.name

  if (!area) return
  const label = byBorough.value || resolution < 17
  const compact = resolution >= 130
  const close = resolution < (byBorough.value ? 30 : 7)
  const key = id + (close ? 'detail' : compact ? 'compact' : label ? 'label' : '')
  const cached = styles.get(key)

  if (cached) return cached
  const entry = scale.value.read(id)
  const color = shades.value[entry.level] ?? '#64748b'
  const difference = close && entry.difference ? ' (' + entry.difference + ')' : ''

  const style = [new Style({
    fill: new Fill({ color: color + (close ? '50' : label ? '74' : '99') }),
    stroke: new Stroke({ color: byBorough.value ? '#344862a0' : color + 'c0', width: 1 }),
  })]

  if (label) style.push(new Style({
    zIndex: 3,
    text: new Text({
      text: compact ? area : area + '\n' + entry.value + difference, font: 'bold 12px "IBM Plex Sans KR", sans-serif',
      fill: new Fill({ color: '#192f42' }), stroke: new Stroke({ color: 'white', width: 4 }), padding: compact ? [2, 3, 2, 3] : [4, 8, 4, 8],
      overflow: true,
    }),
  }))

  styles.set(key, style)

  return style
}

// 서울 전체가 들어올 때만 색칠을 이미지로 재사용한다. 확대 화면에서는 긴 드래그에도 경계가 잘리지 않게 한다.
const colors = new VectorImageLayer({ source, visible: false, style: (feature, resolution) => paint(feature, resolution)?.[0] })

const layer = new VectorLayer({
  source, declutter: 'labels',
  style(feature, resolution) {
    const style = paint(feature, resolution)

    if (!style) return
    const visible = colors.getVisible() ? style.slice(1) : style

    if (feature.getId() === code.value) return highlighted(visible)

    return visible.length ? visible : undefined
  },
})

function cacheOverview() {
  const view = props.map.getView()
  const size = props.map.getSize()
  const extent = source.getExtent()
  const visible = Boolean(layer.getVisible() && extent && size && containsExtent(view.calculateExtent(size), extent))

  if (colors.getVisible() === visible) return
  colors.setVisible(visible)
  layer.changed()
}

function highlighted(style: Style[]) {
  return [
    ...style,
    new Style({ zIndex: 1, stroke: new Stroke({ color: '#ffffffde', width: 4 }) }),
    new Style({ zIndex: 2, stroke: new Stroke({ color: '#173958', width: 2 }) }),
    ...(target.value ? [pin] : []),
  ]
}

let disposed = false

const pin = new Style({
  zIndex: 4, image: new Circle({ radius: 6, declutterMode: 'obstacle', fill: new Fill({ color: '#1659ca' }), stroke: new Stroke({ color: 'white', width: 3 }) }),
})

watch(target, place => {
  if (place) pin.setGeometry(new Point(fromLonLat(place.point)))
  layer.changed()
})

function inspect(point: Coordinate) {
  if (!data.value || !layer.getVisible()) return
  const feature = source.getFeaturesAtCoordinate(point)[0]
  const id = String(feature?.getId() ?? '')

  if (props.example && !id) return
  code.value = id
}

watch(code, () => {
  targetIndex.value = 0
  layer.changed()
})

function focusRegion(id: string) {
  code.value = id

  if (!id) return overview()
  const feature = source.getFeatureById(id)
  const extent = feature && !Array.isArray(feature) ? feature.getGeometry()?.getExtent() : undefined

  if (extent) {
    emit('overview')
    props.map.getView().fit(extent, { padding: [36, 64, 50, props.inset() + 24], maxZoom: 14 })
  }
}

function center() {
  const [width, height] = props.map.getSize() ?? []

  if (!props.example && width && height) inspect(props.map.getCoordinateFromPixel([(width + props.inset()) / 2, height / 2]))
}

async function overview() {
  if (!data.value || !props.map.getSize()?.[0]) return

  emit('overview')

  if (props.example) {
    const extent = source.getExtent()

    if (extent) props.map.getView().fit(extent, { padding: [22, 62, 44, props.inset() + 18] })

    return
  }

  if (matchMedia('(max-width: 800px)').matches) {
    emit('expand')
    await nextTick()
    props.map.updateSize()
  }

  if (disposed) return
  const view = props.map.getView()

  const inset = props.inset()
  const padding = [158, 58, 46, inset + 12]

  view.cancelAnimations()
  view.fit(source.getExtent()!, { padding, duration: props.motion ? 320 : 0 })
}

function drawAreas() {
  if (!data.value) return
  code.value = ''
  source.clear(true)
  source.addFeatures(byBorough.value ? data.value.boroughFeatures : data.value.features)
  cacheOverview()

  if (props.example && layer.getVisible()) void overview()
  else center()
}

async function load() {
  failed.value = false

  try {
    const areas = await seoulAreas()

    if (disposed) return
    data.value = areas
    source.setAttributions(seoulCredit)
    drawAreas()
  } catch {
    if (!disposed) failed.value = true
  }
}

watch(byBorough, drawAreas)

watch(scale, () => {
  styles.clear()
  colors.changed()
  layer.changed()
})

const events = [
  props.map.on('moveend', cacheOverview),
  props.map.on('moveend', center),
  props.map.on('change:size', () => {
    if (props.example && layer.getVisible() && props.map.getSize()?.[0]) focusRegion(code.value)
  }),
  props.map.on('pointermove', e => {
    const view = props.map.getView()

    if (!props.example && !e.dragging && !view.getInteracting() && !view.getAnimating() && e.originalEvent instanceof PointerEvent && e.originalEvent.pointerType === 'mouse') inspect(e.coordinate)
  }),
  props.map.on('singleclick', e => inspect(e.coordinate)),
]

defineExpose({ target })

onDeactivated(() => {
  layer.setVisible(false)
  colors.setVisible(false)
})

onActivated(() => {
  if (layer.getVisible()) return
  layer.setVisible(true)
  cacheOverview()
  focusRegion(code.value)
})

onMounted(() => {
  props.map.getLayers().insertAt(1, colors)
  props.map.getLayers().insertAt(2, layer)
  void load()
})

onBeforeUnmount(() => {
  disposed = true
  unByKey(events)
  props.map.removeLayer(colors)
  props.map.removeLayer(layer)
  source.clear(true)

  // OpenLayers는 다음 프레임까지 이전 레이어를 글꼴 갱신과 위치 판별에 참조한다.
  function disposeLayers() {
    colors.dispose()
    layer.dispose()
  }

  if (props.map.isRendered()) props.map.once('postrender', disposeLayers)
  else disposeLayers()
})
</script>

<template>
  <section class="area-key" :class="{ example }" aria-label="지역 비교 지도">
    <div v-if="!example" class="row">
      <button :disabled="!data" @click="overview">서울 전체</button>
      <button class="toggle" aria-label="지역 비교 끄기" aria-pressed="true" @click="emit('close')">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M1 10Q10-3 19 10Q10 23 1 10Z"/><circle cx="10" cy="10" r="3"/></svg>
      </button>
    </div>
    <div v-if="home" class="row">
      <button v-for="id in (['satisfaction', 'rent'] as const)" :key="id" :aria-pressed="metric === id" @click="metric = id">{{ metrics[id].name }}</button>
    </div>
    <strong v-else-if="!example">{{ scale.spec.name }}</strong>
    <button v-if="failed" @click="load()">지역 자료 다시 불러오기</button>
    <span v-else-if="!data" role="status">지역 자료 불러오는 중…</span>
    <template v-else>
      <span v-if="example" class="reference">{{ note }}</span>
      <div class="scale">
        <span>{{ scale.cheaper && !budget ? '낮음' : scale.spec.lower }}</span>
        <div class="ramp" role="img" :aria-label="scale.spec.name + ' 6단계'">
          <i v-for="(color, index) in shades" :key="color" :style="{ background: color }"
            :class="{ active: detail.level === index }" />
        </div>
        <span>{{ scale.cheaper && !budget ? '높음' : scale.spec.upper }}</span>
        <span v-if="scale.missing"><i class="empty" />자료 없음</span>
      </div>
      <span class="reference">{{ scale.reference }} <b v-if="detail.difference">{{ detail.difference }}</b></span>
      <div v-if="example" class="choose">
        <select v-model="code" aria-label="지역 선택" @change="focusRegion(code)">
          <option value="">지역 선택</option>
          <option v-for="id in names" :key="id" :value="id">{{ regionName(id) }}</option>
        </select>
        <button @click="focusRegion('')">서울 전체</button>
      </div>
      <div v-if="code" class="readout" aria-live="polite">
        <strong>{{ regionName(code) }}</strong><b>{{ detail.value }}</b>
        <span v-if="detail.rank">{{ scale.cheaper ? '낮은' : '높은' }} 순 {{ detail.rank }}위 / {{ scale.count }}{{ unit }}</span>
        <span v-if="context">{{ context }}</span>
      </div>
      <div v-else class="readout">지도에서 지역을 누르면 수치와 순위가 보여요.</div>
      <template v-if="example && target">
        <div class="choose">
          <select v-model="targetIndex" aria-label="길찾기 도착지">
            <option v-for="(place, index) in targets" :key="index" :value="index">{{ place.name }} · {{ place.detail }}</option>
          </select>
          <button class="go" aria-label="선택한 곳까지 길찾기" @click="emit('directions', target)">길찾기</button>
        </div>
        <span class="reference">파란 점은 선택한 역이나 정류장입니다.</span>
      </template>
      <div v-if="example" class="leaders">
        <h3>{{ scale.spec.name }} {{ scale.cheaper ? '낮은' : '상위' }} 지역</h3>
        <button v-for="item in leaders" :key="item.id" :aria-pressed="item.id === code" @click="focusRegion(item.id)">
          <span>{{ item.rank }}위</span>{{ regionName(item.id) }}<b>{{ item.value }}</b>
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
  .scale span:last-child:has(i.empty) { width: 100%; }
}
.area-key.example { position: static; grid-template-columns: minmax(0, 1fr); width: auto; max-width: none; padding: 0; margin-top: 0; box-shadow: none; gap: 10px; font-size: .9rem; }
.example .choose select { width: 0; }
.example .reference, .example .scale { margin: 0; font-size: .8125rem; flex-wrap: wrap; }
.example .ramp { min-width: 90px; }
.example .readout { background: var(--paper); padding: 10px 12px; border: 0; border-radius: 6px; }
.example .row { gap: 6px; }
.example .row button, .choose button, .choose select { min-height: 36px; padding-inline: 9px; border: 1px solid #acb9c7; border-radius: 6px; }
.choose .go { background: var(--blue); color: white; border: 0; }
.choose { display: flex; gap: 8px; }
.choose select { flex: 1; min-width: 0; color: var(--ink); background: white; font: inherit; }
.leaders h3 { font-size: 1rem; margin-block: 10px; }
.leaders button { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 40px; border-radius: 0; border-top: 1px solid var(--rule); text-align: left; }
.leaders b { margin-left: auto; white-space: nowrap; }
.leaders span { flex: none; font-weight: 400; }
</style>
