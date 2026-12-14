<script setup lang="ts">
import { searchPlaces } from '#shared/directions/search'
import { addressQuery, locateAddress, searchAddresses } from '#shared/directions/addresses'
import type { Address } from '#shared/directions/addresses'
import type { Place } from '#shared/directions/network'

const props = defineProps<{ label: string; allowLocation?: boolean; placeholder?: string; locating?: boolean; selected?: Place; lookup?: (query: string) => Place[] }>()
const emit = defineEmits<{ choose: [place?: Place]; locate: []; typing: [value: boolean] }>()
const query = ref(props.selected?.name ?? '')
const open = ref(false), loading = ref(false), message = ref('')
const matches = ref<(Place | Address)[]>([])
const canClear = computed(() => Boolean(props.selected || loading.value || matches.value.length || message.value))
const address = computed(() => addressQuery(query.value))
const resolving = ref(false)
const input = ref<HTMLInputElement>()
const choices = ref<HTMLElement>()
const local = computed(() => address.value ? [] : props.lookup?.(query.value) ?? [])

const options = computed(() => {
  const term = query.value.trim()
  const exact = local.value.filter(item => item.name === term)

  return [...exact, ...matches.value, ...local.value.filter(item => !exact.includes(item))]
})

let request: AbortController | undefined

function dismiss() {
  request?.abort()
  resolving.value = false
  open.value = false
  loading.value = false
  message.value = ''
  matches.value = []
}

function set(place?: Place) {
  dismiss()
  query.value = place?.name ?? ''

  if (place) input.value?.blur()
  emit('choose', place)
}

function update() {
  dismiss()

  if (props.selected || props.locating) emit('choose')
  emit('typing', !!query.value.trim())
  open.value = true
}

function clearField() {
  set()
  input.value?.focus()
}

watch(() => props.selected, value => {
  if (!value && open.value) return
  dismiss()
  query.value = value?.name ?? ''
})

function activate() {
  if (!props.selected) open.value = true
}

async function choose(option: Place | Address) {
  if (loading.value) return

  if ('point' in option) {
    set(option)

    return
  }

  const current = new AbortController()

  request = current
  resolving.value = true
  message.value = ''
  loading.value = true

  try {
    const found = await locateAddress(option, AbortSignal.any([current.signal, AbortSignal.timeout(9000)]))

    if (current.signal.aborted) return

    if (found) set(found)
    else message.value = '이 주소의 건물 위치를 확인할 수 없습니다. 건물명으로 검색하거나 지도에 표시된 장소를 선택해 주세요.'
  } catch {
    if (!current.signal.aborted) message.value = '주소 위치를 불러오지 못했습니다. 다시 선택해 주세요.'
  } finally {
    if (current === request) {
      resolving.value = false
      loading.value = false
    }
  }
}

async function search() {
  const text = query.value.trim()

  if (!text || loading.value) return
  dismiss()
  open.value = true
  loading.value = true
  const current = new AbortController()

  request = current

  try {
    const signal = AbortSignal.any([current.signal, AbortSignal.timeout(8000)])
    const results = address.value ? await searchAddresses(address.value, signal) : await searchPlaces(text, signal)

    if (current.signal.aborted) return
    matches.value = results

    if (!results.length) message.value = address.value
      ? '일치하는 주소가 없습니다. 시·군·구와 건물번호 또는 지번을 확인해 주세요.'
      : '검색 결과가 없습니다. 다른 이름이나 지도에서 찾아보세요.'
  } catch {
    if (!current.signal.aborted) message.value = '검색에 연결할 수 없습니다. 잠시 뒤 다시 시도해 주세요.'
  } finally {
    if (current === request) loading.value = false
  }
}

function navigate(event: KeyboardEvent) {
  const buttons = Array.from(choices.value?.querySelectorAll('button') ?? [])
  const index = buttons.findIndex(button => button === document.activeElement)
  const next = buttons[index + (event.key === 'ArrowDown' ? 1 : -1)]

  if (next) next.focus()
  else input.value?.focus()
}

function leave(event: FocusEvent) {
  const root = event.currentTarget

  if (root instanceof HTMLElement && event.relatedTarget instanceof Node && root.contains(event.relatedTarget)) return
  dismiss()
}

onBeforeUnmount(dismiss)
</script>

<template>
  <form class="field" role="search" :aria-label="label + ' 검색'" @submit.prevent="search" @keydown.esc="dismiss(); input?.focus()" @keydown.down.prevent="navigate" @keydown.up.prevent="navigate" @focusout="leave">
    <label>
      <span>{{ label }}</span>
      <input ref="input" v-model="query" type="text" maxlength="100" autocomplete="off" enterkeyhint="search" :placeholder="locating ? '위치 확인 중…' : placeholder ?? '장소 · 주소'" :aria-description="selected?.shortName ? selected.detail : undefined" @focus="activate" @input="update">
      <span v-if="selected?.shortName" class="picked" aria-hidden="true">
        <strong>{{ selected.name }}</strong>
        <small>{{ selected.detail }}</small>
      </span>
    </label>
    <button v-if="allowLocation" type="button" class="locate" :aria-label="label + (label.startsWith('출발지 ') ? '에' : '지에') + ' 내 위치 사용'" :aria-busy="locating" title="내 위치" :disabled="locating" @mousedown.prevent @click="dismiss(); $emit('locate')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="3" /><path d="M12 1v3m0 16v3M1 12h3m16 0h3" /></svg>
    </button>
    <button :type="canClear ? 'button' : 'submit'" :aria-label="label + (canClear ? ' 지우기' : ' 장소 검색')" :aria-disabled="!canClear && !query.trim()" @mousedown.prevent @click.prevent="canClear ? clearField() : search()">
      <svg v-if="canClear" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
      <svg v-else viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" /></svg>
    </button>
    <div v-if="open && query.trim()" ref="choices" class="choices">
      <p v-if="loading || message" role="status">{{ loading ? (resolving ? '지도에서 주소 확인 중…' : '검색 중…') : message }}</p>
      <button v-for="p in options" :key="p.name + p.detail + ('point' in p ? p.point : p.postcode)" type="button" :aria-disabled="loading" @mousedown.prevent @click="choose(p)">
        <span v-if="'road' in p" class="address-type">{{ p.kind }}</span>
        <svg v-else-if="p.board?.kind === 'bus'" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="16" rx="3"/><path d="M4 12h16M7 16h1m8 0h1M7 19v2m10-2v2"/></svg>
        <svg v-else-if="p.board?.kind === 'rail'" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="15" rx="4"/><path d="M5 11h14M8 15h1m6 0h1M6 21l3-3m9 3-3-3"/></svg>
        <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22S4 14 4 10a8 8 0 1 1 16 0c0 4-8 12-8 12Z"/><circle cx="12" cy="10" r="2.5"/></svg>
        <strong>{{ p.name }}</strong><small v-if="p.detail">{{ p.detail }}</small>
      </button>
      <button v-if="!loading && !matches.length && !message" class="more" type="submit" @mousedown.prevent>‘{{ query }}’ 주소·장소 검색</button>
    </div>
  </form>
</template>

<style scoped>
.field { position: relative; display: flex; align-items: center; min-width: 0; background: var(--surface); border: 1px solid #ced8e3; border-radius: 10px; }
.field:focus-within { border-color: var(--link); box-shadow: inset 0 0 0 1px var(--link); }
label { flex: 1; min-width: 0; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 10px; padding-left: 12px; }
span { flex: none; color: var(--point, var(--link)); font-size: var(--fs-0); font-weight: 700; }
input { min-width: 0; width: 100%; height: 45px; caret-color: var(--link); color: var(--ink); font: inherit; background: transparent; border: 0; outline: none; text-overflow: ellipsis; }
input::placeholder { color: var(--ink-2); }
input, .picked { grid-area: 1 / 2; }
input:focus + .picked { display: none; }
.picked { position: relative; display: grid; align-self: stretch; align-content: center; gap: 2px; padding-block: 5px; overflow-wrap: anywhere; word-break: keep-all; color: var(--ink); font-size: .875rem; line-height: 1.3; background: var(--surface); pointer-events: none; }
.picked small { font-weight: 400; }
button { display: grid; place-items: center; min-width: 34px; min-height: 40px; padding: 0; background: transparent; color: var(--ink-2); border: 0; font: inherit; cursor: pointer; }
.field > button { min-width: 29px; min-height: 34px; border-radius: 7px; }
.field > button:last-of-type { margin-right: 3px; }
.field > button svg { width: 15px; height: 15px; }
.locate { display: flex; align-items: center; justify-content: center; gap: 4px; color: var(--link); }
.locate:disabled { opacity: .6; cursor: wait; }
button[aria-disabled=true] { opacity: .6; cursor: default; }
button:hover:enabled, .more { color: var(--link); background: var(--paper); }
svg { width: 18px; height: 18px; stroke: currentColor; fill: none; stroke-width: 2; stroke-linecap: round; }
.choices { position: absolute; inset: calc(100% + 5px) 0 auto; z-index: 8; max-height: min(280px, 36dvh); overscroll-behavior: contain; overflow: auto; background: white; box-shadow: 0 6px 22px #152a4430; border-radius: var(--r-control); }
.choices button, p { text-align: left; width: 100%; padding: 9px 12px; justify-items: start; font-size: var(--fs-0); overflow-wrap: anywhere; }
.choices button + button { border-top: 1px solid var(--rule); }
.choices button:focus-visible { outline-offset: -3px; }
small { font-size: .8125rem; color: var(--ink-2); }
.choices button:not(.more) { grid-template-columns: 27px minmax(0,1fr); row-gap: 2px; }
.choices button:has(.address-type) { grid-template-columns: 51px minmax(0,1fr); }
.address-type { grid-row: span 2; padding: 3px 5px; background: #edf4ff; color: #1249a6; border-radius: 4px; font-size: .75rem; }
.choices svg { grid-row: span 2; color: #4669a3; }
.choices strong { color: var(--ink); font-size: .9375rem; }
.choices { border: 1px solid #d9e1ed; }
@media (prefers-reduced-motion: no-preference) {
  .choices { animation: open .16s ease-out; }
  @keyframes open { from { opacity: .6; transform: translateY(-4px); } }
}
</style>
