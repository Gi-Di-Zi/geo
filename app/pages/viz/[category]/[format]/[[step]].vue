<script setup lang="ts">
import type { CollectReport, Job, Recipe, Report } from '#shared/types'
import { viewers } from '#shared/viewers'
import type { FlowStep } from '~/utils/catalog'

const route = useRoute()
const router = useRouter()
const spec = formatOf(String(route.params.category), String(route.params.format))

if (!spec) throw createError({ statusCode: 404, message: '아직 없는 확장자예요' })

const cat = categoryOf(spec.category)!

// 단계는 주소의 마지막 칸 (/유형/확장자[/preprocess|convert|view]). 없으면 첫 단계(수집)
function isFlowStep(value: string | string[]): value is FlowStep {
  return flow.some(stage => stage.id === value)
}

const step = computed<FlowStep>(() => {
  const value = route.params.step || 'collect'

  if (!isFlowStep(value)) throw createError({ statusCode: 404, message: '없는 단계예요' })

  return value
})

const at = computed(() => flow.findIndex(s => s.id === step.value))
const prev = computed(() => flow[at.value - 1])
const next = computed(() => flow[at.value + 1])

const recipeId = computed({
  get: () => String(route.query.tool ?? spec.recipes[0]!.id),
  set: tool => router.replace({ query: tool === spec.recipes[0]!.id ? {} : { tool } }),
})

const recipe = computed(() => spec.recipes.find(r => r.id === recipeId.value) ?? spec.recipes[0]!)

// 전처리 도구 고르기: 지금 레시피가 이미 그 전처리를 쓰면 그대로, 아니면 그 전처리를 쓰는 첫 레시피로
const preGroups = preprocessGroups(spec)
const preGroup = computed(() => preGroups.find(g => g.recipes.includes(recipe.value)))
const pickPre = (g: (typeof preGroups)[number]) => { if (!g.recipes.includes(recipe.value)) recipeId.value = g.recipes[0]!.id }

// 실측 기록은 public/ 정적 파일이라 브라우저에서 받는다 (SSR 내부 요청은 public/을 못 본다)
const dir = `${useRuntimeConfig().app.baseURL}data/${spec.category}/${spec.id}`
const { data: report, error: reportError, refresh: retryReport } = useFetch<Report | null>(() => `${dir}/${recipe.value.id}/report.json`, { server: false, immediate: !spec.closed, default: () => null })
const { data: collected, error: collectionError, refresh: retryCollection } = useFetch<CollectReport | null>(`${dir}/collect.json`, { server: false, immediate: !spec.closed, default: () => null })

// 내 파일 모드 (?job=작업 id). 정적으로 미리 그린 화면과 어긋나지 않게 브라우저에 붙은 뒤에만 읽는다
const mounted = ref(false)

const jobId = computed(() => {
  const value = route.query.job

  return mounted.value && !Array.isArray(value) ? value || '' : ''
})

const mine = computed(() => !!jobId.value)

// ?embed=1: 다른 화면 안에 넣어 보일 때(MCP App 결과 지도) 위쪽 단계 막대를 숨긴다
const embed = computed(() => mounted.value && route.query.embed === '1')
const filesOnly = computed(() => mine.value && !embed.value && route.query.result === 'download' && !job.value?.job.service)

type JobState = { job: Job; report: Report | null; live: string; now: number; deleteAt?: string | null }

const job = ref<JobState | null>(null)
const jobError = ref('')

/** 지도로 바꿔도 되는지. 도는 걸 보던 중 끝나면 완료 표시를 잠깐 보인 뒤 */
const mapReady = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

interface JobErrorBody { statusCode: number; statusMessage: string }

function isJobErrorBody(value: unknown): value is JobErrorBody {
  if (!value || typeof value !== 'object') return false

  return 'statusCode' in value && Number.isInteger(value.statusCode)
    && Number(value.statusCode) >= 400 && Number(value.statusCode) <= 599
    && 'statusMessage' in value && typeof value.statusMessage === 'string'
}

async function poll() {
  clearTimeout(timer)

  if (!jobId.value) {
    job.value = null

    return
  }

  try {
    const next = await $fetch<JobState>(`/api/jobs/${jobId.value}`)
    const prev = job.value?.job.id === next.job.id ? job.value : null

    // 기록 파일을 쓰는 순간 읽으면 null → 앞서 받은 기록 유지
    if (!next.report && prev) next.report = prev.report

    if (next.job.state !== 'done') mapReady.value = false
    else if (prev?.job.state === 'running') setTimeout(() => { mapReady.value = true }, 1500)
    else mapReady.value = true
    job.value = next
    jobError.value = ''

    if (next.job.state === 'running') timer = setTimeout(poll, 1000)
  } catch (error) {
    job.value = null
    jobError.value = error instanceof Error && 'data' in error && isJobErrorBody(error.data)
      ? error.data.statusMessage : '작업 없음. 업로드는 서버 실행 중에만 가능.'
  }
}

onMounted(() => { mounted.value = true; watch(jobId, poll, { immediate: true }) })

onBeforeUnmount(() => clearTimeout(timer))

// 내 파일: 업로드 때 고른 방식·도구(레시피). 끝나면 범위·시점을 채운 작업의 레시피
const uploadRecipes = 'recipes' in spec.upload ? spec.upload.recipes : []
const uploadRecipe = computed(() => uploadRecipes.find(r => r.id === job.value?.job.method) ?? uploadRecipes[0])

const shown = computed<Recipe>(() => {
  if (!mine.value || !uploadRecipe.value) return recipe.value
  const r = job.value?.job.recipe ?? uploadRecipe.value
  const intent = job.value?.job.intent

  if (!intent?.viewer || !intent.primary) return r
  const use = r.viewers[intent.viewer]

  // 고른 뷰어는 추천한 주력 결과물로 그린다 (레시피 기본과 다를 수 있음: 작은 CSV → MVT 대신 GeoJSON)
  return 'output' in use && use.output !== intent.primary ? { ...r, viewers: { ...r.viewers, [intent.viewer]: { output: intent.primary } } } : r
})

const shownReport = computed(() => (mine.value ? job.value?.report : report.value) ?? null)

// 내 파일 결과: 파일은 내려받기, 서버 방식은 48시간 임시 서비스 (만료 시각은 서버 기준 UTC → 이 브라우저의 현지 시각으로 표시)
const downloads = computed(() => job.value?.job.recipe?.outputs.filter(o => !o.path.startsWith('/svc/')) ?? [])

// 독립 HTML 지도(결과 + index.html + 라이브러리 zip): 파일 결과를 그리는 뷰어마다. 최종본 형태를 html로 골랐으면 앞에
const sites = computed(() => viewers.filter(v => {
  const use = shown.value.viewers[v.id]
  const o = use && 'output' in use ? shown.value.outputs.find(x => x.id === use.output) : undefined

  return !!o && !o.path.startsWith('/')
}))

// 공개 배포: 원본·결과를 서버에서 지우는 시각 (내려받기를 마치면 앞당겨짐 → 내려받기를 누른 뒤 다시 물어본다)
const removal = computed(() => {
  const at = job.value?.deleteAt

  return at ? new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : null
})

function refreshSoon() {
  setTimeout(() => { void poll() }, 4000)
}

const service = computed(() => {
  const s = job.value?.job.service

  if (!s) return null
  const left = s.expiresAt ? Date.parse(s.expiresAt) - (job.value?.now ?? 0) : 0
  const state = s.status === 'active' && left <= 0 ? 'expired' : s.status

  return { state, live: state === 'active', expires: s.expiresAt ? new Date(s.expiresAt).toLocaleString() : '-', hours: Math.max(0, Math.floor(left / 3600000)), minutes: Math.max(0, Math.floor((left % 3600000) / 60000)) }
})

const stepLink = (id: FlowStep) => ({ path: stepPath(spec, id), query: route.query })
const { basemap } = useBasemap()

// OSM은 요청한 사이트를 확인한다. 결과 지도가 열린 동안에도 경로, 작업 번호와 쿼리는 보내지 않는다.
useHead(() => ({
  meta: step.value === 'view' && mine.value && !filesOnly.value && mapReady.value && job.value?.job.id === jobId.value
    && basemap.value === 'osm' && !('q' in route.query || 'search' in route.query)
    ? [{ name: 'referrer', content: 'strict-origin' }] : [],
}))

useHead(() => {
  const stage = flow[at.value]!
  const format = `${spec.extensions[0]} ${spec.name}`

  return pageHead(route.path, `${format} · ${stage.name}`, `${cat.name} 시각화 예시에서 ${format} 형식의 ${stage.name} 단계를 확인하세요. ${stage.text}`)
})
</script>

<template>
  <div class="format-page" :class="{ 'map-step': step === 'view' && (!filesOnly || !mapReady) }" :style="{ '--c': cat.color }">
    <!-- 도구(레시피)는 전처리·변환 단계 본문 카드, 시각화 단계 지도 위 도구 메뉴에서 고른다 -->
    <FlowSteps v-if="!embed" :spec="spec.closed ? undefined : spec" :step>
      <NuxtLink v-if="mine" :to="{ path: '/viz/upload', query: { format: cat.id + '/' + spec.id, viewer: job?.job.intent?.viewer, result: filesOnly ? 'download' : undefined } }" class="btn back">다른 파일 보기</NuxtLink>
      <NuxtLink v-else-if="step === 'view'" to="/viz" class="btn back">← 다른 데이터</NuxtLink>
    </FlowSteps>
    <aside v-if="!mine && !embed && !spec.closed && (step === 'collect' ? collectionError : reportError)" class="wrap unavailable" role="status">
      <p>{{ step === 'collect' ? '예시의 수집 기록을' : '이 도구의 예시 결과를' }} 불러오지 못했습니다. 다른 예시를 선택하거나 서울 자치구 자료를 체험해 보세요.</p>
      <button type="button" class="btn" @click="step === 'collect' ? retryCollection() : retryReport()">다시 시도</button>
      <NuxtLink to="/compare?example=seoul">서울 두 분기 비교하기</NuxtLink>
    </aside>

    <div v-if="spec.closed" class="wrap body">
      <h1>{{ spec.extensions[0] }} 샘플 없음</h1>
      <p class="lead">{{ spec.closed }}</p>
      <p class="pager"><NuxtLink :to="{ path: '/viz', query: { type: cat.id } }" class="btn">← 확장자 다시 고르기</NuxtLink></p>
    </div>
    <template v-else-if="step === 'view'">
      <h1 v-if="filesOnly && mapReady" class="wrap download-title">파일 다운로드</h1>
      <h1 v-else class="sr-only">{{ spec.name }} {{ spec.extensions[0] }} 시각화</h1>
      <section v-if="!embed && mine && mapReady && job?.job.recipe" class="job-results" :class="{ files: filesOnly }" aria-label="내 파일 결과 내려받기">
        <strong>{{ shown.title }}</strong>
        <p v-if="filesOnly" class="filename">{{ job.job.name }}</p>
        <a v-if="!filesOnly && basemap === 'osm'" class="small muted" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
        <span v-if="removal" class="small keep" title="이 서버는 업로드 원본과 결과를 보관하지 않습니다">서버에 보관하지 않음 · {{ removal }}에 지움 — 바로 내려받으세요</span>
        <span v-if="service" class="small" :class="{ gone: !service.live }">{{ service.live ? `임시 서비스 · 만료 ${service.expires} (남은 ${service.hours}시간 ${service.minutes}분)` : `임시 서비스 이용 기간 종료 (${service.state}) — 서비스 URL 이용 불가` }}</span>
        <details v-if="downloads.length || sites.length" class="save" :open="filesOnly">
          <summary class="btn">결과 내려받기</summary>
          <div class="save-menu">
            <!-- 첨부 파일 여부와 파일명은 서버가 정한다. 만료 오류가 결과 파일로 저장되지 않게 한다. -->
            <a v-for="output in downloads" :key="output.id" class="btn" :href="`/api/jobs/${job.job.id}/download/${encodeURIComponent(output.id)}`" @click="refreshSoon">{{ output.label }} 내려받기</a>
            <span v-if="sites.length" class="sites" :class="{ first: job.job.intent?.form === 'html' }" title="결과 + 지도 페이지(index.html) + 라이브러리를 한 폴더 zip으로. 정적 호스팅에 올리면 그대로 열림">
              <span class="small">HTML 지도</span>
              <a v-for="v in sites" :key="v.id" class="btn" :href="`/api/jobs/${job.job.id}/site?viewer=${v.id}`" download @click="refreshSoon">{{ v.name }}</a>
            </span>
          </div>
        </details>
        <p v-else-if="filesOnly" role="status">내려받을 파일이 없습니다.</p>
        <NuxtLink v-if="filesOnly" :to="{ path: route.path, query: { job: jobId } }">지도에서 보기 →</NuxtLink>
      </section>
      <CompareStage
        v-if="!mine || (mapReady && !filesOnly && service?.live !== false)"
        :spec :recipe="shown" :color="cat.color" :base="mine ? `/api/jobs/${jobId}/files/` : undefined"
        @select="recipeId = $event"
      />
      <section v-else-if="!mapReady || !filesOnly" class="pending">
        <p v-if="service && !service.live" class="prose">임시 공간 서비스의 이용 기간(발행 후 48시간)이 끝나 지도를 그릴 수 없음. 내려받은 파일은 영향 없음 — 계속 쓰려면 파일 방식으로 다시 변환.</p>
        <JobProgress v-else-if="job" :spec :job="job.job" :report="job.report" :live="job.live" :now="job.now" />
        <p v-else-if="jobError" class="prose">{{ jobError }}</p>
        <p v-else class="small muted">작업 불러오는 중…</p>
        <p class="small"><NuxtLink to="/viz/upload">다른 파일 올리기</NuxtLink> · <NuxtLink :to="{ query: {} }">샘플 보기</NuxtLink></p>
      </section>
    </template>

    <div v-else class="wrap body">
      <header class="head">
        <p class="kicker small">{{ at + 1 }}단계<template v-if="step !== 'collect'"> · {{ mine ? '내 파일' : recipe.title }} 레시피</template></p>
        <h1>{{ flow[at]!.name }}</h1>
        <p class="lead">{{ flow[at]!.text }}</p>
      </header>
      <DeliveryGuide v-if="step === 'convert' && !mine" :spec :current="recipe.id" @select="recipeId = $event" />
      <DeliveryGuide v-else-if="step === 'convert'" :spec :recipes="uploadRecipes" :current="uploadRecipe?.id" readonly />
      <section v-if="step === 'preprocess' && !mine && preGroups.length > 1" class="pre-pick" aria-labelledby="pre-pick-title">
        <h2 id="pre-pick-title">전처리 도구</h2>
        <div class="seg" role="group" aria-label="전처리 도구">
          <button v-for="g in preGroups" :key="g.label" type="button" :aria-pressed="g === preGroup" @click="pickPre(g)">{{ g.label }}</button>
        </div>
        <p v-if="preGroup" class="small muted">이 전처리 뒤 변환 도구: {{ preGroup.recipes.map(r => r.title).join(' · ') }}</p>
      </section>
      <StepRoute :step :spec :recipe="shown" :report="shownReport" :collected="collected ?? null" :upload="mine ? job?.job : undefined" />
      <nav class="pager" aria-label="단계 이동">
        <NuxtLink v-if="prev" :to="stepLink(prev.id)" class="btn">← {{ prev.name }}</NuxtLink>
        <NuxtLink v-else-if="mine" to="/viz/upload" class="btn">← 다른 파일 보기</NuxtLink>
        <NuxtLink v-else :to="{ path: '/viz', query: { type: cat.id } }" class="btn">← 확장자 다시 고르기</NuxtLink>
        <NuxtLink v-if="next" :to="stepLink(next.id)" class="btn next">다음: {{ next.name }} →</NuxtLink>
      </nav>
    </div>
  </div>
</template>

<style scoped>
/* 시각화·렌더링 단계는 단계 막대 아래를 지도가 다 채운다 */
.map-step { height: 100dvh; display: flex; flex-direction: column; }
.body { padding-top: 32px; }
.head { margin-bottom: 28px; }
.unavailable { flex-shrink: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 16px; margin-block: 12px; background: var(--surface); border-left: 3px solid var(--link); }
.unavailable p { width: 100%; }
.kicker { color: var(--c); font-weight: 600; }
.lead { margin-top: 4px; font-size: var(--fs-2); color: var(--ink-2); }
.pager { display: flex; gap: 12px; justify-content: space-between; margin-top: 48px; padding-top: 20px; border-top: 1px solid var(--rule); }
.pager .btn { text-decoration: none; padding: 8px 16px; }
.pager .next { margin-left: auto; background: var(--ink); border-color: var(--ink); color: #fff; font-weight: 600; }
.back { text-decoration: none; white-space: nowrap; }
.job-results { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px var(--gutter); background: var(--surface); border-bottom: 1px solid var(--rule); }
.job-results .btn { text-decoration: none; }
.save { position: relative; margin-left: auto; }
.save summary { cursor: pointer; color: var(--link); }
.save-menu {
  display: grid; gap: 6px; position: absolute; right: 0; top: calc(100% + 6px); z-index: 20;
  width: min(20rem, 100vw - 2 * var(--gutter)); max-height: 45dvh; overflow: auto;
  padding: 12px; background: var(--surface); border: 1px solid var(--rule); border-radius: var(--r-panel);
}
.download-title { font-size: var(--fs-4); max-width: 44rem; padding-block: 32px 20px; }
.files { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; margin: 0 auto; max-width: 44rem; padding-block: 24px; border-radius: var(--r-panel); }
.filename { overflow-wrap: anywhere; }
.files .save { margin: 0; }
.files .save summary { padding: 8px 0; border: 0; color: var(--ink); font-weight: 700; }
.files .save-menu { position: static; width: 100%; max-height: none; padding: 0; border: 0; }
.files .save-menu .btn { padding: 10px 14px; color: var(--link); overflow-wrap: anywhere; }
.files .save-menu > a:first-of-type { background: var(--link); color: white; }
.files .sites { margin-block: 10px; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); }
.files .sites span { grid-column: 1 / -1; }
.job-results .gone { color: #B42318; }
.job-results .keep { color: #8A5300; }
.job-results .sites { display: grid; align-items: center; gap: 6px; }
.job-results .sites.first { order: -1; }
.pre-pick { display: grid; gap: 8px; justify-items: start; margin-bottom: 28px; }
.pre-pick h2 { font-size: var(--fs-2); }
.pending { flex: 1; min-height: 0; overflow: auto; display: grid; justify-items: center; align-content: start; gap: 12px; padding: 32px var(--gutter); background: var(--stage); }
</style>
