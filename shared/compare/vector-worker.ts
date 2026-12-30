import wasm from 'sql.js/dist/sql-wasm-browser.wasm?url'
import { vectorLayers } from './vector.ts'

globalThis.addEventListener('message', async (event: MessageEvent<File>) => {
  try {
    globalThis.postMessage({ layers: await vectorLayers(event.data, wasm) })
  } catch (error) {
    globalThis.postMessage({ reason: error instanceof Error ? error.message : '파일을 읽지 못했습니다.' })
  }
})
