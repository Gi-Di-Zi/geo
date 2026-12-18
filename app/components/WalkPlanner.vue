<script setup lang="ts">
import { checkSeoul } from '../utils/seoul-areas'
import type { Place } from '#shared/directions/network'
import { distanceText } from '#shared/directions/road'
import { nearbyLandmarks, walkCourses, type Course, type WalkPreference } from '#shared/directions/walk'
import { walkColors } from '../utils/walk-style'

const props = defineProps<{
  lookup?: (text: string) => Place[]
  locating?: number | 'start' | 'end'
  motion: boolean
  spots: Place[]
}>()

const emit = defineEmits<{ locate: [key: 'start' | 'end']; reset: []; directions: [to: Place, from: Place] }>()

const preferences = [
  { id: 'default', name: '기본' },
  { id: 'paved', name: '포장 보행로' },
  { id: 'jog', name: '러닝·조깅' },
] as const

const start = ref<Place>()
const waypoint = ref<Place>()
const timed = ref(true)
const minutes = ref<number | ''>(30)
const preference = ref<WalkPreference>('default')
const courses = shallowRef<Course[]>([])
const chosen = shallowRef<Course>()
const course = computed(() => chosen.value ?? courses.value[0])
const turn = computed(() => timed.value ? course.value?.turnaround : waypoint.value)
const active = computed(() => course.value?.journey)
const busy = ref(false)
const error = ref('')
const summary = ref<HTMLElement>()
let pending: AbortController | undefined
let recent: { key: string; until: number; list: Course[] } | undefined

function preview(item: Course) {
  const { path, turnIndex } = item.journey.legs[0]!
  const cos = Math.cos(path[0]![1] * Math.PI / 180)
  const xs = path.map(point => point[0] * cos), ys = path.map(point => -point[1])
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys)
  const scale = Math.min(58 / (right - left), 30 / (bottom - top))

  const points = path.map((_, i) => [
    (34 + (xs[i]! - (left + right) / 2) * scale).toFixed(1),
    (20 + (ys[i]! - (top + bottom) / 2) * scale).toFixed(1),
  ])

  const index = turnIndex!
  const angle = Math.atan2(ys[0]! - ys[index]!, xs[index]! - xs[0]!)
  const direction = ['동', '북동', '북', '북서', '서', '남서', '남', '남동'][(Math.round(angle * 4 / Math.PI) + 8) % 8]

  return {
    item, name: item.landmark?.name ?? direction + '쪽',
    out: points.slice(0, index + 1).join(' '), back: points.slice(index).join(' '),
    start: points[0]!, turn: points[index]!,
  }
}

const previews = computed(() => courses.value.map(preview))

function cancel() {
  pending?.abort()
  busy.value = false
}

function clear() {
  cancel()
  emit('reset')
  error.value = ''
  courses.value = []
  chosen.value = undefined
}

function assign(key: 'start' | 'end', place?: Place) {
  clear()

  if (key === 'start') start.value = place
  else {
    timed.value = false
    waypoint.value = place
  }
}

watch([timed, minutes, preference], () => {
  if (!timed.value && preference.value === 'interest') preference.value = 'default'
  clear()
}, { flush: 'sync' })

onDeactivated(cancel)

onBeforeUnmount(cancel)

// 출발지를 고른 직후에는 지도가 아직 이동 중일 수 있다.
async function waitForPlaces(origin: Place, duration: number, signal: AbortSignal) {
  const ready = () => nearbyLandmarks(origin, duration, props.spots).length > 0

  if (ready()) return
  const limit = AbortSignal.any([signal, AbortSignal.timeout(1600)])

  await new Promise<void>(resolve => {
    const unwatch = watch(ready, found => {
      if (found) done()
    })

    function done() {
      unwatch()
      limit.removeEventListener('abort', done)
      resolve()
    }

    limit.addEventListener('abort', done, { once: true })
  })
}

async function search() {
  clear()
  const origin = start.value
  const target = timed.value ? { minutes: Number(minutes.value) } : waypoint.value && { turn: waypoint.value }

  if (!origin || !target) {
    error.value = !origin ? '출발지를 검색하거나 내 위치를 선택해 주세요.' : '지나갈 반환점을 검색하거나 지도에서 장소를 선택해 주세요.'

    return
  }

  const request = new AbortController()
  const { signal } = request
  const key = JSON.stringify([origin.point, origin.name, target, preference.value])

  pending = request
  busy.value = true

  function show(list: Course[]) {
    if (signal.aborted) return
    courses.value = list

    nextTick(() => {
      if (signal.aborted) return
      summary.value?.focus({ preventScroll: true })
      summary.value?.scrollIntoView({ block: 'nearest', behavior: props.motion ? 'smooth' : 'instant' })
    })
  }

  try {
    const areas = await checkSeoul(target.turn ? [origin, target.turn] : [origin])

    if (signal.aborted) return

    if (recent?.key === key && recent.until > Date.now()) {
      show(recent.list)

      return
    }

    if (preference.value === 'interest' && target.minutes && target.minutes >= 10 && target.minutes <= 180) {
      await waitForPlaces(origin, target.minutes, signal)
    }

    const routes = await walkCourses(origin, target, preference.value, signal, { places: props.spots.filter(areas.inside) })
    const list = routes.filter(item => areas.inside(item.turnaround))

    if (!list.length) throw new Error('서울 안에 반환점이 있는 코스가 없어요. 시간을 줄이거나 반환점을 지정해 보세요.')

    if (signal.aborted) return
    show(list)
    recent = { key, until: Date.now() + 120000, list }
  } catch (reason) {
    if (signal.aborted) return
    error.value = reason instanceof Error && reason.name === 'Error'
      ? reason.message : '도보 경로 정보를 확인하지 못했어요. 출발지와 시간을 확인하고 다시 검색해 주세요.'
  } finally {
    if (request === pending) busy.value = false
  }
}

defineExpose({ assign, start, turn, active })
</script>

<template>
  <section class="strolling" aria-label="산책 코스 정하기">
    <div class="method" role="group" aria-label="코스 설정 방법">
      <button :aria-pressed="timed" @click="timed = true">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>시간으로
      </button>
      <button :aria-pressed="!timed" @click="timed = false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0"/></svg>반환점으로
      </button>
    </div>
    <PlaceField label="출발" :lookup="lookup" :selected="start" :locating="locating === 'start'" allow-location
      style="--point:#00694e" @locate="emit('locate', 'start')" @choose="assign('start', $event)" />
    <div v-if="timed" class="duration">
      <label>산책 시간 <span><input v-model.number="minutes" aria-label="산책 시간" type="number" min="10" max="180" step="1" inputmode="numeric" @keydown.enter.prevent="search">분</span></label>
      <div class="presets" role="group" aria-label="시간 빠른 선택">
        <button v-for="value in [15, 30, 45, 60]" :key="value" :aria-pressed="value === minutes" @click="minutes = value">{{ value }}분</button>
      </div>
    </div>
    <PlaceField v-else label="반환점" :lookup="lookup" :selected="turn" style="--point:#ba3023" @choose="assign('end', $event)" />
    <div class="preference" :class="{ timed }" role="group" aria-label="선호하는 길">
      <button v-for="item in preferences" :key="item.id" :aria-pressed="preference === item.id" @click="preference = item.id">{{ item.name }}</button>
      <button v-if="timed" :aria-pressed="preference === 'interest'" @click="preference = 'interest'">흥미로운 반환점</button>
    </div>
    <p v-if="preference === 'jog'" class="hint">계단과 오르막이 적은 보행로를 우선해요. 시간은 도보 기준이에요.</p>
    <p v-else-if="preference === 'paved'" class="hint">포장 재질이 확인된 보행로 비율이 높은 길을 우선해요.</p>
    <p v-else-if="preference === 'interest'" class="hint">도서관이나 공원처럼 둘러보거나 쉬어 갈 곳을 찾아요. 쉬는 시간은 제외해요.</p>
    <p v-else class="hint">{{ timed ? '한 바퀴 걸어 출발지로 돌아오는 코스를 찾아요.' : '반환점을 지나 다른 길로 돌아오는 코스를 우선해요.' }}</p>
    <button v-if="busy" class="search" @click="cancel"><span role="status">산책 코스 비교 중…</span> 취소</button>
    <button v-else class="search" @click="search">산책 코스 찾기</button>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <section v-if="course" ref="summary" class="results" aria-label="산책 코스 결과" tabindex="-1">
      <header><strong>코스 후보 {{ courses.length }}개</strong><span>선택하면 지도에 표시돼요</span></header>
      <div class="options" role="group" aria-label="코스 선택">
        <button v-for="(shape, i) in previews" :key="i" :aria-pressed="course === shape.item" @click="chosen = shape.item">
          <span class="number">{{ i + 1 }}코스</span>
          <svg viewBox="0 0 68 40" aria-hidden="true">
            <polyline :points="shape.out" :stroke="walkColors.out" />
            <polyline :points="shape.back" :stroke="walkColors.back" />
            <circle :cx="shape.start[0]" :cy="shape.start[1]" r="3.5" :fill="walkColors.out" />
            <circle :cx="shape.turn[0]" :cy="shape.turn[1]" r="3.5" fill="#ba3023" />
          </svg>
          <strong>{{ Math.round(shape.item.seconds / 60) }}분</strong>
          {{ distanceText(shape.item.distance) }}
          <span v-if="timed" :title="shape.name">{{ shape.name }}</span>
        </button>
      </div>
      <h3>{{ course.loop ? '순환 코스' : course.overlap > .9 ? '같은 길 왕복' : '일부 왕복' }}
        <span>도보 기준<template v-if="course.climb !== undefined"> · 누적 상승 {{ course.climb }}m</template></span>
      </h3>
      <p v-if="course.landmark" class="landmark"><strong>{{ course.landmark.name }}</strong> · {{ course.landmark.detail }}</p>
      <p class="stops"><template v-if="!timed || course.landmark">{{ start?.name }} → {{ turn?.name }} → {{ start?.name }} 복귀</template><template v-else>{{ start?.name }} 출발 · {{ minutes }}분 목표 · {{ previews[courses.indexOf(course)]?.name }} 반환점</template></p>
      <button v-if="turn && start" class="search" @click="emit('directions', turn, start)">반환점까지 길찾기</button>
      <p v-if="course.offset > 15 || course.turnOffset > 15" class="hint">
        <span v-if="course.offset > 15">출발지에서 {{ course.offset }}m 떨어진 길에서 시작해요. </span>
        <span v-if="course.turnOffset > 15">반환점에서 {{ course.turnOffset }}m 떨어진 길을 지나가요.</span>
      </p>
      <p v-if="course.surface" class="stats">보행로 {{ course.surface.foot }}% · 포장 보행로 {{ course.surface.paved }}% · 계단 {{ course.surface.stairs }}m</p>
      <p v-else class="hint">이 코스에는 보행로와 노면을 비교할 자료가 부족해요.</p>
      <details :key="courses.indexOf(course)">
        <summary>코스 선정 기준</summary>
        <p>예상 시간은 보행 속도와 신호 대기에 따라 달라져요. {{ timed ? '목표 시간의 ±20% 안에서 같은 길을 덜 지나는 경로를 비교해요.' : '반환점까지 걸어간 뒤 출발지로 돌아오는 전체 시간이에요.' }}</p>
        <p v-if="timed && !course.landmark">출발지에서 가장 멀리 떨어진 코스 지점을 반환점으로 표시해요.</p>
        <p v-if="course.surface">전체 거리의 {{ course.surface.unknown }}%는 노면 정보가 없어요. 포장 보행로는 지도에 포장 재질이 기록된 보행로가 전체 거리에서 차지하는 비율이에요. 실제 관리 상태는 다를 수 있어요.</p>
        <p>이 코스에서 같은 길을 다시 걷는 왕복 구간은 전체 거리의 약 {{ Math.round(course.overlap * 100) }}%예요.</p>
        <p v-if="course.landmark">출발지 주변 지도에 이름이 있는 문화 시설, 공원, 쉼터와 카페 중에서 골랐어요. 운영 시간과 이용 조건은 방문 전에 확인해 주세요.</p>
        <p>러닝·조깅은 보행로 비율과 계단 거리, 거리 대비 오르막을 비교해요.</p>
      </details>
      <details v-if="course.journey.legs[0]?.via.length" :key="'guide' + courses.indexOf(course)">
        <summary>도보 길 안내</summary>
        <ol><li v-for="(step, i) in course.journey.legs[0]?.via" :key="i">{{ step }}</li></ol>
      </details>
    </section>
    <p class="provider">경로 검색 시 출발지와 경유지 좌표를 <a href="https://brouter.de/privacypolicy.html" target="_blank" rel="noopener noreferrer">BRouter</a>와 <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener noreferrer">FOSSGIS</a>로 보냅니다. <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener noreferrer">지도 오류 신고</a></p>
  </section>
</template>

<style scoped>
.strolling { display: grid; gap: 9px; color: var(--ink); font-size: .875rem; font-variant-numeric: tabular-nums; }
button { min-height: 34px; border: 0; background: transparent; font: 600 .875rem/1.4 var(--font); color: #45576e; border-radius: 8px; padding: 0 4px; cursor: pointer; transition: color .16s, background-color .16s, box-shadow .16s; }
button:hover { color: #104ebb; background: #f0f5fc; }
button[aria-pressed=true] { background: #e9f1ff; color: #104ebb; }
.method, .presets, .preference, .options { display: grid; grid-auto-columns: 1fr; grid-auto-flow: column; gap: 4px; }
.method { background: #f0f3f8; border-radius: 10px; padding: 3px; }
.method button { display: flex; align-items: center; justify-content: center; gap: 6px; }
.method button[aria-pressed=true] { background: white; box-shadow: 0 1px 4px #12345226; }
svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.duration { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-block: 3px; }
.duration label, .duration span { display: flex; align-items: center; gap: 6px; font-weight: 600; }
.duration span { gap: 2px; border: 1px solid #bcc9d9; padding-right: 6px; border-radius: 8px; }
.duration input { width: 50px; height: 34px; padding: 0; text-align: center; font: 700 1rem var(--font); color: var(--blue); background: transparent; border: 0; border-radius: 8px; }
.presets { flex: 1 0 190px; }
.presets button { font-size: .8125rem; }
.preference { grid-template-columns: .65fr 1fr 1fr; border-top: 1px solid var(--rule); padding-top: 9px; }
.preference.timed { grid-auto-flow: row; grid-template-columns: 1fr 1fr; }
.preference button { font-size: .8125rem; }
p { margin: 0; overflow-wrap: anywhere; }
.hint, .provider, details, .stats { color: #52647a; font-size: .8125rem; line-height: 1.55; word-break: keep-all; }
.search { min-height: 40px; background: var(--blue); color: white; font-size: .9375rem; }
.search:hover { background: #134cb0; color: white; }
.search span { margin-right: 10px; }
.error { color: #a92a1f; }
.results { display: grid; gap: 8px; margin-top: 4px; padding: 12px 0 3px; border-top: 1px solid var(--rule); animation: arrive .22s var(--ease); }
.results:focus { outline: none; }
.results header { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.results header span { color: #52647a; font-size: .75rem; }
.options { gap: 6px; grid-auto-columns: minmax(0, 1fr); }
.options button { min-width: 0; font-size: .8125rem; padding: 6px 3px; border: 1px solid var(--rule); }
.options button[aria-pressed=true] { border-color: var(--blue); box-shadow: inset 0 0 0 1px var(--blue); }
.options svg { display: block; margin: 3px auto; width: 68px; height: 40px; stroke: none; stroke-width: 2.4; }
.options circle { stroke: white; stroke-width: 1.2; }
.options strong { display: block; font-size: 1.0625rem; }
.options span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.options .number { font-weight: 700; }
.landmark { color: #9f3127; }
h3 { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; margin: 4px 0 0; font-size: .9375rem; }
h3 span { font-size: .8125rem; font-weight: 500; color: #52647a; }
.stops { font-weight: 600; line-height: 1.5; }
summary { color: var(--blue); font-weight: 600; cursor: pointer; padding: 4px 0; }
details p, ol { margin-top: 6px; }
ol { max-height: 168px; overflow-y: auto; padding-left: 26px; }
.provider { font-size: .75rem; }
.provider a { color: #41556e; text-decoration: underline; }
@keyframes arrive { from { opacity: .2; transform: translateY(6px); } }
</style>
