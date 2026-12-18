import { Unzip, UnzipInflate } from 'fflate'
import { limits, sheet } from '../../shared/workbench/table.ts'

export interface Sheet { title: string; read: () => string[][] }

function decode(data: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('euc-kr', { fatal: true }).decode(data)
  }
}

// 압축 헤더의 크기를 신뢰하지 않고 실제로 풀리는 XML과 항목 수도 제한한다.
function contents(data: Uint8Array) {
  const xml = new Map<string, string>()
  let bytes = 0, entries = 0

  const reader = new Unzip(file => {
    entries++

    if (entries > 300 || /vbaProject|externalLinks\//i.test(file.name)) throw new Error('매크로·외부 참조가 없는 작은 XLSX 파일을 선택하세요.')

    if (!/^xl\/(?:sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml.rels|worksheets\/sheet\d+\.xml)$/.test(file.name)) return
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let value = ''

    file.ondata = (error, chunk, final) => {
      if (error) throw error
      bytes += chunk.length

      if (bytes > 6 * limits.uncompressedBytes) throw new Error('엑셀 압축 해제 크기가 6MB를 넘습니다. 필요한 열만 CSV로 저장하세요.')
      value += decoder.decode(chunk, { stream: !final })

      if (final) xml.set(file.name, value)
    }

    file.start()
  })

  reader.register(UnzipInflate)

  for (let i = 0; i < data.length; i += 2048) reader.push(data.subarray(i, i + 2048), i + 2048 >= data.length)

  return (path: string) => {
    const raw = xml.get(path)

    if (!raw || /<!DOCTYPE|<!ENTITY/i.test(raw)) throw new Error('엑셀 시트를 읽지 못했습니다. CSV로 저장해 다시 시도하세요.')
    const doc = new DOMParser().parseFromString(raw, 'application/xml')

    if (doc.querySelector('parsererror')) throw new Error('엑셀 시트가 손상됐습니다.')

    return doc
  }
}

function workbook(data: Uint8Array): Sheet[] {
  const xml = contents(data)
  const links = new Map(Array.from(xml('xl/_rels/workbook.xml.rels').querySelectorAll('Relationship'), e => [e.getAttribute('Id'), e.getAttribute('Target')]))
  let strings: string[] | undefined

  function cells(path: string) {
    const rows: string[][] = []

    for (const row of xml(path).querySelectorAll('sheetData > row')) {
      const n = Number(row.getAttribute('r'))

      if (!Number.isInteger(n) || n < 1 || n > limits.rows + 1) throw new Error('엑셀은 머리글 외 최대 2,000행입니다.')

      while (rows.length < n) rows.push([])
      const values = rows[n - 1]!

      for (const c of row.querySelectorAll('c')) {
        const ref = c.getAttribute('r') ?? ''
        const col = ref.match(/^[A-Z]+/)?.[0] ?? ''
        const index = Array.from(col).reduce((k, char) => k * 26 + char.charCodeAt(0) - 64, 0)
        const type = c.getAttribute('t')
        const value = c.querySelector('v')?.textContent ?? ''

        if (index < 1 || index > limits.columns) throw new Error('엑셀은 최대 50열입니다.')

        if (c.querySelector('f') || type === 'e') throw new Error(ref + '의 수식이나 오류를 값으로 바꾼 뒤 다시 열어 주세요.')

        if ((!type || type === 'n') && Math.abs(Number(value)) >= 1e15) throw new Error(ref + '의 긴 번호는 원본에서 텍스트로 저장하세요. 손실된 자릿수는 복구할 수 없습니다.')

        while (values.length < index) values.push('')

        if (type === 's') {
          strings ??= Array.from(xml('xl/sharedStrings.xml').querySelectorAll('si'), node => node.textContent ?? '')
          const text = strings[Number(value)]

          if (text === undefined) throw new Error(ref + '의 텍스트를 찾을 수 없습니다.')
          values[index - 1] = text
        } else values[index - 1] = type === 'inlineStr' ? c.querySelector('is')?.textContent ?? '' : value
      }
    }

    return rows
  }

  const sheets: Sheet[] = []

  for (const tag of xml('xl/workbook.xml').querySelectorAll('sheet')) {
    const path = links.get(tag.getAttribute('r:id'))?.replace(/^\/?(?:xl\/)?/, 'xl/')

    if (!path || !/^xl\/worksheets\/sheet\d+\.xml$/.test(path) || ['hidden', 'veryHidden'].includes(tag.getAttribute('state') ?? '')) continue
    sheets.push({ title: tag.getAttribute('name') || '시트', read: () => cells(path) })
  }

  if (!sheets.length) throw new Error('읽을 수 있는 엑셀 시트가 없습니다.')

  return sheets
}

export async function openTable(file: File): Promise<Sheet[]> {
  if (file.size > limits.uncompressedBytes) throw new Error('파일이 1MiB를 넘습니다. 필요한 행과 열만 남겨 주세요.')
  const data = new Uint8Array(await file.arrayBuffer())

  if (/\.xlsx$/i.test(file.name)) return workbook(data)

  if (!/\.(csv|tsv|txt)$/i.test(file.name)) throw new Error('CSV, TSV 또는 XLSX 파일을 선택하세요.')
  const text = decode(data)

  return [{ title: file.name, read: () => sheet(text, /\.csv$/i.test(file.name) ? ',' : '\t') }]
}
