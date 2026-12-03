<script setup lang="ts">
import { geoAnalyticsHost, publicVisit, sendPublicVisit } from '../utils/visit-analytics'

const route = useRoute()
const enabled = ref(false)
const choice = ref<string | null>(null)
const editing = ref(false)
const settingsButton = useTemplateRef<HTMLButtonElement>('settingsButton')
const panelTitle = useTemplateRef<HTMLHeadingElement>('panelTitle')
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

async function openSettings() {
  editing.value = true
  await nextTick()
  panelTitle.value?.focus({ preventScroll: true })
}

async function decide(value: 'allow' | 'deny') {
  const returnToSettings = editing.value
  const changed = choice.value !== value
  choice.value = value
  editing.value = false

  try { localStorage.setItem(preference, value) } catch { /* 이번 페이지에서 선택한 값만 적용한다. */ }

  if (changed) {
    lastPage = null
    track()
  }

  if (returnToSettings) {
    await nextTick()
    settingsButton.value?.focus({ preventScroll: true })
  }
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
  <aside v-if="enabled" class="visit-choice" aria-label="방문 통계">
    <section v-if="editing || !choice" class="visit-panel" aria-labelledby="visit-title">
      <h2 id="visit-title" ref="panelTitle" tabindex="-1">방문 통계를 허용할까요?</h2>
      <p>허용하면 자체 운영 Umami에 공개 페이지의 방문 횟수를 집계합니다. 검색어, 업로드 파일, 지도 좌표는 보내지 않습니다.</p>
      <div class="visit-actions">
        <button class="btn" type="button" @click="decide('deny')">거부</button>
        <button class="btn" type="button" @click="decide('allow')">허용</button>
      </div>
    </section>
    <button v-else ref="settingsButton" class="btn visit-settings" type="button" @click="openSettings">
      방문 통계 설정 · {{ choice === 'allow' ? '허용됨' : '거부됨' }}
    </button>
  </aside>
</template>

<style scoped>
.visit-panel {
  position: fixed;
  z-index: 100;
  inset-inline-end: max(1rem, env(safe-area-inset-right));
  bottom: max(1rem, env(safe-area-inset-bottom));
  width: min(24rem, calc(100% - 2rem));
  max-height: calc(100dvh - 2rem);
  overflow: auto;
  padding: 1.125rem;
  border: 1px solid var(--ink-2);
  border-radius: var(--r-panel);
  background: var(--surface);
  color: var(--ink);
  text-align: start;
}
.visit-panel h2 { font-size: var(--fs-2); }
.visit-panel p { margin-block: .5rem 1rem; color: var(--ink-2); font-size: var(--fs-0); line-height: 1.6; }
.visit-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .625rem; }
.visit-choice .btn { min-height: 48px; border-color: var(--ink-2); font-size: var(--fs-1); font-weight: 600; }
.visit-choice .btn:hover { background: var(--stage); }
.visit-settings { margin-block: .5rem; }
</style>
