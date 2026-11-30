<script setup lang="ts">
import { geoAnalyticsHost, publicVisit, sendPublicVisit } from '../utils/visit-analytics'

const route = useRoute()
const enabled = ref(false)
const choice = ref<string | null>(null)
const editing = ref(false)
const preference = 'geo:visit-consent'
let lastPage: string | null = null

function track() {
  if (!enabled.value || choice.value !== 'allow') return
  const page = publicVisit(route.path)

  if (page && page !== lastPage) sendPublicVisit(location.hostname, page, true)
  lastPage = page
}

function updateChoice() {
  try { choice.value = localStorage.getItem(preference) } catch { choice.value = null }

  lastPage = null
}

function decide(value: 'allow' | 'deny') {
  choice.value = value
  editing.value = false

  try { localStorage.setItem(preference, value) } catch { /* 이번 페이지에서 선택한 값만 적용한다. */ }

  lastPage = null
  track()
}

function sync(event: StorageEvent) {
  if (event.key === preference || event.key === null) updateChoice()
}

onMounted(() => {
  enabled.value = import.meta.env.PROD && location.hostname === geoAnalyticsHost && navigator.doNotTrack !== '1'
    && !('globalPrivacyControl' in navigator && navigator.globalPrivacyControl === true)

  if (!enabled.value) return
  updateChoice()
  track()
  window.addEventListener('storage', sync)
})

watch(() => route.path, track)

onBeforeUnmount(() => window.removeEventListener('storage', sync))
</script>

<template>
  <div v-if="enabled" class="visit-choice">
    <template v-if="editing || !choice">
      <p><strong>방문 통계</strong> · 동의하면 공개 페이지의 방문 경로를 자체 운영 Umami에 집계합니다. 검색어, 업로드 파일, 지도 좌표는 보내지 않습니다.</p>
      <button type="button" @click="decide('allow')">허용</button>
      <button type="button" @click="decide('deny')">거부</button>
    </template>
    <button v-else type="button" @click="editing = true">방문 통계 설정 · {{ choice === 'allow' ? '허용됨' : '거부됨' }}</button>
  </div>
</template>

<style scoped>
.visit-choice { margin-top: .7rem; }
.visit-choice p { max-width: 65ch; margin-bottom: .35rem; }
.visit-choice button { cursor: pointer; color: var(--ink-2); background: transparent; border: 0; padding: .35rem .55rem; text-decoration: underline; text-underline-offset: .2em; }
.visit-choice button:first-of-type { padding-left: 0; }
</style>
