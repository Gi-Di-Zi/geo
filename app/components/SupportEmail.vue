<script setup lang="ts">
const props = defineProps<{ subject: string; body?: string }>()
const email = 'qpo8291@gmail.com'

const link = computed(() => 'mailto:' + email + '?subject=' + encodeURIComponent('[geo-web-bridge] ' + props.subject)
  + (props.body ? '&body=' + encodeURIComponent(props.body) : ''))
</script>

<template>
  <a :href="link"><slot>{{ email }}</slot></a>
</template>
