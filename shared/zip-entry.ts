import type { zipList } from './sniff.ts'

type ZipEntry = NonNullable<Awaited<ReturnType<typeof zipList>>>[number]

// 호출자가 목차의 전체 크기와 개수를 확인한다. 압축 해제 중에도 선언한 크기를 넘으면 즉시 중단한다.
export async function readZipEntry(file: Blob, entry: ZipEntry, message: string, target?: Uint8Array) {
  const head = new DataView(await file.slice(entry.at, entry.at + 30).arrayBuffer())

  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50 || head.getUint16(6, true) & 1
      || head.getUint16(8, true) !== entry.method) throw new Error(message)
  const start = entry.at + 30 + head.getUint16(26, true) + head.getUint16(28, true)

  if (start + entry.size > file.size) throw new Error(message)
  const data = file.slice(start, start + entry.size)

  if (entry.method === 0 && entry.size === entry.usize) {
    if (target) target.set(new Uint8Array(await data.arrayBuffer()))

    return
  }

  if (entry.method !== 8) throw new Error(message)
  const reader = data.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  let length = 0

  try {
    for (;;) {
      const chunk = await reader.read()

      if (chunk.done) break

      if (length + chunk.value.length > entry.usize) throw new Error(message)
      target?.set(chunk.value, length)
      length += chunk.value.length
    }
  } finally {
    await reader.cancel().catch(() => {})
  }

  if (length !== entry.usize) throw new Error(message)
}
