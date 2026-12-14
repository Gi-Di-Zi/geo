<script setup lang="ts">
import { legColor } from '#shared/directions/transit'
import type { Journey, Leg } from '#shared/directions/transit'
import { distanceText } from '#shared/directions/road'

defineProps<{ routes: Journey[]; selected: number; focus: number; transit: boolean; title?: string }>()

defineEmits<{ choose: [index: number]; zoom: [index: number] }>()

function duration(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60))

  return minutes < 60 ? minutes + '분' : Math.floor(minutes / 60) + '시간 ' + minutes % 60 + '분'
}

function description(legs: Leg[], index: number) {
  const leg = legs[index]!
  const next = legs[index + 1]

  if (leg.mode !== 'walk') return leg.from.name + ' → ' + leg.to.name

  if (!next) return '도착지까지'

  const destination = leg.to.name + ' · ' + (next.line ?? '') + (next.mode === 'bus' ? '번 버스' : '')

  return destination + (index ? ' 환승' : ' 승차 위치까지')
}

function summary(route: Journey, transit: boolean) {
  if (!transit) {
    const { distance, climb } = route.legs[0]!

    return distanceText(distance) + (climb === undefined ? '' : ' · 누적 상승 ' + climb + 'm')
  }

  const walk = route.legs.filter(leg => leg.mode === 'walk')
  const transfers = Math.max(0, route.legs.length - walk.length - 1)
  const distance = walk.reduce((sum, leg) => sum + leg.distance, 0)

  return (transfers ? '환승 ' + transfers + '회' : '환승 없음') + ' · 도보 ' + distanceText(distance)
}
</script>

<template>
  <section v-if="routes[selected]" aria-label="탐색 결과" class="results">
    <h2 v-if="title">{{ title }}</h2>
    <h2 v-else>추천 경로 {{ routes.length }}개 <span>{{ routes.length > 1 ? '경로를 선택하세요' : '예상 소요 시간' }}</span></h2>
    <button v-for="(route, i) in routes" :key="i" class="option" :aria-pressed="i === selected" @click="$emit('choose', i)">
      <b>
        <span v-if="!title" class="number">{{ i + 1 }}</span>
        약 {{ duration(route.seconds) }}
      </b>
      <span v-if="route.criteria" class="criteria">{{ route.criteria.join(' · ') }}</span>
      <span v-if="!transit">{{ summary(route, transit) }}</span>
      <span v-if="transit" class="bar" aria-hidden="true">
        <i v-for="(leg, j) in route.legs" :key="j" :class="leg.mode" :style="{ flexGrow: leg.seconds, color: leg.mode === 'walk' ? '#d7dfe7' : legColor(leg) }" />
      </span>
      <span v-if="transit" class="line-names">
        <template v-for="(leg, j) in route.legs" :key="j">
          <strong v-if="leg.line" :style="{ '--line': legColor(leg) }">{{ leg.mode === 'bus' ? '버스 ' + leg.line + '번' : leg.line }}</strong>
        </template>
        <span class="stats">{{ summary(route, transit) }}</span>
      </span>
    </button>
    <h3 aria-live="polite">{{ title ? '상세 안내' : (selected + 1) + '번 경로 상세 안내' }}</h3>
    <ol :key="selected">
      <li v-for="(leg, i) in routes[selected]?.legs" :key="i" :class="[leg.mode, { active: i === focus }]" :style="{ '--line': legColor(leg) }">
        <button class="segment" :aria-pressed="focus === i" @click="$emit('zoom', i)">
          <span class="label">{{ leg.label }}</span>
          <b>{{ duration(leg.seconds) }}</b>
          <span v-if="transit">{{ description(routes[selected]!.legs, i) }}</span>
          <small v-if="leg.wait">{{ i > 1 ? '대기·환승' : '대기' }} {{ duration(leg.wait) }} 포함 · {{ leg.via.length + 1 }}개 구간</small>
          <small v-else>{{ distanceText(leg.distance) }}</small>
        </button>
        <ArrivalBoard v-if="leg.board" :board="leg.board" compact />
        <small v-else-if="leg.mode === 'rail' || leg.mode === 'bus'">실시간 정보 미제공</small>
        <details v-if="leg.via.length">
          <summary>{{ transit ? '경유 정류장' : '상세 안내' }} {{ leg.via.length }}개</summary>
          <p v-for="(stop, j) in leg.via" :key="j">{{ stop }}</p>
        </details>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.results { font-variant-numeric: tabular-nums; }
button { cursor: pointer; text-align: left; width: 100%; color: inherit; font: inherit; border: 0; background: transparent; }
.option { display: flex; justify-content: space-between; flex-wrap: wrap; align-items: baseline; line-height: 1.35; padding: 7px 10px; gap: 2px 6px; border: 1px solid #d6dfe9; border-radius: 12px; margin-top: 6px; }
.option[aria-pressed=true] { background: #f3f8ff; color: #1048bf; border-color: #2467df; box-shadow: inset 0 0 0 .5px #2467df; }
.option .criteria { color: #305a96; font-size: .8125rem; font-weight: 700; }
.line-names .stats { margin-left: auto; color: #4a617a; font-size: .8125rem; }
.option b { display: flex; gap: 7px; align-items: center; font-size: var(--fs-2); }
.option .number { display: grid; place-items: center; border-radius: 50%; min-width: 20px; height: 20px; color: #455871; background: #e7edf4; font-size: .75rem; }
.option[aria-pressed=true] .number { background: #1454c7; color: white; }
h3 { margin-top: 20px; font-size: .9375rem; }
.option span, small, details { font-size: var(--fs-0); }
h2 { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 4px; font-size: 1.05rem; }
h2 span { color: #536781; font-size: .8rem; font-weight: 500; }
.bar, .line-names { width: 100%; display: flex; align-items: center; }
.bar { gap: 2px; margin: 3px 0 2px; }
.bar i { min-width: 5px; border-top: 6px solid; border-radius: 4px; }
.bar .bus { border-top-style: dashed; border-radius: 0; }
.line-names { gap: 2px 6px; flex-wrap: wrap; }
.line-names strong + strong::before { content: '›'; margin-right: 6px; color: #64748b; }
ol { list-style: none; padding: 4px 0 0 9px; margin: 12px 0 0; }
li { position: relative; padding: 0 0 14px 15px; border-left: 3px dotted var(--ink-2); }
li::before, li:last-child::after { content: ''; position: absolute; top: 0; left: -7px; width: 11px; height: 11px; border: 3px solid currentColor; border-radius: 50%; background: white; }
li:last-child::after { top: auto; bottom: 0; }
li.rail, li.car, li.bike { color: var(--line); border-left: 3px solid currentColor; }
li.bus { color: var(--line); border-left: 3px dashed currentColor; }
li.bus::before, li.bus:last-child::after { border-radius: 2px; }
.segment { display: grid; grid-template-columns: 1fr auto; column-gap: 6px; padding: 4px; line-height: 1.55; color: var(--ink); }
.label { font-weight: 700; }
.line-names strong, .rail .label, .bus .label { color: color-mix(in srgb, var(--line) 68%, #081e36); }
.segment span:not(.label), small { grid-column: 1/-1; }
small, details { color: var(--ink-2); }
details { margin-left: 4px; }
summary { cursor: pointer; color: var(--link); }
button:hover, .active .segment { background: var(--paper); }
@media (prefers-reduced-motion: no-preference) {
  .option, .number { transition: background-color .15s, color .15s, border-color .15s; }
  ol { animation: reveal .23s ease-out; }
  @keyframes reveal { from { transform: translateY(6px); opacity: .45; } }
}
</style>
