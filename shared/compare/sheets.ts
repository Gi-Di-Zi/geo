import { readWorkbook } from '../sheets.ts'
import { coordinateFile, locationColumns, tableHeader } from '../table-location.ts'
import { maxBytes } from './timeline.ts'
import { readVector } from './vector-reader.ts'

export interface Candidate {
  name: string
  label: string
  data?: File
  reason?: string
  projection?: string
}

export async function candidates(files: File[]) {
  const items: Candidate[] = []
  let bytes = 0

  for (const file of files) {
    const base = file.name.replace(/\.[^.]+$/, '')

    if (/\.shp$/i.test(file.name)) throw new Error('SHP는 .shp, .dbf, .prj를 같은 이름으로 ZIP에 묶어 추가하세요.')

    if (/\.(zip|gpkg)$/i.test(file.name)) {
      const layers = await readVector(file)

      for (const layer of layers) {
        const name = layers.length === 1 ? file.name : file.name + ' · ' + layer.label
        const label = layers.length === 1 ? base : files.length === 1 ? layer.label : base + ' · ' + layer.label

        if ('data' in layer) {
          bytes += layer.data.size
          items.push({ name, label, data: layer.data, projection: layer.projection })
        } else items.push({ name, label, reason: layer.reason })
      }

      if (bytes > maxBytes) throw new Error('위경도 변환 후 전체 크기가 20MiB를 넘습니다. 레이어를 나누어 주세요.')
      continue
    }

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
