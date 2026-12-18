<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { LOCATION_CRS } from '../../shared/link/location.ts'
import { compare, inspect, locate, prepare, readSnapshot, restore, sheet, status, summary, type Position, type Session } from '../../shared/workbench/table.ts'
import { lifetime, persist, storageKey } from '../../shared/workbench/expiry.ts'
import { collection, localMap, report } from '../../shared/workbench/export.ts'
import PointMap from './PointMap.vue'
import { regions } from './regions.ts'
import { openTable, type Sheet } from './input.ts'
import { pending, resolvePoints } from './lookup.ts'
import './workbench.css'

const props = defineProps<{ offline?: boolean }>()
const areas = regions()
const current = ref<Session>()
const headers = computed(() => current.value?.table[0] ?? [])
const entries = computed(() => current.value ? inspect(current.value, areas.region) : [])
const valid = computed(() => entries.value.filter(r => r.point))
const missing = computed(() => entries.value.length - valid.value.length)
const duplicates = computed(() => entries.value.filter(row => row.duplicate).length)
const selected = computed(() => entries.value[current.value?.center ?? -1])

const analysis = computed(() => {
  const point = selected.value?.point

  return point && current.value ? compare(entries.value, point, current.value.radius) : undefined
})

const within = computed(() => new Set(analysis.value?.inside.map(row => row.id)))
const totals = computed(() => summary(analysis.value?.inside ?? [], current.value?.measure ?? -1))

const byArea = computed(() => {
  const groups = new Map<string, typeof entries.value>()

  for (const entry of valid.value) {
    const name = entry.region || '분류 불가'
    const items = groups.get(name) ?? []

    items.push(entry)
    groups.set(name, items)
  }

  return Array.from(groups, ([name, items]) => ({
    name, size: items.length, ...summary(items, current.value?.measure ?? -1),
  })).sort((a, b) => b.size - a.size)
})

const message = ref('')
const warning = ref('')
const file = ref<HTMLInputElement>()
const openSheets = shallowRef<Sheet[]>([])
const pasted = ref('')
const roads = ref(false)
const busy = ref(false)
const loading = ref(false)
const manual = ref(false)
const filter = ref('all')
const page = ref(0)
const edit = ref(-1)
const fixX = ref(''), fixY = ref('')
const perPage = 25

const filtered = computed(() => entries.value.filter(row => {
  if (filter.value === 'issues') return !row.point || row.duplicate

  if (filter.value === 'inside') return within.value.has(row.id)

  return true
}))

const visible = computed(() => filtered.value.slice(page.value * perPage, (page.value + 1) * perPage))
const groups = computed(() => current.value ? pending(current.value, entries.value) : new Map<string, number[]>())
const expires = computed(() => current.value ? new Date(current.value.born + lifetime).toLocaleString('ko-KR') : '')
let request: AbortController | undefined
let timer: number | undefined
let generation = 0

function stop() {
  generation++
  request?.abort()
  window.clearTimeout(timer)
  loading.value = false
  busy.value = false
  edit.value = -1
  fixX.value = ''
  fixY.value = ''
  roads.value = false
  filter.value = 'all'
  page.value = 0
  openSheets.value = []
  pasted.value = ''

  if (file.value) file.value.value = ''
}

function clear(reason: string) {
  stop()
  manual.value = false
  current.value = undefined
  message.value = reason
  warning.value = ''

  if (!props.offline) {
    try { persist() } catch { warning.value = '브라우저 저장소에 접근할 수 없습니다. 탭을 닫아 주세요.' }
  }
}

function checkTime() {
  window.clearTimeout(timer)
  const s = current.value

  if (!s || props.offline) return
  const remaining = s.born + lifetime - Date.now()

  if (remaining <= 0 || remaining > lifetime) clear('24시간 미리보기가 끝나 이 탭에서 표와 지도를 지웠습니다.')
  else timer = window.setTimeout(checkTime, remaining)
}

function start(s: Session) {
  stop()
  manual.value = false
  current.value = s
  message.value = ''
  checkTime()
}

onMounted(() => {
  if (props.offline) {
    const saved = document.getElementById('geo-snapshot')?.textContent

    if (saved) {
      try { start(readSnapshot(saved)) } catch { message.value = '저장한 지도 내용을 읽지 못했습니다.' }
    }

    return
  }

  if (window.location.hash === '#analysis') document.getElementById('analysis')?.scrollIntoView()
  window.addEventListener('pageshow', checkTime)
  document.addEventListener('visibilitychange', checkTime)

  try {
    const saved = sessionStorage.getItem(storageKey)

    if (saved) start(restore(saved))
  } catch {
    clear('만료되었거나 읽지 못한 미리보기를 지웠습니다.')
  }
})

onBeforeUnmount(() => {
  stop()
  window.removeEventListener('pageshow', checkTime)
  document.removeEventListener('visibilitychange', checkTime)
})

watch(current, value => {
  if (props.offline || !value) return
  checkTime()

  if (!current.value) return

  try {
    persist(JSON.stringify(value))
    warning.value = ''
  } catch {
    try { sessionStorage.removeItem(storageKey) } catch { /* 저장소 접근 자체가 차단된 경우 */ }

    warning.value = '탭 저장 공간을 사용할 수 없습니다. 새로고침 전에 결과를 내려받으세요.'
  }
}, { deep: true })

watch(entries, rows => {
  const s = current.value

  if (s && !rows[s.center]?.point) s.center = rows.find(row => row.point)?.id ?? -1
})

watch(filter, () => { page.value = 0 })

function resetMapping() {
  if (!current.value) return
  current.value.fixes = {}
  current.value.center = -1
  filter.value = 'all'
  edit.value = -1
  message.value = ''
}

function openRows(read: Sheet['read'], title: string) {
  try {
    start(prepare(read(), title))
  } catch (error) {
    message.value = error instanceof Error ? error.message : '표를 읽지 못했습니다.'
  }
}

async function take() {
  const picked = file.value?.files?.[0]

  if (!picked) return
  const token = ++generation

  loading.value = true
  message.value = ''
  openSheets.value = []

  try {
    const sheets = await openTable(picked)

    if (token !== generation) return

    if (sheets.length === 1) openRows(sheets[0]!.read, picked.name)
    else openSheets.value = sheets
  } catch (error) {
    if (token === generation) message.value = error instanceof Error ? error.message : '파일을 읽지 못했습니다.'
  } finally {
    if (token === generation) {
      loading.value = false

      if (file.value) file.value.value = ''
    }
  }
}

function paste() {
  openRows(() => sheet(pasted.value, pasted.value.includes('\t') ? '\t' : ','), '붙여넣은 표')
}

async function search() {
  const s = current.value

  if (props.offline || !s || busy.value) return
  request = new AbortController()
  const token = generation

  message.value = ''
  busy.value = true

  try {
    const fixes = await resolvePoints(s, groups.value, request.signal)

    checkTime()

    if (token === generation) Object.assign(s.fixes, fixes)
  } catch (error) {
    if (token === generation) message.value = error instanceof Error ? error.message : '위치 조회에 실패했습니다.'
  } finally {
    if (token === generation) busy.value = false
  }
}

function choose(id: number) {
  const s = current.value

  if (!s) return
  s.center = id
  filter.value = 'all'
  page.value = Math.floor(id / perPage)
}

function correct(id: number) {
  edit.value = id
  fixX.value = String(entries.value[id]?.point?.[0] ?? '')
  fixY.value = String(entries.value[id]?.point?.[1] ?? '')
  message.value = ''
}

function apply() {
  const s = current.value
  const fix = locate(fixX.value, fixY.value, 'EPSG:4326')

  if (!s || !fix.point || edit.value < 0) return
  s.fixes[edit.value] = { point: fix.point, note: '직접 수정' }
  choose(edit.value)
  edit.value = -1
}

function radiusChanged(event: Event) {
  const input = event.target

  if (!current.value || !(input instanceof HTMLInputElement)) return

  if (input.validity.valid) current.value.radius = input.valueAsNumber
  else input.value = String(current.value.radius)
}

function exportFile(csv: boolean) {
  checkTime()
  const s = current.value

  if (!s) return
  const raw = csv ? report(s, entries.value, analysis.value?.distances ?? new Map()) : collection(s, entries.value)
  download(raw, csv ? 'text/csv;charset=utf-8' : 'application/geo+json', csv ? 'geo-report.csv' : 'geo-points.geojson')
}

async function saveMap() {
  const token = generation

  try {
    const response = await fetch('/geo-workbench.html', { cache: 'no-cache' })

    if (!response.ok) throw new Error('오프라인 도구를 받지 못했습니다.')
    const tool = await response.text()

    checkTime()

    if (token === generation && current.value) download(localMap(tool, current.value), 'text/html;charset=utf-8', 'my-geo-map.html')
  } catch {
    if (token === generation) message.value = '지도를 저장하지 못했습니다. 연결을 확인하거나 결과 CSV를 저장하세요.'
  }
}

function download(raw: string, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([raw], { type }))
  const a = document.createElement('a')

  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const number = (value: number) => value.toLocaleString('ko-KR', { maximumFractionDigits: 2 })

function addPoint(point: Position) {
  if (!manual.value || loading.value) return
  const s = current.value
  const row = ['지점 ' + (s?.table.length ?? 1), point[0].toFixed(6), point[1].toFixed(6)]

  if (!s) {
    start(prepare([['이름', '경도', '위도'], row], '지도에서 선택한 지점'))

    if (current.value) current.value.manual = true
    manual.value = true
  } else if (s.table.length <= 2000) s.table.push(row)
  else message.value = '최대 2,000개까지 표시합니다.'
}
</script>

<template>
  <div class="bench">
    <header class="bench-heading">
      <div>
        <h1>내 데이터로 지도 만들기</h1>
        <p>{{ offline ? '내 컴퓨터에서 표를 열고 분석합니다. 창을 닫기 전에 결과를 저장하세요.' : '표의 위치를 확인하고 반경 안의 지점과 지역별 합계를 비교하세요.' }}</p>
      </div>
      <div v-if="!offline" class="bench-download">
        <a class="action" href="/geo-workbench.html" download="geo-workbench.html">오프라인 도구 받기</a>
        <small>내 자료가 없는 빈 HTML 도구입니다.</small>
      </div>
    </header>
    <p v-if="message" role="alert" class="bench-warning">{{ message }}</p>
    <p v-if="warning" role="alert" class="bench-warning">{{ warning }}</p>
    <div class="bench-grid">
      <aside aria-label="데이터 도구">
        <template v-if="!current">
          <h2>표 불러오기</h2>
          <p>첫 줄에 열 이름이 있는 CSV, TSV 또는 엑셀(.xlsx) 파일을 고르세요.</p>
          <label class="bench-file">
            <input ref="file" type="file" accept=".csv,.tsv,.xlsx,.txt" aria-label="표 파일 선택" :disabled="loading" @change="take">
            <span>{{ loading ? '읽는 중…' : '파일 선택' }}</span>
            <small>1MiB · 2,000행 · 50열까지</small>
          </label>
          <div v-if="openSheets.length">
            <strong>시트 선택</strong>
            <button v-for="item in openSheets" :key="item.title" @click="openRows(item.read, item.title)">{{ item.title }}</button>
          </div>
          <form @submit.prevent="paste">
            <label>표 붙여넣기
              <textarea v-model="pasted" rows="4" spellcheck="false" placeholder="이름,경도,위도&#10;또는 엑셀에서 열 이름과 행을 복사하세요." />
            </label>
            <button class="primary" :disabled="!pasted.trim() || loading">표 확인하기</button>
          </form>
          <p v-if="!offline">파일은 전송하지 않습니다. 이 탭에서 처음 연 뒤 최대 24시간 보관하며 새로고침해도 이어집니다. 주소 조회 시에만 선택한 열을 보냅니다.</p>
          <p v-else>좌표 열을 사용하세요. 주소 조회와 도로 배경은 웹에서만 가능합니다.</p>
        </template>
        <template v-else>
          <div class="bench-line"><h2>{{ current.name }}</h2><button @click="manual = false; clear('이 탭의 표와 지도를 지웠습니다.')">지우기</button></div>
          <p v-if="!offline && !warning">{{ expires }}까지 이 탭에서 확인할 수 있습니다.</p>
          <p role="status"><b>전체 {{ entries.length }}행</b> · 표시 {{ valid.length }} · 미표시 {{ missing }} · 같은 위치 {{ duplicates }}</p>
          <fieldset v-if="!current.manual" :disabled="busy">
            <legend>위치 읽기</legend>
            <label>위치 기준
              <select v-model="current.mode" @change="resetMapping">
                <option value="xy">좌표 열</option><option value="address">국내 주소</option><option value="pnu">PNU</option>
              </select>
            </label>
            <template v-if="current.mode === 'xy'">
              <div class="bench-pair">
                <label v-for="key in (['x','y'] as const)" :key="key">{{ key === 'x' ? 'X · 경도' : 'Y · 위도' }}
                  <select v-model="current[key]" @change="resetMapping">
                    <option :value="-1">선택</option><option v-for="(h,i) in headers" :key="i" :value="i">{{ h }}</option>
                  </select>
                </label>
              </div>
              <label>원본 좌표계<select v-model="current.crs" @change="resetMapping"><option v-for="crs in LOCATION_CRS" :key="crs">{{ crs }}</option></select></label>
            </template>
            <template v-else-if="!offline">
              <label>조회할 열<select v-model="current.address" @change="resetMapping">
                <option :value="-1">선택</option><option v-for="(h,i) in headers" :key="i" :value="i">{{ h }}</option>
              </select></label>
              <p>이 열의 미확인 값만 Geo와 VWorld를 통해 조회합니다. 상세주소·개인정보를 빼세요. 서로 다른 값 20개까지 가능합니다.</p>
              <button class="primary" :disabled="!groups.size || groups.size > 20" @click="search">{{ busy ? '조회 중…' : groups.size + '개 위치 조회' }}</button>
            </template>
            <p v-else>웹에서 주소를 조회하고 받은 결과 CSV의 경도·위도 열을 선택하세요.</p>
            <small v-if="Object.keys(current.fixes).length">위치 기준이나 좌표 열을 바꾸면 조회·수정한 좌표가 초기화됩니다.</small>
          </fieldset>
          <label>지점 이름<select v-model="current.label"><option v-for="(h,i) in headers" :key="i" :value="i">{{ h }}</option></select></label>
          <label>합계 낼 열<select v-model="current.measure"><option :value="-1">건수만 보기</option><option v-for="(h,i) in headers" :key="i" :value="i">{{ h }}</option></select></label>
        </template>
      </aside>
      <section id="analysis" class="bench-analysis" aria-label="내 지점 비교">
        <div class="bench-line">
          <h2>내 지점 비교</h2>
          <button v-if="!current || current.manual" :aria-pressed="manual" @click="manual = !manual">{{ manual ? '지점 추가 중지' : '지도에서 지점 추가' }}</button>
          <label v-if="!offline" class="inline"><input v-model="roads" type="checkbox">도로 배경</label>
        </div>
        <p v-if="roads">OpenStreetMap에 화면 범위에 해당하는 타일 번호를 보냅니다.</p>
        <PointMap :entries="entries" :areas="areas" :center="selected" :inside="within" :radius="current?.radius ?? 1000" :roads="roads" @choose="choose" @place="addPoint" />
        <p v-if="manual">빈 곳을 눌러 지점을 추가하세요. 표시된 점을 누르면 기준점이 바뀝니다.</p>
        <template v-if="current && analysis && selected">
          <div class="bench-line">
            <h3>기준점 · {{ selected.label }}</h3>
            <label class="inline">반경(m)<input type="number" :value="current.radius" required min="1" max="100000" @change="radiusChanged"></label>
          </div>
          <p class="bench-result"><b>{{ number(current.radius) }}m 안에 {{ analysis.inside.length }}곳</b>
            <span v-if="current.measure >= 0"> · {{ headers[current.measure] }} 합계 {{ number(totals.sum) }} (숫자 {{ totals.count }}행)</span>
          </p>
          <p v-if="analysis.nearest">가장 가까운 다른 위치는 {{ analysis.nearest.label }} · {{ number(analysis.distances.get(analysis.nearest.id) ?? 0) }}m</p>
          <p>점이나 표에서 기준점을 고르세요. 기준점과 같은 위치의 행도 각각 셉니다. 거리는 지표면 직선거리입니다.</p>
        </template>
        <p v-else>{{ current ? '위치 열을 고르거나 아래 표에서 좌표를 수정하세요.' : '표가 없어도 지도에서 직접 지점을 찍어 거리를 비교할 수 있습니다.' }}</p>
        <small>시군구는 통계청 SGIS · <a href="https://github.com/vuski/admdongkor/tree/master/ver20241231" target="_blank" rel="noopener noreferrer">vuski/admdongkor</a>(2024.12.31, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>) 경계를 단순화해 표시합니다. 경계 부근은 실제와 다를 수 있습니다.</small>
      </section>
    </div>
    <template v-if="current">
      <section class="bench-table" aria-label="품질 검사">
        <div class="bench-line">
          <h2>품질 검사</h2>
          <label class="inline">행 표시<select v-model="filter"><option value="all">전체 {{ entries.length }}</option><option value="issues">확인 필요 {{ missing + duplicates }}</option><option value="inside">반경 안 {{ within.size }}</option></select></label>
        </div>
        <p>미표시 행은 분석에서 제외합니다. 같은 위치가 여러 행이면 원본을 확인하세요. 수정한 좌표는 별도 열로 저장합니다. <span class="bench-more">표를 옆으로 밀어 원본 열을 볼 수 있습니다.</span></p>
        <div class="bench-scroll" tabindex="0">
          <table>
            <thead><tr><th>원본 행</th><th>지점</th><th>검사 결과</th><th>시군구</th><th>거리</th><th>경도, 위도</th><th v-for="(name,i) in headers" :key="i">{{ name }}</th></tr></thead>
            <tbody>
              <tr v-for="row in visible" :key="row.id" :class="{ chosen: row.id === current.center }">
                <td>{{ row.id + 2 }}</td>
                <td><button :disabled="!row.point" :aria-pressed="row.id === current.center" @click="choose(row.id)">{{ row.label }}</button></td>
                <td>{{ status(row) }} <button :disabled="busy" @click="correct(row.id)">수정</button></td>
                <td>{{ row.region || '—' }}</td>
                <td>{{ analysis?.distances.has(row.id) ? number(analysis.distances.get(row.id) ?? 0) + 'm' : '—' }}</td>
                <td>{{ row.point?.map(v => v.toFixed(6)).join(', ') || '—' }}</td>
                <td v-for="(_,i) in headers" :key="i">{{ row.cells[i] }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <form v-if="edit >= 0" class="bench-fix" @submit.prevent="apply">
          <strong>{{ edit + 2 }}행 위치 수정</strong>
          <label>경도<input v-model="fixX" required></label><label>위도<input v-model="fixY" required></label>
          <button :disabled="busy || !locate(fixX, fixY, 'EPSG:4326').point">적용</button><button type="button" @click="edit = -1">취소</button>
          <span v-if="!locate(fixX, fixY, 'EPSG:4326').point">{{ locate(fixX, fixY, 'EPSG:4326').note }}</span>
        </form>
        <p v-if="!visible.length">이 조건에 해당하는 행이 없습니다.</p>
        <div v-if="filtered.length > perPage" class="bench-line"><button :disabled="!page" @click="page--">이전</button>{{ page + 1 }} / {{ Math.ceil(filtered.length / perPage) }}<button :disabled="(page + 1) * perPage >= filtered.length" @click="page++">다음</button></div>
      </section>
      <details v-if="valid.length"><summary>시군구별 집계 · {{ byArea.length }}개 그룹</summary>
        <p v-for="area in byArea" :key="area.name">{{ area.name }} · {{ area.size }}행 <span v-if="current.measure >= 0"> · 합계 {{ number(area.sum) }} (숫자 {{ area.count }}행)</span></p>
      </details>
      <section class="bench-export">
        <h2>결과 가져가기</h2>
        <p>CSV에는 원본 전체 열과 검사·거리 결과가 들어갑니다. GeoJSON은 지도에 표시한 점과 아래에서 선택한 열만 담습니다. 엑셀에서 긴 PNU 번호는 열 형식을 텍스트로 지정해 읽으세요.</p>
        <fieldset><legend>GeoJSON에 담을 열</legend><label v-for="(h,i) in headers" :key="i" class="inline"><input v-model="current.columns" type="checkbox" :value="i">{{ h }}</label></fieldset>
        <button class="primary" @click="exportFile(true)">전체 결과 CSV</button>
        <button :disabled="!valid.length" @click="exportFile(false)">지도 GeoJSON</button>
        <details v-if="!offline" class="bench-save">
          <summary>원본 표 전체와 분석 설정이 담긴 개인용 HTML 지도 저장</summary>
          <p>이 파일은 만료되지 않으며 선택하지 않은 열도 포함한 원본 표 전체와 수정한 좌표를 담습니다. 개인 보관용이므로 공유에 주의하세요.</p>
          <button :disabled="busy" @click="saveMap">전체 표가 든 내 지도 저장</button>
        </details>
      </section>
    </template>
  </div>
</template>
