import { readWorkbook } from '../sheets.ts'
import { coordinateFile, locationColumns, tableHeader } from '../table-location.ts'
import { maxBytes } from './timeline.ts'

export interface Candidate {
  name: string
  label: string
  data?: File
  reason?: string
}

export async function candidates(files: File[]) {
  const items: Candidate[] = []
  let bytes = 0

  for (const file of files) {
    const base = file.name.replace(/\.[^.]+$/, '')

    if (!/\.xlsx$/i.test(file.name)) {
      items.push({ name: file.name, label: base, data: file })
      bytes += file.size
      continue
    }

    const sheets = await readWorkbook(file)

    for (const sheet of sheets) {
      const name = base + ' · ' + sheet.name + '.xlsx'
      const label = sheets.length === 1 ? base : files.length === 1 ? sheet.name : base + ' · ' + sheet.name

      try {
        const { x, y } = locationColumns(tableHeader(sheet.rows))

        if (x < 0 || y < 0) throw new Error('경도와 위도 열이 필요합니다.')
        const data = coordinateFile(name, sheet.rows, x, y)

        bytes += data.size
        items.push({ name, label, data })
      } catch (cause) {
        items.push({ name, label, reason: cause instanceof Error ? cause.message : '시트를 읽지 못했습니다.' })
      }

      if (bytes > maxBytes) throw new Error('표를 CSV로 바꾼 크기의 합이 20MiB를 넘습니다. 시트를 나누어 주세요.')
    }
  }

  return items
}
