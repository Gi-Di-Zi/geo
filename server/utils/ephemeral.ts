// 공개 배포(GEO_PUBLIC_CONVERSIONS=1)의 업로드는 서버에 남기지 않는다: 변환 결과를 내려받으면 곧, 안 받아도 일정 시간 뒤
// 원본·결과를 작업 폴더째 지운다. 로컬 실행은 예전처럼 보관한다. 정리는 server/plugins/ephemeral-sweep.ts가 주기적으로 부른다
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Job } from '../../shared/types.ts'

/** 공개 배포: 업로드 원본·결과를 보관하지 않는다 */
export const ephemeralUploads = () => process.env.GEO_PUBLIC_CONVERSIONS === '1'

/** 변환이 끝난 뒤 결과를 남겨 두는 최대 시간 (내려받지 않아도 이 뒤엔 지움) */
export const RESULT_MINUTES = 30

/** 내려받기를 마친 뒤 남겨 두는 시간 (다른 결과 파일·HTML 지도도 이어서 받을 수 있게) */
export const DOWNLOAD_GRACE_MINUTES = 10

/** 올렸지만 변환을 시작하지 않은 파일을 남겨 두는 시간 */
export const STAGE_MINUTES = 30

/** 작업자가 뜰 때 이미 있던 항목은 이 시간 동안 지우지 않는다 — 배포 직후 재확인(배포 전 원본 목록과 비교)이 같은 파일을 다시 볼 수 있게 */
export const STARTUP_GRACE_MINUTES = 60

const MINUTE = 60_000
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const DOWNLOADED = 'downloaded.json'

/** 공개 배포의 조각 업로드 중간 파일 폴더 (server/utils/stage.ts) */
export const EPHEMERAL_PARTS = '_parts-ephemeral'

export const EPHEMERAL_RETENTION = `서버에 보관하지 않음: 원본과 결과는 내려받기를 마치고 ${DOWNLOAD_GRACE_MINUTES}분 뒤, 내려받지 않아도 변환 완료 ${RESULT_MINUTES}분 뒤 서버에서 지움. 결과는 바로 내려받아 쓰기`

/** 내려받기를 마친 시각을 남긴다 (처음 한 번). 지도 미리보기용 파일 요청은 세지 않는다 */
export async function markDownloaded(dir: string, now = Date.now()) {
  const file = join(dir, DOWNLOADED)

  if (existsSync(join(dir, 'job.json')) && !existsSync(file)) await writeFile(file, JSON.stringify({ at: new Date(now).toISOString() }))
}

/** 지울 시각: 끝난 임시 작업만. 완료 시각 = job.json을 마지막으로 쓴 시각(실행기가 완료를 쓴 때) */
export async function ephemeralExpiry(dir: string, job: Job): Promise<number | null> {
  if (!job.ephemeral || job.state === 'running') return null
  const finished = (await stat(join(dir, 'job.json'))).mtimeMs
  const marker = join(dir, DOWNLOADED)
  const downloaded = existsSync(marker) ? Date.parse(JSON.parse(await readFile(marker, 'utf8')).at) : Number.NaN
  const byResult = finished + RESULT_MINUTES * MINUTE

  return Number.isFinite(downloaded) ? Math.min(byResult, downloaded + DOWNLOAD_GRACE_MINUTES * MINUTE) : byResult
}

export type EphemeralSweep = { jobs: string[]; staged: string[] }

export type SweepOptions = {
  /** 지우기. 지우지 못하고 건너뛰면 false (변환 잠금을 다른 쪽이 잡고 있음: 변환·배포·백업 중) */
  remove?: (path: string) => Promise<boolean>
  /** 이 작업자가 뜬 시각. 그 전부터 있던 항목은 STARTUP_GRACE_MINUTES 동안 남긴다 */
  startedAt?: number
}

const removeNow = async (path: string) => {
  await rm(path, { recursive: true, force: true })

  return true
}

/**
 * 변환 잠금(jobs/.conversion.lock)을 바로 잡을 수 있을 때만 지운다. 변환 실행기·운영 배포 도구·geo 백업이 같은 잠금을 잡으므로
 * 그동안에는 건너뛰어, 배포 전후 원본 비교 사이에 파일이 사라지지 않게 한다 (Linux flock)
 */
export const lockedRemove = (lockFile: string) => (path: string) => new Promise<boolean>((done, fail) => {
  execFile('flock', ['-n', '-E', '75', lockFile, 'rm', '-rf', '--', path], error => {
    if (!error) done(true)
    else if (error.code === 75) done(false)
    else fail(error)
  })
})

/**
 * 만료된 임시 작업 폴더와 오래된 업로드 대기 파일을 지운다. 실행 중 작업, 임시 표시가 없는 예전 작업·대기 파일, UUID가 아닌 이름은 건드리지 않는다.
 * 폴더가 없으면 아무것도 하지 않는다 (만들지 않음)
 */
export async function sweepEphemeral(jobsDir: string, stageDir: string, now = Date.now(), options: SweepOptions = {}): Promise<EphemeralSweep> {
  const out: EphemeralSweep = { jobs: [], staged: [] }
  const remove = options.remove ?? removeNow
  const started = options.startedAt
  // 작업자가 뜨기 전부터 있던 항목인지 (보호 시간 안에서만 의미 있음)
  const protectedNow = async (file: string) => started !== undefined && now < started + STARTUP_GRACE_MINUTES * MINUTE && (await stat(file)).mtimeMs < started

  for (const name of existsSync(jobsDir) ? await readdir(jobsDir) : []) {
    if (!ID.test(name)) continue
    const dir = join(jobsDir, name)
    const job: Job | null = await readFile(join(dir, 'job.json'), 'utf8').then(JSON.parse, () => null)
    const at = job && await ephemeralExpiry(dir, job)

    if (at === null || at === undefined || now < at || await protectedNow(join(dir, 'job.json'))) continue

    if (await remove(dir)) out.jobs.push(name)
  }

  for (const name of existsSync(stageDir) ? await readdir(stageDir) : []) {
    const path = join(stageDir, name)

    // 조각 업로드 중간 파일은 공개 배포 폴더(_parts-ephemeral/<id>)만. 맡긴 파일은 stage.json에 임시 표시가 있을 때만
    const entries = name === EPHEMERAL_PARTS
      ? (await readdir(path)).map(p => ({ entry: join(path, p), age: join(path, p) }))
      : ID.test(name) && await readFile(join(path, 'stage.json'), 'utf8').then(raw => JSON.parse(raw).ephemeral === true, () => false)
        ? [{ entry: path, age: join(path, 'stage.json') }]
        : []

    for (const { entry, age } of entries) {
      if (now - (await stat(age)).mtimeMs < STAGE_MINUTES * MINUTE || await protectedNow(age)) continue

      if (await remove(entry)) out.staged.push(entry.slice(stageDir.length + 1))
    }
  }

  return out
}
