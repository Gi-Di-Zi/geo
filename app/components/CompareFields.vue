<script setup lang="ts">
import type { TimelineFile } from '#shared/compare/timeline'

const props = defineProps<{ files: TimelineFile[]; timeField: string }>()
const ignored = defineModel<string[]>({ required: true })

const names = computed(() => {
  const fields = new Set<string>()

  for (const file of props.files) {
    for (const entry of file.data.rows) {
      for (const name of entry.fields.keys()) {
        const key = 'p:' + name

        if (key !== file.field && key !== props.timeField) fields.add(name)
      }
    }
  }

  return [...fields]
})

// 명시적인 기준일 열만 추천한다. 일반 날짜와 영업 정보는 기본 비교 대상이다.
const suggested = computed(() => names.value.filter(name => /^(데이터기준일자?|자료기준일자?|최종수정일시|updated_at)$/i.test(name.replaceAll(' ', ''))))

watch(names, list => { ignored.value = ignored.value.filter(name => list.includes(name)) })
</script>

<template>
  <details v-if="names.length" class="fields">
    <summary>비교할 속성 · {{ names.length - ignored.length }}개 선택 <span v-if="suggested.length && !ignored.length">기준일·수정일 제외 가능</span></summary>
    <p class="small muted">체크를 해제한 열은 변경 건수에서 제외합니다. 원본 값은 상세 보기와 내려받은 결과에 남습니다.</p>
    <div class="actions">
      <button v-if="suggested.length" type="button" class="btn" @click="ignored = [...new Set([...ignored, ...suggested])]">기준일·수정일 제외</button>
      <button class="btn" type="button" @click="ignored = []">모두 선택</button>
      <button class="btn" type="button" @click="ignored = [...names]">모두 해제</button>
    </div>
    <div class="columns">
      <label v-for="name in names" :key="name">
        <input type="checkbox" :checked="!ignored.includes(name)" @change="ignored = ignored.includes(name) ? ignored.filter(item => item !== name) : [...ignored, name]">
        <span>{{ name }}</span>
      </label>
    </div>
  </details>
</template>

<style scoped>
.fields { border-top: 1px solid var(--rule); padding: 16px 0; }
summary { cursor: pointer; font-weight: 650; }
summary span { display: inline-block; color: var(--link); font-size: var(--fs-0); }
.actions { display: flex; gap: 8px; flex-wrap: wrap; margin-block: 12px; }
p { margin-top: 10px; }
.columns { display: grid; gap: 4px 12px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); max-height: 16rem; overflow: auto; }
label { display: flex; align-items: center; gap: 8px; min-height: 38px; overflow-wrap: anywhere; }
input { accent-color: var(--link); flex: none; }
</style>
