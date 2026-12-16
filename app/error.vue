<script setup lang="ts">
import type { NuxtError } from '#app'

// 없는 주소(404)와 서버 오류를 사이트 모양 그대로 한국어로 보인다
const props = defineProps<{ error: NuxtError }>()
const missing = computed(() => props.error.statusCode === 404)

useHead({ meta: [{ name: 'robots', content: 'noindex' }], title: missing.value ? '페이지를 찾을 수 없음 · geo-web-bridge' : '오류 · geo-web-bridge' })
</script>

<template>
  <NuxtLayout>
    <div class="wrap page">
      <p class="code">{{ error.statusCode }}</p>
      <h1>{{ missing ? '페이지를 찾을 수 없습니다' : '화면을 불러오지 못했습니다' }}</h1>
      <p class="prose muted">
        {{ missing ? '주소가 바뀌었거나 없는 페이지입니다.' : '잠시 뒤 다시 시도해 주세요.' }}
      </p>
      <ul class="go">
        <li><NuxtLink to="/" @click="clearError()">소개</NuxtLink></li>
        <li><NuxtLink to="/viz" @click="clearError()">공간 데이터 시각화</NuxtLink></li>
        <li><NuxtLink to="/link" @click="clearError()">국내 주소·코드 변환</NuxtLink></li>
        <li><NuxtLink to="/notes" @click="clearError()">개념 정리노트</NuxtLink></li>
      </ul>
    </div>
  </NuxtLayout>
</template>

<style scoped>
.page { padding-top: 72px; }
.code { font-family: var(--mono); font-size: var(--fs-2); color: var(--ink-2); }
h1 { margin-top: 8px; font-size: var(--fs-4); letter-spacing: -0.02em; }
.prose { margin-top: 12px; }
.go { list-style: none; padding: 0; margin: 28px 0 0; display: flex; flex-wrap: wrap; gap: 10px; }
.go a { display: inline-block; padding: 6px 14px; border: 1px solid var(--rule); border-radius: var(--r-control); background: var(--surface); color: var(--ink); text-decoration: none; }
.go a:hover { border-color: var(--ink-2); }
</style>
