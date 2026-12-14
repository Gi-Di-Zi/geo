<script setup lang="ts">
import { legColor } from '#shared/directions/transit'
import type { Journey, Leg } from '#shared/directions/transit'
import { distanceText } from '#shared/directions/road'

defineProps<{ routes: Journey[]; selected: number; focus: number; transit: boolean }>()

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
  if (!transit) return distanceText(route.legs[0]!.distance)
  const walk = route.legs.filter(leg => leg.mode === 'walk')
  const transfers = route.legs.length - walk.length - 1
  const distance = walk.reduce((sum, leg) => sum + leg.distance, 0)

  return (transfers ? '환승 ' + transfers + '회' : '환승 없음') + ' · 도보 ' + distanceText(distance)
}
</script>

<template>
  <section v-if="routes[selected]" aria-label="탐색 결과" class="results">
    <button v-for="(route, i) in routes" :key="i" class="option" :aria-pressed="i === selected" @click="$emit('choose', i)">
      <b>약 {{ duration(route.seconds) }}</b>
      <span>{{ summary(route, transit) }}</span>
    </button>
    <ol>
      <li v-for="(leg, i) in routes[selected]?.legs" :key="i" :class="[leg.mode, { active: i === focus }]" :style="{ '--line': legColor(leg) }">
        <button class="segment" :aria-pressed="focus === i" @click="$emit('zoom', i)">
          <span class="label">{{ leg.label }}</span>
          <b>{{ duration(leg.seconds) }}</b>
          <span v-if="transit">{{ description(routes[selected]!.legs, i) }}</span>
          <small v-if="leg.wait">{{ i > 1 ? '대기·환승' : '대기' }} {{ duration(leg.wait) }} 포함 · {{ leg.via.length + 1 }}개 구간</small>
          <small v-else>{{ distanceText(leg.distance) }}</small>
        </button>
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
.option { display: flex; justify-content: space-between; flex-wrap: wrap; align-items: baseline; padding: 10px 12px; gap: 0 8px; border-bottom: 1px solid var(--rule); }
.option[aria-pressed=true] { background: #edf3ff; color: #1243a0; }
.option b { font-size: var(--fs-2); }
.option span, small, details { font-size: var(--fs-0); }
ol { list-style: none; padding: 4px 0 0 9px; margin: 12px 0 0; }
li { position: relative; padding: 0 0 14px 15px; border-left: 3px dotted var(--ink-2); }
li::before, li:last-child::after { content: ''; position: absolute; top: 0; left: -7px; width: 11px; height: 11px; border: 3px solid currentColor; border-radius: 50%; background: white; }
li:last-child::after { top: auto; bottom: 0; }
.rail, .car, .bike { color: var(--line); border-left: 3px solid currentColor; }
.bus { color: var(--line); border-left: 3px solid currentColor; }
.segment { display: grid; grid-template-columns: 1fr auto; column-gap: 6px; padding: 4px; line-height: 1.55; color: var(--ink); }
.label { font-weight: 700; }
.rail .label, .bus .label { color: var(--line); }
.segment span:not(.label), small { grid-column: 1/-1; }
small, details { color: var(--ink-2); }
details { margin-left: 4px; }
summary { cursor: pointer; color: var(--link); }
button:hover, .active { background: var(--paper); }
</style>
