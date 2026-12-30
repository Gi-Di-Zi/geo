<script setup lang="ts">
import type { Output, ViewerId } from '#shared/types'
import type { Entry } from '#shared/spatial-quality'
import { prepareFilePreview } from '~/utils/file-preview'

const props = defineProps<{
  rows: Entry[]
  viewer: { id: ViewerId; name: string; dims: string }
  partial: boolean
  color: string
}>()

const { reset, move, camera } = useCamera()
const { basemap } = useBasemap()
const modal = ref<HTMLDialogElement>()
const url = ref('')
const failed = ref(false)
const previewColor = ref('')

const palette = [
  { label: '기본', value: '' },
  { label: '파랑', value: '#165bdc' },
  { label: '빨강', value: '#da2525' },
  { label: '초록', value: '#007a50' },
  { label: '보라', value: '#843cca' },
  { label: '검정', value: '#15202b' },
]

const output: Output = { id: 'preview', kind: 'geojson', path: '', label: '원본 도형', why: '위경도 도형 미리보기' }

function release() {
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = ''
  failed.value = false
}

watch(() => props.rows, () => { modal.value?.close(); release() })

onBeforeUnmount(release)

function open() {
  failed.value = false

  try {
    const preview = prepareFilePreview(props.rows)

    if (preview.view.basemap === 'osm') basemap.value = 'osm'
    reset(preview.view)
    url.value = URL.createObjectURL(preview.blob)
    modal.value?.showModal()
  } catch {
    failed.value = true
  }
}
</script>

<template>
  <div class="preview">
    <button type="button" class="btn" @click="open">{{ partial ? '정상 항목 미리보기' : '원본 미리보기' }} · {{ viewer.name }}</button>
    <p class="small muted">파일을 보내지 않고 위경도 도형만 표시합니다. 배경지도는 인터넷에서 불러옵니다.</p>
    <p v-if="failed" class="small warning" role="alert">미리보기에는 최대 1만 개의 2D 위경도 도형이 필요합니다. 좌표와 파일 형식을 확인하세요.</p>
    <dialog ref="modal" :aria-label="partial ? '정상 항목 미리보기' : '원본 미리보기'" @close="release">
      <header>
        <strong>{{ viewer.name }}</strong>
        <label class="paint small">
          미리보기 색상
          <select v-model="previewColor">
            <option v-for="choice in palette" :key="choice.value" :value="choice.value">{{ choice.label }}</option>
          </select>
        </label>
        <a v-if="basemap === 'osm'" class="small" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
        <button type="button" class="btn close" @click="modal?.close()">닫기</button>
      </header>
      <ViewerTile v-if="url" :key="previewColor" :meta="viewer" :path="url" :output :use="{ output: output.id }" :color="previewColor || color" :elsewhere="[]" active :selecting="false" />
      <div class="zoom">
        <button type="button" class="btn" aria-label="확대" @click="move({ zoom: Math.min(19, camera.zoom + 1) })">+</button>
        <button type="button" class="btn" aria-label="축소" @click="move({ zoom: Math.max(0, camera.zoom - 1) })">−</button>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.preview { display: grid; gap: 6px; }
.preview > button { justify-content: center; min-height: 44px; }
.warning { color: #8a5300; }
dialog {
  width: min(90rem, 96vw); height: 90dvh; padding: 0; border: 0; border-radius: var(--r-panel);
  color: var(--ink); background: var(--surface);
}
dialog[open] { display: grid; grid-template-rows: auto minmax(0, 1fr); }
dialog::backdrop { background: rgb(15 26 34 / 50%); }
header { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 8px 12px; }
.close { margin-left: auto; }
.paint { display: flex; align-items: center; gap: 8px; }
select { padding: 6px 8px; font: inherit; min-height: 40px; background: white; border: 1px solid var(--rule); border-radius: var(--r-control); color: var(--ink); }
@media (max-width: 600px) {
  .paint { order: 3; }
  header a { order: 4; }
}
.zoom { position: absolute; top: 50%; right: 10px; display: grid; gap: 4px; }
.zoom button { justify-content: center; min-width: 44px; min-height: 44px; font-size: 20px; }
</style>
