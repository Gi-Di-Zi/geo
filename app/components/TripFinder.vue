<script setup lang="ts">
import type { Place } from '#shared/directions/network'
import type { stationIndex } from '#shared/directions/search'
import type { Journey, TripChoice, TripOptions, transitPlanner } from '#shared/directions/transit'

const props = defineProps<{
  meeting: boolean
  collapsed: boolean
  plan?: ReturnType<typeof transitPlanner>
  lookup?: ReturnType<typeof stationIndex>
  locating?: number | 'start' | 'end'
}>()

const emit = defineEmits<{ locate: [target: number | 'end']; reset: [] }>()
const rows = ref<{ id: number; place?: Place }[]>([{ id: 1 }])
let lastId = 1
const destination = ref<Place>()
const unfinished = ref(false)

const options = reactive<TripOptions>({
  filter: 'all', direct: false, minutes: props.meeting ? 60 : 30, order: props.meeting ? 'longest' : 'home', peak: 'off',
})

const modes = [
  { id: 'all', name: '전체' }, { id: 'rail', name: '지하철' }, { id: 'bus', name: '버스' },
] as const

const purposes = [{ id: 'home', name: '집 구하기' }, { id: 'work', name: '직장 찾기' }] as const
const housing = computed(() => options.order === 'home')
const avoiding = computed(() => options.peak !== 'off')

function demand(route: Journey | undefined) {
  if (!route) return ''
  const trains = route.legs.flatMap(leg => leg.occupancy ?? [])
  const buses = route.legs.flatMap(leg => leg.boardings ?? [])
  const measurements = []

  if (trains.length) measurements.push('지하철 최대 ' + Math.max(...trains) + '%')

  if (buses.length) measurements.push('정류장 월 승차 최대 ' + Math.max(...buses).toLocaleString('ko-KR') + '명')

  return measurements.join(' · ')
}

const candidates = shallowRef<TripChoice[]>([])
const fixed = shallowRef<(Journey | undefined)[]>([])
const chosen = ref(0)
const person = ref(0)
const focus = ref(-1)
const visible = ref(true)
const busy = ref(false)
const error = ref('')
const results = ref<HTMLElement>()
const details = ref<HTMLElement>()
const inputs = ref<HTMLElement>()
const choice = computed(() => candidates.value[chosen.value])
const routes = computed(() => choice.value?.routes ?? fixed.value)
const active = computed(() => routes.value[person.value])
const end = computed(() => choice.value?.place ?? destination.value)
const label = (i: number) => props.meeting ? '출발지 ' + (i + 1) : '출발'
const minutes = (seconds: number) => Math.ceil(seconds / 60) + '분'
const shownTotal = (item: TripChoice) => item.routes.reduce((sum, route) => sum + Math.ceil((route?.seconds ?? 0) / 60), 0)

const starts = computed(() => rows.value.flatMap((row, i) => row.place
  ? [{ place: row.place, label: label(i), active: i === person.value, route: routes.value[i] }]
  : []))

let searchId = 0

function reset() {
  searchId++
  busy.value = false
  candidates.value = []
  fixed.value = []
  chosen.value = 0
  person.value = 0
  focus.value = -1
  error.value = ''
  emit('reset')
}

watch(options, reset)

function assign(index: number | 'end', place?: Place) {
  reset()

  if (index === 'end') {
    destination.value = place
    unfinished.value = false
  } else {
    rows.value[index]!.place = place
  }
}

function add() {
  reset()
  rows.value.push({ id: ++lastId })
  void nextTick(() => inputs.value?.querySelectorAll('input')[rows.value.length - 1]?.focus())
}

function remove(index: number) {
  reset()
  rows.value.splice(index, 1)
}

function reveal(node?: HTMLElement) {
  node?.focus({ preventScroll: true })
  node?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
}

function select(index: number) {
  chosen.value = index
  person.value = 0
  focus.value = -1

  if (matchMedia('(max-width: 800px)').matches) void nextTick(() => reveal(details.value))
}

async function search() {
  reset()
  const planner = props.plan
  const lookup = props.lookup

  if (!planner || !lookup) return
  const missing = rows.value.findIndex(row => !row.place)
  const target = destination.value

  if (missing !== -1) error.value = label(missing) + ' 위치를 검색 결과에서 선택해 주세요.'
  else if (unfinished.value) error.value = '도착지를 검색 결과에서 선택하거나 입력을 지워 주세요.'
  else if (props.meeting && !target && rows.value.length < 2) error.value = '모임 장소를 추천받으려면 출발지를 한 곳 더 추가해 주세요.'
  else if (!target && (!Number.isInteger(options.minutes) || options.minutes < 1 || options.minutes > 180)) error.value = '이동 시간은 1분부터 180분까지 숫자로 입력해 주세요.'

  if (error.value) return
  const id = searchId

  busy.value = true
  // 여러 출발지를 탐색하기 전에 진행 상태가 먼저 그려지게 한다.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

  if (id !== searchId) return
  const origins = rows.value.map(row => row.place!)

  try {
    if (target) {
      fixed.value = origins.map(from => planner.fixed(from, target, options))
      person.value = Math.max(0, fixed.value.findIndex(route => route !== undefined))
    } else {
      candidates.value = planner.suggest(lookup.stations, origins, options)

      if (!candidates.value.length) {
        if (avoiding.value) error.value = '혼잡 기준을 통과한 경로가 없어요. 통계가 없는 구간도 제외돼요. 시간대를 바꾸거나 혼잡 피하기를 꺼 보세요.'
        else if (props.meeting) error.value = '조건에 맞는 곳이 없어요. 이동 시간을 늘리거나 대중교통 조건을 바꿔 보세요.'
        else error.value = '시간 안에 갈 수 있는 서울 행정동 중 조건에 맞는 곳이 없어요. 이동 시간이나 교통수단을 바꿔 보세요.'
      }
    }
  } finally {
    busy.value = false
  }

  if (routes.value.length) void nextTick(() => reveal(results.value))
}

onActivated(() => { visible.value = true })

onDeactivated(() => {
  visible.value = false
  searchId++
  busy.value = false
})

defineExpose({ starts, end, active, focus, assign, count: computed(() => rows.value.length) })
</script>

<template>
  <div class="finder" :class="{ gathering: meeting && !routes.length, discovering: !meeting && !routes.length }">
    <h2>{{ meeting ? '어디서 만날까요?' : '어떤 동네를 찾으세요?' }}</h2>
    <p v-if="meeting" class="intro">도착지를 비우면 모두가 갈 수 있는 곳을 추천해요.</p>
    <template v-else>
      <div role="group" aria-label="목적" class="transport purpose">
        <button v-for="item in purposes" :key="item.id" :aria-pressed="options.order === item.id" @click="options.order = item.id">
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path v-if="item.id === 'home'" d="m2 9 8-7 8 7m-14-1v9h4v-5h4v5h4V8" />
            <path v-else d="M3 6h14v11H3zM7 6V3h6v3M3 10q7 3 14 0M10 11v2" />
          </svg>{{ item.name }}
        </button>
      </div>
      <p class="intro">{{ housing ? '주거 만족도가 높은 서울 자치구부터 아파트 세대수가 많은 동을 한 곳씩 찾아요.' : '서울에서 일하는 사람이 많은 동부터 찾아요.' }}</p>
    </template>
    <div ref="inputs" class="inputs">
      <div v-for="(row, i) in rows" :key="row.id" class="origin">
        <PlaceField :label="label(i)" :lookup="lookup" :selected="row.place" :locating="locating === i" allow-location style="--point:#00694e"
          @choose="assign(i, $event)" @locate="emit('locate', i)" />
        <button v-if="rows.length > 1" class="remove" :aria-label="label(i) + ' 삭제'" title="출발지 삭제" @click="remove(i)">
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" /><path d="M6 10h8" /></svg>
        </button>
      </div>
      <template v-if="meeting">
        <button class="add" @click="add"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h14M10 3v14" /></svg>출발지 추가</button>
        <PlaceField label="도착" :lookup="lookup" :selected="destination" :locating="locating === 'end'" allow-location
          placeholder="선택 · 비우면 자동 추천" style="--point:#ba3023" @locate="emit('locate', 'end')" @choose="assign('end', $event)" @typing="unfinished = $event; reset()" />
      </template>
    </div>
    <div class="settings">
      <div class="transit">
        <div role="group" aria-label="대중교통 종류" class="transport">
          <button v-for="mode in modes" :key="mode.id" :aria-pressed="options.filter === mode.id" @click="options.filter = mode.id">{{ mode.name }}</button>
        </div>
        <label><input v-model="options.direct" type="checkbox">환승 없이</label>
      </div>
      <template v-if="!destination">
        <label class="setting">{{ meeting ? '각자 이동 시간' : '이동 시간' }}
          <span><input v-model.number="options.minutes" type="number" min="1" max="180" inputmode="numeric" aria-label="최대 이동 시간">분 이내</span>
        </label>
        <label v-if="meeting" class="setting">추천 기준
          <select v-model="options.order">
            <option value="longest">가장 긴 이동 시간 최소화</option>
            <option value="total">전체 이동 시간 합계 최소화</option>
          </select>
        </label>
        <template v-else>
          <label class="setting">혼잡 피하기
            <select v-model="options.peak">
              <option value="off">적용 안 함</option>
              <option value="morning">출근 · 07~09시</option>
              <option value="evening">퇴근 · 18~20시</option>
            </select>
          </label>
          <p v-if="avoiding" class="limits">
            출발지 → 후보지 기준으로
            <template v-if="options.filter !== 'bus'">평일 평균 혼잡도 100% 이상인 지하철 구간{{ options.filter === 'all' ? '과' : '' }}</template>
            <template v-if="options.filter !== 'rail'">승차 인원 상위 20% 버스 정류장</template>
            및 통계가 없는 구간을 제외해요.
          </p>
        </template>
      </template>
    </div>
    <button class="submit" :disabled="!plan || busy" @click="search">
      {{ busy ? '경로 탐색 중…' : destination ? '출발지별 경로 찾기' : meeting ? '모임 장소 추천' : '도착지 추천' }}
    </button>
    <p v-if="error" role="alert">{{ error }}</p>

    <section v-if="routes.length" ref="results" class="trips" aria-label="추천 결과" tabindex="-1">
      <header>
        <h2>{{ destination ? '출발지별 경로' : (meeting ? '모임 장소' : '도착지') + ' 후보 ' + candidates.length + '곳' }}</h2>
        <button @click="reveal(inputs?.querySelector('input') ?? undefined)">조건 수정</button>
      </header>
      <div v-if="!destination" class="choices-list">
        <button v-for="(item, i) in candidates" :key="i" class="candidate" :aria-pressed="chosen === i" @click="select(i)">
          <b>{{ i + 1 }}</b>
          <span>{{ item.place.name }}<small>{{ item.district ? item.district.borough + ' ' + item.district.name : item.place.detail }}</small></span>
          <span class="time">{{ meeting ? '최장 ' : '' }}{{ minutes(item.longest) }}
            <small v-if="meeting">합계 {{ shownTotal(item) }}분</small>
          </span>
          <span v-if="item.district" class="evidence">
            <template v-if="housing">구 주거 만족도 {{ item.district.satisfaction.toFixed(2) }}/10 · 아파트 {{ item.district.homes?.toLocaleString('ko-KR') }}세대</template>
            <template v-else>직장인구 {{ item.district.workers?.toLocaleString('ko-KR') }}명</template>
            <small v-if="avoiding">{{ demand(item.routes[0]) }}</small>
          </span>
        </button>
      </div>
      <div ref="details" class="details" tabindex="-1">
        <div v-if="choice?.district" class="basis">
          <strong>{{ choice.district.borough }} {{ choice.district.name }} · {{ choice.place.name }}</strong>
          <p v-if="housing">{{ choice.district.borough }} 주거환경 만족도 {{ choice.district.satisfaction.toFixed(2) }}/10점 · {{ choice.district.name }} 아파트 {{ choice.district.homes?.toLocaleString('ko-KR') }}세대</p>
          <p v-else>{{ choice.district.name }}에서 일하는 인구 {{ choice.district.workers?.toLocaleString('ko-KR') }}명</p>
          <p v-if="avoiding">{{ demand(active) }}</p>
          <small><a v-if="housing" href="https://data.seoul.go.kr/dataList/OA-15564/F/1/datasetView.do" target="_blank" rel="noopener">서울시 2025 서울서베이 가구주 조사</a>
            <template v-if="housing"> · </template><a :href="housing ? 'https://data.seoul.go.kr/dataList/OA-22163/S/1/datasetView.do' : 'https://data.seoul.go.kr/dataList/OA-22184/S/1/datasetView.do'" target="_blank" rel="noopener">서울시 상권분석 2026년 2분기</a>
          </small>
          <template v-if="avoiding">
            <small v-if="active?.legs.some(leg => leg.mode === 'rail')">서울교통공사 1~8호선 2026년 3분기</small>
            <small v-if="active?.legs.some(leg => leg.mode === 'bus')">서울 버스 2026년 11월</small>
          </template>
        </div>
        <h3 v-if="meeting">{{ end?.shortName ?? end?.name }}까지</h3>
        <div v-if="meeting" class="people">
          <button v-for="(route, i) in routes" :key="i" :aria-pressed="i === person" @click="person = i; focus = -1">
            <strong>{{ label(i) }}</strong>
            <span>{{ rows[i]?.place?.shortName ?? rows[i]?.place?.name }}</span>
            <b>{{ !route ? '경로 없음' : route.seconds ? minutes(route.seconds) : '도착지와 같음' }}</b>
          </button>
        </div>
        <JourneyList v-if="visible && !collapsed && active?.seconds" :key="chosen + '-' + person" :routes="[active]" :selected="0" :focus="focus" transit
          :title="meeting ? label(person) + ' 경로' : end?.name + '까지'" @choose="focus = -1" @zoom="focus = $event" />
        <p v-else-if="!active" role="status">이 출발지에서 연결되는 경로가 없어요. 위치나 교통수단을 바꿔 보세요.</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.finder { font-size: .875rem; font-variant-numeric: tabular-nums; }
h2, h3 { font-size: 1rem; line-height: 1.45; letter-spacing: -.025em; word-break: keep-all; }
.intro, [role=alert], [role=status] { margin: 4px 0 12px; line-height: 1.5; font-size: .8125rem; color: #53657a; word-break: keep-all; }
[role=alert] { margin: 10px 0 0; color: #a32819; }
button { display: flex; justify-content: center; align-items: center; gap: 6px; padding: 0; font: inherit; font-weight: 600; color: var(--blue); background: none; border: 0; cursor: pointer; min-height: 32px; }
button:hover:enabled { background: #eef4fc; }
button:disabled { opacity: .6; cursor: wait; }
.inputs { display: grid; gap: 6px; }
.origin, .transit, .setting, header { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.origin :deep(.field) { flex: 1; margin: 0; }
.details { scroll-margin-top: 50px; outline-offset: 3px; }
.remove { width: 28px; color: #54677f; }
svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; }
.add { justify-self: start; font-size: .8125rem; padding-inline: 5px; }
.settings { margin-block: 12px; display: grid; gap: 8px; font-size: .8125rem; font-weight: 600; }
.transit { gap: 12px; }
.transit label, .setting span { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
input[type=checkbox] { width: 16px; height: 16px; accent-color: var(--blue); margin: 0; }
.transport { display: flex; flex: 1; padding: 3px; border-radius: 9px; background: #edf1f6; }
.purpose { margin-top: 9px; }
.purpose button { min-height: 33px; }
.limits, .basis { font-size: .75rem; font-weight: 400; color: #465b71; line-height: 1.5; word-break: keep-all; }
.basis { padding-block: 6px; }
.basis strong { color: var(--ink); font-size: .9375rem; }
.basis p { margin: 4px 0; font-size: .8125rem; }
.basis a { color: inherit; text-underline-offset: 2px; }
.basis small { white-space: normal; }
.transport button { flex: 1; color: #465b71; border-radius: 6px; min-height: 28px; }
.transport [aria-pressed=true] { background: white; color: #114abc; box-shadow: 0 1px 4px #213a5524; }
select, input[type=number] { font: inherit; font-size: .875rem; height: 34px; border: 1px solid #cad5e1; border-radius: 7px; padding-inline: 7px; color: var(--ink); background: white; }
select { max-width: 70%; }
input[type=number] { width: 70px; text-align: center; color: #104cb1; }
.submit { width: 100%; min-height: 40px; font-size: .9375rem; color: white; background: var(--blue); border-radius: 9px; }
.submit:hover:enabled { background: #0b48af; }
.trips { margin-top: 14px; padding-bottom: 4px; outline-offset: 2px; }
header { position: sticky; top: 0; z-index: 2; background: white; padding-block: 6px; }
header button { font-size: .8125rem; padding-inline: 5px; }
.choices-list, .people { display: grid; gap: 4px; margin-bottom: 12px; }
.candidate, .people button { gap: 9px; text-align: left; padding: 7px 9px; color: var(--ink); border: 1px solid #dce4ee; border-radius: 9px; }
.candidate:has(.evidence) { display: grid; grid-template-columns: 21px minmax(0,1fr) auto; row-gap: 3px; }
.evidence { grid-column: 2 / -1; font-size: .75rem; line-height: 1.4; font-weight: 500; word-break: keep-all; color: #2b5064; }
.evidence small { white-space: normal; }
.candidate > b { display: grid; place-items: center; border-radius: 50%; width: 21px; height: 21px; background: #edf2f8; color: #445b72; }
button[aria-pressed=true].candidate, .people button[aria-pressed=true] { color: #1048a8; background: #f0f6ff; border-color: #2a67d1; }
.candidate[aria-pressed=true] > b { background: var(--blue); color: white; }
.candidate span:first-of-type, .people span { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
small { display: block; font-weight: 400; font-size: .75rem; color: #52657c; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; }
.time { text-align: right; }
h3 { margin: 14px 0 8px; }
.people strong { color: #00694e; font-size: .8125rem; }
.people button { min-height: 40px; }
@media (max-width: 370px) {
  .intro { font-size: .75rem; }
  select { font-size: .8125rem; }
}
@media (prefers-reduced-motion: no-preference) {
  .candidate, .people button { transition: background-color .18s, border-color .18s; }
}
</style>
