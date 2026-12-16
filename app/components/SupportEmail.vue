<script setup lang="ts">
const props = defineProps<{ subject: string }>()
const email = 'qpo8291@gmail.com'
const link = computed(() => 'mailto:' + email + '?subject=' + encodeURIComponent('[geo-web-bridge] ' + props.subject))
</script>

<template>
  <a :href="link">{{ email }}</a>
</template>
