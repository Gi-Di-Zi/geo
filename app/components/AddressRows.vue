<script setup lang="ts">
import { findPoint, type AddressGroup } from '#shared/table-location'

const props = defineProps<{ groups: AddressGroup[] }>()
const emit = defineEmits<{ change: [points?: Map<number, string[]>] }>()
const groups = ref(props.groups.map(group => ({ ...group })))
const pending = computed(() => groups.value.filter(group => group.query && !group.longitude && !group.latitude))
const active = ref(false)
const progress = ref('')
const editing = ref<number>()
let controller: AbortController | undefined

function update() {
  const points = new Map<number, string[]>()

  for (const group of groups.value) {
    if (!group.longitude && !group.latitude) continue

    for (const row of group.rows) points.set(row, [group.longitude, group.latitude])
  }

  emit('change', points.size ? points : undefined)
}

function stop() {
  controller?.abort()
}

onBeforeUnmount(stop)

async function lookup() {
  const list = pending.value

  if (!list.length || active.value) return
  controller = new AbortController()
  const { signal } = controller

  active.value = true
  emit('change')

  for (const [i, group] of list.entries()) {
    if (!group.query || signal.aborted) break
    progress.value = (i + 1) + ' / ' + list.length + ' 조회 중'

    try {
      const found = await findPoint(group.query, AbortSignal.any([signal, AbortSignal.timeout(12000)]))

      if (signal.aborted) break

      if (found) {
        group.longitude = String(found.point[0])
        group.latitude = String(found.point[1])
        group.status = found.name
      } else group.status = '일치하는 건물 확인 필요'
    } catch {
      if (signal.aborted) break
      group.status = '조회 실패 · 다시 시도하거나 직접 입력하세요.'
    }

    if (i + 1 < list.length) await new Promise(resolve => setTimeout(resolve, 1100))
  }

  progress.value = signal.aborted ? '조회 중지' : '조회 완료 · 좌표를 확인하세요.'
  active.value = false
  update()
}

function correct(group: AddressGroup) {
  group.status = '직접 입력'
  update()
}
</script>

<template>
  <div class="addresses">
    <p v-if="pending.length" class="small">아래 검색어를 확인하세요. ‘주소 조회’를 누르면 건물·지번 번호까지 POESIS에, 일치하는 도로명주소를 Photon에 보냅니다. 민감한 주소는 조회하지 마세요.</p>
    <div class="actions">
      <button v-if="active" class="btn" type="button" @click="stop">조회 중지</button>
      <button v-else-if="pending.length" class="btn lookup" type="button" @click="lookup">주소 조회 · {{ pending.length }}건</button>
      <span class="small" role="status">{{ progress }}</span>
    </div>
    <ol>
      <li v-for="(group, i) in groups" :key="i">
        <div class="actions">
          <strong>{{ group.query?.text ?? (group.rows[0]! + 1) + '행 · 검색어 없음' }}</strong>
          <span v-if="group.rows.length > 1">{{ group.rows.length }}개 행</span>
          <button class="btn" type="button" :aria-expanded="editing === i" :disabled="active" @click="editing = editing === i ? undefined : i">
            {{ editing === i ? '접기' : group.longitude ? '좌표 수정' : '직접 입력' }}
          </button>
        </div>
        <p v-if="group.status" class="muted">{{ group.status }}</p>
        <div v-if="editing === i" class="fields" @input="correct(group)">
          <label>경도<input v-model.trim="group.longitude" :disabled="active" inputmode="decimal" maxlength="24"></label>
          <label>위도<input v-model.trim="group.latitude" :disabled="active" inputmode="decimal" maxlength="24"></label>
        </div>
        <p v-else-if="group.longitude || group.latitude">경도 {{ group.longitude }} · 위도 {{ group.latitude }}</p>
      </li>
    </ol>
    <p class="small muted">같은 검색어는 좌표를 공유합니다. 확인되지 않은 행은 좌표를 비워 둡니다. 직접 입력하면 외부 조회 없이 반영됩니다.</p>
  </div>
</template>

<style scoped>
.addresses { display: grid; gap: 10px; min-width: 0; }
.actions { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.btn { min-height: 40px; }
.lookup { background: var(--link); color: white; }
ol { margin: 0; padding: 0; list-style: none; max-height: 22rem; overflow: auto; }
li { border-top: 1px solid var(--rule); padding-block: 8px; overflow-wrap: anywhere; font-size: var(--fs-0); }
li .btn { margin-left: auto; }
.fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
input { display: block; width: 100%; padding: 8px; min-height: 44px; border: 1px solid #8998a7; border-radius: var(--r-control); font: inherit; }
</style>
