<script setup lang="ts">
import 'ol/ol.css'
import type { Geometry } from '#shared/compare/input'
import OlMap from 'ol/Map'
import Feature from 'ol/Feature'
import View from 'ol/View'
import GeoJSON from 'ol/format/GeoJSON'
import LineString from 'ol/geom/LineString'
import { createEmpty, extend, isEmpty } from 'ol/extent'
import { fromLonLat, transformExtent } from 'ol/proj'
import { defaults as controls } from 'ol/control'
import TileLayer from 'ol/layer/Tile'
import VectorLayer from 'ol/layer/Vector'
import OSM from 'ol/source/OSM'
import VectorSource from 'ol/source/Vector'
import { Circle, Fill, Stroke, Style } from 'ol/style'
import { changeTypes, type Change } from '#shared/compare/changes'

const props = defineProps<{ items: Change[]; active: number | undefined; basemap: boolean; bounds: number[]; first: boolean }>()
const emit = defineEmits<{ select: [index: number] }>()
const target = ref<HTMLDivElement>()
const divided = ref(false)
const split = computed(() => !props.first && divided.value)
const divider = ref(50)
const view = new View({ center: fromLonLat([127, 37]), zoom: 7, maxZoom: 20 })
const format = new GeoJSON({ featureProjection: 'EPSG:3857' })
const previous = new VectorSource<Feature>({ wrapX: false })
const latest = new VectorSource<Feature>({ wrapX: false })
const moves = new VectorSource<Feature>({ wrapX: false })

const paths = new VectorLayer({
  source: moves, className: 'movement',
  style: new Style({ stroke: new Stroke({ color: '#994500', width: 2, lineDash: [4, 5] }) }),
})

function appearance(color: string, old: boolean, active: boolean) {
  return new Style({
    zIndex: active ? 2 : 1,
    stroke: new Stroke({ color, width: active ? 5 : 2.5, lineDash: old ? [6, 4] : [] }),
    fill: new Fill({ color: color + (active ? '5c' : '24') }),
    image: new Circle({
      radius: active ? 10 : old ? 7 : 5,
      fill: new Fill({ color: old ? 'white' : color }),
      stroke: new Stroke({ color: old ? color : active ? '#16202a' : 'white', width: active ? 3 : 2 }),
    }),
  })
}

const styles = new Map<string, Style>()

function layer(source: VectorSource<Feature>, old: boolean) {
  return new VectorLayer({
    source, className: old ? 'earlier' : 'later',
    style: feature => {
      const index = Number(feature.getId())
      const color = changeTypes[props.items[index]!.kind].color
      const active = props.active === index
      const key = color + (old ? 'old' : 'new') + (active ? 'active' : '')

      if (!styles.has(key)) styles.set(key, appearance(color, old, active))

      return styles.get(key)
    },
  })
}

const left = layer(previous, true)
const right = layer(latest, false)
let map: OlMap | undefined

function fit(index?: number) {
  const extent = index === undefined ? transformExtent(props.bounds, 'EPSG:4326', 'EPSG:3857') : createEmpty()

  for (const source of [previous, latest]) {
    if (index === undefined) break
    const bounds = source.getFeatureById(index)?.getGeometry()?.getExtent()

    if (bounds) extend(extent, bounds)
  }

  // 화면이 좁아도 상단 조작 버튼과 하단 시점 표시에 선택한 점이 가리지 않게 한다.
  if (!isEmpty(extent)) view.fit(extent, { padding: [76, 36, 76, 36], maxZoom: 17 })
}

function mapFeature(input: Geometry, index: number) {
  const geometry = format.readGeometry(input)

  if (!geometry) throw new Error('지도에 표시할 도형이 비어 있습니다.')
  const feature = new Feature(geometry)

  feature.setId(index)

  return feature
}

function renderData() {
  const before: Feature[] = [], after: Feature[] = [], lines: Feature[] = []

  for (const [index, item] of props.items.entries()) {
    const a = item.before?.geometry, b = item.after?.geometry

    if (a) before.push(mapFeature(a, index))

    if (b) after.push(mapFeature(b, index))

    if (item.kind === 'moved' && a?.type === 'Point' && b?.type === 'Point') {
      lines.push(new Feature(new LineString([fromLonLat(a.coordinates), fromLonLat(b.coordinates)])))
    }
  }

  moves.clear(true)
  previous.clear(true)
  latest.clear(true)
  previous.addFeatures(before)
  latest.addFeatures(after)
  moves.addFeatures(lines)
}

watch(() => props.items, renderData)

watch(() => props.active, index => {
  left.changed()
  right.changed()
  fit(index)
})

onMounted(() => {
  const base = props.basemap ? [new TileLayer({ source: new OSM() })] : []

  map = new OlMap({
    target: target.value, view, layers: [...base, paths, left, right],
    controls: controls({ attribution: false, rotate: false }),
  })

  map.on('singleclick', event => {
    const oldSide = event.pixel[0]! < (target.value?.clientWidth ?? 0) * divider.value / 100

    const hit = map?.forEachFeatureAtPixel(event.pixel, feature => ({ index: Number(feature.getId()) }), {
      hitTolerance: 5, layerFilter: current => split.value ? current === (oldSide ? left : right) : current === left || current === right,
    })

    if (hit) emit('select', hit.index)
  })
  renderData()
  fit()
})

onBeforeUnmount(() => map?.dispose())
</script>

<template>
  <section aria-label="변경 지도" class="map" :class="{ split }" :style="{ '--split': divider + '%' }">
    <div ref="target" class="viewport" tabindex="0" aria-label="지도 확대와 이동" />
    <div class="tools">
      <div v-if="!first" class="seg" role="group" aria-label="지도 비교 방식">
        <button type="button" :aria-pressed="!split" @click="divided = false">겹쳐 보기</button>
        <button type="button" :aria-pressed="split" @click="divided = true">좌우 비교</button>
      </div>
      <button type="button" class="btn" @click="fit()">전체 보기</button>
    </div>
    <template v-if="split">
      <span class="line" />
      <input v-model.number="divider" type="range" min="0" max="100" aria-label="이전과 이후 지도의 경계">
      <span class="pill old">이전</span><span class="pill new">이후</span>
    </template>
    <span v-if="!items.length" class="empty">표시할 항목 없음</span>
    <a v-if="basemap" class="credit" href="https://www.openstreetmap.org/copyright" rel="noreferrer" target="_blank">© OpenStreetMap contributors</a>
  </section>
</template>

<style scoped>
.map { position: relative; height: 450px; overflow: hidden; background: #e9eef2; border: 1px solid var(--rule); border-radius: var(--r-tile); }
.viewport { position: absolute; inset: 0; }
.tools { position: absolute; right: 10px; top: 10px; display: flex; gap: 6px; z-index: 2; }
.tools button { min-height: 34px; }
.credit { position: absolute; bottom: 0; right: 0; background: #ffffffeb; padding: 0 6px; font-size: 12px; color: var(--ink); }
.split :deep(.earlier) { clip-path: inset(0 calc(100% - var(--split)) 0 0); }
.split :deep(.later) { clip-path: inset(0 0 0 var(--split)); }
.split :deep(.movement) { visibility: hidden; }
.line { position: absolute; inset: 0 auto 0 var(--split); border-left: 3px solid var(--ink); box-shadow: 0 0 0 1px white; pointer-events: none; }
input {
  position: absolute; top: calc(50% - 20px); left: -18px; margin: 0; width: calc(100% + 36px);
  height: 40px; appearance: none; background: none; cursor: ew-resize; touch-action: none;
}
input::-webkit-slider-thumb { appearance: none; width: 36px; height: 36px; border-radius: 50%; background: var(--ink); border: 3px solid white; }
input::-moz-range-thumb { width: 30px; height: 30px; border-radius: 50%; background: var(--ink); border: 3px solid white; }
.line::after { content: '↔'; position: absolute; top: 50%; left: -1px; transform: translate(-50%, -50%); color: white; font-size: 20px; z-index: 1; }
.pill, .empty { position: absolute; bottom: 30px; background: var(--ink); color: white; padding: 2px 10px; font-size: var(--fs-0); border-radius: 5px; pointer-events: none; }
.old { left: 12px; }
.new { right: 12px; }
.empty { left: 50%; bottom: 50%; transform: translate(-50%, 50%); }
@media (max-width: 830px) {
  .map { height: clamp(310px, 55dvh, 440px); }
}
@media (max-width: 480px) {
  .tools { right: 6px; gap: 3px; }
  .tools button { padding: 4px 6px; font-size: 13px; }
}
</style>
