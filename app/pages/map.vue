<script setup lang="ts">
import WalkPlanner from '../components/WalkPlanner.vue'
import TripFinder from '../components/TripFinder.vue'
import { metres, networkFile, networkSchema } from '#shared/directions/network'
import { seoulTopics, type SeoulTopic } from '#shared/directions/regions'
import { checkSeoul } from '../utils/seoul-areas'
import type { Place } from '#shared/directions/network'
import { stationIndex } from '#shared/directions/search'
import { transitPlanner } from '#shared/directions/transit'
import type { Filter, Journey } from '#shared/directions/transit'
import { roadDirections } from '#shared/directions/road'

useHead(pageHead('/map', '서울 분석 지도 · 주거 만족도와 월세, 상권 인기, 도로 혼잡도', '서울 25개 자치구와 425개 행정동의 주거 만족도와 월세, 상권 인기, 사업체와 방문 통계를 비교하세요. 모임 장소와 산책 코스를 찾고 실시간 도로 혼잡도를 보며 경로를 탐색할 수 있습니다.'))

const modes = [
  { id: 'transit', name: '대중교통', icon: 'M5 17V6q0-3 7-3t7 3v11q0 2-2 2H7q-2 0-2-2ZM5 12h14M8 19l-2 3m10-3 2 3M8 15h1m6 0h1M6 6h12' },
  { id: 'foot', name: '도보', icon: 'M15 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0ZM6 13l1-4 5-2 3 5 4 1m-7-6-2 7 5 3 1 5m-6-8-2 5-4 2' },
  { id: 'car', name: '자동차', icon: 'M3 17v-6l3-6h12l3 6v6H3Zm0-7h18M6 14h2m8 0h2M5 17v3m14-3v3' },
  { id: 'bike', name: '자전거', icon: 'M9 16a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm14 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM5 16l5-8h6l-5 8-3-10H6m13 10L15 4h3' },
] as const

const filters = [
  { id: 'all', name: '전체' }, { id: 'bus', name: '버스' },
  { id: 'rail', name: '지하철' }, { id: 'mixed', name: '버스 + 지하철' },
] as const

const planners = {
  home: { view: 'destination', label: '동네 추천' },
  social: { view: 'meeting', label: '모임 장소' },
  walk: { view: 'walk', label: '산책 코스' },
} as const

type View = 'analysis' | 'route' | 'destination' | 'meeting' | 'walk'

type MapState = { topic: SeoulTopic; view: View }

type Endpoint = 'start' | 'end' | number

const mode = ref<(typeof modes)[number]['id']>('transit')
const transit = computed(() => mode.value === 'transit')
const filter = ref<Filter>('all')
const direct = ref(false)
const hills = reactive({ foot: false, bike: false })
const cycleways = ref(false)
const traffic = ref(false)
const optionsOpen = ref(false)
const optionsButton = ref<HTMLButtonElement>()

const hasOptions = computed(() => {
  switch (mode.value) {
    case 'transit': return direct.value || filter.value !== 'all'
    case 'car': return traffic.value
    case 'foot': return hills.foot
    case 'bike': return hills.bike || cycleways.value
  }
})

const router = useRouter()

const mounted = ref(false)
const switchingTo = shallowRef<MapState>()
const regionMap = ref<HTMLDivElement>()
const regional = ref<{ destination?: Place }>()

function plannerFor(id: SeoulTopic) {
  if (id === 'home' || id === 'social' || id === 'walk') return planners[id]
}

// 미리 그린 /map과 맞춘 뒤 이전 주제·탭 링크도 해당 자료 안의 기능으로 연다.
const state = computed<MapState>(() => {
  if (!mounted.value) return { topic: 'home', view: 'analysis' }

  if (switchingTo.value) return switchingTo.value
  const { query } = router.currentRoute.value
  const id = query.topic ?? query.tab

  if (id === 'destination' || id === 'route') return { topic: 'home', view: id }

  if (id === 'meeting') return { topic: 'social', view: 'meeting' }

  if (!query.topic && id === 'walk') return { topic: 'walk', view: 'walk' }
  const topic = seoulTopics.find(item => item.id === id)?.id ?? 'home'
  const planner = plannerFor(topic)
  const view = planner && query.view === planner.view ? planner.view : query.view === 'route' ? 'route' : 'analysis'

  return { topic, view }
})

const tab = computed(() => state.value.view)
const analysing = computed(() => tab.value === 'analysis')
const topic = computed(() => seoulTopics.find(item => item.id === state.value.topic)!)
const planner = computed(() => plannerFor(state.value.topic))

const area = computed(() => {
  const id = state.value.topic

  if (analysing.value && id !== 'walk' && id !== 'traffic') return id
})

function navigate(view: View, id = state.value.topic) {
  const query = { ...router.currentRoute.value.query, tab: undefined, topic: id === 'home' ? undefined : id, view: view === 'analysis' ? undefined : view }
  const next = { topic: id, view }

  switchingTo.value = next
  void router.push({ path: mapProject.base, query }).finally(() => {
    if (switchingTo.value === next) switchingTo.value = undefined
  })
}

const selection = computed({
  get: () => state.value.topic,
  set: (id: SeoulTopic) => navigate('analysis', id),
})

const finder = ref<InstanceType<typeof TripFinder>>()
const walker = ref<InstanceType<typeof WalkPlanner>>()
const walkSpots = shallowRef<Place[]>([])
const walking = computed(() => tab.value === 'walk')
const routing = computed(() => tab.value === 'route')
const start = ref<Place>(), end = ref<Place>(), place = ref<Place>()
const lookup = shallowRef<ReturnType<typeof stationIndex>>()
const plan = shallowRef<ReturnType<typeof transitPlanner>>()
const base = useRuntimeConfig().app.baseURL
const routes = shallowRef<Journey[]>([])
const selected = ref(0), focus = ref(-1)
const currentJourney = computed(() => routing.value ? routes.value[selected.value] : walking.value ? walker.value?.active : finder.value?.active)
const busy = ref(false), failed = ref(false)
const locating = ref<Endpoint>()
const error = ref('')
const collapsed = ref(false)
const showingDrawer = computed(() => !routing.value && !walking.value && finder.value?.drawer === true)
const panel = ref<HTMLElement>()
const itinerary = ref<HTMLElement>()
const edit = ref<HTMLButtonElement>()
const swapping = ref(false)
const motion = ref(true)

function directions(to: Place, from?: Place) {
  clearResult()

  if (walking.value) mode.value = 'foot'
  else if (from) mode.value = 'transit'

  if (from) start.value = from
  end.value = to
  navigate('route')
}

function samePlace(current: Place | undefined, next: Place) {
  return current?.name === next.name && metres(current.point, next.point) < 1
}

function openRoute() {
  if (routing.value) return
  const to = analysing.value ? regional.value?.destination : walking.value ? walker.value?.turn : finder.value?.end
  const from = walking.value ? walker.value?.start : finder.value?.starts.find(item => item.active)?.place

  if (to && (!samePlace(end.value, to) || (from && !samePlace(start.value, from)))) directions(to, from)
  else navigate('route')
}

function meetAt(to: Place) {
  navigate('meeting')
  void nextTick(() => finder.value?.assign('end', to))
}

function resetPanel() {
  place.value = undefined
  error.value = ''
  optionsOpen.value = false
  collapsed.value = false
  panel.value?.scrollTo(0, 0)
}

let pending: AbortController | undefined
let locationId = 0
const network = new AbortController()

async function loadNetwork() {
  failed.value = false

  try {
    const signal = AbortSignal.any([network.signal, AbortSignal.timeout(20000)])
    const response = await fetch(base + networkFile, { signal })

    if (!response.ok) throw new Error('노선 자료 오류')
    const data = networkSchema.parse(await response.json())

    lookup.value = stationIndex(data)
    plan.value = transitPlanner(data)
  } catch {
    if (!network.signal.aborted) failed.value = true
  }
}

// 지역 통계만 살펴볼 때는 전체 교통망을 내려받지 않는다.
function ensureNetwork() {
  if (analysing.value || networkRequested) return
  networkRequested = true
  void loadNetwork()
}

let networkRequested = false

onMounted(() => {
  mounted.value = true
  ensureNetwork()
})

watch([tab, () => state.value.topic], () => {
  if (routing.value && state.value.topic === 'traffic') {
    if (mode.value !== 'car') clearResult()
    mode.value = 'car'
    traffic.value = true
  }

  cancelSearch()
  resetPanel()
  ensureNetwork()
})

onBeforeUnmount(() => {
  network.abort()
  cancelSearch()
})

function cancelSearch() {
  locationId++
  locating.value = undefined
  pending?.abort()
  pending = undefined
  busy.value = false
}

function clearResult() {
  cancelSearch()
  error.value = ''
  routes.value = []
  selected.value = 0
  focus.value = -1
}

function setPoint(key: Endpoint, value?: Place) {
  place.value = undefined
  error.value = ''

  if (walking.value) {
    walker.value?.assign(key === 'end' ? 'end' : 'start', value)

    return
  }

  if (!routing.value && key !== 'start') {
    finder.value?.assign(key, value)

    return
  }

  clearResult()

  if (key === 'start') start.value = value
  else end.value = value
}

function pick(value: Place) {
  if (analysing.value) {
    navigate(state.value.topic === 'walk' ? 'walk' : 'route')
    void nextTick(() => { place.value = value })

    return
  }

  place.value = value
  locating.value = undefined
  collapsed.value = false
  void nextTick(() => panel.value?.scrollTo(0, 0))
}

function swap() {
  swapping.value = !swapping.value
  clearResult()
  const first = start.value

  start.value = end.value
  end.value = first
}

function locate(key: Endpoint) {
  const label = key === 'end' ? (walking.value ? '반환점' : '도착지') : '출발지'

  if (!navigator.geolocation) {
    error.value = '현재 위치를 사용할 수 없습니다. 검색으로 ' + label + '를 선택해 주세요.'

    return
  }

  const id = ++locationId

  locating.value = key
  error.value = ''
  navigator.geolocation.getCurrentPosition(pos => {
    if (id === locationId && locating.value === key) setPoint(key, { name: '내 위치', point: [pos.coords.longitude, pos.coords.latitude] })
  }, () => {
    if (id !== locationId || locating.value !== key) return
    locating.value = undefined
    error.value = '현재 위치를 확인할 수 없습니다. 위치 권한을 확인하거나 검색으로 ' + label + '를 선택해 주세요.'
  }, { timeout: 10000 })
}

function closeOptions() {
  optionsOpen.value = false
  optionsButton.value?.focus()
}

watch([filter, direct, () => hills.foot, () => hills.bike, cycleways], clearResult)

function resetFocus() {
  focus.value = -1

  if (finder.value) finder.value.focus = -1
}

function showOnMap() {
  if (matchMedia('(max-width: 800px)').matches) collapsed.value = false
}

function editPoints() {
  panel.value?.querySelector('input')?.focus({ preventScroll: true })
  panel.value?.scrollTo({ top: 0, behavior: motion.value ? 'smooth' : 'instant' })
}

function showResult() {
  showOnMap()
  void nextTick(() => {
    if (panel.value && itinerary.value) {
      edit.value?.focus({ preventScroll: true })
      const top = itinerary.value.offsetTop

      panel.value.scrollTo({ top, behavior: motion.value ? 'smooth' : 'instant' })
    }
  })
}

async function search() {
  clearResult()
  const from = start.value, to = end.value

  if (!from || !to) {
    error.value = (!from ? '출발지를' : '도착지를') + ' 검색하거나 지도에 표시된 장소를 눌러 지정해 주세요.'

    return
  }

  if (metres(from.point, to.point) < 10) {
    error.value = '출발지와 도착지가 너무 가깝습니다. 다른 지점을 선택해 주세요.'

    return
  }

  optionsOpen.value = false
  const current = new AbortController()

  pending = current
  busy.value = true

  try {
    await checkSeoul([from, to])

    if (current.signal.aborted) return

    if (mode.value === 'transit') {
      if (!plan.value) return
      routes.value = plan.value(from, to, filter.value, direct.value)

      if (!routes.value.length && direct.value) error.value = '환승 없이 가는 경로가 없습니다. 경로 옵션에서 환승을 허용해 주세요.'
      else if (!routes.value.length) error.value = filter.value === 'mixed'
        ? '버스와 지하철을 모두 타는 경로가 없습니다. 다른 종류를 선택해 주세요.'
        : '주변 850m 안에서 연결되는 노선이 없습니다. 다른 위치나 이동 수단을 선택해 주세요.'
    } else {
      const options = mode.value === 'car' ? undefined : { hills: hills[mode.value], cycleways: cycleways.value }
      const results = await roadDirections(mode.value, from, to, AbortSignal.any([current.signal, AbortSignal.timeout(20000)]), options)

      if (current.signal.aborted) return
      routes.value = results
    }

    if (routes.value.length && routing.value && !place.value) showResult()
  } catch (reason) {
    if (!current.signal.aborted) {
      error.value = reason instanceof Error && reason.name === 'Error' ? reason.message : '경로를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요.'
    }
  } finally {
    if (pending === current) {
      pending = undefined
      busy.value = false
    }
  }
}
</script>

<template>
  <div class="map-page">
    <FlowSteps />
    <div class="planner" role="region" aria-label="서울 분석 지도" :class="{ collapsed, showingDrawer, analysing }" :data-map-motion="motion ? 'on' : 'off'">
      <h1 class="sr-heading">{{ mapProject.name }}</h1>
      <div class="subject" :data-tab="tab">
        <span class="city">서울</span>
        <label for="map-topic">분석 주제</label>
        <select id="map-topic" v-model="selection">
          <option v-for="item in seoulTopics" :key="item.id" :value="item.id">{{ item.title }}</option>
        </select>
        <div class="views" role="group" aria-label="주제별 기능">
          <button :aria-pressed="analysing" @click="navigate('analysis')">지도 보기</button>
          <button v-if="planner" :aria-pressed="tab === planner.view" @click="navigate(planner.view)">{{ planner.label }}</button>
          <button :aria-pressed="routing" @click="openRoute">경로 탐색</button>
        </div>
      </div>
      <div id="trip-drawer-host" class="sheet">
        <button v-if="!analysing" type="button" class="handle" :aria-expanded="!collapsed" :aria-label="collapsed ? '검색 패널 펼치기' : '검색 패널 접기'" @click="collapsed = !collapsed">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>
          <span v-if="collapsed">검색 패널 펼치기</span>
        </button>
        <Transition name="fold">
        <div v-show="!collapsed" ref="panel" class="panel">
          <aside>
            <h2 v-if="analysing" class="data-title">{{ topic.title }}</h2>
            <KeepAlive>
              <LazyRegionalExamples v-if="area && regionMap" ref="regional" :topic="area" :target="regionMap" @directions="directions" @meet="meetAt" />
            </KeepAlive>
            <section v-show="analysing && !area" class="road-data">
              <p>{{ topic.note }}</p>
              <div id="road-key" />
              <template v-if="selection === 'walk'">
                <p>경사는 고도 자료로 추정합니다. 색이 없는 길은 정보가 부족하거나 표시 대상에서 제외된 구간입니다.</p>
                <button class="primary" @click="navigate('walk')">시간이나 반환점으로 산책 코스 찾기</button>
              </template>
              <template v-else>
                <p>혼잡도는 지도에만 표시합니다. 자동차 경로와 예상 소요 시간에는 반영되지 않습니다.</p>
                <button class="primary" @click="openRoute">혼잡도를 보며 자동차 경로 찾기</button>
              </template>
            </section>
            <section v-if="place" class="place" aria-label="선택한 장소" @keydown.esc="place = undefined">
              <div class="selected-place">
                <h2>{{ place.name }}</h2>
                <button aria-label="장소 선택 닫기" @click="place = undefined"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg></button>
              </div>
              <p v-if="place.detail">{{ place.detail }}</p>
              <div class="assign">
                <template v-if="tab === 'meeting'">
                  <button v-for="i in finder?.count ?? 0" :key="i" @click="setPoint(i - 1, place)">출발지 {{ i }}로</button>
                </template>
                <button v-else @click="setPoint(routing || walking ? 'start' : 0, place)">출발지로</button>
                <button v-if="tab !== 'destination'" class="to" @click="setPoint('end', place)">{{ walking ? '반환점으로' : '도착지로' }}</button>
              </div>
              <ArrivalBoard v-if="place.board && !collapsed" :board="place.board" />
            </section>
            <KeepAlive>
              <WalkPlanner v-if="walking" @directions="directions" :spots="walkSpots" ref="walker" :lookup="lookup" :locating="locating" :motion="motion"
                @locate="locate" @reset="locating = undefined; error = ''; place = undefined" />
              <TripFinder v-else-if="!routing && !analysing" @directions="directions" :motion="motion" ref="finder" :key="tab" :picking="Boolean(place)" :collapsed="collapsed" :meeting="tab === 'meeting'" :lookup="lookup" :plan="plan"
                :locating="locating" @locate="locate" @reset="locating = undefined; error = ''; place = undefined" />
            </KeepAlive>
            <template v-if="routing">
              <div class="points">
                <PlaceField label="출발" :lookup="lookup" :selected="start" :locating="locating === 'start'" allow-location @locate="locate('start')" style="--point:#00694e" @choose="setPoint('start', $event)" />
                <PlaceField label="도착" :lookup="lookup" :selected="end" :locating="locating === 'end'" allow-location @locate="locate('end')" style="--point:#ba3023" @choose="setPoint('end', $event)" />
                <button class="swap" :class="{ swapping }" aria-label="출발지와 도착지 바꾸기" title="출발지와 도착지 바꾸기" @click="swap">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 20V4L3 8m4-4 4 4m6-4v16l-4-4m4 4 4-4" /></svg>
                </button>
              </div>
              <div class="modes" role="group" aria-label="이동 수단">
                <button v-for="item in modes" :key="item.id" :aria-pressed="mode === item.id" @click="mode = item.id; clearResult()">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="item.icon" /></svg>{{ item.name }}
                </button>
                <button ref="optionsButton" type="button" class="options-button" :class="{ changed: hasOptions }" :aria-expanded="optionsOpen"
                  aria-controls="route-options" aria-label="경로 옵션" title="경로 옵션" @click="optionsOpen = !optionsOpen" @keydown.esc="closeOptions">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></svg>
                </button>
              </div>
              <div v-show="optionsOpen" id="route-options" class="route-options" role="group" aria-label="경로 옵션" @keydown.esc="closeOptions">
                <template v-if="mode === 'transit'">
                  <div class="filters" role="group" aria-label="대중교통 종류">
                    <button v-for="item in filters" :key="item.id" :disabled="direct && item.id === 'mixed'"
                      :aria-pressed="filter === item.id" @click="filter = item.id">{{ item.name }}</button>
                  </div>
                  <label><input v-model="direct" type="checkbox" :disabled="filter === 'mixed'">환승 없이
                    <small v-if="filter === 'mixed'">버스와 지하철을 함께 타면 환승이 필요해요.</small>
                  </label>
                </template>
                <label v-else-if="mode === 'car'"><input v-model="traffic" type="checkbox">실시간 교통 상황
                  <small>서울 도로에 표시 · 예상 시간에는 미반영</small>
                </label>
                <template v-else>
                  <label><input v-model="hills[mode]" type="checkbox">오르막 고려<small>경사가 완만한 길 우선</small></label>
                  <label v-if="mode === 'bike'"><input v-model="cycleways" type="checkbox">자전거길만 타기</label>
                </template>
              </div>
              <button class="primary" :disabled="busy || (transit && !plan)" @click="search">{{ busy ? '경로 탐색 중…' : '경로 찾기' }}</button>
            </template>
            <template v-if="!analysing">
              <p v-if="error" class="error" role="alert">{{ error }}</p>
              <p v-if="failed" class="error" role="alert">노선 자료를 불러오지 못했습니다. <button @click="loadNetwork">다시 받기</button></p>
              <p v-else-if="!plan" class="notice" role="status">정류장과 노선을 불러오는 중…</p>
              <p class="location-guide">
                출발지와 도착지는 서울 안에서 선택하세요. 경로는 시 경계를 지날 수 있습니다.
                검색어와 경로 좌표를 외부 서비스에 보낼 수 있습니다.
                <NuxtLink to="/privacy#location" target="_blank" rel="noopener" aria-label="위치정보 이용 안내 (새 창)">위치정보 안내</NuxtLink>
              </p>
            </template>
          </aside>
          <div ref="itinerary" v-if="routes.length && routing && !collapsed" class="itinerary">
            <button ref="edit" type="button" class="edit" :aria-label="start?.name + ' → ' + end?.name + ' 경로 수정'" @click="editPoints">
              <span :title="start?.name">{{ start?.shortName ?? start?.name }}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg><span :title="end?.name">{{ end?.shortName ?? end?.name }}</span>
              <strong>경로 수정</strong>
            </button>
            <JourneyList :routes="routes" :selected="selected" :transit="transit" :focus="focus"
              @choose="selected = $event; focus = -1; showOnMap()" @zoom="focus = $event; showOnMap()" />
          </div>
          <VisitAnalytics v-if="!analysing" />
        </div>
        </Transition>
      </div>
      <div v-show="area" ref="regionMap" class="region-map" tabindex="0" aria-label="지역별 통계 지도. 지역 선택 목록에서도 수치를 볼 수 있습니다." />
      <div v-if="!area" class="map-box">
        <DirectionsMap v-model:motion="motion" @spots="walkSpots = $event" @expand-map="collapsed = true" :drawer="showingDrawer" :stations="analysing ? undefined : lookup?.visible" :overview="analysing" :collapsed="collapsed" :loop="walking || (analysing && selection === 'walk')"
          :comparison="routing || walking ? undefined : finder?.comparison" :budget="finder?.budget"
          :start="routing ? start : walking ? walker?.start : undefined" :end="routing ? end : walking ? walker?.turn : finder?.end"
          :starts="routing || walking ? undefined : finder?.starts" :place="place" :journey="place ? undefined : currentJourney"
          :focus="walking ? -1 : routing ? focus : finder?.focus ?? -1" :transit="!walking && (!routing || transit)" :traffic="analysing ? selection === 'traffic' : routing && mode === 'car' && traffic && !place"
          @pick="pick" @reset-focus="resetFocus" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.location-guide { margin-top: 10px; font-size: .8125rem; line-height: 1.55; color: var(--ink-2); }
.location-guide a { display: inline-block; white-space: nowrap; }

.map-page { height: 100dvh; min-height: 420px; display: flex; flex-direction: column; --blue: #1659ca; }
.planner { position: relative; flex: 1; min-height: 0; --left-gap: 436px; --sidebar: 424px; --toolbar: 106px; }
.planner.collapsed { --left-gap: 0px; }
@media (min-width: 1100px) {
  .planner.showingDrawer { --left-gap: 806px; }
  .showingDrawer .handle { left: calc(100% + 370px); }
}
@media (max-width: 1099px) {
  .showingDrawer .panel { visibility: hidden; }
}
.sheet { position: absolute; z-index: 4; inset: var(--toolbar) auto 0 0; width: var(--sidebar); pointer-events: none; }
.panel { position: relative; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #b4c1d0 transparent; height: 100%; background: white; border-right: 1px solid var(--rule); pointer-events: auto; }
aside, .itinerary { padding-inline: 22px; }
.sr-heading { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
aside { padding-block: 16px; }
.subject, button, .modes, .filters, .assign, .selected-place { display: flex; align-items: center; }
h2 { font-size: 1.0625rem; letter-spacing: -.025em; overflow-wrap: anywhere; }
button { justify-content: center; gap: 5px; min-height: 38px; font: 600 .875rem/1.4 var(--font); color: #4a5c71; padding: 0; background: transparent; border: 0; cursor: pointer; }
button:hover:enabled { color: var(--blue); }
button:disabled { opacity: .6; cursor: default; }
svg { width: 20px; height: 20px; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; fill: none; }
.handle { left: 100%; top: 72px; display: flex; position: absolute; background: white; min-height: 50px; width: 27px; border-radius: 0 10px 10px 0; box-shadow: 3px 2px 10px #12304f24; pointer-events: auto; }
.collapsed .handle { left: 0; top: 0; width: auto; padding: 0 12px; color: var(--blue); }
.collapsed .handle svg { rotate: 180deg; }
.subject { position: absolute; z-index: 5; inset: 0 auto auto 0; display: grid; grid-template-columns: auto auto minmax(0, 1fr); width: var(--sidebar); height: var(--toolbar); gap: 6px 10px; padding: 14px 22px 0; border-right: 1px solid var(--rule); border-bottom: 1px solid var(--rule); background: white; font-size: .9375rem; font-weight: 600; }
.views { grid-column: 1 / -1; display: flex; align-self: stretch; }
.views button { flex: 1; border-bottom: 3px solid transparent; padding-top: 3px; }
.views button[aria-pressed=true] { color: #124eaf; border-color: var(--blue); }
.views button:hover { background: var(--paper); }
.data-title { margin-bottom: 12px; font-size: 1.25rem; }
.road-data { display: grid; gap: 16px; color: var(--ink-2); font-size: .875rem; line-height: 1.6; word-break: keep-all; }
.region-map { position: absolute; inset: 0 0 0 var(--sidebar); background: #e3eef5; }
.region-map:focus-visible { outline-offset: -3px; }
.region-map :deep(.ol-attribution) { font-size: .75rem; max-width: 100%; }
.city { color: var(--blue); padding-right: 10px; border-right: 1px solid var(--rule); }
.subject select { min-width: 0; flex: 1; cursor: pointer; font: inherit; color: var(--ink); background: #edf3fb; border: 1px solid #b3c6de; border-radius: 7px; height: 38px; padding: 0 8px; }
.points { position: relative; display: grid; gap: 6px; padding-right: 41px; }
.swap { position: absolute; right: -3px; top: calc(50% - 19px); width: 38px; background: #edf3fb; color: #174992; border-radius: 50%; }
.swapping svg { rotate: 180deg; }
.modes { margin: 8px 0; gap: 2px; }
.modes button { flex: 1 0 auto; min-height: 34px; border-radius: 7px; gap: 4px; font-size: .8125rem; }
.modes svg { width: 16px; height: 16px; }
.modes button[aria-pressed=true] { background: #e9f1ff; color: #104ebb; }
.primary { width: 100%; background: var(--blue); color: white; min-height: 40px; font-size: .9375rem; border-radius: 9px; }
.modes .options-button { flex: none; width: 34px; position: relative; color: var(--ink); border: 1px solid var(--rule); margin-left: 3px; }
.modes .options-button svg { display: block; width: 18px; height: 18px; }
.options-button[aria-expanded=true] { color: var(--blue); border-color: currentColor; }
.options-button.changed::after { content: ''; position: absolute; top: -2px; right: -2px; width: 8px; height: 8px; border-radius: 50%; background: var(--blue); box-shadow: 0 0 0 2px white; }
.route-options { padding: 3px 0 7px; }
.route-options label { display: flex; align-items: center; gap: 7px; min-height: 36px; padding: 3px 4px; font-size: .875rem; font-weight: 600; cursor: pointer; white-space: nowrap; }
.route-options input { accent-color: var(--blue); width: 16px; height: 16px; flex: none; }
.route-options label:has(:disabled) { color: #607186; cursor: default; }
.route-options small { color: #52647b; font-size: .75rem; white-space: normal; word-break: keep-all; font-weight: 400; }
.filters { gap: 2px; padding: 2px; background: #edf1f6; border-radius: 9px; }
.filters button { flex: 1; min-height: 30px; border-radius: 7px; font-size: .8125rem; white-space: nowrap; }
.filters button:last-child { flex: 1.6; }
.filters button[aria-pressed=true] { background: white; color: #144ba9; box-shadow: 0 1px 4px #18345424; }
.primary:hover:enabled { background: #0b48af; color: white; }
.notice, .error, .place p { color: #50637a; font-size: .8125rem; line-height: 1.65; overflow-wrap: anywhere; word-break: keep-all; }
.error { margin-top: 10px; color: #ac2b20; }
.error button { display: inline; text-decoration: underline; }
.notice { margin-top: 9px; }
.place { margin-bottom: 14px; border-bottom: 1px solid #dce5ef; padding-bottom: 4px; }
.selected-place { justify-content: space-between; gap: 10px; }
.selected-place button { width: 30px; flex: none; min-height: 30px; }
.place p { margin-top: 4px; }
.assign { flex-wrap: wrap; gap: 8px; margin: 12px 0; }
.assign button { flex: 1 0 91px; border-radius: 10px; background: #e7f6f0; color: #00694e; }
.assign button.to { color: #ac251c; background: #fff0ef; }
.map-box { position: absolute; inset: 0; }
.itinerary { padding-bottom: 18px; border-top: 1px solid #e1e7ef; }
.edit { position: sticky; top: 0; z-index: 2; width: 100%; padding-block: 8px; margin-bottom: 8px; background: white; border-bottom: 1px solid var(--rule); color: var(--ink); justify-content: flex-start; gap: 8px; }
.edit span { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.edit svg { flex: none; width: 17px; color: #677e95; }
.edit strong { flex: none; margin-left: auto; color: var(--blue); font-size: .8125rem; }
.edit:focus-visible { outline-offset: -3px; }
.itinerary :deep(.segment) { scroll-margin-top: 56px; }
@media (max-width: 800px) {
  .planner { --left-gap: 0px; --toolbar: 87px; --sidebar: 100%; --sheet-height: min(53%, 432px); }
  .planner.analysing { --sheet-height: min(46%, 410px); }
  .planner.analysing .panel { height: 100%; padding-top: 14px; border-radius: 16px 16px 0 0; }
  .data-title { margin-bottom: 8px; font-size: 1.0625rem; }
  .planner:has(.strolling) { --sheet-height: min(58%, 422px); }
  .planner:has(.discovering) { --sheet-height: min(58%, 464px); }
  .planner:has(.gathering) { --sheet-height: min(59%, 500px); }
  .planner.collapsed { --sheet-height: 48px; }
  .sheet { inset: auto 0 0; width: 100%; height: var(--sheet-height); background: white; border-radius: 20px 20px 0 0; box-shadow: 0 -4px 20px #16334d26; pointer-events: auto; }
  .panel { height: calc(100% - 25px); border-radius: 0; border-right: 0; box-shadow: none; padding-bottom: env(safe-area-inset-bottom); }
  .subject { padding: 6px 12px 0; gap: 2px 8px; border-right: 0; border-top: 1px solid var(--rule); }
  .subject select { height: 36px; }
  .region-map, .map-box { left: 0; top: var(--toolbar); bottom: calc(var(--sheet-height) - 1px); }
  .handle, .collapsed .handle { position: static; top: auto; left: auto; min-height: 25px; width: 100%; border-radius: 20px 20px 0 0; box-shadow: none; }
  .handle svg { rotate: -90deg; width: 18px; }
  .handle::before { content: ''; width: 36px; height: 4px; background: #bcc7d3; border-radius: 4px; }
  .collapsed .handle { height: 48px; }
  .collapsed .handle::before { display: none; }
  .collapsed .handle svg { rotate: 90deg; }
  aside { padding-top: 0; }
  .sheet:has(.choices) { height: min(calc(100% - var(--toolbar)), 520px); }
}
@media (max-width: 380px) {
  aside, .itinerary { padding-inline: 12px; }
  .modes svg { display: none; }
  .subject { gap: 1px 6px; font-size: .875rem; }
}
.planner { --ease: cubic-bezier(.16, 1, .3, 1); }
.planner[data-map-motion=off] :deep(*), .planner[data-map-motion=off] :deep(*::before), .planner[data-map-motion=off] :deep(*::after) {
  animation: none !important;
  transition: none !important;
}
.route-options, .place, .itinerary { animation: enter .2s var(--ease); }
.modes button, .filters button, .assign button, .options-button, .submit { transition: background-color .16s, color .16s, transform .14s; }
.modes button:active, .submit:active, .assign button:active { transform: scale(.97); }
.swap svg { transition: rotate .25s var(--ease); }
.handle svg { transition: rotate .2s var(--ease); }
.panel { --fold: -24px 0; }
.fold-enter-active { animation: enter-panel .23s var(--ease); }
.fold-leave-active { animation: enter-panel .14s ease-in reverse; pointer-events: none; }
.subject[data-tab=route] ~ .sheet aside { animation: to-route .2s var(--ease); }
.subject[data-tab=destination] ~ .sheet aside { animation: to-destination .2s var(--ease); }
.subject[data-tab=walk] ~ .sheet aside, .subject[data-tab=meeting] ~ .sheet aside { animation: to-meeting .2s var(--ease); }
@keyframes enter { from { opacity: .6; transform: translateY(8px); } }
@keyframes enter-panel { from { opacity: 0; translate: var(--fold); } }
@keyframes to-route { from { opacity: .65; translate: -10px 0; } }
@keyframes to-destination { from { opacity: .65; translate: 0 6px; } }
@keyframes to-meeting { from { opacity: .65; translate: 10px 0; } }
@media (max-width: 800px) {
  .panel { --fold: 0 18px; }
}
</style>
