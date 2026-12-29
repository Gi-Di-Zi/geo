<script setup lang="ts">
import { changeLabel, changeTypes, countChanges, locationText, matches, type Change, type ChangeType } from '#shared/compare/changes'
import type { IntervalSummary, Period } from '#shared/compare/timeline'
import { csvReport, excelReport, geoReport } from '#shared/compare/export'

const props = defineProps<{ items: Change[]; basemap: boolean; tolerance: number; period: Period; bounds: number[]; series?: () => IntervalSummary[] }>()
const emit = defineEmits<{ inspect: [] }>()
const first = computed(() => !props.period.before)
const { initial, ...categories } = changeTypes

const counts = computed(() => countChanges(props.items))
const total = computed(() => counts.value.changed)
const exporting = ref(false)
const exportError = ref('')
const reviewCount = computed(() => counts.value.review)
const noMatch = computed(() => total.value > 0 && !props.items.some(item => item.before && item.after))
const filter = ref<ChangeType | 'changes' | 'all'>(props.series ? 'all' : total.value ? 'changes' : reviewCount.value ? 'review' : 'same')
const search = ref('')
const selected = ref<number>()
const page = ref(0)
const size = 30
const work = ref<HTMLElement>()
const detail = ref<HTMLElement>()
const list = ref<HTMLElement>()

const visible = computed(() => {
  const term = search.value.trim().toLowerCase()

  const mode = filter.value

  return props.items.filter(item => (first.value || mode === 'all' || matches(item, mode)) && item.key.toLowerCase().includes(term))
})

const current = computed(() => selected.value === undefined ? undefined : visible.value[selected.value])
const rows = computed(() => visible.value.slice(page.value * size, (page.value + 1) * size))
const pages = computed(() => Math.ceil(visible.value.length / size))

const attributes = computed(() => {
  const item = current.value

  if (!item) return []
  const names = new Set([...item.fields, ...item.before?.fields.keys() ?? [], ...item.after?.fields.keys() ?? []])

  return [...names].map(name => ({
    name, changed: item.fields.includes(name),
    before: JSON.stringify(item.before?.fields.get(name)) ?? '—',
    after: JSON.stringify(item.after?.fields.get(name)) ?? '—',
  }))
})

watch(visible, () => {
  exportError.value = ''
  selected.value = undefined
  page.value = 0
})

function select(index: number, fromTable = false) {
  emit('inspect')
  selected.value = index
  page.value = Math.floor(index / size)

  nextTick(() => {
    detail.value?.scrollTo(0, 0)

    if (fromTable) work.value?.scrollIntoView({ block: 'start' })
  })
}

function paginate(by: number) {
  emit('inspect')
  page.value += by
  list.value?.scrollIntoView({ block: 'nearest' })
}

async function download(format: 'csv' | 'geojson' | 'xlsx') {
  emit('inspect')
  exportError.value = ''
  const range = [props.period.before, props.period.after].filter(Boolean).join('_').replace(/[^가-힣a-z0-9._-]/gi, '-').slice(0, 68)
  const kind = first.value ? 'initial' : filter.value
  const label = kind === 'all' ? '전체' : kind === 'changes' ? '변경 전체' : changeTypes[kind].title

  try {
    let blob: Blob

    if (format === 'xlsx') {
      exporting.value = true
      blob = await excelReport(visible.value, props.tolerance, props.period, label, search.value.trim(), props.series?.())
    } else {
      const csv = format === 'csv'
      const content = csv ? csvReport(visible.value, props.tolerance, props.period) : geoReport(visible.value, props.tolerance, props.period)

      blob = new Blob([content], { type: csv ? 'text/csv;charset=utf-8' : 'application/geo+json' })
    }

    const link = document.createElement('a')

    link.href = URL.createObjectURL(blob)
    link.download = 'compare-' + range + '-' + kind + '.' + format
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  } catch (cause) {
    exportError.value = cause instanceof Error && cause.message.startsWith('엑셀') ? cause.message : '파일을 저장하지 못했습니다. 목록을 좁혀 다시 시도하세요.'
  } finally {
    exporting.value = false
  }
}

function distance(item: Change) {
  return item.distance !== null && item.distance > 0 ? item.distance.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + ' m' : ''
}
</script>

<template>
  <section aria-label="비교 결과">
    <slot />
    <div ref="work" class="work">
      <CompareMap :items="visible" :active="selected" :basemap :bounds :first @select="select" />
      <aside ref="detail" aria-label="항목 상세" aria-live="polite">
        <template v-if="current">
          <header>
            <h2>{{ current.key || '식별자 없음' }}</h2>
            <span :style="{ color: changeTypes[current.kind].color }">{{ changeLabel(current) }}</span>
          </header>
          <p v-if="current.reason" class="small reason">{{ current.reason }} · 이전과 이후를 연결할 수 없습니다.</p>
          <p v-if="current.distance !== null" class="small">직선 이동 거리 {{ distance(current) || '0 m' }}</p>
          <table class="values">
            <thead><tr><th>항목</th><th v-if="!first">{{ series ? period.before : '이전' }}</th><th>{{ series || first ? period.after : '이후' }}</th></tr></thead>
            <tbody>
              <tr><th>원본 순번</th><td v-if="!first">{{ current.before?.row ?? '—' }}</td><td>{{ current.after?.row ?? '—' }}</td></tr>
              <tr :class="{ changed: current.kind === 'moved' }">
                <th>위치·형상</th><td v-if="!first">{{ locationText(current.before) }}</td><td>{{ locationText(current.after) }}</td>
              </tr>
              <tr v-for="field in attributes" :key="field.name" :class="{ changed: field.changed }">
                <th>{{ field.name }}</th><td v-if="!first">{{ field.before }}</td><td>{{ field.after }}</td>
              </tr>
            </tbody>
          </table>
        </template>
        <template v-else>
          <h2>항목 상세</h2>
          <p class="small muted">{{ visible.length ? '지도에서 도형을 누르거나 아래 목록에서 식별자를 선택하면 선택한 시점의 값이 표시됩니다.' : '조건에 맞는 항목이 없습니다. 변경 유형이나 검색어를 바꿔 보세요.' }}</p>
          <dl v-if="!first" class="legend small">
            <dt>겹쳐 보기</dt><dd>이전 위치는 빈 점과 점선, 이후 위치는 채운 점과 실선으로 표시합니다.</dd>
            <dt>좌우 비교</dt><dd>가운데 경계선을 움직여 같은 위치의 두 시점을 비교하세요.</dd>
          </dl>
        </template>
      </aside>
    </div>
    <p v-if="first" class="initial"><b :style="{ color: initial.color }">첫 시점 {{ items.length }}건</b> · 다음 시점부터 변화를 비교합니다.</p>
    <div v-else class="filters" role="group" aria-label="변경 유형" @click="emit('inspect')">
      <button v-if="series" type="button" :aria-pressed="filter === 'all'" @click="filter = 'all'">전체 <b>{{ items.length }}</b></button>
      <button type="button" :aria-pressed="filter === 'changes'" @click="filter = 'changes'">
        변경 전체 <b>{{ total }}</b>
      </button>
      <button v-for="(type, kind) in categories" :key="kind" type="button" :aria-pressed="filter === kind" @click="filter = kind">
        <i :style="{ background: type.color }" />{{ type.title }}
        <b>{{ counts[kind] }}</b>
      </button>
    </div>
    <p v-if="!first" class="small muted info" role="status">
      <strong v-if="noMatch" class="reason">두 시점에서 연결된 항목이 없습니다. 추가·삭제 목록을 사용하기 전에 선택한 식별자를 확인하세요. </strong>
      <strong v-if="!total">확정된 변경이 없습니다. </strong>
      <span v-if="reviewCount">확인 필요 {{ reviewCount }}건은 원본 항목별로 표시하며 변경 수에서 뺐습니다. </span>
      <template v-if="!noMatch && total">위치와 속성이 모두 바뀌면 각 유형에 표시하고 변경 전체에서는 한 번만 셉니다.</template>
    </p>
    <div class="actions">
      <input v-model="search" type="search" @input="emit('inspect')" placeholder="식별자 검색" aria-label="식별자 검색">
      <strong>목록 {{ visible.length.toLocaleString('ko-KR') }}건</strong>
      <div class="exports">
        <span class="small muted">저장 범위 · 현재 목록 전체{{ series ? ' (엑셀은 시점별 요약 포함)' : '' }}</span>
        <button type="button" class="btn" :disabled="!visible.length || exporting" @click="download('xlsx')">{{ exporting ? '보고서 만드는 중…' : '엑셀 보고서 저장' }}</button>
        <button type="button" class="btn" :disabled="!visible.length" @click="download('csv')">CSV 내려받기</button>
        <button type="button" class="btn" :disabled="!visible.length" @click="download('geojson')">GeoJSON 내려받기</button>
      </div>
    </div>
    <p v-if="exportError" role="alert" class="reason small">{{ exportError }}</p>
    <div ref="list" class="list">
      <table>
        <thead><tr><th>식별자</th><th>구분</th><th>변경 내용</th></tr></thead>
        <tbody>
          <tr v-for="(row, i) in rows" :key="i" :class="{ active: selected === page * size + i }" @click="select(page * size + i, true)">
            <td><button type="button" :aria-pressed="selected === page * size + i">{{ row.key || '식별자 없음' }}</button></td>
            <td><strong :style="{ color: changeTypes[row.kind].color }">{{ changeLabel(row) }}</strong></td>
            <td>{{ [row.reason, distance(row), ...row.fields].filter(Boolean).join(' · ') || locationText(row.after ?? row.before) }}</td>
          </tr>
          <tr v-if="!visible.length"><td colspan="3">해당 항목이 없습니다.</td></tr>
        </tbody>
      </table>
    </div>
    <nav v-if="pages > 1" aria-label="비교 목록 페이지">
      <button type="button" class="btn" :disabled="page === 0" @click="paginate(-1)">이전</button>
      <span>{{ page + 1 }} / {{ pages }}</span>
      <button type="button" class="btn" :disabled="page + 1 >= pages" @click="paginate(1)">다음</button>
    </nav>
  </section>
</template>

<style scoped>
.filters, .actions, .exports, header, nav { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.filters button, input { display: flex; align-items: center; gap: 8px; padding: 8px 12px; background: white; min-height: 42px; font: inherit; font-size: var(--fs-0); border: 1px solid var(--rule); border-radius: var(--r-control); color: var(--ink); }
.filters button { flex: auto; justify-content: center; cursor: pointer; }
.filters button[aria-pressed=true] { border-color: var(--link); background: #edf4ff; color: #1649a4; box-shadow: inset 0 0 0 1px var(--link); }
.filters i { width: 10px; height: 10px; border-radius: 50%; }
.filters b { font-variant-numeric: tabular-nums; }
.initial { margin-bottom: 18px; }
.info { margin: 10px 0 18px; }
.info span, .reason { color: #7140a0; }
.actions { margin-bottom: 12px; font-size: var(--fs-0); gap: 12px; }
input { width: min(200px, 100%); }
.exports { margin-left: auto; }
button.btn { min-height: 38px; }
button:disabled { color: var(--ink-2); cursor: default; background: var(--stage); }
.work { display: grid; gap: 14px; grid-template-columns: minmax(0, 1.7fr) minmax(320px, 1fr); scroll-margin-top: 96px; margin-bottom: 16px; }
aside, .list { background: white; border: 1px solid var(--rule); border-radius: var(--r-tile); overflow: auto; }
aside { min-width: 0; height: 450px; padding: 18px; overflow-wrap: anywhere; }
h2 { font-size: var(--fs-2); overflow-wrap: anywhere; }
aside p { margin-top: 8px; }
header { justify-content: space-between; font-weight: 700; }
.legend { margin-top: 24px; border-top: 1px solid var(--rule); }
dt { margin-top: 16px; font-weight: 700; }
dd { margin: 4px 0 0; color: var(--ink-2); }
.list { margin-top: 16px; }
table { width: 100%; border-collapse: collapse; text-align: left; font-size: var(--fs-0); table-layout: fixed; overflow-wrap: anywhere; }
th, td { padding: 10px; border-bottom: 1px solid var(--rule); }
thead { background: var(--paper); }
.values { margin-top: 12px; }
.values th, .values td { padding: 8px 4px; }
.values th:first-child { width: 27%; }
.changed { background: #fff4dc; }
.list th:first-child { width: 27%; }
.list th:nth-child(2) { width: 25%; }
.list button { color: var(--link); border: 0; padding: 4px; background: none; font: inherit; font-weight: 600; text-decoration: underline; cursor: pointer; overflow-wrap: anywhere; max-width: 100%; }
.list tbody tr:has(button) { cursor: pointer; }
.list tbody tr:hover, .active { background: #edf4ff; }
nav { margin-top: 16px; justify-content: center; }
@media (max-width: 830px) {
  .work { grid-template-columns: minmax(0, 1fr); }
  aside { height: auto; max-height: 340px; padding: 14px; }
  .legend { display: none; }
  .exports { margin: 0; }
}
@media (max-width: 530px) {
  .exports span { flex-basis: 100%; }
  .exports { gap: 5px; }
  .exports .btn { padding-inline: 8px; }
  th, td { padding: 8px 5px; }
  input { width: 55%; }
  .filters button:first-child { flex-basis: 100%; }
  .filters button { padding-inline: 7px; gap: 5px; }
}
</style>
