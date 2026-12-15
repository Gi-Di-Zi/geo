<script setup lang="ts">
import type OlMap from 'ol/Map'
import type { Leg } from '#shared/directions/transit'
import { unByKey } from 'ol/Observable'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import { walkColors, type WalkSection } from '../utils/walk-style'
import { ink, routePaint, type Paint, type WalkMode } from '../utils/walk-conditions'
import { walkingTiles } from '../utils/walk-tiles'

const props = defineProps<{ map: OlMap; leg?: Leg }>()
const section = defineModel<WalkSection>('section', { required: true })
const emit = defineEmits<{ paint: [values: Paint] }>()
const sections = [{ id: 'all', name: '전체' }, { id: 'out', name: '가는 길' }, { id: 'back', name: '오는 길' }] as const
const mode = ref<WalkMode>('normal')
const overlap = computed(() => section.value === 'all' && (props.leg?.profile?.overlap ?? 0) > 0)
const note = ref('')
const label = ref('')
const zoomIn = ref(false)
const tiles = walkingTiles()
const source = new VectorSource()
const layer = new VectorLayer({ source, opacity: .69 })
let request: AbortController | undefined

async function update() {
  request?.abort()
  zoomIn.value = false
  const kind = mode.value
  const leg = props.leg
  const map = props.map

  if (kind === 'normal') {
    source.clear()
    source.setAttributions(undefined)
    emit('paint', [])
    note.value = ''
    label.value = ''

    return
  }

  const active = new AbortController()

  request = active
  note.value = '길 정보 확인 중…'
  source.setAttributions([
    '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>',
    ...(kind === 'grade' ? ['<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Mapzen 지형</a>'] : []),
  ])

  const extent = map.getView().calculateExtent(map.getSize())

  try {
    const data = await tiles(extent, kind, active.signal)

    if (active.signal.aborted) {
      data.release()

      return
    }

    source.clear()
    source.addFeatures(data.features)
    const colors = leg ? routePaint(leg, kind, data.road, data.elevation) : []

    data.release()
    emit('paint', colors)
    const known = colors.some(color => color !== 'unknown')

    zoomIn.value = data.zoomIn

    if (data.failed) note.value = '일부 지도 자료를 불러오지 못했어요'
    else if (data.zoomIn) note.value = '넓은 지역에서는 주변 길을 숨겨요'
    else if (!known && !data.features.length) note.value = '이곳은 확인된 길 정보가 없어요'
    else if (leg && !known) note.value = '선택한 코스의 정보가 부족해요'
    else note.value = ''
  } catch {
    if (!active.signal.aborted) note.value = '길 정보를 불러오지 못했어요'
  }
}

watch([mode, () => props.leg], () => {
  source.clear()
  emit('paint', props.leg ? routePaint(props.leg, mode.value) : [])
  label.value = mode.value === 'grade' ? '고도 추정 ±3% · 주변 빨강은 양방향 경사' : '지도에 기록된 노면 기준'
  void update()
})

const moved = props.map.on('moveend', () => {
  if (mode.value !== 'normal') void update()
})

onMounted(() => props.map.getLayers().insertAt(1, layer))

onBeforeUnmount(() => {
  request?.abort()
  unByKey(moved)
  props.map.removeLayer(layer)
  layer.dispose()
})
</script>

<template>
  <div class="guide" :class="{ colored: mode !== 'normal' }">
    <div class="tools-row">
      <div v-if="leg" class="direction" role="group" aria-label="산책 방향">
        <button v-for="item in sections" :key="item.id" :class="item.id" :aria-pressed="section === item.id" @click="section = item.id">
          <svg v-if="item.id !== 'all'" viewBox="0 0 22 12" aria-hidden="true">
            <path :d="item.id === 'out' ? 'M1 6h19m-5-4 5 4-5 4' : 'M21 6H2m5-4L2 6l5 4'" />
          </svg>{{ item.name }}
        </button>
      </div>
      <select v-model="mode" aria-label="산책 지도 표시">
        <option value="normal">{{ leg ? '방향' : '기본 지도' }}</option>
        <option value="surface">노면</option>
        <option value="grade">경사</option>
      </select>
    </div>
    <div v-if="mode !== 'normal' || overlap" class="key">
      <template v-if="mode === 'surface'">
        <span><i :style="{ background: ink.paved }" />포장</span>
        <span><i :style="{ background: ink.unpaved }" />비포장</span>
      </template>
      <template v-if="mode === 'grade'">
        <span><i :style="{ background: ink.up }" />{{ leg ? '오르막' : '경사' }}</span>
        <span><i :style="{ background: ink.flat }" />평지</span>
        <span v-if="leg"><i :style="{ background: ink.down }" />내리막</span>
      </template>
      <span v-if="mode !== 'normal' && leg"><i :style="{ background: ink.unknown }" />미상</span>
      <span v-if="overlap" class="shared"><i />겹침<b v-if="mode === 'normal'">{{ Math.round((leg?.profile?.overlap ?? 0) * 100) }}%</b></span>
    </div>
    <span v-if="mode !== 'normal'" class="note" role="status">{{ note || label }}</span>
    <button v-if="zoomIn" class="zoom" @click="map.getView().setZoom(15)">주변 길 확대</button>
  </div>
</template>

<style scoped>
.guide { position: absolute; top: 12px; left: max(10px, var(--left-gap)); padding: 4px; background: white; border-radius: 11px; box-shadow: 0 2px 10px #14294530; color: #203956; font: 600 .8125rem var(--font); }
.tools-row, .direction, .key, .key span, button { display: flex; align-items: center; }
.tools-row, .direction { gap: 2px; }
button, select { padding: 0 9px; min-height: 34px; border: 0; border-radius: 8px; background: transparent; font: inherit; color: inherit; cursor: pointer; }
button { gap: 4px; transition: color .16s, background-color .16s; }
button:hover, select { background: #f0f3f8; }
select { margin-left: auto; }
.guide:not(.colored) .out { color: v-bind('walkColors.out'); }
.guide:not(.colored) .back { color: v-bind('walkColors.back'); }
.guide button[aria-pressed=true] { background: #203956; color: white; }
.guide:not(.colored) .out[aria-pressed=true] { background: v-bind('walkColors.out'); color: white; }
.guide:not(.colored) .back[aria-pressed=true] { background: v-bind('walkColors.back'); color: white; }
svg { width: 20px; fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 2.5; }
.key { gap: 12px; margin: 6px 5px 3px; font-size: .75rem; }
.key span { gap: 4px; }
i { width: 10px; height: 10px; border-radius: 3px; }
.shared i { background: white; border: 3px solid #e99c19; }
.note { display: block; margin: 3px 5px; color: #536478; font: 500 .75rem var(--font); }
.zoom { color: var(--blue); min-height: 28px; padding-inline: 5px; }
@container (width < 380px) {
  .guide { top: 6px; left: 6px; }
  button, select { padding: 0 5px; font-size: .75rem; }
  svg { width: 13px; }
  .key { gap: 6px; }
  .key span { gap: 2px; }
}
@container (height < 258px) {
  .guide { top: 6px; max-width: calc(100% - 186px); }
  .tools-row, .direction, .key { flex-wrap: wrap; }
  button, select { min-height: 26px; padding-inline: 4px; }
  svg { display: none; }
}
</style>
