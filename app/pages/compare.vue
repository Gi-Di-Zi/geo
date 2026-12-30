<script setup lang="ts">
import { quarterFile } from '#shared/seoul-example'
import { keyValue, readDataset } from '#shared/compare/input'
import { orderPeriods, type DateOrder } from '#shared/compare/periods'
import { maxPeriods, maxRows, timeline, type Frame, type TimelineFile } from '#shared/compare/timeline'

useHead(pageHead('/compare', '공간 파일 비교', '여러 시점의 엑셀·CSV·GeoJSON을 식별자로 연결해 타임라인에서 위치와 속성 변화를 비교하고 엑셀 보고서로 저장하세요.'))

const route = useRoute()
const router = useRouter()
const files = shallowRef<TimelineFile[]>([])
const timeField = ref('')
const dateOrder = ref<DateOrder>('auto')
const manual = ref(false)
const loading = ref(false)
const error = ref('')
const tolerance = ref(0)
const ignored = ref<string[]>([])
const approved = ref(false)
const issueCount = computed(() => files.value.reduce((total, file) => total + file.data.issues.length, 0))

watch(files, (next, previous) => {
  if (next.length === previous.length && next.every(item => previous.includes(item))) return
  approved.value = false
  ignored.value = []

  if (next.length < 2) {
    manual.value = false
    dateOrder.value = 'auto'
  }

  if (!next.length && route.query.example === 'seoul') {
    void router.replace({ query: { ...route.query, example: undefined } })
  }
})

const basemap = ref(true)
const frames = shallowRef<Frame[]>()
const title = ref<HTMLElement>()
const start = ref<HTMLButtonElement>()

const order = computed(() => {
  const single = files.value.length === 1 ? files.value[0] : undefined

  if (!single) return orderPeriods(files.value, dateOrder.value)
  const labels = new Set<string>()

  if (timeField.value) {
    for (const row of single.data.rows) {
      const label = keyValue(row, timeField.value)

      if (label) labels.add(label)

      if (labels.size > maxPeriods) break
    }
  }

  return orderPeriods(Array.from(labels, label => ({ label })), dateOrder.value)
})

const ready = computed(() => !loading.value && (manual.value || !order.value.problem) && (!issueCount.value || approved.value) && (files.value.length > 1 || !!timeField.value)
  && files.value.every(item => item.field && item.field !== timeField.value))

onMounted(() => {
  if (route.query.example === 'seoul') void openExample()
})

async function openExample() {
  if (files.value.length || loading.value) return
  loading.value = true
  error.value = ''

  try {
    const areas = await loadOverview()
    const examples: TimelineFile[] = []

    for (const quarter of [1, 2] as const) {
      const file = quarterFile(areas, quarter)
      const data = await readDataset(file)

      examples.push(shallowReactive({ id: quarter, label: '2026년 ' + quarter + '분기', field: 'p:자치구', data, size: file.size }))
    }

    files.value = examples
    basemap.value = false
    frames.value = timeline(examples, '')
  } catch {
    error.value = '체험 자료를 불러오지 못했습니다. 다시 시도하거나 내 파일을 선택하세요.'
  } finally {
    loading.value = false
  }
}

function compare() {
  if (!ready.value) return

  try {
    frames.value = timeline(files.value, timeField.value, dateOrder.value)
    error.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '시점과 식별자를 확인하세요.'
    nextTick(() => document.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center' }))

    return
  }

  nextTick(() => {
    title.value?.focus({ preventScroll: true })
    title.value?.scrollIntoView({ block: 'start' })
  })
}

function edit() {
  frames.value = undefined
  nextTick(() => start.value?.focus())
}
</script>

<template>
  <div>
    <FlowSteps />
    <div class="wrap page" :class="{ setup: !frames }">
      <header class="heading">
        <div>
          <h1 ref="title" tabindex="-1">공간 파일 비교</h1>
          <p v-if="!frames" class="muted">시점별 파일 여러 개 또는 날짜 열이 있는 파일 한 개를 넣어 시간에 따른 변화를 확인하세요.</p>
          <p v-else class="muted files">{{ frames.length }}개 시점 · 점 이동 허용 오차 {{ tolerance }}m</p>
        </div>
        <button v-if="frames" class="btn" type="button" @click="edit">파일·설정 변경</button>
      </header>

      <p v-if="frames && issueCount" class="guide">좌표·도형 오류 {{ issueCount }}건을 제외했습니다. 연관된 항목은 ‘확인 필요’에서 확인하세요.</p>
      <CompareTimeline v-if="frames" :frames :basemap :tolerance :ignored />
      <template v-else>
        <form @submit.prevent="compare">
          <CompareFile :order v-model="files" v-model:loading="loading" v-model:time-field="timeField" v-model:error="error"
            v-model:date-order="dateOrder" v-model:manual="manual" />
          <button v-if="!files.length" type="button" class="btn sample" :disabled="loading" @click="openExample">파일 없이 서울 두 분기 비교하기</button>
          <p class="guide small">파일당 2MiB, 1만 개 항목까지 읽습니다. 전체 한도는 20MiB, {{ maxRows.toLocaleString('ko-KR') }}개 항목, {{ maxPeriods }}개 시점입니다.</p>
          <label v-if="issueCount" class="approve">
            <input v-model="approved" type="checkbox"> 오류 {{ issueCount }}건을 제외하고 정상 항목만 비교
          </label>
          <CompareFields v-if="files.length" v-model="ignored" :files :time-field="timeField" />
          <div class="settings">
            <div>
              <h2>비교 기준</h2>
              <p class="small muted">시점마다 같은 항목을 가리키는 고유한 값을 고르세요. 예를 들어 매장 번호나 건물 ID를 쓸 수 있습니다.</p>
              <p class="small muted">식별자가 비거나 중복되면 ‘확인 필요’로 분리합니다.</p>
              <p v-if="files.some(item => item.projection)" class="small muted">좌표계를 변환하면 같은 점도 위치가 조금 달라질 수 있습니다. 자료의 정밀도에 맞게 점 이동 허용 오차를 지정하세요.</p>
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
.sample { margin-top: 12px; min-height: 44px; }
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
.approve { display: block; margin-bottom: 16px; color: #784509; }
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
</style>
