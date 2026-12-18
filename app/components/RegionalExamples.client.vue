<script setup lang="ts">
import OlMap from 'ol/Map'
import View from 'ol/View'
import { defaults } from 'ol/control/defaults'
import AreaComparison from './AreaComparison.vue'
import 'ol/ol.css'

import type { AreaTopic } from '#shared/directions/regions'
import type { Place } from '#shared/directions/network'

const props = defineProps<{ topic: AreaTopic; target: HTMLDivElement }>()
const emit = defineEmits<{ directions: [target: Place]; meet: [target: Place] }>()
const comparison = ref<InstanceType<typeof AreaComparison>>()

const map = new OlMap({
  target: props.target,
  view: new View({ center: [14135126, 4518366], zoom: 10, minZoom: 8, maxZoom: 16, enableRotation: false }),
  controls: defaults({ attributionOptions: { collapsible: false }, rotate: false }),
})

defineExpose({ destination: computed(() => comparison.value?.target) })

onActivated(() => map.setTarget(props.target))

onDeactivated(() => map.setTarget(undefined))

onBeforeUnmount(() => map.dispose())
</script>

<template>
  <AreaComparison ref="comparison" :key="topic" :map="map" :purpose="topic"
    :motion="false" :inset="() => 0" example @meet="emit('meet', $event)" @directions="emit('directions', $event)" />
</template>
