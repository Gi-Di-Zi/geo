<script setup lang="ts">
import type { Output, ViewerId } from '#shared/types'
import { prepareFilePreview } from '~/utils/file-preview'

const props = defineProps<{
  file: File
  viewer: { id: ViewerId; name: string; dims: string }
  csv: boolean
  color: string
}>()

const { reset, move, camera } = useCamera()
const { basemap } = useBasemap()
const modal = ref<HTMLDialogElement>()
const url = ref('')
const loading = ref(false)
const failed = ref(false)
const output: Output = { id: 'preview', kind: 'geojson', path: '', label: '원본 도형', why: '위경도 도형 미리보기' }
let disposed = false

function release() {
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = ''
  failed.value = false
}

watch(() => props.file, release)

onBeforeUnmount(() => { disposed = true; release() })

async function open() {
  const file = props.file

  loading.value = true
  failed.value = false

  try {
    const source = await file.text()

    if (disposed || file !== props.file) return
    const preview = prepareFilePreview(source, props.csv)

    reset(preview.view)
    url.value = URL.createObjectURL(preview.blob)
    modal.value?.showModal()
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="preview">
    <button type="button" class="btn" :disabled="loading" @click="open">원본 미리보기 · {{ viewer.name }}</button>
    <p class="small muted">파일을 보내지 않고 위경도 도형만 표시합니다. 배경지도는 인터넷에서 불러옵니다.</p>
    <p v-if="failed" class="small warning" role="alert">미리보기에는 최대 1만 개의 2D 위경도 도형이 필요합니다. 좌표와 파일 형식을 확인하세요.</p>
    <dialog ref="modal" aria-label="원본 미리보기" @close="release">
      <header>
        <strong>{{ viewer.name }}</strong>
        <a v-if="basemap === 'osm'" class="small" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
        <button type="button" class="btn close" @click="modal?.close()">닫기</button>
      </header>
      <ViewerTile v-if="url" :meta="viewer" :path="url" :output :use="{ output: output.id }" :color :elsewhere="[]" active :selecting="false" />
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
.zoom { position: absolute; top: 50%; right: 10px; display: grid; gap: 4px; }
.zoom button { justify-content: center; min-width: 44px; min-height: 44px; font-size: 20px; }
</style>
