import { createError } from 'h3'

// 한 작업자에서 접수 순서대로 원본을 저장하고, 변환 프로세스가 종료될 때만 다음 차례로 넘어간다.
// 요청이 끝난 후에는 파일 버퍼 없이 작업 ID만 남긴다. 프로세스 간 배타 실행은 upload-runner의 flock이 담당한다.
export class ConversionQueue {
  private active?: string
  private waiting: string[] = []
  private preparing = 0
  private tail = Promise.resolve()
  private readonly start: (id: string) => Promise<{ closed: Promise<void> }>
  private readonly limit: number

  constructor(start: (id: string) => Promise<{ closed: Promise<void> }>, limit = 4) {
    this.start = start
    this.limit = limit
  }

  get status() {
    const total = Number(!!this.active) + this.waiting.length + this.preparing

    return { busy: total > 0, waiting: Math.max(0, total - 1), limit: this.limit, full: total >= this.limit + 1 }
  }

  position(id: string) {
    return this.waiting.indexOf(id) + 1
  }

  async submit(id: string, prepare: () => Promise<void>) {
    if (this.status.full) throw createError({ statusCode: 429, statusMessage: '변환 대기열이 가득 찼습니다. 잠시 후 다시 시도하세요.' })
    this.preparing++
    const ready = this.tail.then(prepare)
    this.tail = ready.catch(() => {})

    try {
      await ready
    } finally {
      this.preparing--
    }

    if (this.active) this.waiting.push(id)
    else await this.run(id)
  }

  private async run(id: string) {
    this.active = id

    try {
      const { closed } = await this.start(id)
      void closed.then(() => this.advance(), () => this.advance())
    } catch (error) {
      this.advance()
      throw error
    }
  }

  private advance() {
    this.active = undefined
    const next = this.waiting.shift()

    // 대기 중인 요청에는 이미 ID를 반환했다. 시작 실패 사유는 해당 작업의 상태로 전달한다.
    if (next) void this.run(next).catch(() => console.error('대기 중인 변환 작업을 시작하지 못했습니다.'))
  }
}
