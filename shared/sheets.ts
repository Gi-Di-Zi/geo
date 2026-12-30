import { readZipEntry } from './zip-entry.ts'
import type { Cell, ValueType } from 'exceljs-community'
import { zipList } from './sniff.ts'
import { decodeSpatial, fileLimit } from './spatial-quality.ts'
import { readCoordinateTable } from './spatial-file.ts'

export interface Sheet {
  name: string
  rows: string[][]
  impreciseColumns?: number[]
}

export async function readTableSheets(file: File): Promise<Sheet[]> {
  if (/\.xlsx$/i.test(file.name)) return readWorkbook(file)
  const data = readCoordinateTable(await decodeSpatial(file), fileLimit)

  return [{ name: file.name, rows: [data.names, ...data.rows] }]
}

const invalid = '엑셀 파일을 열 수 없습니다. 암호를 해제하고 .xlsx로 다시 저장하세요.'
const tooLarge = '엑셀의 압축 해제 크기는 16MiB, 전체 셀 수는 25만 개까지 지원합니다.'

// 엑셀 라이브러리가 전체 문서를 메모리에 올리기 전에 실제 압축 해제량도 확인한다.
async function checkArchive(file: File) {
  const entries = await zipList(file)

  if (!entries?.some(entry => entry.name === 'xl/workbook.xml')) throw new Error(invalid)

  if (entries.length > 512) throw new Error(tooLarge)
  let remaining = 16 * 1024 ** 2

  for (const entry of entries) {
    if (entry.usize > remaining) throw new Error(tooLarge)
    remaining -= entry.usize

    if (/vbaProject\.bin$/i.test(entry.name)) throw new Error(invalid)
    await readZipEntry(file, entry, invalid)
  }
}

function cellText(cell: Cell, types: typeof ValueType) {
  const value = cell.value

  if (cell.type === types.Number && Number.isSafeInteger(value) && /^0{2,32}$/.test(cell.numFmt)) return String(value).padStart(cell.numFmt.length, '0')

  if (value instanceof Date) return value.toISOString().replace(/T00:00:00\.000Z$/, '')

  // 수식, 오류 및 외부 링크의 대상은 데이터로 사용하지 않는다.
  if (cell.type === types.Formula || cell.type === types.Error) return ''

  return cell.text
}

export async function readWorkbook(file: File): Promise<Sheet[]> {
  if (!file.size || file.size > fileLimit) throw new Error('비어 있지 않은 2MiB 이하의 .xlsx 파일을 선택하세요.')
  const { default: ExcelJS } = await import('exceljs-community')
  const book = new ExcelJS.Workbook()

  try {
    await checkArchive(file)
    await book.xlsx.load(await file.arrayBuffer(), { ignoreNodes: ['mergeCells', 'dataValidations', 'conditionalFormatting'] })
  } catch (cause) {
    if (cause instanceof Error && cause.message === tooLarge) throw cause
    throw new Error(invalid)
  }

  const sheets: Sheet[] = []
  let cells = 0
  let characters = 0

  for (const sheet of book.worksheets) {
    if (sheet.state !== 'visible' || !sheet.actualRowCount) continue
    const height = sheet.rowCount, width = sheet.columnCount

    if (height > 10001 || width > 256) throw new Error(sheet.name + ' · 첫 행에 열 이름을 두고 데이터 1만 행, 256열 이내로 저장하세요.')
    cells += height * width

    if (cells > 250000) throw new Error(tooLarge)
    const columns = Array.from({ length: width }, (_, i) => i + 1).filter(i => !sheet.getColumn(i).hidden)
    const rows: string[][] = []
    const imprecise = new Set<number>()

    for (let i = 1; i <= height; i++) {
      const row = sheet.getRow(i)

      const values = columns.map((column, index) => {
        const cell = row.findCell(column)
        const text = !row.hidden && cell ? cellText(cell, ExcelJS.ValueType) : ''

        // Excel은 숫자의 유효 자릿수를 15자리로 제한한다. 긴 식별자는 텍스트로만 받는다.
        if (i > 1 && !row.hidden && cell?.type === ExcelJS.ValueType.Number && Math.abs(Number(cell.value)) >= 1e15) imprecise.add(index)

        characters += text.length

        if (characters > 16 * 1024 ** 2) throw new Error(tooLarge)

        return text
      })

      rows.push(values)
    }

    const table: Sheet = { name: sheet.name, rows }

    if (imprecise.size) table.impreciseColumns = [...imprecise]
    sheets.push(table)
  }

  if (!sheets.length) throw new Error('읽을 수 있는 시트가 없습니다. 시트 숨김을 해제하고 데이터를 확인하세요.')

  return sheets
}
