<script setup lang="ts">
import { metres, networkFile, networkSchema } from '#shared/directions/network'
import type { Place } from '#shared/directions/network'
import { pointText, stationIndex } from '#shared/directions/search'
import { transitPlanner } from '#shared/directions/transit'
import type { Filter, Journey } from '#shared/directions/transit'
import { roadDirections } from '#shared/directions/road'

useHead(pageHead('/map', '지도 실험실 · 길찾기와 장소 찾기', '출발지와 도착지를 고르고 서울 버스와 수도권 전철의 환승, 예상 시간, 승하차 위치를 지도에서 비교하세요.'))

const modes = [
  { id: 'transit', name: '대중교통', icon: 'M5 17V6q0-3 7-3t7 3v11q0 2-2 2H7q-2 0-2-2ZM5 12h14M8 19l-2 3m10-3 2 3M8 15h1m6 0h1M6 6h12' },
  { id: 'foot', name: '도보', icon: 'M15 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0ZM6 13l1-4 5-2 3 5 4 1m-7-6-2 7 5 3 1 5m-6-8-2 5-4 2' },
  { id: 'car', name: '자동차', icon: 'M3 17v-6l3-6h12l3 6v6H3Zm0-7h18M6 14h2m8 0h2M5 17v3m14-3v3' },
  { id: 'bike', name: '자전거', icon: 'M9 16a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm14 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM5 16l5-8h6l-5 8-3-10H6m13 10L15 4h3' },
] as const

const filters = [{ id: 'all', name: '전체' }, { id: 'rail', name: '지하철만' }, { id: 'bus', name: '버스만' }] as const

type Endpoint = 'start' | 'end'

const mode = ref<(typeof modes)[number]['id']>('transit')
const transit = computed(() => mode.value === 'transit')
const filter = ref<Filter>('all')
const exploring = ref(false)
const start = ref<Place>(), end = ref<Place>(), place = ref<Place>()
const resetId = ref(0)
const target = ref<Endpoint>('start')
const lookup = shallowRef<ReturnType<typeof stationIndex>>()
const plan = shallowRef<ReturnType<typeof transitPlanner>>()
const base = useRuntimeConfig().app.baseURL
const routes = shallowRef<Journey[]>([])
const selected = ref(0), focus = ref(-1)
const busy = ref(false), locating = ref(false), failed = ref(false)
const error = ref('')
const collapsed = ref(false)
const panel = ref<HTMLElement>()
const itinerary = ref<HTMLElement>()
const edit = ref<HTMLButtonElement>()
const swapping = ref(false)
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function changeTab(places: boolean) {
  exploring.value = places
  collapsed.value = false
  panel.value?.scrollTo(0, 0)
}

const hint = computed(() => {
  if (exploring.value) return place.value ? '' : '지도에서 장소를 선택하세요'

  if (start.value && end.value) return ''

  return target.value === 'start' ? '지도에서 출발지를 선택하세요' : '지도에서 도착지를 선택하세요'
})

let pending: AbortController | undefined
let locationId = 0

async function loadNetwork() {
  failed.value = false

  try {
    const response = await fetch(base + networkFile, { signal: AbortSignal.timeout(20000) })

    if (!response.ok) throw new Error('노선 자료 오류')
    const data = networkSchema.parse(await response.json())

    lookup.value = stationIndex(data)
    plan.value = transitPlanner(data)
  } catch {
    failed.value = true
  }
}

onMounted(loadNetwork)

onBeforeUnmount(clearResult)

function clearResult() {
  locationId++
  locating.value = false
  pending?.abort()
  busy.value = false
  error.value = ''
  routes.value = []
  selected.value = 0
  focus.value = -1
}

function setPoint(key: Endpoint, value?: Place) {
  clearResult()

  if (key === 'start') start.value = value
  else end.value = value
  target.value = !value ? key : key === 'start' ? 'end' : 'start'
  changeTab(false)
}

function pick(value: Place) {
  collapsed.value = false

  if (exploring.value || (start.value && end.value)) {
    place.value = value
    changeTab(true)

    return
  }

  setPoint(target.value, value)
}

function swap() {
  swapping.value = !swapping.value
  clearResult()
  const first = start.value

  start.value = end.value
  end.value = first
  target.value = start.value ? 'end' : 'start'
}

function locate() {
  if (!navigator.geolocation) {
    error.value = '현재 위치를 사용할 수 없습니다. 지도에서 출발지를 선택해 주세요.'

    return
  }

  const id = ++locationId

  locating.value = true
  error.value = ''
  navigator.geolocation.getCurrentPosition(pos => {
    if (id === locationId) setPoint('start', { name: '현재 위치', point: [pos.coords.longitude, pos.coords.latitude] })
  }, () => {
    if (id !== locationId) return
    locating.value = false
    error.value = '현재 위치를 확인할 수 없습니다. 위치 권한을 확인하거나 출발지를 선택해 주세요.'
  }, { timeout: 10000 })
}

function showOnMap() {
  if (matchMedia('(max-width: 800px)').matches) collapsed.value = false
}

function editPoints() {
  panel.value?.querySelector('input')?.focus({ preventScroll: true })
  panel.value?.scrollTo({ top: 0, behavior: reduced() ? 'instant' : 'smooth' })
}

function showResult() {
  showOnMap()
  void nextTick(() => {
    if (panel.value && itinerary.value) {
      edit.value?.focus({ preventScroll: true })
      panel.value.scrollTo({ top: itinerary.value.offsetTop, behavior: reduced() ? 'instant' : 'smooth' })
    }
  })
}

async function search() {
  clearResult()
  const from = start.value, to = end.value

  if (!from || !to) {
    target.value = !from ? 'start' : 'end'
    error.value = '검색 결과나 지도에서 ' + (!from ? '출발지를' : '도착지를') + ' 선택해 주세요.'

    return
  }

  if (metres(from.point, to.point) < 10) {
    error.value = '출발지와 도착지가 너무 가깝습니다. 다른 지점을 선택해 주세요.'

    return
  }

  const current = new AbortController()

  pending = current
  busy.value = true

  try {
    if (mode.value === 'transit') {
      if (!plan.value) return
      routes.value = plan.value(from, to, filter.value)

      if (!routes.value.length) error.value = '주변 850m 안에서 연결되는 노선이 없습니다. 다른 위치나 이동 수단을 선택해 주세요.'
    } else {
      const results = await roadDirections(mode.value, from, to, AbortSignal.any([current.signal, AbortSignal.timeout(15000)]))

      if (!current.signal.aborted) routes.value = results
    }

    if (routes.value.length && !exploring.value) showResult()
  } catch (reason) {
    if (!current.signal.aborted) {
      error.value = reason instanceof Error && reason.name === 'Error' ? reason.message : '경로를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요.'
    }
  } finally {
    if (pending === current) busy.value = false
  }
}
</script>

<template>
  <div class="map-page">
    <FlowSteps />
    <div class="planner" :class="{ collapsed }">
      <div class="sheet">
        <button type="button" class="handle" :aria-expanded="!collapsed" :aria-label="collapsed ? '검색 패널 펼치기' : '검색 패널 접기'" @click="collapsed = !collapsed">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>
          <span v-if="collapsed">{{ exploring ? '장소 찾기' : '길찾기' }}</span>
        </button>
        <div v-show="!collapsed" ref="panel" class="panel">
          <aside>
            <header>
              <h1><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16v-5a3 3 0 0 1 3-3h8a3 3 0 0 0 3-3"/><circle cx="5" cy="18" r="3"/><circle cx="19" cy="5" r="3"/></svg>지도 실험실</h1>
              <div class="tabs" role="group" aria-label="지도 기능">
                <button :aria-pressed="!exploring" @click="changeTab(false)">길찾기</button>
                <button :aria-pressed="exploring" @click="changeTab(true)">장소 찾기</button>
              </div>
            </header>
            <template v-if="!exploring">
              <div class="points" :key="resetId">
                <PlaceField label="출발" :lookup="lookup" :selected="start" style="--point:#00694e" @activate="target = 'start'" @choose="setPoint('start', $event)" />
                <PlaceField label="도착" :lookup="lookup" :selected="end" style="--point:#ba3023" @activate="target = 'end'" @choose="setPoint('end', $event)" />
                <button class="swap" :class="{ swapping }" aria-label="출발지와 도착지 바꾸기" title="출발지와 도착지 바꾸기" @click="swap">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 20V4L3 8m4-4 4 4m6-4v16l-4-4m4 4 4-4" /></svg>
                </button>
              </div>
              <div class="modes" role="group" aria-label="이동 수단">
                <button v-for="item in modes" :key="item.id" :aria-pressed="mode === item.id" @click="mode = item.id; clearResult()">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="item.icon" /></svg>{{ item.name }}
                </button>
              </div>
              <div class="actions">
                <button :disabled="locating" @click="locate">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 1v3m0 16v3M1 12h3m16 0h3" /></svg>
                  {{ locating ? '확인 중…' : '내 위치' }}
                </button>
                <button @click="resetId++; setPoint('end'); setPoint('start')">초기화</button>
              </div>
              <div class="bar-actions">
                <div v-if="transit" class="filters" role="group" aria-label="대중교통 종류">
                  <button v-for="item in filters" :key="item.id" :aria-pressed="filter === item.id" @click="filter = item.id; clearResult()">{{ item.name }}</button>
                </div>
                <button class="primary" :disabled="busy || (transit && !plan)" @click="search">{{ busy ? '경로 탐색 중…' : '경로 찾기' }}</button>
              </div>
              <p v-if="error" class="error" role="alert">{{ error }}</p>
              <p v-if="transit && !routes.length" class="service"><i />서울 버스 도착 · 지하철 1~9호선 열차 위치</p>
              <p v-else-if="!transit" class="notice">경로 탐색 시 두 지점의 좌표가 <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">OSRM 제공 서버</a>에 전송·기록됩니다. 실시간 교통은 반영하지 않습니다.</p>
            </template>
            <template v-else>
              <PlaceField label="장소" :lookup="lookup" :selected="place" @choose="place = $event" />
              <section v-if="place" class="place">
                <h2>{{ place.name }}</h2>
                <p v-if="place.detail">{{ place.detail }}</p><p v-if="place.name !== pointText(place.point)">{{ pointText(place.point) }}</p>
                <div class="assign">
                  <button @click="setPoint('start', place)">출발지로</button>
                  <button @click="setPoint('end', place)">도착지로</button>
                </div>
                <ArrivalBoard v-if="place.board && !collapsed" :board="place.board" />
              </section>
            </template>
            <p v-if="failed" class="error" role="alert">노선 자료를 불러오지 못했습니다. <button @click="loadNetwork">다시 받기</button></p>
            <p v-else-if="!plan" class="notice" role="status">정류장과 노선을 불러오는 중…</p>
            <p v-if="exploring || !routes.length" class="notice">역·정류장은 바로 검색됩니다. 주소·장소는 돋보기를 누르면 외부 서비스로 조회합니다. 상세주소는 빼고 입력하세요.</p>
          </aside>
          <div ref="itinerary" v-if="routes.length && !exploring && !collapsed" class="itinerary">
            <button ref="edit" type="button" class="edit" :aria-label="start?.name + ' → ' + end?.name + ' 경로 수정'" @click="editPoints">
              <span :title="start?.name">{{ start?.shortName ?? start?.name }}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg><span :title="end?.name">{{ end?.shortName ?? end?.name }}</span>
              <strong>경로 수정</strong>
            </button>
            <JourneyList :routes="routes" :selected="selected" :transit="transit" :focus="focus"
              @choose="selected = $event; focus = -1; showOnMap()" @zoom="focus = $event; showOnMap()" />
          </div>
          <details class="sources">
            <summary>경로 계산 방식과 데이터 출처</summary>
            <p>주소 검색 시 <a href="https://www.poesis.dev/postcodify/">Postcodify</a>에 건물번호 또는 지번까지 전송합니다. 주소를 선택하면 연결된 도로명주소를, 장소를 검색하면 검색어를 <a href="https://photon.komoot.io/">Photon</a>에 보내 지도 위치를 찾습니다. 동·호수 등 상세주소는 입력하지 마세요.</p>
            <p><a href="https://bus.go.kr/app/">서울대중교통</a>에서 버스 도착 정보와 지하철 1~9호선 일반 열차 위치를 약 30초마다 조회합니다. 기기에서 정류소 번호 또는 호선만 전송합니다. 탑승 전 행선지와 정차역을 확인하세요.</p>
            <p>총 소요 시간은 실시간 도착 정보나 첫차·막차를 반영하지 않은 추정치입니다. 서울 버스와 수도권 전철 일부를 기기 안에서 계산합니다. 출발·도착지 반경 850m에서 탑승과 하차가 가능하고, 반경 300m 내에서 최대 세 번 갈아탈 수 있습니다. 지도 선은 정류장 순서를 뜻합니다. 실제 도로와 도보 통행 가능 여부는 별도로 확인하세요.</p>
            <p>도보는 직선거리의 1.25배와 시속 4.5km를 적용합니다. 버스는 정류장 간 직선거리 기준 초속 5m, 최소 35초로 추정합니다. 전철은 공개된 역간 시간 또는 초속 10m와 최소 1분을 적용합니다. 탑승 대기는 전철 3분, 버스 5분, 환승 여유는 2분으로 계산합니다.</p>
            <p><a href="https://data.seoul.go.kr/dataList/OA-1095/A/1/datasetView.do">서울시 버스 노선별 정류소</a> (2026.11.02, 심야·출퇴근 전용 등 제외) · <a href="https://data.seoul.go.kr/dataList/OA-12034/S/1/datasetView.do">서울교통공사 역간거리 및 소요시간</a> (2024.08.10) · <a href="https://github.com/helloGoni/korea-isochrone-map/tree/5ba15ea15b611ea3fc6c13e42cb75256fc812171">전철 정류장 원본</a> (2026.06, OpenStreetMap) · <a :href="base + networkFile" download>사용한 노선 자료 받기</a></p>
            <p>© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> (ODbL) · <a href="https://www.openstreetmap.org/fixthemap">지도 오류 제보</a></p>
          </details>
          <footer><SiteCredits /></footer>
        </div>
      </div>
      <div class="map-box">
        <DirectionsMap :stations="lookup?.stations" :collapsed="collapsed" :start="exploring ? undefined : start" :end="exploring ? undefined : end" :place="exploring ? place : undefined"
          :journey="exploring ? undefined : routes[selected]" :focus="exploring ? -1 : focus" :transit="transit" :hint="hint" @pick="pick" @reset-focus="focus = -1" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.map-page { height: 100dvh; min-height: 420px; display: flex; flex-direction: column; --blue: #1659ca; }
.planner { position: relative; flex: 1; min-height: 0; --left-gap: 426px; }
.planner.collapsed { --left-gap: 0px; }
.sheet { position: absolute; z-index: 4; top: 18px; bottom: 18px; left: 18px; width: 388px; pointer-events: none; }
.panel { position: relative; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #b4c1d0 transparent; max-height: 100%; background: white; border-radius: 18px; box-shadow: 0 5px 24px #1228462e, 0 1px 4px #162e4626; pointer-events: auto; }
aside, .itinerary, .sources { padding-inline: 18px; }
aside { padding-block: 5px 12px; }
header, .tabs, h1, button, .modes, .actions, .bar-actions, .filters, .assign, .service { display: flex; align-items: center; }
header, .actions { justify-content: space-between; }
header { margin-bottom: 12px; border-bottom: 1px solid #e3e8ed; }
h1, h2 { gap: 7px; font-size: 1.125rem; letter-spacing: -.035em; }
h1 svg { color: var(--blue); width: 23px; stroke-width: 2.4; }
button { justify-content: center; gap: 5px; min-height: 38px; font: 600 .875rem/1.4 var(--font); color: #4a5c71; padding: 0; background: transparent; border: 0; cursor: pointer; }
button:hover:enabled { color: var(--blue); }
button:disabled { opacity: .6; cursor: default; }
svg { width: 20px; height: 20px; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; fill: none; }
.handle { left: 100%; top: 72px; display: flex; position: absolute; background: white; min-height: 50px; width: 27px; border-radius: 0 10px 10px 0; box-shadow: 3px 2px 10px #12304f24; pointer-events: auto; }
.collapsed .handle { left: -18px; top: 0; width: auto; padding: 0 12px; color: var(--blue); }
.collapsed .handle svg { rotate: 180deg; }
.tabs { gap: 15px; }
.tabs button { height: 50px; border-bottom: 3px solid transparent; }
.tabs [aria-pressed=true] { color: var(--blue); border-color: currentColor; }
.points { position: relative; display: grid; gap: 6px; padding-right: 41px; }
.swap { position: absolute; right: -3px; top: calc(50% - 19px); width: 38px; background: #edf3fb; color: #174992; border-radius: 50%; }
.swapping svg { rotate: 180deg; }
.modes { margin: 12px 0 0; border-top: 1px solid #e6ecf2; padding-top: 10px; }
.modes button { flex: 1; height: 54px; flex-direction: column; border-radius: 10px; gap: 3px; }
.modes button[aria-pressed=true] { background: #e9f1ff; color: #104ebb; }
.actions { margin: 0 0 3px; }
.actions svg { width: 16px; }
.actions button { gap: 6px; font-size: .8125rem; padding-inline: 4px; }
.bar-actions { gap: 9px; }
.filters { gap: 2px; padding: 3px; background: #edf1f6; border-radius: 11px; }
.filters button { padding-inline: 10px; min-height: 36px; font-size: .8125rem; border-radius: 8px; }
.filters button[aria-pressed=true] { background: white; color: #144ba9; box-shadow: 0 1px 4px #18345424; }
.primary { flex: 1; background: var(--blue); color: white; min-height: 43px; font-size: .9375rem; border-radius: 11px; }
.primary:hover:enabled { background: #0b48af; color: white; }
.notice, .service, .error, .sources, .place p { color: #50637a; font-size: .8125rem; line-height: 1.65; overflow-wrap: anywhere; word-break: keep-all; }
.error { margin-top: 10px; color: #ac2b20; }
.error button { display: inline; text-decoration: underline; }
.notice { margin-top: 9px; }
.service { margin-top: 15px; gap: 7px; color: #13614a; font-weight: 600; }
.service i { width: 7px; height: 7px; border-radius: 50%; background: #008462; }
.place { margin-top: 18px; }
.place p { margin-top: 4px; }
.assign { gap: 8px; margin: 12px 0; }
.assign button { flex: 1; border-radius: 10px; background: #e7f6f0; color: #00694e; }
.assign button + button { color: #ac251c; background: #fff0ef; }
.map-box { position: absolute; inset: 0; }
.itinerary { padding-bottom: 18px; border-top: 5px solid #f1f4f8; }
.edit { position: sticky; top: 0; z-index: 2; width: 100%; padding-block: 12px; margin-bottom: 12px; background: white; border-bottom: 1px solid var(--rule); color: var(--ink); justify-content: flex-start; gap: 8px; }
.edit span { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.edit svg { flex: none; width: 17px; color: #677e95; }
.edit strong { flex: none; margin-left: auto; color: var(--blue); font-size: .8125rem; }
.edit:focus-visible { outline-offset: -3px; }
.itinerary :deep(.segment) { scroll-margin-top: 56px; }
.sources { border-top: 1px solid #e1e7ef; padding-block: 12px 15px; }
.sources p { margin-top: 10px; }
footer { padding: 0 18px 14px; font-size: .75rem; color: #546679; }
summary { cursor: pointer; font-weight: 600; }
@media (max-width: 800px) {
  .planner { --left-gap: 0px; --sheet-height: min(53%, 432px); }
  .planner.collapsed { --sheet-height: 48px; }
  .sheet { inset: auto 0 0; width: 100%; height: var(--sheet-height); background: white; border-radius: 20px 20px 0 0; box-shadow: 0 -4px 20px #16334d26; pointer-events: auto; }
  .panel { height: calc(100% - 25px); border-radius: 0; box-shadow: none; padding-bottom: env(safe-area-inset-bottom); }
  .map-box { bottom: calc(var(--sheet-height) - 1px); }
  .handle, .collapsed .handle { position: static; top: auto; left: auto; min-height: 25px; width: 100%; border-radius: 20px 20px 0 0; box-shadow: none; }
  .handle svg { rotate: -90deg; width: 18px; }
  .handle::before { content: ''; width: 36px; height: 4px; background: #bcc7d3; border-radius: 4px; }
  .collapsed .handle { height: 48px; }
  .collapsed .handle::before { display: none; }
  .collapsed .handle svg { rotate: 90deg; }
  aside { padding-top: 0; }
  header { margin-bottom: 9px; }
  .tabs button { height: 40px; }
  .modes button { flex-direction: row; height: 42px; }
  .modes svg { width: 17px; }
  .modes { padding-top: 4px; margin-top: 8px; }
  .sheet:has(.choices) { height: min(94%, 520px); }
}
@media (max-width: 380px) {
  aside, .itinerary, .sources { padding-inline: 12px; }
  h1 { font-size: 1rem; }
  h1 svg, .modes svg { display: none; }
  .filters button { padding-inline: 6px; }
  .tabs { gap: 11px; }
}
@media (prefers-reduced-motion: no-preference) {
  .swap svg { transition: rotate .25s ease-out; }
  .modes button, .filters button { transition: background-color .16s, color .16s; }
  .panel { animation: enter .22s ease-out; }
  @keyframes enter { from { opacity: .75; transform: translateY(8px); } }
}
</style>
