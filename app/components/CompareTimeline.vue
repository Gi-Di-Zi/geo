<script setup lang="ts">
import { changesAt, summarizeIntervals, timelineExtent, type Frame } from '#shared/compare/timeline'

const props = defineProps<{ frames: Frame[]; basemap: boolean; tolerance: number; ignored: string[] }>()
const position = ref(props.frames.length > 2 ? 0 : 1)
const anchor = ref<'previous' | 'start'>('previous')
const playing = ref(false)
const last = computed(() => props.frames.length - 1)
const current = computed(() => props.frames[position.value]!)
const baseline = computed(() => position.value === 0 ? undefined : props.frames[anchor.value === 'start' ? 0 : position.value - 1])
const period = computed(() => ({ before: baseline.value?.label ?? '', after: current.value.label, ignored: props.ignored }))
const items = computed(() => changesAt(baseline.value, current.value, props.tolerance, props.ignored))
const bounds = computed(() => timelineExtent(props.frames))
const expanded = ref(false)

// 재생 중에는 현재 구간만 계산한다. 요약을 열거나 엑셀로 저장할 때 전체 구간을 집계한다.
const intervals = computed(() => summarizeIntervals(props.frames, anchor.value, props.tolerance, props.ignored))
const peak = computed(() => Math.max(1, ...intervals.value.map(row => row.counts.changed)))
const getIntervals = () => intervals.value
let timer: ReturnType<typeof setTimeout> | undefined

function pause() {
  playing.value = false
  clearTimeout(timer)
}

function seek(index: number) {
  pause()
  position.value = index
}

function advance() {
  position.value++

  if (position.value === last.value) pause()
  else timer = setTimeout(advance, 1800)
}

function play() {
  if (playing.value) return pause()

  if (position.value === last.value) position.value = 0
  playing.value = true
  timer = setTimeout(advance, 1800)
}

onBeforeUnmount(pause)
</script>

<template>
  <CompareResults :items :basemap :tolerance :period :bounds :series="frames.length > 2 ? getIntervals : undefined" @inspect="pause">
    <section class="timeline" aria-label="시계열 타임라인">
      <p v-if="ignored.length" class="small muted exclusions">비교 제외 열 · {{ ignored.join(', ') }}</p>
      <div class="caption">
        <div class="dates">
          <span v-if="baseline" class="muted">{{ baseline.label }} → </span>
          <span v-else class="muted">첫 시점 · </span>
          <strong>{{ current.label }}</strong>
        </div>
        <label v-if="frames.length > 2">비교 기준
          <select v-model="anchor" @change="pause">
            <option value="previous">직전 시점</option>
            <option value="start">첫 시점</option>
          </select>
        </label>
      </div>
      <div class="player">
        <div class="transport">
          <button class="btn" type="button" aria-label="이전 시점" :disabled="position === 0" @click="seek(position - 1)">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3h2v14H4zM16 3v14L7 10z" /></svg>
          </button>
          <button class="btn play" type="button" :aria-label="playing ? '일시 정지' : '재생'" @click="play">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path v-if="playing" d="M4 3h4v14H4zM12 3h4v14h-4z" />
              <path v-else d="M5 2l12 8-12 8z" />
            </svg>
          </button>
          <button class="btn" type="button" aria-label="다음 시점" :disabled="position === last" @click="seek(position + 1)">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M14 3h2v14h-2zM4 3v14l9-7z" /></svg>
          </button>
          <span class="count">{{ position + 1 }} / {{ frames.length }}</span>
        </div>
        <div class="track">
          <input v-model.number="position" type="range" min="0" :max="last" step="1" aria-label="시점 선택" :aria-valuetext="current.label" @input="pause">
          <div class="ticks">
            <button v-for="(frame, i) in frames" :key="i" type="button" :class="{ edge: i === 0 || i === last }"
              :title="frame.label" :aria-current="i === position ? 'step' : undefined" @click="seek(i)"><bdi>{{ frame.label }}</bdi></button>
          </div>
        </div>
      </div>
      <div v-if="frames.length > 2" class="overview">
        <button type="button" class="toggle" :aria-expanded="expanded" aria-controls="intervals" @click="pause(); expanded = !expanded">
          시점별 변화 요약 <span aria-hidden="true">{{ expanded ? '−' : '+' }}</span>
        </button>
        <div id="intervals" v-show="expanded">
          <p class="small muted">전체 자료 기준입니다. 막대 길이는 변경 건수에 비례합니다. 구간을 선택하면 해당 시점으로 이동합니다.</p>
          <ol v-if="expanded">
            <li v-for="(row, i) in intervals" :key="i">
              <button type="button" class="interval" :aria-current="position === i + 1 ? 'step' : undefined" @click="seek(i + 1)">
                <span>{{ row.before }} → {{ row.after }}</span>
                <strong>변경 {{ row.counts.changed.toLocaleString('ko-KR') }}건</strong>
                <span class="bar"><span :style="{ width: row.counts.changed / peak * 100 + '%' }" /></span>
                <span class="breakdown">
                  <span>추가 {{ row.counts.added }}</span>
                  <span>삭제 {{ row.counts.removed }}</span>
                  <span>위치·형상 {{ row.counts.moved }}</span>
                  <span>속성 {{ row.counts.edited }}</span>
                  <span>확인 필요 {{ row.counts.review }}</span>
                </span>
              </button>
            </li>
          </ol>
        </div>
      </div>
    </section>
  </CompareResults>
</template>

<style scoped>
.exclusions { margin-bottom: 8px; overflow-wrap: anywhere; }
.timeline { padding: 14px 18px; background: white; border: 1px solid var(--rule); border-radius: var(--r-tile); margin-bottom: 12px; }
.caption, .player, .transport, label, .btn { display: flex; align-items: center; }
.caption { justify-content: space-between; gap: 10px; }
.dates { min-width: 0; overflow-wrap: anywhere; }
.dates strong { color: #1649a4; font-size: var(--fs-2); }
label { flex: none; gap: 8px; font-size: var(--fs-0); }
select { min-height: 36px; padding: 4px 8px; background: white; color: var(--ink); border: 1px solid #8998a7; border-radius: var(--r-control); font: inherit; }
.player { gap: 24px; margin-top: 8px; }
.transport { gap: 5px; }
.btn { justify-content: center; padding: 0; width: 40px; height: 40px; }
.btn:disabled { opacity: .45; cursor: default; }
.btn.play { background: var(--link); color: white; border-color: var(--link); }
svg { width: 18px; fill: currentColor; }
.count { margin-left: 6px; font-size: var(--fs-0); font-variant-numeric: tabular-nums; white-space: nowrap; }
.track { flex: 1; min-width: 0; }
input { display: block; width: 100%; margin: 0; height: 30px; accent-color: var(--link); cursor: pointer; }
.ticks { display: flex; justify-content: space-between; gap: 4px; }
.ticks button { min-width: 0; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border: 0; background: transparent; color: var(--ink-2); padding: 2px; font: inherit; font-size: var(--fs-0); cursor: pointer; }
.ticks button[aria-current] { color: var(--link); font-weight: 700; }
.ticks:has(:nth-child(8)) button:not(.edge) { display: none; }
.overview { margin-top: 12px; border-top: 1px solid var(--rule); }
.overview button { width: 100%; border: 0; font: inherit; color: var(--ink); cursor: pointer; background: transparent; }
.overview .toggle { display: flex; align-items: center; justify-content: space-between; min-height: 44px; padding: 0; font-weight: 600; }
.toggle span, .interval strong { color: var(--link); }
.overview ol { max-height: 320px; overflow: auto; margin: 10px 0 0; padding: 0; list-style: none; }
.overview .interval { display: grid; grid-template-columns: 1fr auto; gap: 5px 12px; text-align: left; padding: 10px; font-size: var(--fs-0); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.interval:hover, .interval[aria-current] { background: var(--paper); }
.interval:focus-visible { outline-offset: -2px; }
.bar, .breakdown { grid-column: 1 / -1; color: var(--ink-2); }
.breakdown { display: flex; flex-wrap: wrap; gap: 2px 12px; }
.breakdown span { white-space: nowrap; }
.bar { background: var(--stage); }
.bar span { display: block; height: 5px; background: var(--link); }
@media (max-width: 700px) {
  .timeline { padding: 10px 12px; }
  .caption, .player { align-items: stretch; flex-direction: column; gap: 4px; }
  .dates strong { font-size: var(--fs-1); }
  label, .transport { justify-content: space-between; }
  .count { margin-left: auto; }
  /* 긴 파일명은 앞을 줄이고 끝의 날짜를 남긴다. 시점 이름 자체의 글 방향은 bdi가 유지한다. */
  .ticks button { direction: rtl; min-height: 36px; }
  .ticks:has(:nth-child(5)) button:not(.edge) { display: none; }
}
</style>
