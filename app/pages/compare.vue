<script setup lang="ts">
import { compareFiles, type Change } from '#shared/compare/changes'
import type { Dataset } from '#shared/compare/input'

useHead(pageHead('/compare', '공간 파일 비교', '두 시점의 위경도 CSV와 GeoJSON 파일을 식별자로 연결해 추가, 삭제, 위치·형상과 속성 변화를 지도에서 비교하세요.'))

const before = shallowRef<Dataset>()
const after = shallowRef<Dataset>()
const oldKey = ref('')
const newKey = ref('')
const tolerance = ref(0)
const basemap = ref(true)
const changes = shallowRef<Change[]>()
const title = ref<HTMLElement>()
const start = ref<HTMLButtonElement>()
const ready = computed(() => !!before.value && !!after.value && !!oldKey.value && !!newKey.value)

function compare() {
  if (!before.value || !after.value || !ready.value) return
  changes.value = compareFiles(before.value, after.value, oldKey.value, newKey.value, tolerance.value)
  nextTick(() => {
    title.value?.focus({ preventScroll: true })
    title.value?.scrollIntoView({ block: 'start' })
  })
}

function edit() {
  changes.value = undefined
  nextTick(() => start.value?.focus())
}
</script>

<template>
  <div>
    <FlowSteps />
    <div class="wrap page" :class="{ setup: !changes }">
      <header class="heading">
        <div>
          <h1 ref="title" tabindex="-1">공간 파일 비교</h1>
          <p v-if="!changes" class="muted">두 시점의 파일을 같은 식별자로 연결해 지도와 표에서 달라진 곳을 확인하세요.</p>
          <p v-else class="muted files">{{ before?.name }} → {{ after?.name }} · 점 이동 허용 오차 {{ tolerance }}m</p>
        </div>
        <button v-if="changes" class="btn" type="button" @click="edit">파일·설정 변경</button>
      </header>

      <CompareResults v-if="changes" :items="changes" :basemap :tolerance />
      <template v-else>
        <form @submit.prevent="compare">
          <div class="pair">
            <CompareFile v-model="before" v-model:field="oldKey" label="이전 파일" />
            <svg class="arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18m-7-7 7 7-7 7" /></svg>
            <CompareFile v-model="after" v-model:field="newKey" label="이후 파일" />
          </div>
          <p class="guide small">각 파일은 최대 2MiB, 1만 개 항목까지 지원합니다. CSV는 경도·위도 열이, GeoJSON은 2D 위경도 도형이 필요합니다.</p>
          <div class="settings">
            <div>
              <h2>비교 기준</h2>
              <p class="small muted">두 파일에서 같은 항목을 가리키는 고유한 값을 고르세요. 예를 들어 매장 번호나 건물 ID를 쓸 수 있습니다.</p>
              <p class="small muted">식별자가 비거나 중복되면 ‘확인 필요’로 분리합니다.</p>
            </div>
            <label class="tolerance">
              <span>점 이동 허용 오차</span>
              <span><input v-model.number="tolerance" aria-label="점 이동 허용 오차" required type="number" step="any" min="0" max="100000" inputmode="decimal"> m</span>
            </label>
          </div>
          <div class="submit">
            <div>
              <label><input v-model="basemap" type="checkbox"> 배경지도 표시</label>
              <p class="small muted">파일은 이 브라우저에서만 읽습니다. 배경지도를 켜면 표시 영역의 지도 조각을 OpenStreetMap에서 불러옵니다.</p>
            </div>
            <button ref="start" class="btn primary" :disabled="!ready" type="submit">비교하기</button>
          </div>
        </form>
        <NuxtLink class="small hint" to="/help#compare">지원 형식과 비교 방법 보기 →</NuxtLink>
      </template>
    </div>
  </div>
</template>

<style scoped>
.page { padding-block: 32px 8px; }
.setup { max-width: 68rem; }
.heading, .submit, .settings, .tolerance { display: flex; align-items: center; justify-content: space-between; gap: 18px; }
.heading { margin-bottom: 26px; }
.heading > div { min-width: 0; }
.heading .btn { flex: none; min-height: 40px; }
h1 { font-size: var(--fs-4); margin-bottom: 6px; scroll-margin-top: 116px; }
h2 { font-size: var(--fs-1); margin-bottom: 4px; }
.files { overflow-wrap: anywhere; font-size: var(--fs-0); }
form { padding: clamp(18px, 3vw, 32px); border: 1px solid var(--rule); border-radius: var(--r-panel); background: var(--surface); }
.pair { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 16px; align-items: start; }
.arrow { width: 25px; margin-top: 125px; stroke: var(--ink-2); fill: none; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.guide { margin: 14px 0 22px; color: var(--ink-2); }
.settings { padding-block: 20px; border-block: 1px solid var(--rule); }
.tolerance { flex: none; gap: 10px; }
label { font-size: var(--fs-0); font-weight: 600; }
input[type=number] { width: 5rem; height: 40px; padding-inline: 8px; border: 1px solid #8998a7; border-radius: var(--r-control); font: inherit; }
input[type=checkbox] { margin: 0 4px 0 0; accent-color: var(--link); vertical-align: middle; width: 16px; height: 16px; }
.submit { margin-top: 20px; }
.primary { background: var(--link); color: white; border-color: var(--link); min-width: 150px; min-height: 48px; font-size: var(--fs-1); font-weight: 600; }
.primary:disabled { background: var(--stage); color: var(--ink-2); border-color: var(--rule); cursor: default; }
.hint { display: inline-block; margin-top: 16px; }
@media (max-width: 760px) {
  .page { padding-top: 22px; }
  .heading, .settings, .submit { flex-direction: column; align-items: stretch; gap: 14px; }
  .heading { margin-bottom: 18px; }
  .tolerance { justify-content: flex-start; }
  h1 { font-size: var(--fs-3); }
}
@media (max-width: 660px) {
  .pair { grid-template-columns: minmax(0, 1fr); gap: 18px; }
  .arrow { display: none; }
}
</style>
