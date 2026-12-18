<script setup lang="ts">
import { checkSeoul } from '../utils/seoul-areas'
import type { Place } from '#shared/directions/network'
import type { stationIndex } from '#shared/directions/search'
import type { Journey, TripChoice, TripOptions, transitPlanner } from '#shared/directions/transit'

const props = defineProps<{
  motion: boolean
  meeting: boolean
  collapsed: boolean
  picking: boolean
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
  filter: 'all', direct: false, minutes: props.meeting ? 60 : 30, order: props.meeting ? 'popular' : 'home', maxRent: '', peak: 'off',
})

const modes = [
  { id: 'all', name: '전체' }, { id: 'rail', name: '지하철' }, { id: 'bus', name: '버스' },
] as const

const purposes = [{ id: 'home', name: '집 구하기' }, { id: 'work', name: '직장 찾기' }, { id: 'popular', name: '만남의 장소 찾기' }] as const
const housing = computed(() => options.order === 'home')
const avoiding = computed(() => options.peak !== 'off')

const popular = computed(() => options.order === 'popular')
const open = ref(false)
const evidence = ref(false)
const drawer = computed(() => visible.value && open.value && !props.collapsed && !props.picking)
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

const listing = computed(() => {
  const area = choice.value?.district

  if (!housing.value || !area?.rent) return
  const name = area.rent.legal.length === 1 ? area.rent.legal[0] : undefined
  const parts = ['서울특별시', area.borough, ...(name ? [name] : []), '월세']

  return { title: (name ?? area.borough) + ' 월세 매물 보기', url: 'https://realty.daangn.com/map/' + parts.map(encodeURIComponent).join('/') }
})

const choice = computed(() => candidates.value[chosen.value])
const routes = computed(() => choice.value?.routes ?? fixed.value)
const fixedTitle = computed(() => props.meeting ? '출발지별 경로' : '대중교통 경로')
const active = computed(() => routes.value[person.value])
const end = computed(() => choice.value?.place ?? destination.value)
const label = (i: number) => props.meeting ? '출발지 ' + (i + 1) : '출발'
const minutes = (seconds: number) => Math.ceil(seconds / 60) + '분'
const shownTotal = (item: TripChoice) => item.routes.reduce((sum, route) => sum + Math.ceil((route?.seconds ?? 0) / 60), 0)
const number = (value: number) => value.toLocaleString('ko-KR')

const starts = computed(() => rows.value.flatMap((row, i) => row.place
  ? [{ place: row.place, label: label(i), active: i === person.value, route: routes.value[i] }]
  : []))

let searchId = 0

function reset() {
  searchId++
  busy.value = false
  open.value = false
  evidence.value = false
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
  node?.scrollIntoView({ block: 'start', behavior: props.motion ? 'smooth' : 'instant' })
}

function select(index: number) {
  chosen.value = index
  person.value = 0
  focus.value = -1

  open.value = true
  void nextTick(() => {
    details.value?.scrollTo(0, 0)

    if (matchMedia('(max-width: 1099px)').matches) details.value?.focus({ preventScroll: true })
  })
}

function dismiss() {
  open.value = false
  void nextTick(() => results.value?.querySelector<HTMLElement>('[aria-pressed=true], .reopen')?.focus({ preventScroll: true }))
}

function reopen() {
  open.value = true
  void nextTick(() => details.value?.focus({ preventScroll: true }))
}

function edit() {
  open.value = false
  void nextTick(() => reveal(inputs.value?.querySelector('input') ?? undefined))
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

  else if (!target && housing.value && options.maxRent !== '' && options.maxRent !== undefined && (!Number.isInteger(options.maxRent) || options.maxRent < 1)) error.value = '월세 상한을 만 원 단위의 양의 정수로 입력해 주세요.'

  if (error.value) return
  const id = searchId

  busy.value = true
  // 여러 출발지를 탐색하기 전에 진행 상태가 먼저 그려지게 한다.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

  if (id !== searchId) return
  const origins = rows.value.map(row => row.place!)

  try {
    await checkSeoul(target ? [...origins, target] : origins)

    if (id !== searchId) return

    if (target) {
      fixed.value = origins.map(from => planner.fixed(from, target, { ...options, peak: 'off' }))
      person.value = Math.max(0, fixed.value.findIndex(route => route !== undefined))
    } else {
      candidates.value = planner.suggest(lookup.stations, origins, options)

      if (!candidates.value.length) {
        if (avoiding.value) error.value = '혼잡 기준을 통과한 경로가 없어요. 통계가 없는 구간도 제외돼요. 시간대를 바꾸거나 혼잡 피하기를 꺼 보세요.'
        else if (housing.value && options.maxRent) error.value = '월세와 이동 조건에 맞는 동네가 없어요. 월세 상한이나 이동 시간을 늘려 보세요.'
        else if (popular.value) error.value = '조건에 맞는 서울 상권이 없어요. 이동 시간을 늘리거나 다른 교통수단을 선택해 보세요.'
        else if (props.meeting) error.value = '조건에 맞는 곳이 없어요. 이동 시간을 늘리거나 대중교통 조건을 바꿔 보세요.'
        else error.value = '시간 안에 갈 수 있는 서울 행정동 중 조건에 맞는 곳이 없어요. 이동 시간이나 교통수단을 바꿔 보세요.'
      }
    }
  } catch (reason) {
    if (id === searchId) error.value = reason instanceof Error ? reason.message : '서울 지역을 확인하지 못했어요.'
  } finally {
    if (id === searchId) busy.value = false
  }

  if (routes.value.length) {
    open.value = Boolean(target) || matchMedia('(min-width: 1100px)').matches
    await nextTick()

    if (target) details.value?.focus({ preventScroll: true })
    else reveal(results.value)
  }
}

onActivated(() => { visible.value = true })

onDeactivated(() => {
  visible.value = false
  searchId++
  busy.value = false
})

const comparison = computed(() => props.meeting ? 'popularity' : housing.value ? 'home' : popular.value ? 'shops' : 'employers')
const budget = computed(() => options.maxRent || undefined)

defineExpose({ comparison, budget, drawer, starts, end, active, focus, assign, count: computed(() => rows.value.length) })
</script>

<template>
  <div class="finder" :class="{ gathering: meeting && !routes.length, discovering: !meeting && !routes.length }">
    <h2>{{ meeting ? '모임 장소' : destination ? destination.name + '까지 대중교통 경로' : '동네 추천' }}</h2>
    <p v-if="meeting" class="intro">도착지를 비우면 모임 장소와 각자의 경로를 추천해요.</p>
    <button v-else-if="destination" class="back" @click="assign('end')">도착지 지우고 동네 추천받기</button>
    <template v-else>
      <div role="group" aria-label="목적" class="transport purpose">
        <button v-for="item in purposes" :key="item.id" :aria-pressed="options.order === item.id" @click="options.order = item.id">
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path v-if="item.id === 'home'" d="m2 9 8-7 8 7m-14-1v9h4v-5h4v5h4V8" />
            <path v-else-if="item.id === 'work'" d="M3 6h14v11H3zM7 6V3h6v3M3 10q7 3 14 0M10 11v2" />
            <path v-else d="M8 3a3 3 0 1 0 .01 0M2 17v-2a6 5 0 0 1 12 0v2M14 4a3 3 0 0 1 0 5m2 2q3 1 2 6" />
          </svg>{{ item.name }}
        </button>
      </div>
      <p v-if="housing" class="intro">주거 만족도와 월세를 비교하고 동네별 경로를 확인해요.</p>
      <p v-else-if="popular" class="intro">식당과 카페가 많고 주말에 많이 찾는 동네를 골라요.</p>
      <p v-else class="intro">직장인구와 10인 이상 사업체가 많은 동네를 찾아요.</p>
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
        <label v-if="housing" class="setting">월세 중앙값
          <span><input v-model.number="options.maxRent" type="number" min="1" inputmode="numeric" aria-label="월세 상한" placeholder="제한 없음">만 원 이하</span>
        </label>
        <label v-if="meeting" class="setting">추천 기준
          <select v-model="options.order">
            <option value="popular">만남의 장소 · 인기 상권</option>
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
      {{ busy ? '경로 탐색 중…' : destination ? (meeting ? '출발지별 경로 찾기' : '경로 찾기') : meeting ? '모임 장소 추천' : '동네 추천받기' }}
    </button>
    <p v-if="error" role="alert">{{ error }}</p>

    <section v-if="routes.length" ref="results" class="trips" aria-label="추천 결과" tabindex="-1">
      <header>
        <h2>{{ destination ? fixedTitle : (meeting ? '모임 장소' : '동네') + ' 후보 ' + candidates.length + '곳' }}</h2>
        <button @click="edit">조건 수정</button>
      </header>
      <button v-if="destination" class="reopen" @click="reopen">{{ end?.name }}까지 경로 보기</button>
      <div v-else class="choices-list">
        <button v-for="(item, i) in candidates" :key="i" class="candidate" :aria-pressed="chosen === i" :aria-expanded="drawer && chosen === i" @click="select(i)">
          <b>{{ i + 1 }}</b>
          <span>{{ item.place.name }}<small>{{ item.district ? item.district.borough + ' ' + item.district.name : item.place.detail }}</small></span>
          <span class="time">{{ meeting ? '최장 ' : '' }}{{ minutes(item.longest) }}
            <small v-if="meeting">합계 {{ shownTotal(item) }}분</small>
          </span>
          <span v-if="housing && item.district?.rent" class="metrics">월세 중앙값 {{ number(item.district.rent.monthly) }}만 원</span>
          <span v-else-if="options.order === 'work' && item.district?.workers && item.district.employers !== undefined" class="metrics">
            <span>직장인구 {{ number(item.district.workers) }}명</span>
            <span>10인 이상 사업체 {{ number(item.district.employers) }}곳</span>
          </span>
          <span v-else-if="popular && item.district?.social" class="metrics">
            <span>외식업 {{ number(item.district.social.shops) }}곳</span>
            <span>주말 추정 결제 {{ number(item.district.social.weekends) }}건</span>
          </span>
        </button>
      </div>
    </section>
    <Teleport to="#trip-drawer-host">
      <section v-if="drawer" ref="details" class="details" aria-label="선택한 경로" tabindex="-1" @keydown.esc.stop="dismiss">
        <header>
          <div v-if="choice?.district" role="group" aria-label="상세 보기" class="views">
            <button :aria-pressed="!evidence" @click="evidence = false">경로</button>
            <button :aria-pressed="evidence" @click="evidence = true">추천 근거</button>
          </div>
          <strong v-else>{{ fixedTitle }}</strong>
          <button class="dismiss" aria-label="상세 닫기" @click="dismiss">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M5 15 15 5" /></svg>
          </button>
        </header>
        <a v-if="listing" class="listing" :href="listing.url" target="_blank" rel="noopener noreferrer">
          {{ listing.title }}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 14 15 5M7 5h8v8"/></svg>
        </a>
        <TripEvidence v-if="evidence && choice?.district" :area="choice.district" :order="options.order" :peak="options.peak" :route="active" />
        <template v-else>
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
          <p v-else-if="active && !meeting" role="status">출발지와 도착지가 같아요.</p>
          <p v-else-if="!active" role="status">이 출발지에서 연결되는 경로가 없어요. 위치나 교통수단을 바꿔 보세요.</p>
        </template>
      </section>
    </Teleport>
  </div>
</template>

<style scoped>
.finder, .details { font-size: .875rem; font-variant-numeric: tabular-nums; }
h2, h3 { font-size: 1rem; line-height: 1.45; letter-spacing: -.025em; word-break: keep-all; }
.intro, [role=alert], [role=status] { margin: 4px 0 12px; line-height: 1.5; font-size: .8125rem; color: #53657a; word-break: keep-all; }
[role=alert] { margin: 10px 0 0; color: #a32819; }
button { display: flex; justify-content: center; align-items: center; gap: 6px; padding: 0; font: inherit; font-weight: 600; color: var(--blue); background: none; border: 0; cursor: pointer; min-height: 32px; }
button:hover:enabled { background: #eef4fc; }
button:disabled { opacity: .6; cursor: wait; }
.back { margin: 4px 0 10px; }
.inputs { display: grid; gap: 6px; }
.origin, .transit, .setting, header { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.origin :deep(.field) { flex: 1; margin: 0; }
.details { position: absolute; pointer-events: auto; inset: 0 auto auto calc(100% + 10px); width: 360px; max-height: 100%; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #b4c1d0 transparent; padding: 0 16px 16px; background: white; border-radius: 18px; box-shadow: 0 5px 24px #1228462e, 0 1px 4px #162e4626; outline-offset: -3px; }
.details header { padding-block: 8px; margin-bottom: 10px; border-bottom: 1px solid var(--rule); }
.views { display: flex; gap: 10px; }
.views button { color: #465b71; font-size: .875rem; }
.views button[aria-pressed=true] { color: var(--blue); box-shadow: 0 2px var(--blue); }
.dismiss { min-width: 34px; color: var(--ink); }
.dismiss svg { width: 20px; height: 20px; }
.listing { display: flex; width: fit-content; gap: 4px; align-items: center; padding-block: 5px; margin-bottom: 8px; color: var(--blue); font-weight: 600; text-underline-offset: 3px; }
@media (max-width: 1099px) {
  .details { width: 100%; left: 0; }
}
@media (max-width: 800px) {
  .details { inset: 25px 0 0; padding-bottom: calc(14px + env(safe-area-inset-bottom)); box-shadow: none; border-radius: 0; }
}
.details { --slide: -14px 0; animation: slide-in .21s var(--ease); }
.trips, .origin, .basis { animation: rise .2s var(--ease); }
@media (max-width: 800px) { .details { --slide: 0 14px; } }
@keyframes rise { from { opacity: .5; transform: translateY(6px); } }
@keyframes slide-in { from { opacity: .6; translate: var(--slide); } }
.remove { width: 28px; color: #54677f; }
svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; }
.add { justify-self: start; font-size: .8125rem; padding-inline: 5px; }
.settings { margin-block: 12px; display: grid; gap: 8px; font-size: .8125rem; font-weight: 600; }
.transit { gap: 12px; }
.transit label, .setting span { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
input[type=checkbox] { width: 16px; height: 16px; accent-color: var(--blue); margin: 0; }
.transport { display: flex; flex: 1; padding: 3px; border-radius: 9px; background: #edf1f6; }
.purpose { margin-top: 9px; }
.transport.purpose button { flex: 1 0 auto; min-height: 34px; letter-spacing: -.035em; gap: 4px; }
.purpose svg { width: 15px; }
@media (max-width: 380px) { .purpose svg { display: none; } }
.setting input[placeholder] { width: 94px; }
.limits { font-size: .75rem; font-weight: 400; color: #465b71; line-height: 1.5; word-break: keep-all; }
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
.candidate:has(.metrics) { display: grid; grid-template-columns: 21px minmax(0,1fr) auto; row-gap: 3px; }
.metrics { grid-column: 2 / -1; display: flex; flex-wrap: wrap; column-gap: 12px; font-size: .75rem; line-height: 1.4; font-weight: 500; font-variant-numeric: tabular-nums; color: #2b5064; }
.metrics span { white-space: nowrap; }

.candidate > b { display: grid; place-items: center; border-radius: 50%; width: 21px; height: 21px; background: #edf2f8; color: #445b72; }
button[aria-pressed=true].candidate, .people button[aria-pressed=true] { color: #1048a8; background: #f0f6ff; border-color: #2a67d1; }
.candidate[aria-pressed=true] > b { background: var(--blue); color: white; }
.candidate > span:first-of-type, .people span { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
small { display: block; font-weight: 400; font-size: .75rem; color: #52657c; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; }
.time { text-align: right; }
h3 { margin: 14px 0 8px; }
.people strong { color: #00694e; font-size: .8125rem; }
.people button { min-height: 40px; }
@media (max-width: 370px) {
  .intro { font-size: .75rem; }
  select { font-size: .8125rem; }
}
.candidate, .people button, .purpose button, .filters button { transition: background-color .18s, border-color .18s; }
</style>
