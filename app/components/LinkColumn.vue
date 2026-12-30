<script setup lang="ts">
import { readTableSheets, type Sheet } from '#shared/sheets'
import { fileLimit } from '#shared/spatial-quality'
import { maxAddresses, tableHeader } from '#shared/table-location'

const emit = defineEmits<{ accept: [values: string[]]; cancel: [] }>()
const sheets = shallowRef<Sheet[]>([])
const selected = ref(0), column = ref(-1)
const current = computed(() => sheets.value[selected.value])
const names = ref<string[]>([])
const error = ref(''), loading = ref(false)

async function open(event: Event) {
  const file = event.target instanceof HTMLInputElement ? event.target.files?.[0] : undefined

  sheets.value = []
  selected.value = 0
  error.value = ''

  if (!file) return

  if (!/\.(xlsx|csv)$/i.test(file.name) || !file.size || file.size > fileLimit) {
    error.value = '비어 있지 않은 2MiB 이하의 .xlsx 또는 .csv 파일을 선택하세요.'

    return
  }

  loading.value = true

  try {
    sheets.value = await readTableSheets(file)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '표를 읽지 못했습니다.'
  } finally {
    loading.value = false
  }
}

watch(current, sheet => {
  names.value = []
  column.value = -1

  if (!sheet) return

  try {
    error.value = ''
    names.value = tableHeader(sheet.rows)
    column.value = names.value.findIndex(name => /주소$|코드$|^(pnu|address|우편번호)$/i.test(name))
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '열 이름을 확인하세요.'
  }
})

const preview = computed(() => {
  const sheet = current.value
  const index = column.value
  const values: string[] = []
  const invalid = (message: string) => ({ values: [], message })

  if (!sheet || !names.value[index]) return invalid('')

  if (sheet.impreciseColumns?.includes(index)) return invalid('긴 숫자의 뒷자리가 바뀌었을 수 있습니다. 원본 코드를 텍스트로 다시 입력한 뒤 가져오세요.')

  for (const [i, row] of sheet.rows.entries()) {
    if (i === 0 || row.every(cell => !cell.trim())) continue

    if (row.length !== names.value.length) return invalid((i + 1) + '행의 열 수가 첫 행과 다릅니다.')

    const value = row[index]?.trim()

    if (!value) continue

    if (/[\r\n\t]/.test(value) || value.length > 2000) return invalid((i + 1) + '행을 확인하세요. 셀마다 탭이나 줄바꿈 없이 2,000자까지 입력하세요.')
    values.push(value)

    if (values.length > maxAddresses) return invalid('한 번에 ' + maxAddresses + '개까지 찾을 수 있습니다. 행을 나눠서 가져오세요.')
  }

  return { values, message: values.length ? '' : '이 열에 가져올 값이 없습니다.' }
})
</script>

<template>
  <div class="column-import">
    <label>엑셀·CSV 파일 선택
      <input type="file" accept=".xlsx,.csv" :disabled="loading" @change="open">
    </label>
    <p>첫 행에 열 이름이 있는 2MiB 이하의 파일을 선택하세요. PNU와 우편번호는 텍스트로 저장하세요.</p>
    <p v-if="loading" role="status">파일을 읽고 있습니다…</p>
    <label v-if="sheets.length > 1">시트
      <select v-model.number="selected" aria-label="시트">
        <option v-for="(sheet, i) in sheets" :key="i" :value="i">{{ sheet.name }}</option>
      </select>
    </label>
    <label v-if="names.length">주소·코드 열
      <select v-model.number="column" aria-label="주소·코드 열">
        <option :value="-1" disabled>열 선택</option>
        <option v-for="(name, i) in names" :key="i" :value="i">{{ name }}</option>
      </select>
    </label>
    <p v-if="error || preview.message" role="alert">{{ error || preview.message }}</p>
    <p>파일은 기기에서만 읽습니다. 빈칸과 수식을 건너뛰고 중복은 유지합니다. ‘검색’을 눌러야 입력란의 값이 전송됩니다.</p>
    <ol v-if="preview.values.length" aria-label="가져올 값" tabindex="0">
      <li v-for="(value, i) in preview.values" :key="i">{{ value }}</li>
    </ol>
    <div class="actions">
      <button type="button" class="btn primary" :disabled="!preview.values.length" @click="emit('accept', preview.values)">{{ preview.values.length ? preview.values.length + '개 ' : '' }}입력란에 넣기</button>
      <button type="button" class="btn" @click="emit('cancel')">취소</button>
    </div>
  </div>
</template>

<style scoped>
.column-import, label { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
input, select { width: 100%; min-width: 0; padding: 10px; border: 1px solid var(--rule); border-radius: var(--r-control); background: var(--surface); color: var(--ink); font: inherit; }
p { color: var(--ink-2); font-size: var(--fs-0); }
[role=alert] { color: #a3251b; }
ol { overflow: auto; max-height: 14rem; padding: 10px 12px 10px 40px; border-block: 1px solid var(--rule); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
