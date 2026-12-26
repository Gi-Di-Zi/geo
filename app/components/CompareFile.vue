<script setup lang="ts">
import { readDataset, type Dataset } from '#shared/compare/input'

const props = defineProps<{ label: string }>()
const file = defineModel<Dataset>()
const field = defineModel<string>('field', { required: true })
const loading = ref(false)
const error = ref('')
const over = ref(false)
const input = ref<HTMLInputElement>()

async function load(files: FileList | null) {
  over.value = false
  const selected = files?.[0]

  if (!selected || loading.value) return
  file.value = undefined
  field.value = ''
  error.value = ''

  if (files.length !== 1) {
    error.value = '파일을 하나씩 넣어 주세요.'

    return
  }

  loading.value = true

  try {
    const data = await readDataset(selected)
    const key = data.keys.find(option => /^(id|fid|objectid|gid|고유번호|식별자|GeoJSON 객체 ID)$/i.test(option.label))

    field.value = key?.value ?? ''
    file.value = data
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '파일을 읽지 못했습니다.'
  } finally {
    loading.value = false

    if (input.value) input.value.value = ''
  }
}
</script>

<template>
  <section class="file" :aria-label="label">
    <h2>{{ label }}</h2>
    <label class="drop" :class="{ over, loaded: file }" @dragover.prevent="over = true" @dragleave.self="over = false" @drop.prevent="load($event.dataTransfer?.files ?? null)">
      <input ref="input" class="sr-only" type="file" accept=".geojson,.json,.csv" :aria-label="label + ' 선택'" :disabled="loading" @change="load(input?.files ?? null)">
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M19 3H7a2 2 0 0 0-2 2v22a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V11zM19 3v8h8" />
        <path v-if="file" d="m11 19 3 3 7-7" />
        <path v-else d="M16 23V13m-4 4 4-4 4 4" />
      </svg>
      <strong>{{ loading ? '읽는 중…' : file?.name ?? '파일을 끌어 놓거나 선택하세요' }}</strong>
      <span class="small muted">{{ file ? file.rows.length.toLocaleString('ko-KR') + '개 항목' : 'GeoJSON · JSON · CSV' }}</span>
      <span class="btn">{{ file ? '다른 파일 선택' : '파일 선택' }}</span>
    </label>
    <p v-if="error" class="small problem" role="alert">{{ label }} · {{ error }}</p>
    <label v-if="file" class="key">
      <span>식별자</span>
      <select v-model="field" :aria-label="label + ' 식별자'">
        <option disabled value="">항목을 연결할 열 선택</option>
        <option v-for="option in file.keys" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
    </label>
  </section>
</template>

<style scoped>
.file { display: grid; gap: 12px; min-width: 0; align-content: start; }
h2 { font-size: var(--fs-2); }
.drop {
  display: grid; justify-items: center; align-content: center; gap: 6px; padding: 18px; min-height: 202px;
  text-align: center; border: 1.5px dashed #869aaf; border-radius: var(--r-tile); background: var(--paper); cursor: pointer;
}
.drop.loaded { background: #f0f6ff; border-style: solid; border-color: #a1bdec; }
.drop.over, .drop:hover, .drop:focus-within { background: #e7f0ff; border-color: var(--link); }
.drop:focus-within { outline: 2px solid var(--link); outline-offset: 2px; }
.drop > * { pointer-events: none; }
.drop svg { width: 34px; color: var(--link); margin-bottom: 4px; }
.drop strong, .problem { overflow-wrap: anywhere; }
.drop .btn { margin-top: 6px; }
.key { display: flex; align-items: center; gap: 12px; font-size: var(--fs-0); font-weight: 600; }
select { flex: 1; min-width: 0; height: 42px; padding: 0 10px; color: var(--ink); background: white; border: 1px solid var(--rule); border-radius: var(--r-control); font: inherit; }
.problem { color: #a3262e; }
@media (max-width: 660px) {
  .drop { min-height: 122px; gap: 3px 12px; grid-template-columns: auto minmax(0, 1fr); justify-items: start; text-align: left; padding: 12px; }
  .drop svg { grid-row: 1/4; align-self: center; width: 27px; }
  .drop .btn { margin-top: 3px; }
  .file { gap: 8px; }
  h2 { font-size: var(--fs-1); }
}
</style>
