<script setup lang="ts">
import OlMap from 'ol/Map'
import View from 'ol/View'
import { defaults } from 'ol/control/defaults'
import AreaComparison from './AreaComparison.vue'
import 'ol/ol.css'

import type { seoulTopics } from '#shared/directions/regions'
import type { Place } from '#shared/directions/network'

defineProps<{ topic: (typeof seoulTopics)[number] }>()

const emit = defineEmits<{ directions: [target: Place] }>()
const target = ref<HTMLDivElement>()
const map = shallowRef<OlMap>()

onMounted(() => {
  map.value = new OlMap({
    target: target.value,
    view: new View({ center: [14135126, 4518366], zoom: 10, minZoom: 8, maxZoom: 16, enableRotation: false }),
    controls: defaults({ attributionOptions: { collapsible: false }, rotate: false }),
  })
})

onBeforeUnmount(() => map.value?.dispose())
</script>

<template>
  <section class="examples" aria-label="서울 분석 지도">
    <aside>
      <h2>{{ topic.title }}</h2>
      <AreaComparison v-if="map" :key="topic.id" :map="map" :purpose="topic.id"
        :motion="false" :inset="() => 0" example @directions="emit('directions', $event)" />
    </aside>
    <div ref="target" class="region-map" tabindex="0" aria-label="지역별 통계 지도. 지역 선택 목록에서도 수치를 볼 수 있습니다." />
  </section>
</template>

<style scoped>
.examples { position: absolute; inset: 0; display: grid; grid-template-columns: 424px minmax(0, 1fr); background: var(--surface); }
aside { padding: 86px 24px 22px; min-height: 0; overflow-y: auto; }
h2 { font-size: 1.375rem; }
.region-map { position: relative; min-height: 0; background: #e3eef5; }
.region-map:focus-visible { outline-offset: -3px; }
.region-map :deep(.ol-attribution) { font-size: .75rem; max-width: 100%; }
@media (max-width: 800px) {
  .examples { top: 47px; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1.14fr) minmax(0, 1fr); }
  .region-map { grid-row: 1; }
  aside { padding: 14px var(--gutter) 24px; }
  h2 { font-size: 1.0625rem; }
}
@media (max-height: 540px) and (min-width: 610px) and (max-width: 800px) {
  .examples { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
}
</style>
