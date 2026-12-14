<script setup lang="ts">
import type { Place } from '#shared/directions/network'
import type { stationIndex } from '#shared/directions/search'
import type { Journey, TripChoice, TripOptions, transitPlanner } from '#shared/directions/transit'
import { distanceText } from '#shared/directions/road'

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
  filter: 'all', direct: false, minutes: props.meeting ? 60 : 30, order: props.meeting ? 'longest' : 'distance',
})

const modes = [
  { id: 'all', name: '전체' }, { id: 'rail', name: '지하철' }, { id: 'bus', name: '버스' },
] as const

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

      if (!candidates.value.length) error.value = '조건에 맞는 곳이 없어요. 이동 시간을 늘리거나 대중교통 조건을 바꿔 보세요.'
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
  <div class="finder" :class="{ gathering: meeting && !routes.length }">
    <h2>{{ meeting ? '어디서 만날까요?' : '어디까지 갈 수 있을까요?' }}</h2>
    <p class="intro">{{ meeting ? '도착지를 비우면 모두가 갈 수 있는 곳을 추천해요.' : '시간 안에 대중교통으로 갈 수 있는 역과 정류장을 찾아요.' }}</p>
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
        <label class="setting">추천 기준
          <select v-model="options.order">
            <template v-if="meeting">
              <option value="longest">가장 긴 이동 시간 최소화</option>
              <option value="total">전체 이동 시간 합계 최소화</option>
            </template>
            <template v-else>
              <option value="distance">멀리 갈 수 있는 순</option>
              <option value="time">빨리 도착하는 순</option>
            </template>
          </select>
        </label>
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
          <span>{{ item.place.name }}<small>{{ item.place.detail }}</small></span>
          <span class="time">{{ meeting ? '최장 ' : '' }}{{ minutes(item.longest) }}
            <small>{{ meeting ? '합계 ' + shownTotal(item) + '분' : '직선 ' + distanceText(item.distance) }}</small>
          </span>
        </button>
      </div>
      <div ref="details" class="details" tabindex="-1">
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
