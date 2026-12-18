<script setup lang="ts">
import OlMap from 'ol/Map'
import View from 'ol/View'
import { defaults } from 'ol/control/defaults'
import AreaComparison from './AreaComparison.vue'
import 'ol/ol.css'

const topics = [
  { id: 'home', title: '주거 환경', description: '시도별 주거 만족도와 월세 구간별 가구 비율을 비교합니다.' },
  { id: 'employers', title: '10인 이상 사업체', description: '종사자 10명 이상인 사업체가 어느 시군구에 많은지 살펴봅니다.' },
  { id: 'shops', title: '숙박·음식점업', description: '종사자 수와 관계없이 숙박·음식점업에 속한 사업체를 셉니다.' },
  { id: 'popularity', title: '외지인 방문', description: '시군구별 외지인 방문 추정치입니다. 여러 번 방문하면 중복 집계됩니다.' },
] as const

const topic = ref<(typeof topics)[number]>(topics[0])
const target = ref<HTMLDivElement>()
const map = shallowRef<OlMap>()

onMounted(() => {
  map.value = new OlMap({
    target: target.value,
    view: new View({ center: [0, 0], zoom: 3, maxZoom: 14, enableRotation: false }),
    controls: defaults({ attributionOptions: { collapsible: false }, rotate: false }),
  })
})

onBeforeUnmount(() => map.value?.dispose())
</script>

<template>
  <section class="examples" aria-label="전국 공간 분석 예시">
    <aside>
      <h2>공간 분석</h2>
      <label>분석 주제
        <select v-model="topic">
          <option v-for="item in topics" :key="item.id" :value="item">{{ item.title }}</option>
        </select>
      </label>
      <p>{{ topic.description }}</p>
      <AreaComparison v-if="map" :key="topic.id" :map="map" :purpose="topic.id" :local="false"
        :motion="false" :inset="() => 0" example />
    </aside>
    <div ref="target" class="region-map" tabindex="0" aria-label="지역별 통계 지도. 지역 선택 목록에서도 수치를 볼 수 있습니다." />
  </section>
</template>

<style scoped>
.examples { position: absolute; inset: 0; display: grid; grid-template-columns: 424px minmax(0, 1fr); background: var(--surface); }
aside { padding: 86px 24px 22px; min-height: 0; overflow-y: auto; }
h2 { font-size: 1.375rem; }
label { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 12px; margin: 14px 0 10px; font-size: .9375rem; font-weight: 600; }
select { font: inherit; min-width: 0; padding: 8px; color: var(--ink); background: var(--surface); border: 1px solid #a6b4c1; border-radius: var(--r-control); }
p { color: var(--ink-2); font-size: .875rem; line-height: 1.55; }
.region-map { position: relative; min-height: 0; background: #e3eef5; }
.region-map:focus-visible { outline-offset: -3px; }
.region-map :deep(.ol-attribution) { font-size: .75rem; max-width: 100%; }
@media (max-width: 800px) {
  .examples { top: 47px; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1.14fr) minmax(0, 1fr); }
  .region-map { grid-row: 1; }
  aside { padding: 14px var(--gutter) 24px; }
  h2 { font-size: 1.0625rem; }
  label { margin-block: 8px; }
}
@media (max-height: 540px) and (min-width: 610px) and (max-width: 800px) {
  .examples { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
}
</style>
