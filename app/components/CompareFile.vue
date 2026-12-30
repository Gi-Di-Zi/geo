<script setup lang="ts">
import { NoValidLocations, readDataset } from '#shared/compare/input'
import { candidates, type Candidate } from '#shared/compare/sheets'
import { byName, orderPeriods, type DateOrder } from '#shared/compare/periods'
import { maxBytes, maxPeriods, maxRows, type TimelineFile } from '#shared/compare/timeline'

defineProps<{ order: { needsOrder: boolean; problem: string; chronological: boolean } }>()

const files = defineModel<TimelineFile[]>({ required: true })
const loading = defineModel<boolean>('loading', { required: true })
const timeField = defineModel<string>('timeField', { required: true })
const dateOrder = defineModel<DateOrder>('dateOrder', { required: true })
const manual = defineModel<boolean>('manual', { required: true })
const error = defineModel<string>('error', { required: true })
const over = ref(false)
const pending = shallowRef<Candidate[]>([])
const selectedSheets = ref<number[]>([])
const rejected = shallowRef<NoValidLocations>()
const input = ref<HTMLInputElement>()
const single = computed(() => files.value.length === 1 ? files.value[0] : undefined)
const first = computed(() => files.value[0])
const incoming = useState<File | null>('comparison-input', () => null)

onMounted(() => {
  const file = incoming.value

  if (!file) return
  incoming.value = null
  void load([file])
})

function sortFiles() {
  const result = orderPeriods(files.value, dateOrder.value)

  manual.value = false

  if (result.problem) return
  files.value = result.ordered
  error.value = ''
}

watch(dateOrder, () => {
  if (!single.value && !manual.value) sortFiles()
})

const common = computed(() => first.value?.data.keys.filter(key =>
  files.value.every(item => item.data.keys.some(option => option.value === key.value))) ?? [])

function applyField(event: Event) {
  if (!(event.target instanceof HTMLSelectElement)) return

  for (const file of files.value) file.field = event.target.value
}

function move(index: number, offset: number) {
  const list = [...files.value]
  const item = list.splice(index, 1)[0]

  if (item) list.splice(index + offset, 0, item)
  manual.value = true
  files.value = list
}

function remove(id: number) {
  const remaining = files.value.filter(item => item.id !== id)
  const result = orderPeriods(remaining, dateOrder.value)

  files.value = !manual.value && result.chronological ? result.ordered : remaining
  timeField.value = ''
  error.value = ''
}

async function load(list: FileList | File[] | null) {
  over.value = false

  if (!list?.length || loading.value) return
  pending.value = []
  rejected.value = undefined
  const selected = Array.from(list)

  if (input.value) input.value.value = ''
  error.value = ''
  const existing = files.value

  if (existing.length + selected.length > maxPeriods || [...existing, ...selected].reduce((sum, file) => sum + file.size, 0) > maxBytes) {
    error.value = '파일은 총 ' + maxPeriods + '개, 합계 ' + maxBytes / 1024 ** 2 + 'MiB까지 선택할 수 있습니다.'

    return
  }

  loading.value = true

  try {
    const items = await candidates(selected)

    if (items.length > selected.length || (items.length > 1 && items.some(item => item.reason))) {
      pending.value = items
      selectedSheets.value = items.flatMap((item, i) => item.data ? [i] : [])

      return
    }

    await append(items)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '파일을 열지 못했습니다.'
  } finally {
    loading.value = false
  }
}

async function append(items: Candidate[]) {
  const existing = files.value
  const bytes = existing.reduce((sum, file) => sum + file.size, 0) + items.reduce((sum, item) => sum + (item.data?.size ?? 0), 0)

  if (existing.length + items.length > maxPeriods || bytes > maxBytes) {
    error.value = '시트와 레이어를 포함해 총 60개, 20MiB까지 비교할 수 있습니다.'

    return
  }

  error.value = ''
  rejected.value = undefined
  loading.value = true
  const batch: TimelineFile[] = []
  let count = existing.reduce((sum, item) => sum + item.data.rows.length + item.data.issues.length, 0)
  let id = Math.max(0, ...existing.map(item => item.id))

  try {
    for (const item of items) {
      const file = item.data

      if (!file) throw new Error(item.reason)
      const data = await readDataset(file, item.name)

      count += data.rows.length + data.issues.length

      if (count > maxRows) throw new Error('전체 항목 수가 ' + maxRows.toLocaleString('ko-KR') + '개를 넘었습니다.')
      const matched = data.keys.find(key => key.value === existing[0]?.field)
      const suggested = data.keys.find(key => /^(id|fid|objectid|gid|관리번호|주차장관리번호|고유번호|식별자|GeoJSON 객체 ID)$/i.test(key.label))

      // 시점 이름과 식별자만 바뀐다. 도형과 속성 데이터는 반응형으로 감싸지 않는다.
      batch.push(shallowReactive({
        id: ++id, data, size: file.size, label: item.label, projection: item.projection,
        field: matched?.value ?? suggested?.value ?? '',
      }))
    }

    pending.value = []

    if (existing.length <= 1) dateOrder.value = 'auto'

    const combined = [...existing, ...batch]
    const result = orderPeriods(combined, existing.length <= 1 ? 'auto' : dateOrder.value)

    if (manual.value) files.value = combined
    else if (result.chronological) files.value = result.ordered
    else files.value = [...existing, ...batch.sort(byName)]
    timeField.value = ''
  } catch (cause) {
    if (cause instanceof NoValidLocations) rejected.value = cause
    error.value = (items[batch.length]?.name ?? '') + ' · ' + (cause instanceof Error ? cause.message : '파일을 읽지 못했습니다.')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <section class="file" aria-label="시계열 자료">
    <label class="drop" :class="{ over }" @dragover.prevent="over = true" @dragleave.self="over = false" @drop.prevent="load($event.dataTransfer?.files ?? null)">
      <input ref="input" class="sr-only" type="file" multiple accept=".geojson,.json,.csv,.xlsx,.zip,.gpkg" aria-label="비교 파일 선택" :disabled="loading" @change="load(input?.files ?? null)">
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M19 3H7a2 2 0 0 0-2 2v22a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V11zM19 3v8h8M16 23V13m-4 4 4-4 4 4" />
      </svg>
      <div>
        <strong>{{ loading ? '읽는 중…' : files.length ? '다른 시점의 파일을 더 넣을 수 있습니다' : '파일을 끌어 놓거나 한 번에 선택하세요' }}</strong>
        <p class="small muted">위경도 엑셀(.xlsx) · CSV · 2D GeoJSON · JSON</p>
        <p class="small muted">SHP 묶음(.zip) · GeoPackage(.gpkg)</p>
      </div>
      <span class="btn">{{ files.length ? '파일 추가' : '파일 선택' }}</span>
    </label>
    <details class="small muted">
      <summary>좌표계와 SHP 묶음 준비 방법</summary>
      <p>SHP는 이름이 같은 .shp, .dbf, .prj를 ZIP 한 개로 묶으세요. 한글 인코딩을 지정하려면 .cpg도 넣으세요.</p>
      <p>GeoPackage에서는 EPSG 4326, 3857, 5179, 5181, 5186의 2D 벡터 레이어를 읽습니다. 브라우저에서 위경도로 변환하며 레이어당 변환 후 2MiB까지 비교할 수 있습니다.</p>
    </details>
    <fieldset v-if="pending.length" class="sheets" :disabled="loading">
      <legend>비교할 시트와 레이어 선택</legend>
      <p class="small muted">선택한 항목을 각각 한 시점으로 추가합니다. 날짜 열로 나누려면 하나만 선택하세요.</p>
      <p v-if="pending.some(item => /\.xlsx$/i.test(item.name))" class="small muted">엑셀의 숨긴 행과 열은 제외하며 수식은 빈칸으로 읽습니다.</p>
      <label v-for="(item, i) in pending" :key="i">
        <input v-model="selectedSheets" type="checkbox" :value="i" :disabled="!item.data">
        {{ item.name }}<span v-if="item.projection">{{ item.projection }} → 위경도</span><span v-if="item.reason" class="problem">{{ item.reason }}</span>
      </label>
      <div class="buttons">
        <button type="button" class="btn" :disabled="!selectedSheets.length" @click="append(pending.filter((_, i) => selectedSheets.includes(i)))">선택한 {{ selectedSheets.length }}개 추가</button>
        <button type="button" class="btn" @click="pending = []; error = ''">취소</button>
      </div>
    </fieldset>
    <p v-if="error" class="small problem" role="alert">{{ error }}</p>
    <FileQuality v-if="rejected && error" :check="rejected.check" :name="rejected.nameOfFile" />
    <NuxtLink v-if="error.includes('경도와 위도 열') || pending.some(item => item.reason)" class="small" to="/viz/upload" target="_blank">공간 파일 시각화에서 좌표나 주소 열을 지정하고 GeoJSON으로 저장하기 →</NuxtLink>
    <fieldset v-if="first" :disabled="loading" @input="error = ''">
      <div class="head">
        <h2>선택한 파일 {{ files.length }}개</h2>
        <label v-if="files.length > 1 && common.length">공통 식별자
          <select :value="files.every(item => item.field === first?.field) ? first.field : ''" @change="applyField">
            <option disabled value="">모든 파일에 적용</option>
            <option v-for="option in common" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </label>
        <button type="button" class="btn" @click="files = []; timeField = ''; error = ''">모두 빼기</button>
      </div>
      <p v-if="single" class="small muted">한 파일에 여러 시점이 있으면 날짜나 연도 열을 선택하세요. 시점마다 파일이 다르면 파일을 추가하세요.</p>
      <div v-else class="ordering">
        <p class="small muted">{{ manual ? '직접 정한 순서입니다. 새 파일은 맨 뒤에 추가합니다.' : order.chronological ? '새 파일을 추가하면 전체를 오래된 시점부터 정렬합니다.' : '함께 선택한 파일은 이름순으로 정렬합니다. 화살표로 순서를 조정하세요.' }}</p>
        <button v-if="manual || (!order.chronological && !order.problem)" type="button" class="btn" @click="sortFiles">날짜·이름순 정렬</button>
      </div>
      <ol>
        <li v-for="(item, i) in files" :key="item.id">
          <div class="name">
            <b>{{ i + 1 }}</b>
            <div><strong>{{ item.data.name }}</strong><p class="small muted">{{ item.data.rows.length.toLocaleString('ko-KR') }}개 항목<template v-if="item.projection"> · {{ item.projection }} → 위경도</template></p></div>
          </div>
          <label v-if="single">시점 열
            <select v-model="timeField" @change="dateOrder = 'auto'">
              <option value="">열 선택</option>
              <option v-for="option in item.data.keys" :key="option.value" :value="option.value" :disabled="item.field === option.value">{{ option.label }}</option>
            </select>
          </label>
          <label v-else>시점 이름
            <input v-model="item.label" :aria-label="(i + 1) + '번째 시점 이름'" type="text" @input="manual = true">
          </label>
          <label>식별자
            <select v-model="item.field" :aria-label="(i + 1) + '번째 파일 식별자'">
              <option disabled value="">열 선택</option>
              <option v-for="option in item.data.keys" :key="option.value" :value="option.value" :disabled="!!single && timeField === option.value">{{ option.label }}</option>
            </select>
          </label>
          <div class="buttons">
            <template v-if="!single">
              <button class="btn" type="button" :aria-label="item.data.name + ' 위로'" :disabled="i === 0" @click="move(i, -1)">↑</button>
              <button class="btn" type="button" :aria-label="item.data.name + ' 아래로'" :disabled="i === files.length - 1" @click="move(i, 1)">↓</button>
            </template>
            <button class="btn" type="button" :aria-label="item.data.name + ' 빼기'" @click="remove(item.id)">빼기</button>
          </div>
          <FileQuality v-if="item.data.issues.length" class="quality" :name="item.data.name" :check="item.data" />
        </li>
      </ol>
      <label v-if="order.needsOrder && !manual" class="date-order">날짜 형식
        <select v-model="dateOrder">
          <option value="auto">자동 인식</option>
          <option value="mdy">월/일/연도</option>
          <option value="dmy">일/월/연도</option>
        </select>
      </label>
      <p v-if="order.problem && !manual" class="small problem" role="status">{{ order.problem }}</p>
    </fieldset>
  </section>
</template>

<style scoped>
.sheets { display: grid; gap: 8px; overflow-wrap: anywhere; }
.sheets legend { font-weight: 700; }
.sheets label { display: flex; flex-wrap: wrap; align-items: center; min-height: 40px; gap: 8px; border-bottom: 1px solid var(--rule); }
.sheets input { flex: none; }
.quality { grid-column: 1 / -1; min-width: 0; }
.file { display: grid; gap: 14px; min-width: 0; grid-template-columns: minmax(0, 1fr); }
.drop, .head, .name, .buttons, .ordering { display: flex; gap: 12px; align-items: center; }
.ordering { flex-wrap: wrap; justify-content: space-between; }
.ordering .btn { padding: 8px 12px; }
.file .date-order { margin: 12px 0; max-width: 16rem; }
.drop {
  justify-content: center; gap: 18px; padding: 26px 16px; min-height: 144px;
  border: 1.5px dashed #869aaf; border-radius: var(--r-tile); background: var(--paper); cursor: pointer;
}
.drop.over, .drop:hover, .drop:focus-within { background: #e7f0ff; border-color: var(--link); }
.drop:focus-within { outline: 2px solid var(--link); outline-offset: 2px; }
.drop > * { pointer-events: none; }
.drop svg { width: 36px; color: var(--link); flex: none; }
.drop .btn { flex: none; padding: 8px 16px; font-weight: 600; }
fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
h2 { font-size: var(--fs-1); margin-right: auto; }
.head { flex-wrap: wrap; margin: 8px 0; }
.head label { display: flex; align-items: center; }
.head select { width: 10rem; }
ol { margin: 12px 0 0; list-style: none; padding: 0; border-top: 1px solid var(--rule); }
li { display: grid; grid-template-columns: 1.5fr 1fr 1fr auto; gap: 14px; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--rule); }
li > *, .name div { min-width: 0; overflow-wrap: anywhere; }
.name b { flex: none; display: grid; place-items: center; width: 28px; height: 28px; background: #edf4ff; color: #1649a4; border-radius: 50%; }
fieldset label { display: grid; gap: 4px; font-size: var(--fs-0); font-weight: 600; }
select, input[type=text] { min-width: 0; width: 100%; height: 40px; padding: 0 8px; color: var(--ink); background: white; border: 1px solid #8998a7; border-radius: var(--r-control); font: inherit; }
.buttons { gap: 4px; align-self: end; }
.buttons button { min-width: 38px; min-height: 40px; padding: 4px 8px; }
button:disabled { color: #8998a7; cursor: default; }
.problem { color: #a3262e; overflow-wrap: anywhere; }
@media (max-width: 760px) {
  li { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .name { grid-column: 1 / -1; }
  .buttons { grid-column: 1 / -1; justify-self: end; }
  .buttons button { min-width: 44px; }
  .drop { flex-direction: column; text-align: center; gap: 6px; padding: 16px 8px; }
}
</style>
