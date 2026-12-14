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
const mapBox = ref<HTMLElement>()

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
  exploring.value = false
}

function pick(value: Place) {
  if (exploring.value || (start.value && end.value)) {
    place.value = value
    exploring.value = true

    return
  }

  setPoint(target.value, value)
}

function swap() {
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
  if (matchMedia('(max-width: 800px)').matches) {
    void nextTick(() => mapBox.value?.scrollIntoView({ block: 'start' }))
  }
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

    if (routes.value.length && !exploring.value) showOnMap()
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
  <div>
    <FlowSteps />
    <div class="planner">
      <aside>
        <header>
          <h1>지도 실험실</h1>
          <div class="tabs" role="group" aria-label="지도 기능">
            <button :aria-pressed="!exploring" @click="exploring = false">길찾기</button>
            <button :aria-pressed="exploring" @click="exploring = true">장소 찾기</button>
          </div>
        </header>
        <template v-if="!exploring">
          <div class="modes" role="group" aria-label="이동 수단">
            <button v-for="item in modes" :key="item.id" :aria-pressed="mode === item.id" @click="mode = item.id; clearResult()">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="item.icon" /></svg>{{ item.name }}
            </button>
          </div>
          <div class="points" :key="resetId">
            <PlaceField label="출발" :lookup="lookup" :selected="start" style="--point:#00694e" @activate="target = 'start'" @choose="setPoint('start', $event)" />
            <PlaceField label="도착" :lookup="lookup" :selected="end" style="--point:#ba3023" @activate="target = 'end'" @choose="setPoint('end', $event)" />
            <button class="swap" aria-label="출발지와 도착지 바꾸기" title="출발지와 도착지 바꾸기" @click="swap">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 20V4L3 8m4-4 4 4m6-4v16l-4-4m4 4 4-4" /></svg>
            </button>
          </div>
          <div class="actions">
            <button :disabled="locating" @click="locate">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 1v3m0 16v3M1 12h3m16 0h3" /></svg>
              {{ locating ? '확인 중…' : '현재 위치에서 출발' }}
            </button>
            <button @click="resetId++; setPoint('end'); setPoint('start')">초기화</button>
          </div>
          <div v-if="transit" class="filters" role="group" aria-label="대중교통 종류">
            <button v-for="item in filters" :key="item.id" :aria-pressed="filter === item.id" @click="filter = item.id; clearResult()">{{ item.name }}</button>
          </div>
          <button class="primary" :disabled="busy || (transit && !plan)" @click="search">{{ busy ? '경로 탐색 중…' : '경로 찾기' }}</button>
          <p v-if="error" class="error" role="alert">{{ error }}</p>
          <p v-if="transit" class="notice">서울 버스 · 수도권 전철 일부<br>노선과 도보 거리를 기준으로 추정합니다. 실시간 운행과 시간표는 반영하지 않습니다.</p>
          <p v-else class="notice">경로 탐색 시 두 지점의 좌표가 <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">OSRM 제공 서버</a>에 전송·기록됩니다. 실시간 교통은 반영하지 않습니다.</p>
        </template>
        <template v-else>
          <PlaceField label="장소" :lookup="lookup" :selected="place" @choose="place = $event" />
          <section v-if="place" class="place">
            <h2>{{ place.name }}</h2>
            <p>{{ place.detail }}</p><p>{{ pointText(place.point) }}</p>
            <div class="assign">
              <button @click="setPoint('start', place)">출발지로</button>
              <button @click="setPoint('end', place)">도착지로</button>
            </div>
          </section>
        </template>
        <p v-if="failed" class="error" role="alert">노선 자료를 불러오지 못했습니다. <button @click="loadNetwork">다시 받기</button></p>
        <p v-else-if="!plan" class="notice" role="status">정류장과 노선을 불러오는 중…</p>
        <p v-if="exploring || !routes.length" class="notice">역과 정류장은 입력하면 바로 나옵니다. 돋보기나 Enter를 누르면 <a href="https://photon.komoot.io/" target="_blank" rel="noopener">Photon</a>에 검색어를 보내 주소와 장소도 찾습니다.</p>
      </aside>
      <div ref="mapBox" class="map-box">
        <DirectionsMap :start="exploring ? undefined : start" :end="exploring ? undefined : end" :place="exploring ? place : undefined"
          :journey="exploring ? undefined : routes[selected]" :focus="exploring ? -1 : focus" :transit="transit" :hint="hint" @pick="pick" @reset-focus="focus = -1" />
      </div>
      <div v-if="routes.length && !exploring" class="itinerary" aria-live="polite">
        <JourneyList :routes="routes" :selected="selected" :transit="transit" :focus="focus"
          @choose="selected = $event; focus = -1; showOnMap()" @zoom="focus = $event; showOnMap()" />
      </div>
    </div>
    <details class="sources wrap">
      <summary>경로 계산 방식과 데이터 출처</summary>
      <p>대중교통은 기기 안에서 계산합니다. 출발·도착지 반경 850m에서 탑승과 하차가 가능하고, 반경 300m 내에서 최대 세 번 갈아탈 수 있습니다. 지도 선은 정류장 순서를 뜻합니다. 실제 도로와 도보 통행 가능 여부는 별도로 확인하세요.</p>
      <p>도보는 직선거리의 1.25배와 시속 4.5km를 적용합니다. 버스는 정류장 간 직선거리 기준 초속 5m, 최소 35초로 추정합니다. 전철은 공개된 역간 시간 또는 초속 10m와 최소 1분을 적용합니다. 탑승 대기는 전철 3분, 버스 5분, 환승 여유는 2분으로 계산합니다.</p>
      <p><a href="https://data.seoul.go.kr/dataList/OA-1095/A/1/datasetView.do">서울시 버스 노선별 정류소</a> (2026.11.02, 심야·출퇴근 전용 등 제외) · <a href="https://data.seoul.go.kr/dataList/OA-12034/S/1/datasetView.do">서울교통공사 역간거리 및 소요시간</a> (2024.08.10) · <a href="https://github.com/helloGoni/korea-isochrone-map/tree/5ba15ea15b611ea3fc6c13e42cb75256fc812171">전철 정류장 원본</a> (2026.06, OpenStreetMap) · <a :href="base + networkFile" download>사용한 노선 자료 받기</a></p>
      <p>© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> (ODbL) · <a href="https://www.openstreetmap.org/fixthemap">지도 오류 제보</a></p>
    </details>
  </div>
</template>

<style scoped>
.planner { display: grid; grid-template-columns: clamp(355px, 30vw, 420px) minmax(0, 1fr); grid-template-rows: auto 1fr; background: white; border-bottom: 1px solid var(--rule); }
aside, .itinerary { min-width: 0; padding: 20px 24px; }
aside { padding-bottom: 14px; }
header, .actions, .actions button, .tabs, .modes, .filters, .assign { display: flex; align-items: center; }
header, .actions { justify-content: space-between; }
header { gap: 12px; border-bottom: 1px solid var(--rule); margin-bottom: 18px; }
h1, h2 { font-size: var(--fs-2); }
button { background: transparent; padding: 0; font: 600 var(--fs-0)/1.5 var(--font); cursor: pointer; color: var(--ink-2); border: 0; min-height: 40px; }
button:hover:enabled { color: var(--link); }
button:disabled { cursor: default; opacity: .62; }
.tabs { gap: 18px; }
.tabs button { border-bottom: 3px solid transparent; padding: 7px 0 10px; }
.tabs [aria-pressed=true] { border-color: var(--link); color: var(--link); }
.modes { gap: 4px; margin-bottom: 16px; }
.modes button { display: grid; justify-items: center; align-content: center; gap: 4px; height: 65px; flex: 1; border-radius: var(--r-control); }
.modes button[aria-pressed=true], .filters button[aria-pressed=true] { background: #eaf1ff; color: #154ec2; }
svg { width: 24px; height: 24px; stroke: currentColor; fill: none; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.points { display: grid; grid-template-columns: minmax(0, 1fr) 38px; gap: 7px; }
.swap { grid-column: 2; grid-row: 1 / 3; align-self: center; background: var(--paper); border: 1px solid var(--rule); border-radius: var(--r-control); }
.swap svg { width: 21px; vertical-align: middle; }
.actions button { gap: 6px; font-weight: 500; }
.actions svg { width: 16px; }
.filters, .assign { gap: 6px; margin: 6px 0 12px; }
.filters button, .assign button { flex: 1; border: 1px solid var(--rule); border-radius: var(--r-control); }
.filters button[aria-pressed=true] { border-color: #91b4fd; }
.primary { font-size: var(--fs-1); background: var(--link); color: white; width: 100%; min-height: 46px; border-radius: var(--r-control); }
.primary:enabled:hover { background: #1549ad; color: white; }
.notice, .error, .place p, .sources { font-size: var(--fs-0); color: var(--ink-2); line-height: 1.55; margin-top: 12px; }
.error { color: #ac2b20; }
.place { padding: 18px 0; }
.place p { margin-top: 6px; }
.assign { margin-top: 16px; }
.assign button { color: #00694e; }
.assign button + button { color: #ba3023; }
.map-box { grid-column: 2; grid-row: 1 / 3; position: sticky; top: 57px; height: calc(100dvh - 57px); min-height: 520px; }
.itinerary { padding-top: 0; }
.sources { margin-top: 18px; }
.sources p { margin-top: 10px; max-width: 78ch; }
summary { color: var(--ink); font-weight: 600; cursor: pointer; }
@media (max-width: 800px) {
  .planner { display: block; }
  aside, .itinerary { padding: 10px var(--gutter) 14px; }
  .map-box { position: static; height: clamp(310px, 48dvh, 520px); scroll-margin-top: 100px; }
  .modes, header { margin-bottom: 10px; }
  .modes button { display: flex; align-items: center; justify-content: center; height: 42px; flex: auto; }
  .modes svg { width: 18px; }
  .notice { margin-top: 8px; }
  .tabs { gap: 12px; }
}
@media (max-width: 380px) {
  .modes svg { display: none; }
  aside { padding-inline: 12px; }
  h1 { font-size: var(--fs-1); }
}
</style>
