<script setup lang="ts">
import { object, optional, string } from 'zod/mini'
import { decodeSpatial, fileLimit, inspectSpatial, type SpatialCheck } from '#shared/spatial-quality'
import { quarterFile } from '#shared/seoul-example'
import { tableGeoJSON } from '#shared/table-location'
import { sniff, type Sniff } from '#shared/sniff'
import { kindLabels, viewers } from '#shared/viewers'
import type { Form, FormatSpec, Priority, StatusEntry, ViewerId } from '#shared/types'
import { temporaryUploadNotice } from '#shared/upload-retention'
import { MAX_UPLOAD_BYTES, fileUploadRecipes, SERVICE_HOURS } from '#shared/conversion'
import { forms, priorities, readIntent, recommend, type Delivery } from '#shared/recommend'

useHead(pageHead('/viz/upload', '공간 파일 시각화', '공간 파일의 확장자와 도구를 선택한 뒤 결과 파일을 내려받거나 2D 지도와 3D 화면에서 확인하세요.'))

const router = useRouter()
const route = useRoute()
const { basemap, hasKey, setAvailable } = useBasemap()
const keyOf = (f: FormatSpec) => f.category + '/' + f.id
const supported = formats.filter(f => !f.closed && fileUploadRecipes(f).length > 0)

const groups = categories.map(category => ({
  category,
  items: supported.filter(f => f.category === category.id),
}))

const source = shallowRef<File>()
const exampleSource = shallowRef<File>()
const fetching = ref(false)
const excel = computed(() => /\.xlsx$/i.test(source.value?.name ?? ''))

const table = computed(() => {
  const original = source.value

  if (!original?.size || original.size > (excel.value ? fileLimit : MAX_UPLOAD_BYTES)) return

  if (excel.value || (/\.csv$/i.test(original.name) && original.size <= fileLimit)) return original
})

const file = shallowRef<File>()
const comparisonInput = useState<File | null>('comparison-input', () => null)
const showOptions = ref(false)
const found = shallowRef<Sniff>()
const quality = shallowRef<SpatialCheck>()
const qualityNote = ref('')
const approved = ref(false)
const checked = computed(() => format.value.category === 'vector-2d' || format.value.id === 'csv' ? quality.value : undefined)

const filtered = computed(() => {
  const text = checked.value?.filtered

  return text && file.value ? new File([text], file.value.name, { type: file.value.type }) : undefined
})

function resetCheck() {
  quality.value = undefined
  qualityNote.value = ''
  approved.value = false
}

async function checkFile(next: File, result: Sniff) {
  if (result.srs || !result.picks.some(f => ['attribute/csv', 'vector-2d/geojson'].includes(keyOf(f)))) return

  if (next.size > fileLimit) {
    qualityNote.value = '브라우저에서 좌표·도형을 검사할 수 있는 크기(2MiB)를 넘었습니다.'

    return
  }

  try {
    const text = await decodeSpatial(next)

    if (file.value === next) quality.value = inspectSpatial(next.name, text)
  } catch (cause) {
    if (file.value !== next) return
    const reason = cause instanceof SyntaxError ? 'JSON 문법을 확인하세요.' : cause instanceof Error ? cause.message : '파일을 확인하세요.'

    qualityNote.value = '좌표·도형 검사 미완료 · ' + reason
  }
}

const formatId = ref('')
const method = ref<string>()
const preferred = ref<ViewerId>()
const priority = ref<Priority>('balanced')
const download = ref(false)
const action = computed(() => download.value ? '파일 다운로드' : '지도에서 보기')
const delivery = ref<Delivery>('file')
const form = ref<Form>('files')
const serviceOn = ref(false)
const serverConversion = ref<boolean>()
const queue = ref<{ busy: boolean; waiting: number; limit: number; full: boolean }>()
const uploadBytes = ref(MAX_UPLOAD_BYTES)
const storageBlocked = computed(() => uploadBytes.value < ((filtered.value ?? file.value)?.size || 1))
const checkingSettings = ref(true)
const retention = ref('파일 보관 기간을 확인하고 있습니다.')
const srs = ref('')
const sent = ref<number | null>(null)
const error = ref('')
const over = ref(false)
const input = ref<HTMLInputElement>()

// 예시에서 고른 형식과 MCP에서 전달한 목적을 이어받는다. 실제 파일 후보가 우선이다.
function applyQuery() {
  const q = route.query

  download.value = q.result === 'download'
  const intent = readIntent({ viewer: String(q.viewer ?? ''), priority: String(q.priority ?? ''), delivery: String(q.delivery ?? ''), form: String(q.form ?? '') })

  if (!source.value) formatId.value = supported.find(f => keyOf(f) === q.format) ? String(q.format) : ''
  preferred.value = intent?.viewer
  priority.value = intent?.priority ?? 'balanced'
  form.value = intent?.form ?? 'files'
  delivery.value = !download.value && serviceOn.value && intent?.delivery === 'service' ? 'service' : 'file'
}

onMounted(() => {
  applyQuery()

  if (route.query.example === 'seoul') void openExample()
  void loadSettings(true)
})

async function loadSettings(initial = false) {
  checkingSettings.value = true
  const settings = await $fetch('/api/jobs/capabilities', { timeout: 8000, retry: 0 }).catch(() => null)

  checkingSettings.value = false
  serverConversion.value = settings === null ? undefined : settings.conversionConfigured !== false
  setAvailable(settings?.vworld === true)
  queue.value = settings?.queue
  uploadBytes.value = settings?.uploadBytes ?? MAX_UPLOAD_BYTES
  serviceOn.value = serverConversion.value === true && settings?.service === true

  if (!serviceOn.value) delivery.value = 'file'
  else if (initial && !download.value && route.query.delivery === 'service') delivery.value = 'service'

  if (settings?.ephemeral === true && settings.downloadGraceMinutes > 0 && settings.resultMinutes > 0) {
    retention.value = temporaryUploadNotice(settings.downloadGraceMinutes, settings.resultMinutes)
  } else if (settings?.ephemeral === false) {
    retention.value = '원본과 결과는 운영자가 정리할 때까지 서버에 보관됩니다. 보관 기간은 보장되지 않습니다.'
  } else {
    retention.value = '파일 보관 기간을 확인할 수 없습니다. 결과는 바로 내려받으세요.'
  }
}

watch(() => route.query, applyQuery)

// 국내 파일에 흔한 좌표계. 목록 밖 값도 EPSG:번호로 입력 가능
const SRS_LIST = [
  ['EPSG:5186', '중부원점 (GRS80, 원점 북 600km) — 2010년 이후 국가 표준'],
  ['EPSG:5185', '서부원점 (GRS80, 원점 북 600km)'],
  ['EPSG:5187', '동부원점 (GRS80, 원점 북 600km)'],
  ['EPSG:5188', '동해원점 (GRS80, 원점 북 600km)'],
  ['EPSG:5181', '중부원점 (GRS80, 원점 북 500km) — 카카오 지도 등'],
  ['EPSG:5179', 'UTM-K (GRS80) — 도로명주소·네이버 지도 등'],
  ['EPSG:5174', '보정 중부원점 (Bessel) — 옛 지적·인허가 자료'],
  ['EPSG:2097', '중부원점 (Bessel) — 옛 자료'],
  ['EPSG:4326', '위경도 (WGS84)'],
]

// 같은 확장자도 유형마다 처리 방법이 다르므로 카탈로그의 유형과 형식을 함께 선택한다.
const formatKey = computed(() => formatId.value === 'xlsx' ? 'attribute/csv' : formatId.value)
const format = computed(() => supported.find(f => keyOf(f) === formatKey.value) ?? found.value?.picks[0] ?? formatOf('vector-2d', 'geojson')!)
const category = computed(() => categoryOf(format.value.category)!)
const accept = computed(() => 'accept' in format.value.upload ? format.value.upload.accept.join(', ') : '')

const facts = computed(() => ({
  bytes: file.value?.size, count: found.value?.count, srs: found.value?.srs,
  blocked: found.value?.blocked, schema: found.value?.schema,
}))

watch(download, enabled => {
  if (enabled) delivery.value = 'file'
})

watch([format, delivery], () => { method.value = undefined })

// 도구를 먼저 고를 수 있게 모든 후보를 구한 뒤 그 도구가 그릴 수 있는 지도만 허용한다.
const tools = computed(() => recommend(format.value, { priority: priority.value, delivery: delivery.value }, facts.value, serviceOn.value))

const tool = computed(() => {
  const plan = tools.value
  const suggested = download.value ? undefined : plan.byViewer.find(v => v.viewer === preferred.value)?.method

  return plan.candidates.find(c => c.method === (method.value ?? suggested) && c.fit !== 'unsupported') ?? plan.recommended
})

const canShow = (id: ViewerId) => tool.value?.viewers.some(v => v.viewer === id)
const viewer = computed(() => viewers.find(v => v.id === preferred.value && canShow(v.id)) ?? viewers.find(v => canShow(v.id)))
const plan = computed(() => download.value ? tools.value : recommend(format.value, { viewer: viewer.value?.id, priority: priority.value, delivery: delivery.value }, facts.value, serviceOn.value))
const chosen = computed(() => plan.value.candidates.find(c => c.method === tool.value?.method))

// 같은 도구의 예시 결과가 공개된 경우에만 지도에 바로 연결한다.
const { data: samples } = useFetch<StatusEntry[]>(useRuntimeConfig().app.baseURL + 'data/status.json', { server: false, default: () => [] })

const example = computed(() => {
  const recipe = format.value.recipes.find(r => r.id === tool.value?.method)
  const id = viewer.value?.id
  const sample = samples.value?.find(entry => entry.format === keyOf(format.value))

  if (!recipe || !id || !('output' in recipe.viewers[id])) return

  if (!sample?.recipes.some(r => r.id === recipe.id && r.state === 'done')) return

  return { path: stepPath(format.value, 'view'), query: { tool: recipe.id, viewer: id } }
})

const srsOk = computed(() => !found.value?.srs || /^EPSG:\d{4,6}$/.test(srs.value.trim()))

const validSelection = computed(() => {
  const check = checked.value

  if (!check) return true

  if (!check.rows.length) return false

  return !check.issues.length || (approved.value && !!filtered.value)
})

const canStart = computed(() => serverConversion.value && !storageBlocked.value && !queue.value?.full && !checkingSettings.value && sent.value === null && validSelection.value
  && !!found.value?.picks.includes(format.value) && srsOk.value
  && !plan.value.blocked && (download.value || !!viewer.value) && !!chosen.value?.primary && chosen.value.fit !== 'unsupported')

function selectViewer(id: ViewerId) {
  method.value = tool.value?.method
  preferred.value = id
}

function selectFormat(event: Event) {
  if (event.target instanceof HTMLSelectElement) formatId.value = event.target.value
}

async function openExample() {
  if (fetching.value || source.value) return
  fetching.value = true
  error.value = ''

  try {
    const overview = await loadOverview()

    if (source.value) return
    const sample = quarterFile(overview, route.query.quarter === '1' ? 1 : 2)

    await take([sample])

    if (source.value === sample) exampleSource.value = sample
  } catch {
    if (!source.value) error.value = '체험 자료를 읽지 못했습니다. 다시 시도하거나 내 파일을 선택하세요.'
  } finally {
    fetching.value = false
  }
}

function clearFile() {
  if (exampleSource.value && route.query.example === 'seoul') {
    void router.replace({ query: { ...route.query, example: undefined, quarter: undefined } })
  }

  exampleSource.value = undefined
  source.value = undefined
  file.value = undefined
  found.value = undefined
  resetCheck()
  error.value = ''
  srs.value = ''

  if (input.value) input.value.value = ''
}

async function take(files?: FileList | File[] | null) {
  over.value = false

  if (!files?.length || sent.value !== null) return
  const next = files[0], count = files.length

  if (input.value) input.value.value = ''

  if (!next || count !== 1) {
    clearFile()
    error.value = '파일을 한 개만 선택하세요. SHP는 관련 파일을 ZIP 하나로 묶어 주세요.'

    return
  }

  clearFile()
  source.value = next

  if (excel.value) formatId.value = 'xlsx'

  if (excel.value && next.size > fileLimit) {
    error.value = '엑셀은 최대 2MiB까지 선택할 수 있습니다.'

    return
  }

  if (!next.size || next.size > MAX_UPLOAD_BYTES) {
    error.value = next.size ? `파일이 너무 큽니다. 최대 ${bytes(MAX_UPLOAD_BYTES)}까지 올릴 수 있습니다.` : '빈 파일입니다. 다른 파일을 선택하세요.'

    return
  }

  if (/\.(xls|xlsm)$/i.test(next.name)) {
    error.value = '엑셀에서 .xlsx 형식으로 다시 저장한 뒤 선택하세요.'

    return
  }

  if (table.value) {
    if (!excel.value) formatId.value = 'attribute/csv'

    return
  }

  await prepare(next)
}

async function prepare(next?: File) {
  file.value = next
  found.value = undefined
  resetCheck()
  error.value = ''
  srs.value = ''

  if (!next) return

  try {
    const result = await sniff(next, next.name, formats)

    if (file.value !== next) return
    await checkFile(next, result)

    if (file.value !== next) return
    const selected = result.picks.find(f => keyOf(f) === formatKey.value)

    if (!selected && result.picks.length) formatId.value = ''
    found.value = result
    srs.value = result.srs?.guess ?? ''

    if (!result.picks.length) error.value = result.note ?? '지원하지 않는 파일입니다.'
  } catch {
    if (file.value === next) error.value = '파일을 읽지 못했습니다. 파일을 확인하고 다시 선택하세요.'
  }
}

async function openComparison() {
  if (!file.value || !checked.value?.rows.length) return
  comparisonInput.value = file.value

  try {
    const failure = await router.push('/compare')

    if (failure) comparisonInput.value = null
  } catch {
    comparisonInput.value = null
    error.value = '비교 화면을 열지 못했습니다. 다시 시도하세요.'
  }
}

function savePoints() {
  if (!file.value || !checked.value?.rows.length) return
  const link = document.createElement('a')

  link.href = URL.createObjectURL(exampleSource.value ?? tableGeoJSON(checked.value.rows))
  link.download = exampleSource.value?.name ?? file.value.name.replace(/\.csv$/i, '') + '.geojson'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

const response = object({ id: optional(string()), statusMessage: optional(string()), message: optional(string()) })
let request: XMLHttpRequest | undefined

let disposed = false

onBeforeUnmount(() => {
  disposed = true
  request?.abort()
})

// 실제 전송은 결과를 요청할 때 한 번만 한다. 진행률은 브라우저의 전송량을 사용한다.
async function send() {
  if (!canStart.value) return
  const source = filtered.value ?? file.value
  await loadSettings()

  if (disposed || source !== (filtered.value ?? file.value)) return
  const spec = format.value, target = viewer.value, selected = chosen.value

  const filesOnly = download.value

  if (!canStart.value || !file.value || (!filesOnly && !target) || !selected) return
  const body = new FormData()

  body.append('format', keyOf(spec))
  body.append('method', selected.method)

  if (!filesOnly && target) body.append('viewer', target.id)
  body.append('priority', priority.value)
  body.append('delivery', delivery.value)

  if (delivery.value === 'file') body.append('form', form.value)

  if (found.value?.srs) body.append('srs', srs.value.trim())
  body.append('file', filtered.value ?? file.value)

  const x = new XMLHttpRequest()

  request = x
  x.open('POST', '/api/jobs')
  x.responseType = 'json'
  x.upload.onprogress = e => { if (e.lengthComputable) sent.value = e.loaded / e.total }

  x.onload = () => {
    const res = response.safeParse(x.response).data

    if (x.status === 200 && res?.id) {
      const query = filesOnly ? { job: res.id, result: 'download' } : { job: res.id, viewer: target?.id }

      return router.push({ path: stepPath(spec, 'view'), query })
    }

    error.value = res?.statusMessage ?? res?.message ?? `업로드 실패 (${x.status})`
    sent.value = null

    if (x.status === 429 || x.status === 507) void loadSettings()
  }

  x.onerror = () => { error.value = '파일을 전송하지 못했습니다. 연결을 확인하고 다시 시도하세요.'; sent.value = null }

  sent.value = 0
  error.value = ''
  x.send(body)
}
</script>

<template>
  <div>
    <FlowSteps />
    <div class="wrap body">
      <header>
        <h1>공간 파일 시각화</h1>
        <p class="muted">변환한 파일을 내려받거나 지도에서 확인하세요. 파일을 먼저 넣으면 형식을 자동으로 찾습니다.</p>
        <p v-if="serverConversion === false" class="offline" role="status">
          현재 서버 변환을 사용할 수 없습니다. 위경도가 있는 엑셀·CSV와 2D GeoJSON은 이 기기에서 원본을 미리 보거나 비교할 수 있습니다.
        </p>
      </header>

      <fieldset class="workspace" :disabled="sent !== null">
        <legend class="sr-only">공간 파일 시각화 설정</legend>
        <section class="file source" aria-labelledby="file-title">
          <h2 id="file-title">내 파일</h2>
          <label class="drop" :class="{ over }" @dragenter.prevent="over = true" @dragover.prevent="over = true" @dragleave.self="over = false" @drop.prevent="take($event.dataTransfer?.files)">
            <input ref="input" type="file" class="sr-only" aria-label="파일 선택" @change="take(input?.files)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></svg>
            <strong>{{ source?.name ?? '파일을 끌어 놓거나 선택하세요' }}</strong>
            <span v-if="source" class="small muted">{{ bytes(source.size) }}</span>
            <span v-else class="small muted">{{ formatId === 'xlsx' ? 'Excel (.xlsx)' : formatId ? accept : '엑셀(.xlsx) · CSV · GeoJSON · SHP 등' }}</span>
            <span class="btn">{{ source ? '다른 파일 선택' : '파일 선택' }}</span>
          </label>
          <button v-if="!source" class="btn local" type="button" :disabled="fetching" @click="openExample">
            {{ fetching ? '체험 자료 불러오는 중…' : '파일 없이 서울 자치구 자료로 체험하기' }}
          </button>
          <p v-if="exampleSource" class="small muted">서울시 상권분석서비스의 주말 외식 추정 결제 건수를 자치구별로 합친 체험 자료입니다. 원본 미리보기로 경계를 확인해 보세요.</p>
          <div v-if="source" class="inspection" aria-live="polite">
            <button type="button" class="btn clear" @click="clearFile">파일 빼기</button>
            <template v-if="found?.picks.length">
              <strong v-if="excel">엑셀 · 선택한 시트를 CSV로 처리</strong>
              <strong v-else>{{ category.name }} · {{ format.name }}</strong>
              <p v-if="found.picks.length > 1" class="small">가능한 형식이 {{ found.picks.length }}개입니다. 확장자 선택에서 확인하세요.</p>
              <p class="small muted">{{ found.facts.join(' · ') }}</p>
              <p v-for="warning in found.warns" :key="warning" class="small warning">{{ warning }}</p>
            </template>
            <span v-else-if="!error && file">파일을 확인하고 있습니다.</span>
          </div>
          <SheetImport v-if="table" :source="table" @ready="prepare" />
          <p v-if="error || plan.blocked" role="alert" class="error">{{ error || plan.blocked }}</p>
          <NuxtLink v-if="!table && file && error.includes('좌표 열')" class="small" to="/link">주소만 있다면 {{ linkProject.name }}에서 한 건씩 검색하세요 →</NuxtLink>
          <FileQuality v-if="file && checked" :check="checked" :name="file.name" />
          <p v-if="qualityNote" class="small warning">{{ qualityNote }}</p>
          <p v-if="checked && !checked.rows.length" class="error" role="alert">표시할 항목이 없습니다. 좌표와 파일 형식을 확인하세요.</p>
          <label v-if="filtered" class="small approval">
            <input v-model="approved" type="checkbox"> 오류 항목을 제외하고 정상 {{ checked?.rows.length }}건만 서버에 전송
          </label>
          <button v-if="exampleSource && checked?.rows.length" type="button" class="btn local" @click="savePoints">체험 자료 GeoJSON 저장</button>
          <template v-if="table && checked?.rows.length">
            <button type="button" class="btn local" @click="savePoints">정상 {{ checked.rows.length }}건 GeoJSON 저장</button>
            <p class="small muted">좌표와 나머지 열을 기기에 저장합니다.</p>
          </template>
          <FilePreview
            v-if="!download && file && checked?.rows.length && found?.picks.includes(format) && !found.srs && viewer
              && (keyOf(format) === 'vector-2d/geojson' || keyOf(format) === 'attribute/csv')"
            :rows="checked.rows" :viewer :color="category.color" :partial="!!filtered"
          />
          <template v-if="checked?.rows.length">
            <button type="button" class="btn local" @click="openComparison">이 자료로 비교하기</button>
            <p class="small muted">파일을 전송하지 않고 이 탭에서 비교를 이어갑니다. 다른 시점의 자료를 추가하거나 시점 열을 선택하세요.</p>
          </template>
          <div v-if="found?.srs" class="field">
            <label for="srs-in">원본 좌표계</label>
            <p class="small muted">{{ found.srs.why }}</p>
            <input id="srs-in" v-model="srs" list="srs-list" placeholder="EPSG:5186" autocomplete="off" spellcheck="false">
            <datalist id="srs-list">
              <option v-for="[code, desc] in SRS_LIST" :key="code" :value="code">{{ desc }}</option>
            </datalist>
            <span v-if="!srsOk" class="small error">EPSG:번호 형식으로 입력하세요.</span>
          </div>
          <p v-if="formatId === 'xlsx'" class="small muted">엑셀 원본과 선택한 시트의 CSV는 각각 최대 2MiB입니다. 시트당 데이터 1만 행, 256열까지 읽습니다.</p>
          <p v-else-if="table" class="small muted">좌표 열 지정과 주소 조회는 2MiB, 1만 행까지 지원합니다.</p>
          <p v-else class="small muted">파일 한 개, 최대 {{ MAX_UPLOAD_BYTES / 1024 ** 2 }}MiB · ZIP 해제 후 200MiB까지<br>SHP는 관련 파일과 함께 ZIP으로 묶어 주세요.</p>
        </section>

        <section class="settings" :class="{ compact: checked?.rows.length && found?.picks.length === 1 }" aria-label="시각화 설정">
          <div class="field">
            <h2 id="result-mode">결과 선택</h2>
            <div class="choices modes" role="radiogroup" aria-labelledby="result-mode">
              <label>
                <input v-model="download" type="radio" name="result" :value="false">
                지도에서 보기
              </label>
              <label>
                <input v-model="download" type="radio" name="result" :value="true">
                파일 다운로드
              </label>
            </div>
            <p v-if="download" class="small muted">변환이 끝나면 결과 목록에서 필요한 파일을 선택해 내려받습니다.</p>
          </div>
          <button type="button" class="btn toggle" aria-controls="format-options" :aria-expanded="showOptions" @click="showOptions = !showOptions">
            {{ showOptions ? '상세 설정 접기' : '확장자·도구·지도 설정 변경' }}
          </button>
          <div id="format-options" class="advanced" :class="{ expanded: showOptions }">
            <div class="field">
              <label for="format">확장자 선택</label>
              <select id="format" :value="formatId === 'xlsx' ? 'xlsx' : keyOf(format)" @change="selectFormat">
                <option value="xlsx" :disabled="!!source && !excel">.xlsx · 엑셀 (시트 선택)</option>
                <optgroup v-for="group in groups" :key="group.category.id" :label="group.category.name">
                  <option v-for="f in group.items" :key="keyOf(f)" :value="keyOf(f)" :disabled="table ? excel || keyOf(f) !== 'attribute/csv' : !!found?.picks.length && !found.picks.includes(f)">
                    {{ f.extensions[0] }} · {{ f.name }} ({{ group.category.name }})
                  </option>
                </optgroup>
              </select>
              <p v-if="formatId === 'xlsx'" class="small muted">첫 행에 열 이름을 적은 엑셀 파일을 선택하세요. 선택한 시트를 CSV로 바꿔 처리합니다.</p>
              <p v-else-if="format.id === 'csv'" class="small muted">UTF-8 또는 CP949로 저장하세요. 주소만 있으면 ‘주소로 위치 찾기’를 사용하세요. 평면 좌표는 원본 좌표계를 선택하세요.</p>
              <p v-else-if="'note' in format.upload" class="small muted">{{ format.upload.note }}</p>
            </div>

            <div v-if="serviceOn && !download" class="field">
              <label for="delivery">제공 방식</label>
              <select id="delivery" v-model="delivery">
                <option value="file">결과 파일</option>
                <option value="service">임시 공간 서비스 ({{ SERVICE_HOURS }}시간)</option>
              </select>
            </div>

            <div class="field">
              <h2 id="tools">도구 선택</h2>
              <div class="choices" role="group" aria-labelledby="tools">
                <button v-for="c in tools.candidates" :key="c.method" type="button" :aria-pressed="tool?.method === c.method"
                  :disabled="c.fit === 'unsupported'" @click="method = c.method">
                  {{ c.title }}
                  <small v-if="c.fit === 'unsupported'">{{ c.reasons[0] }}</small>
                  <small v-else-if="c.method === tools.recommended?.method">추천</small>
                </button>
              </div>
              <p v-if="tools.conflict" class="small warning" role="alert">{{ tools.conflict }}</p>
            </div>

            <div v-if="tool && !download" class="field">
              <h2 id="viewers">지도 선택</h2>
              <div class="choices" role="group" aria-labelledby="viewers">
                <button v-for="v in viewers" :key="v.id" type="button" :aria-pressed="viewer?.id === v.id"
                  :disabled="!canShow(v.id)" @click="selectViewer(v.id)">
                  {{ v.name }} <small>{{ canShow(v.id) ? v.dims : '미지원' }}</small>
                </button>
              </div>
              <p class="small muted">{{ viewer?.summary }}</p>
            </div>

            <div v-if="!download" class="background">
              <label for="basemap">배경지도</label>
              <select id="basemap" v-model="basemap">
                <option v-for="(label, id) in basemapLabels" :key="id" :value="id" :disabled="id !== 'osm' && !hasKey">{{ label }}</option>
              </select>
              <span class="small muted">{{ hasKey ? '해외 자료는 OSM으로 열립니다.' : '현재 OSM을 사용할 수 있습니다.' }}</span>
            </div>

            <details>
              <summary>처리 목적과 다운로드 설정</summary>
              <div class="options">
                <label for="priority">처리 목적</label>
                <select id="priority" v-model="priority">
                  <option v-for="p in priorities" :key="p.id" :value="p.id">{{ p.name }}</option>
                </select>
                <template v-if="delivery === 'file'">
                  <label for="form">먼저 표시할 결과</label>
                  <select id="form" v-model="form">
                    <option v-for="f in forms" :key="f.id" :value="f.id">{{ f.title }}</option>
                  </select>
                  <p class="small muted">{{ forms.find(f => f.id === form)?.text }}</p>
                </template>
                <ul v-if="chosen" class="small muted">
                  <li v-for="reason in chosen.reasons" :key="reason">{{ reason }}</li>
                  <li v-for="pro in chosen.pros" :key="pro">{{ pro }}</li>
                  <li v-for="con in chosen.cons" :key="con">{{ con }}</li>
                  <li v-for="extra in chosen.extras" :key="extra.id">추가 결과 · {{ extra.label }}</li>
                </ul>
              </div>
            </details>
          </div>
        </section>

        <section class="file action" aria-label="처리 결과와 실행">
          <div v-if="!error && chosen?.primary && (download || viewer)" class="result" aria-live="polite">
            <strong>{{ format.extensions[0] }} → {{ chosen.title }} → {{ download ? kindLabels[chosen.primary.kind] : viewer?.name }}</strong>
            <p v-if="download" class="small">다운로드 · {{ chosen.primary.label }}<span v-for="extra in chosen.extras" :key="extra.id"> · {{ extra.label }}</span></p>
            <p v-else class="small">표시 형식 · {{ kindLabels[chosen.primary.kind] }}</p>
            <p v-for="w in [...chosen.warnings, ...plan.notes.slice(1)]" :key="w" class="small warning">{{ w }}</p>
          </div>
          <p v-if="serverConversion && table && file && table !== file" class="small warning">선택한 표의 좌표와 주소 등 나머지 열이 함께 CSV로 전송됩니다. 원본 파일은 보내지 않습니다.</p>
          <p v-if="serverConversion" class="small muted" role="status">‘{{ action }}’를 누르면 서버에 파일을 보냅니다. {{ retention }} 결과 링크를 아는 사람도 파일을 열 수 있습니다. 민감한 자료는 올리지 마세요. <NuxtLink to="/privacy#files">파일 보관·삭제 안내</NuxtLink></p>
          <p v-else-if="serverConversion === false" class="small muted">서버 변환을 위한 파일 전송이 비활성화되어 있습니다.</p>
          <p v-else-if="checkingSettings" class="small muted" role="status">서버 변환과 파일 보관 기간을 확인하고 있습니다.</p>
          <div v-else>
            <p class="small muted" role="status">서버 변환 설정과 파일 보관 기간을 확인할 수 없습니다. 민감한 자료는 올리지 마세요.</p>
            <button type="button" class="btn" @click="loadSettings()">서버 설정 다시 확인</button>
          </div>
          <div v-if="serverConversion && (storageBlocked || queue?.busy)" class="capacity small" role="status">
            <p v-if="storageBlocked">서버 저장 공간이 부족해 지금은 파일을 보낼 수 없습니다. 원본 미리보기와 비교는 계속 사용할 수 있습니다.</p>
            <p v-else-if="queue?.full">현재 {{ queue.waiting }}건이 대기 중입니다. 자리가 나면 파일을 보낼 수 있습니다.</p>
            <p v-else>다른 파일을 변환 중입니다. 지금 보내면 {{ (queue?.waiting ?? 0) + 1 }}번째로 대기한 뒤 자동으로 시작합니다.</p>
            <button type="button" class="btn" :disabled="checkingSettings" @click="loadSettings()">상태 다시 확인</button>
          </div>
          <button class="btn start" type="button" :disabled="!canStart" @click="send">{{ action }}</button>
          <template v-if="sent !== null">
            <progress aria-label="업로드" :value="sent" max="1" />
            <p role="status">{{ sent < 1 ? '올리는 중 ' + Math.round(sent * 100) + '%' : download ? '파일 준비 중…' : '지도 준비 중…' }}</p>
          </template>
          <NuxtLink v-if="example && !download" class="example" :to="example" target="_blank">같은 형식의 공개 예시 보기 ↗</NuxtLink>
          <NuxtLink v-else class="example" :to="{ path: '/viz', query: { type: category.id } }" target="_blank">{{ category.name }} 시각화 예시 둘러보기 ↗</NuxtLink>
        </section>
      </fieldset>
    </div>
  </div>
</template>

<style scoped>
.body { max-width: 72rem; padding-block: 32px 56px; }
h1 { font-size: var(--fs-4); margin-bottom: 6px; }
.workspace {
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr); gap: 20px clamp(24px, 4vw, 52px); grid-template-rows: auto 1fr;
  align-items: start; min-width: 0; margin: 28px 0 0; border: 0; padding: 0;
}
.settings, .file, .field, .options { display: grid; gap: 8px; min-width: 0; grid-template-columns: minmax(0, 1fr); }
.capacity { display: grid; justify-items: start; gap: 8px; padding-block: 8px; line-height: 1.55; }
.settings, .advanced { display: grid; grid-template-columns: minmax(0, 1fr); gap: 22px; }
.toggle { display: none; }
.approval { color: #784509; }
@media (min-width: 761px) {
  .settings { grid-column: 2; grid-row: 1 / span 2; }
  .action { grid-column: 1; }
}
h2, label, summary { font-size: var(--fs-1); line-height: 1.5; font-weight: 700; }
select, input[list], .choices button {
  font: inherit; min-width: 0; color: var(--ink); padding: 9px 12px; background: var(--surface);
  border: 1px solid var(--rule); border-radius: var(--r-control); min-height: 44px; text-overflow: ellipsis;
}
.choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.modes label {
  display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 8px 10px; background: white;
  border-radius: var(--r-control); border: 1px solid var(--rule); cursor: pointer; font-size: var(--fs-0);
}
.modes input { margin: 0; flex: none; accent-color: var(--link); }
.modes label:has(:checked) { background: #edf4ff; color: #1649a4; border-color: var(--link); }
.choices button, summary, select { cursor: pointer; }
.choices button { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; text-align: left; font-weight: 600; }
.choices small { margin-left: auto; color: var(--ink-2); font-weight: 400; }
.choices button:hover:enabled { border-color: var(--ink-2); }
.choices button[aria-pressed=true] { background: var(--ink); color: white; }
.choices button[aria-pressed=true] small { color: #ccdeee; }
.choices button:disabled { color: var(--ink-2); background: var(--stage); cursor: default; }
.background { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
.options { padding-top: 12px; }
.options ul { margin: 0; padding-left: 1.2rem; }
details { border-top: 1px solid var(--rule); padding-top: 16px; }
.file { gap: 14px; border: 1px solid var(--rule); border-radius: var(--r-panel); padding: clamp(16px, 2vw, 28px); background: var(--surface); }
.file h2 { font-size: var(--fs-2); }
.drop {
  display: grid; justify-items: center; gap: 6px; padding: 26px 12px; text-align: center; overflow-wrap: anywhere;
  cursor: pointer; border: 1.5px dashed #8596a6; border-radius: var(--r-tile); background: var(--paper);
}
.drop:hover, .drop:focus-within, .over { border-color: var(--link); background: #eef5ff; }
.drop:focus-within { outline: 2px solid var(--link); }
.over * { pointer-events: none; }
.drop svg { width: 32px; height: 32px; fill: none; stroke: var(--link); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.drop .btn { margin-top: 6px; }
.local { justify-content: center; min-height: 44px; }
.clear { float: right; margin: 0 0 4px 8px; }

.warning { color: #8A5300; }
.offline { margin-top: 12px; padding: 12px 16px; border-left: 3px solid var(--link); background: var(--surface); }
.error { color: #B42318; }
.start { justify-content: center; background: var(--link); color: white; font-weight: 700; font-size: var(--fs-1); min-height: 46px; }
.start:disabled { background: var(--stage); color: var(--ink-2); cursor: default; }
progress { width: 100%; }
.example { text-align: center; font-size: var(--fs-0); }
@media (max-width: 760px) {
  .workspace { grid-template-columns: minmax(0, 1fr); }
  .compact .toggle { display: flex; justify-content: center; min-height: 44px; }
  .compact .advanced:not(.expanded) { display: none; }
  .body { padding-top: 20px; }
  .choices button { font-size: var(--fs-0); padding: 8px; }
}
</style>
