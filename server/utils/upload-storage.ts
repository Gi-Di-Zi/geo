import { existsSync } from 'node:fs'
import { mkdir, readdir, realpath, stat, statfs } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import type { H3Event } from 'h3'

export const uploadDataRoot = () => resolve(process.env.GEO_DATA_DIR || '.data')

async function storedBytes(directory: string): Promise<number> {
  let size = 0

  const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return []
    throw error
  })

  for (const entry of entries) {
    const path = join(directory, entry.name)

    try {
      if (entry.isDirectory()) size += await storedBytes(path)
      else if (entry.isFile()) size += (await stat(path)).size
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue
      throw error
    }
  }

  return size
}

/** 공개 배포에서 접속자(IP)마다 하루에 올릴 수 있는 양. 한 접속자가 전체 저장 공간(10GiB)을 채우지 못하게 한다 */
export const DAILY_UPLOAD_BYTES = 1024 ** 3

/** 접속자별 하루(UTC) 사용량: 한도 안이면 기록하고 true. ponytail: 메모리 기록 — 작업자를 다시 시작하면 초기화, 재시작이 잦아지면 파일에 기록 */
export function dailyCounter(limit: number) {
  const used = new Map<string, number>()
  let today = ''

  return (client: string, amount: number, now = Date.now()) => {
    if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isFinite(now)) return false

    const day = new Date(now).toISOString().slice(0, 10)

    if (day !== today) { used.clear(); today = day }

    const total = (used.get(client) ?? 0) + amount

    if (total > limit) return false
    used.set(client, total)

    return true
  }
}

export const chargeDaily = dailyCounter(DAILY_UPLOAD_BYTES)

/** 공개 배포의 접속자별 업로드 한도. 접속자 = 전용 프록시가 넣는 X-Real-IP (작업자는 그 프록시의 요청만 받는다) */
export function chargeUpload(event: H3Event, bytes: number) {
  if (process.env.GEO_PUBLIC_CONVERSIONS !== '1') return

  if (!chargeDaily(getHeader(event, 'x-real-ip') || 'unknown', bytes)) {
    throw createError({ statusCode: 429, statusMessage: `하루 업로드 한도(${DAILY_UPLOAD_BYTES / 1024 ** 3}GiB)를 넘었습니다. 내일 다시 시도해 주세요.` })
  }
}

const reserve = 10 * 1024 ** 3

export function availableUploadBytes(free: number, stored: number) {
  return Math.max(0, Math.min(free - reserve, 10 * 1024 ** 3 - stored))
}

async function freeBytes(path: string) {
  const disk = await statfs(path)

  return disk.bavail * disk.bsize
}

// Python 작업자의 임시 폴더 검사와 같은 기준으로 전송 전에 확인한다.
export async function scratchReady(path: string) {
  if (!isAbsolute(path) || await realpath(path) !== resolve(path)) return false
  const info = await stat(path)

  return info.isDirectory() && info.uid === process.getuid?.() && (info.mode & 0o777) === 0o700 && await freeBytes(path) >= reserve
}

// 조회할 때마다 기존 결과 폴더 전체를 순회하지 않는다. 접수 시에는 실제 저장량도 다시 검사한다.
export async function uploadHeadroom(checkStored = false) {
  const root = uploadDataRoot()
  const scratch = process.env.GEO_SCRATCH_DIR

  if (scratch && !await scratchReady(scratch).catch(() => false)) return 0

  return availableUploadBytes(await freeBytes(existsSync(root) ? root : process.cwd()), checkStored ? await storedBytes(root) : 0)
}

export async function assertUploadSpace(incoming: number) {
  const root = uploadDataRoot()

  if (!existsSync(root)) await mkdir(root, { recursive: true })

  if (await uploadHeadroom(true) < incoming) {
    throw createError({ statusCode: 507, statusMessage: '업로드 저장 공간이 가득 찼습니다. 잠시 후 다시 시도해 주세요.' })
  }
}
