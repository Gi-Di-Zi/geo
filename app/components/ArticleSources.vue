<script setup lang="ts">
import { articleUpdated, author } from '#shared/public-pages'

defineProps<{ sources: readonly { title: string; url: string }[] }>()
</script>

<template>
  <div class="byline small muted">
    <span>작성 <a :href="author.url" rel="author">{{ author.name }}</a></span>
    <span>갱신 <time :datetime="articleUpdated">{{ articleUpdated }}</time></span>
    <span>표준 문서 <a v-for="source in sources" :key="source.url" :href="source.url">{{ source.title }}</a></span>
  </div>
</template>

<style scoped>
.byline, .byline span { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
.byline { margin-top: 16px; column-gap: 24px; }
.byline a { padding-block: 4px; }
</style>
