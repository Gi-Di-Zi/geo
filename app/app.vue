<script setup lang="ts">
// 탭 제목: 페이지 제목 · geo-web-bridge (첫 화면처럼 이미 사이트 이름이 들어 있으면 그대로)
useHead({ titleTemplate: title => (!title ? 'geo-web-bridge' : title.includes('geo-web-bridge') ? title : `${title} · geo-web-bridge`) })
</script>

<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
