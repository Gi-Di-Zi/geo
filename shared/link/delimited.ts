export class LinkServiceError extends Error {
  code: string
  statusCode: number
  constructor(code: string, message: string, statusCode = 400) { super(message); this.code = code; this.statusCode = statusCode }
}

interface TableLimits { uncompressedBytes: number; rows: number; columns: number }

export function readDelimited(text: string, delimiter: string, limits: TableLimits): string[][] {
  if (text.length > limits.uncompressedBytes) throw new LinkServiceError('FILE_TOO_LARGE', '입력 텍스트가 한도를 넘었습니다.', 413)
  const rows: string[][] = [], row: string[] = []
  let value = '', quoted = false, afterQuote = false

  const cell = () => {
    row.push(value)
    value = ''
    afterQuote = false

    if (row.length > limits.columns) throw new LinkServiceError('TOO_MANY_COLUMNS', '열 수 한도를 넘었습니다.')
  }

  const line = () => {
    cell()
    rows.push(row.splice(0))

    if (rows.length > limits.rows + 1) throw new LinkServiceError('TOO_MANY_ROWS', '행 수 한도를 넘었습니다.', 413)
  }

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!

    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { value += '"'; i++ }
      else if (ch === '"') { quoted = false; afterQuote = true }
      else value += ch
    }
    else if (ch === delimiter) cell()
    else if (ch === '\r' || ch === '\n') {
      line()

      if (ch === '\r' && text[i + 1] === '\n') i++
    } else if (ch === '"' && value === '' && !afterQuote) quoted = true
    else if (afterQuote || ch === '"') throw new LinkServiceError('INVALID_CSV', 'CSV 따옴표 구문이 잘못되었습니다.')
    else value += ch
  }

  if (quoted) throw new LinkServiceError('INVALID_CSV', '닫히지 않은 CSV 따옴표입니다.')

  if (value || row.length || (text.length && !/[\r\n]$/.test(text))) line()

  return rows
}
