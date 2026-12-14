<script setup lang="ts">
import { arrivals, boardKey, liveData } from '#shared/directions/arrivals'
import type { LiveData } from '#shared/directions/arrivals'
import type { Board } from '#shared/directions/network'

const props = defineProps<{ board: Board }>()
const base = useRuntimeConfig().app.baseURL
const key = computed(() => boardKey(props.board))
const info = shallowRef<LiveData>()
const rows = computed(() => info.value ? arrivals(props.board, info.value) : [])
const pending = ref(false), failed = ref(false)

const stamp = computed(() => info.value && new Date(info.value.checked).toLocaleTimeString('ko-KR', {
  hour12: false, timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', second: '2-digit',
}))

let request: AbortController | undefined
let timer: ReturnType<typeof setTimeout> | undefined

function stop() {
  clearTimeout(timer)
  request?.abort()
  pending.value = false
}

async function refresh() {
  stop()

  if (document.hidden) return
  const current = new AbortController()

  request = current
  pending.value = true
  failed.value = false

  try {
    const response = await fetch(base + 'api/transit/arrivals?' + key.value, {
      signal: AbortSignal.any([current.signal, AbortSignal.timeout(8000)]),
    })

    if (!response.ok) throw new Error('조회 실패')
    const data = liveData.parse(await response.json())

    if (!current.signal.aborted) info.value = data
  } catch {
    if (current.signal.aborted) return
    failed.value = true
    info.value = undefined
  } finally {
    if (!current.signal.aborted) {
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
    <div class="stamp">
      <strong><i v-if="rows.length" />{{ board.kind === 'rail' ? board.line + ' 열차 위치' : '버스 도착' }}</strong>
      <time v-if="stamp">{{ stamp }} 기준</time>
      <button type="button" :disabled="pending" :aria-label="(board.kind === 'rail' ? board.line : '버스') + ' 실시간 정보 새로고침'" @click="refresh">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6m2-13v7h-7" /></svg>
      </button>
    </div>
    <p v-if="failed" role="status">실시간 정보를 받지 못했습니다. 다시 시도해 주세요.</p>
    <p v-else-if="!info">실시간 정보 조회 중…</p>
    <p v-else-if="!rows.length">현재 표시할 {{ board.kind === 'rail' ? '주변 열차가' : '도착 정보가' }} 없습니다.</p>
    <div v-for="(row, i) in rows" :key="i" class="arrival"><span>{{ row.title }}</span><b>{{ row.text }}</b></div>
  </div>
</template>

<style scoped>
.live { font: 500 .8125rem/1.55 var(--font); font-variant-numeric: tabular-nums; color: #354960; padding: 5px 10px 9px; background: #f0f5f9; border-radius: 10px; margin: 5px 0; }
.stamp, .arrival { display: flex; gap: 2px 8px; align-items: center; flex-wrap: wrap; }
.stamp strong { font-weight: 700; margin-right: auto; }
i { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #00805e; margin-right: 5px; vertical-align: 1px; }
button { display: grid; place-content: center; background: transparent; border: 0; padding: 0; width: 32px; height: 32px; color: inherit; cursor: pointer; }
button:hover { background: #e0eaf4; border-radius: 50%; }
svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
time { font-size: .75rem; color: #4b5d72; }
.arrival { justify-content: space-between; padding-block: 3px; overflow-wrap: anywhere; }
.arrival + .arrival { border-top: 1px solid #dfe6ee; }
b { color: #00614c; font-size: .875rem; }
@media (prefers-reduced-motion: no-preference) {
  button:disabled svg { animation: spin .85s linear infinite; }
  @keyframes spin { to { transform: rotate(1turn); } }
}
</style>
