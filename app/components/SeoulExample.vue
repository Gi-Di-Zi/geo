<script setup lang="ts">
import type { Overview, Quarter } from '#shared/seoul-example'

const areas = shallowRef<Overview>([])
const loading = ref(true)
const quarter = ref<Quarter>(2)
const selected = ref('강남구')
const active = computed(() => areas.value.find(area => area.name === selected.value) ?? areas.value[0])
const colors = ['#c5e3fb', '#82bff5', '#428ce3', '#1c5bc2', '#0c3788']
const limits = [2000000, 3000000, 4000000, 5000000]

function level(area: Overview[number]) {
  const count = area.sales[quarter.value === 1 ? 0 : 1]

  return limits.filter(limit => count >= limit).length
}

// 서울시 범위의 위경도 비율을 맞춰 표시한다. 파일은 원래의 WGS84 좌표를 그대로 쓴다.
const project = ([lon, lat]: [number, number]) => [
  Math.round((lon - 126.75) * 1400), Math.round((37.72 - lat) * 1767),
]

const boroughs = computed(() => areas.value.map(area => {
  const [x, y] = project(area.center)

  return { area, x, y, path: 'M' + area.ring.map(project).join('L') + 'Z' }
}))

const outline = computed(() => boroughs.value.find(item => item.area === active.value)?.path)

async function load() {
  loading.value = true

  try {
    areas.value = await loadOverview()
  } catch {
    areas.value = []
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="sample" aria-labelledby="sample-name">
    <div class="top">
      <h2 id="sample-name">서울 주말 외식 결제</h2>
      <div class="quarters" role="group" aria-label="2026년 분기 선택">
        <button v-for="q in [1, 2] as const" :key="q" type="button" :aria-pressed="quarter === q" @click="quarter = q">{{ q }}분기</button>
      </div>
    </div>
    <div v-if="active" class="map">
      <svg viewBox="0 0 620 520" role="img" :aria-label="'2026년 ' + quarter + '분기 서울 자치구별 주말 외식 추정 결제 건수'">
        <g v-for="borough in boroughs" :key="borough.area.name" class="area"
          @pointerenter="selected = borough.area.name" @click="selected = borough.area.name">
          <path :d="borough.path" :fill="colors[level(borough.area)]" />
        </g>
        <path class="outline" :d="outline" />
        <text v-for="borough in boroughs" :key="borough.area.name" :x="borough.x" :y="borough.y"
          :class="{ selected: borough.area === active }" :stroke="colors[level(borough.area)]"
          :fill="level(borough.area) >= 3 ? 'white' : '#061d3a'">{{ borough.area.name }}</text>
      </svg>
      <div class="reading">
        <select v-model="selected" aria-label="자치구 선택">
          <option v-for="area in areas" :key="area.name" :value="area.name">{{ area.name }}</option>
        </select>
        <output aria-live="polite">{{ active.sales[quarter === 1 ? 0 : 1].toLocaleString('ko-KR') }}건</output>
      </div>
      <div class="scale" aria-label="색이 진할수록 추정 결제 건수가 많습니다">
        <div><i v-for="color in colors" :key="color" :style="{ background: color }" /></div>
        <span v-for="limit in limits" :key="limit">{{ limit / 10000 }}</span>
        <small>만 건</small>
      </div>
    </div>
    <div v-else class="map empty">
      <p role="status">{{ loading ? '서울 자치구 지도를 불러오고 있습니다.' : '서울 자치구 자료를 불러오지 못했습니다.' }}</p>
      <button v-if="!loading" type="button" class="btn" @click="load">다시 시도</button>
    </div>
    <p class="source">2026년 {{ quarter }}분기 추정 건수 · 서울시 상권분석서비스</p>
    <div class="actions">
      <NuxtLink :to="{ path: '/viz/upload', query: { example: 'seoul', quarter: String(quarter) } }">이 자료로 시각화</NuxtLink>
      <NuxtLink to="/compare?example=seoul">두 분기 비교하기</NuxtLink>
    </div>
  </section>
</template>

<style scoped>
.sample { display: grid; container-type: inline-size; min-width: 0; padding: 20px 24px; background: #eaf3fc; border-radius: var(--r-panel); color: #102e53; }
.top, .quarters, .actions { display: flex; align-items: center; }
.top { gap: 12px; justify-content: space-between; flex-wrap: wrap; }
h2 { font-size: var(--fs-2); letter-spacing: -.025em; }
.quarters { padding: 3px; border-radius: var(--r-control); background: #d3e4f7; }
button, select { cursor: pointer; font: inherit; }
.quarters button { border: 0; padding: 6px 12px; border-radius: 4px; font-size: var(--fs-0); font-weight: 600; color: #244b78; background: transparent; }
.quarters button[aria-pressed=true] { background: #153b69; color: white; }
.map { position: relative; height: clamp(320px, 28vw, 376px); margin-block: 8px; }
.map svg { display: block; width: 100%; height: 100%; overflow: visible; }
.area { cursor: pointer; }
.area path { stroke: #f7fbff; stroke-width: 1.6; }
.map text { paint-order: stroke; stroke-width: 4; stroke-linejoin: round; text-anchor: middle; dominant-baseline: middle; font-size: 15px; font-weight: 600; pointer-events: none; }
.outline { pointer-events: none; fill: none; stroke: #071e43; stroke-width: 3; stroke-linejoin: round; }
.reading { position: absolute; top: 0; left: 0; display: grid; justify-items: start; }
select { border: 0; font-size: 1rem; background: transparent; color: #12385f; font-weight: 600; min-height: 36px; margin-left: -4px; }
output { font-size: var(--fs-2); font-weight: 700; font-variant-numeric: tabular-nums; }
.scale { position: absolute; right: 0; bottom: 0; width: 144px; display: flex; justify-content: space-evenly; font-size: .75rem; color: #244968; padding-top: 8px; }
.scale div { position: absolute; inset: 0 0 auto; display: flex; height: 6px; }
.scale i { flex: 1; }
.scale span { width: 0; display: grid; justify-content: center; }
.scale small { position: absolute; right: 0; bottom: 100%; font-size: inherit; }
.source { color: #425d79; font-size: .8125rem; text-align: center; }
.actions { gap: 12px; justify-content: center; margin-top: 16px; }
.actions a { flex: 1; padding: 10px 4px; background: white; color: #174d9d; text-align: center; text-decoration: none; border-radius: var(--r-control); font-weight: 600; }
.actions a:hover { text-decoration: underline; text-underline-offset: 4px; }
.empty { display: grid; justify-items: center; align-content: center; gap: 16px; text-align: center; }
@media (max-width: 1080px) {
  .map text { font-size: 17px; }
  .map { height: auto; }
  .map svg { height: auto; aspect-ratio: 620 / 520; max-height: 340px; }
  .reading { position: static; display: flex; justify-content: center; gap: 12px; align-items: center; }
  .scale { position: relative; width: 70%; margin: 18px auto 0; }
  .empty { min-height: 300px; }
}
@media (max-width: 580px) {
  .sample { padding: 16px; }
  .top { gap: 4px; }
  h2 { font-size: 1.0625rem; }
  .quarters button { padding-inline: 9px; min-height: 38px; }
  .actions { gap: 8px; font-size: var(--fs-0); }
  .map text { font-size: 19px; }
  .source { font-size: .75rem; }
}
@container (max-width: 380px) {
  .map text:not(.selected) { display: none; }
  .map text.selected { font-size: 26px; stroke-width: 6; }
}
</style>
