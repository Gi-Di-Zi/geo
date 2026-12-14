<script setup lang="ts">
import { arrivals } from '#shared/directions/arrivals'
import { boardKey, loadBoard } from '#shared/directions/boards'
import type { LiveData } from '#shared/directions/arrivals'
import type { Board } from '#shared/directions/network'

const props = defineProps<{ board: Board; compact?: boolean }>()
const key = computed(() => boardKey(props.board))
const info = shallowRef<LiveData>()
const rows = computed(() => info.value ? arrivals(props.board, info.value, props.compact) : [])
const pending = ref(false), failed = ref(false)

const stamp = computed(() => info.value && new Date(info.value.checked).toLocaleTimeString('ko-KR', {
  hour12: false, timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit',
}))

let generation = 0
let timer: ReturnType<typeof setTimeout> | undefined

function stop() {
  clearTimeout(timer)
  generation++
  pending.value = false
}

async function refresh(force = false) {
  stop()

  if (document.hidden) return
  const current = generation

  pending.value = true
  failed.value = false

  try {
    const data = await loadBoard(props.board, force)

    if (current === generation) info.value = data
  } catch {
    if (current !== generation) return
    failed.value = true
    info.value = undefined
  } finally {
    if (current === generation) {
      pending.value = false
      timer = setTimeout(refresh, 30000)
    }
  }
}

function restart() {
  info.value = undefined
  void refresh()
}

onMounted(() => {
  void refresh()
  document.addEventListener('visibilitychange', restart)
})

watch(key, restart)

onBeforeUnmount(() => {
  stop()
  document.removeEventListener('visibilitychange', restart)
})
</script>

<template>
  <div class="live">
    <div class="times" role="status">
      <span v-if="failed">실시간 정보 조회 실패</span>
      <span v-else-if="!info">도착 정보 조회 중…</span>
      <span v-else-if="!rows.length">도착 정보 없음</span>
      <div v-for="(row, i) in rows" :key="i" class="arrival">
        <span>{{ row.title }}</span>
        <b>{{ row.text }}</b>
      </div>
    </div>
    <button type="button" :disabled="pending" :title="stamp ? stamp + ' 기준 · 새로고침' : '새로고침'" :aria-label="(board.kind === 'rail' ? board.line : '버스') + ' 실시간 정보 새로고침'" @click="refresh(true)">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6m2-13v7h-7" /></svg>
    </button>
  </div>
</template>

<style scoped>
.live { display: flex; align-items: flex-start; gap: 4px; padding-inline: 4px; font: 500 .8125rem/1.45 var(--font); font-variant-numeric: tabular-nums; color: #496079; }
.times { min-width: 0; padding-block: 5px; }
.arrival { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; overflow-wrap: anywhere; }
.arrival + .arrival { margin-top: 4px; }
b { color: #00654c; white-space: nowrap; }
button { display: grid; place-content: center; background: transparent; border: 0; padding: 0; flex: none; width: 30px; height: 30px; color: inherit; cursor: pointer; }
button:hover { background: #e0eaf4; border-radius: 50%; }
svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
@media (prefers-reduced-motion: no-preference) {
  button:disabled svg { animation: spin .85s linear infinite; }
  @keyframes spin { to { transform: rotate(1turn); } }
}
</style>
