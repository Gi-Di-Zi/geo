<script setup lang="ts">
import { readWorkbook, type Sheet } from '#shared/sheets'
import { decodeSpatial, fileLimit } from '#shared/spatial-quality'
import { LinkServiceError } from '#shared/link/delimited'
import { readCoordinateTable } from '#shared/spatial-file'
import { coordinateFile, groupAddresses, locationColumns, tableHeader, type AddressGroup } from '#shared/table-location'

const props = defineProps<{ source: File }>()
const emit = defineEmits<{ ready: [file?: File] }>()
const sheets = shallowRef<Sheet[]>([])
const selected = ref(0)
const current = computed(() => sheets.value[selected.value])
const excel = computed(() => /\.xlsx$/i.test(props.source.name))
const names = ref<string[]>([])
const mode = ref<'coordinates' | 'address'>('coordinates')
const x = ref(-1), y = ref(-1), address = ref(-1)
const groups = shallowRef<AddressGroup[]>([])
const error = ref('')
const loading = ref(false)
const version = ref(0)

watch(() => props.source, async source => {
  loading.value = true
  sheets.value = []
  names.value = []
  selected.value = 0
  error.value = ''

  try {
    if (excel.value) {
      const book = await readWorkbook(source)

      if (source === props.source) sheets.value = book
    } else {
      const data = readCoordinateTable(await decodeSpatial(source), fileLimit)

      if (source === props.source) sheets.value = [{ name: source.name, rows: [data.names, ...data.rows] }]
    }
  } catch (cause) {
    if (source !== props.source) return

    // 기존 CSV 처리 한도는 브라우저의 편집·검사 한도보다 크다.
    if (!excel.value && cause instanceof LinkServiceError && ['TOO_MANY_ROWS', 'TOO_MANY_COLUMNS'].includes(cause.code)) {
      emit('ready', source)

      return
    }

    error.value = cause instanceof Error ? cause.message : '표를 읽지 못했습니다.'
  } finally {
    if (source === props.source) loading.value = false
  }
}, { immediate: true })

watch(current, sheet => {
  names.value = []
  emit('ready')

  if (!sheet) return

  try {
    names.value = tableHeader(sheet.rows)
    const columns = locationColumns(names.value)

    x.value = columns.x
    y.value = columns.y
    address.value = columns.address
    mode.value = (columns.x < 0 || columns.y < 0) && columns.address >= 0 ? 'address' : 'coordinates'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '열 이름을 확인하세요.'
  }
})

function prepare(points?: Map<number, string[]>) {
  const sheet = current.value

  if (!sheet || !names.value.length) return
  error.value = ''
  emit('ready')

  try {
    if (mode.value === 'address' && !points) {
      if (!groups.value.some(group => group.query)) error.value = '사용할 수 있는 주소가 없습니다. 좌표 열을 선택하거나 직접 입력하세요.'

      return
    }

    const original = locationColumns(names.value)

    if (!excel.value && !points && x.value >= 0 && y.value >= 0 && x.value !== y.value && x.value === original.x && y.value === original.y) {
      emit('ready', props.source)
    } else {
      const title = excel.value ? props.source.name.slice(0, -5) + '-' + sheet.name + '.csv' : props.source.name

      emit('ready', coordinateFile(title, sheet.rows, x.value, y.value, points))
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '좌표 열을 확인하세요.'
  }
}

watch([names, mode, x, y, address], () => {
  groups.value = []
  version.value++

  if (!names.value.length || !current.value) return

  if (mode.value === 'address') {
    emit('ready')

    if (address.value < 0) {
      error.value = '주소 열을 선택하세요.'

      return
    }

    try {
      groups.value = groupAddresses(current.value.rows, address.value)
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '주소 열을 확인하세요.'

      return
    }
  }

  prepare()
})
</script>

<template>
  <div class="table">
    <p v-if="loading" class="small" role="status">표를 읽고 있습니다.</p>
    <template v-if="excel && sheets.length">
      <label>엑셀 시트
        <select v-model="selected">
          <option v-for="(sheet, i) in sheets" :key="i" :value="i">{{ sheet.name }}</option>
        </select>
      </label>
      <p class="small muted">첫 행은 열 이름입니다. 숨긴 시트·행·열은 제외하고 수식과 오류 셀은 빈칸으로 읽습니다.</p>
    </template>
    <template v-if="names.length">
      <label>위치 기준
        <select v-model="mode">
          <option value="coordinates">좌표 열 선택</option>
          <option value="address">주소로 위치 찾기</option>
        </select>
      </label>
      <div v-if="mode === 'coordinates'" class="pair">
        <label>경도 (X)
          <select v-model="x">
            <option :value="-1" disabled>열 선택</option>
            <option v-for="(name, i) in names" :key="i" :value="i">{{ name }}</option>
          </select>
        </label>
        <label>위도 (Y)
          <select v-model="y">
            <option :value="-1" disabled>열 선택</option>
            <option v-for="(name, i) in names" :key="i" :value="i">{{ name }}</option>
          </select>
        </label>
      </div>
      <template v-else>
        <label>주소 열
          <select v-model="address">
            <option :value="-1" disabled>열 선택</option>
            <option v-for="(name, i) in names" :key="i" :value="i">{{ name }}</option>
          </select>
        </label>
        <AddressRows v-if="groups.length" :key="version" :groups @change="prepare" />
      </template>
    </template>
    <p v-if="error" class="small problem" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.table, label { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
label { gap: 4px; font-weight: 600; }
.pair { display: grid; gap: 8px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
select { font: inherit; color: var(--ink); background: white; border: 1px solid #8998a7; border-radius: var(--r-control); padding: 8px; min-width: 0; min-height: 44px; }
.problem { color: #a3262e; overflow-wrap: anywhere; }
</style>
