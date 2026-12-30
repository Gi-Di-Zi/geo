// 업로드 작업: 원본 보존 → 전용 작업자 변환 → 상태·결과 주소. 업로드 API와 MCP 도구가 같이 쓴다
import { spawn } from 'node:child_process'
import { isError } from 'h3'
import { ConversionQueue } from '../services/conversion-queue.ts'
import { randomUUID } from 'node:crypto'
import { existsSync, openAsBlob } from 'node:fs'
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { downloadOf } from '#shared/catalog/delivery'
import { recommend, SERVICE_OFF, viewerName, type Intent } from '#shared/recommend'
import { sniff } from '#shared/sniff'
import { kindCrs, kindHosting, usage } from '#shared/snippets'
import type { Job, JobIntent, Output, Report, ViewerId } from '#shared/types'
import { engineOutput, kindLabels, viewers } from '#shared/viewers'
import { MAX_UPLOAD_BYTES, publishesService, SERVICE_HOURS } from '#shared/conversion'
import type { BundleCheck } from './bundle-check'
import { assertUploadSpace, uploadDataRoot } from './upload-storage'
import { EPHEMERAL_RETENTION, ephemeralExpiry, ephemeralUploads } from './ephemeral'

export const JOBS_DIR = resolve(process.env.GEO_JOBS_DIR || join(uploadDataRoot(), 'jobs'))

/** 올릴 수 있는 파일 크기 상한 */
export const UPLOAD_LIMIT = MAX_UPLOAD_BYTES

/** 작업 폴더. id는 서버가 만든 UUID만 받는다 (경로 조작 방지) */
export function jobDir(id: string | undefined) {
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
    throw createError({ statusCode: 404, statusMessage: '없는 작업' })
  }

  return join(JOBS_DIR, id)
}

/** 작업 폴더가 없을 때: 공개 배포는 결과를 보관하지 않으므로 지운 작업일 수 있다 */
export function missingJob(): never {
  throw createError({ statusCode: 404, statusMessage: ephemeralUploads() ? '없는 작업 — 이 서버는 결과를 보관하지 않아 내려받은 뒤 곧 지웁니다. 파일을 다시 올려 변환하세요.' : '없는 작업' })
}

export const conversions = new ConversionQueue(startConversion)

async function updateJob(dir: string, job: Job) {
  const file = join(dir, 'job.json')

  await writeFile(file + '.server.tmp', JSON.stringify(job, null, 2))
  await rename(file + '.server.tmp', file)
}

export async function markInterrupted(dir: string, message = '변환 작업자가 중단되었습니다. 다시 요청해 주세요.') {
  const file = join(dir, 'job.json')

  if (!existsSync(file)) return
  const job: Job = JSON.parse(await readFile(file, 'utf8'))

  if (job.state === 'running') {
    delete job.waiting
    await updateJob(dir, { ...job, state: 'failed', error: message })
  }
}

async function startConversion(id: string) {
  const dir = jobDir(id)

  try {
    const job: Job = JSON.parse(await readFile(join(dir, 'job.json'), 'utf8'))

    if (job.state !== 'running' || !job.waiting) throw createError({ statusCode: 409, statusMessage: '이미 처리된 변환 요청입니다.' })
    delete job.waiting
    job.startedAt = new Date().toISOString()
    await updateJob(dir, job)

    return await launch(dir)
  } catch (error) {
    await markInterrupted(dir, isError(error) ? error.statusMessage : undefined)
    throw error
  }
}

const launchScript = () => resolve(process.platform === 'linux' ? 'scripts/upload-runner.py' : 'scripts/pipeline.ts')

export const conversionConfigured = () => existsSync(launchScript()) && existsSync(resolve('scripts/pipeline.ts'))

async function launch(dir: string) {
  const linux = process.platform === 'linux'
  const command = linux ? 'python3' : process.execPath

  const args = [launchScript(), '--job', dir]

  if (linux) args.push('--node', process.execPath)

  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  let fault = ''
  let output = ''
  child.stderr.on('data', chunk => { fault = (fault + chunk.toString()).slice(-2048) })

  const accepted = new Promise<void>((done, fail) => {
    let ready = !linux

    if (ready) done()
    child.stdout.on('data', chunk => {
      output = (output + chunk.toString()).slice(-128)

      if (!ready && output.includes('GEO_UPLOAD_ACCEPTED')) { ready = true; done() }
    })
    child.once('error', () => fail(createError({ statusCode: 503, statusMessage: '변환 작업자 실행 환경을 확인하세요.' })))
    child.once('close', code => {

      if (!ready) {
        const statusCode = code === 75 ? 429 : code === 64 ? 400 : code === 73 ? 507 : 503
        const rejected = /GEO_UPLOAD_REJECTED: ([^\n]+)/.exec(fault)?.[1]
        const statusMessage = code === 75 ? '다른 파일 변환 중. 끝난 뒤 다시.' : rejected || '변환 작업자를 시작하지 못했습니다. 원본 파일은 보존했습니다.'
        fail(createError({ statusCode, statusMessage }))
      }

      if (code !== 0 && ready) void markInterrupted(dir).catch(() => console.error('중단된 업로드 작업 기록을 확인하지 못했습니다.'))

      if (fault && code !== 75) console.error('업로드 작업자 종료:', fault)
    })
  })

  const closed = new Promise<void>(done => child.once('close', () => done()))

  await accepted

  return { closed }
}

/** 이 실행 환경이 업로드 작업의 공간 서비스 발행(48시간 임시)을 허용하는지. 공개 배포(GEO_PUBLIC_CONVERSIONS=1)는 파일만 */
export const serviceEnabled = () => process.env.GEO_PUBLIC_CONVERSIONS !== '1'

/** 서버에 저장된 원본·결과 파일의 보관 (서비스 48시간과 별개). 공개 배포는 보관하지 않는다 */
const KEPT_RETENTION = '서버의 원본·결과 파일과 내려받기 URL은 운영자가 정리할 때까지 보관 (보관 기간 보장 없음). 내려받은 파일은 서버·서비스 만료와 무관하게 계속 사용 가능'
export const fileRetention = () => (ephemeralUploads() ? EPHEMERAL_RETENTION : KEPT_RETENTION)

/**
 * 올린 원본을 작업 폴더에 두고 검증된 업로드 레시피만 전용 작업자에 전달한다. 로컬 실행은 자동 삭제하지 않고, 공개 배포는 내려받은 뒤·시간이 지나면 지운다.
 * 요청이 보낸 판별·추천은 믿지 않는다: 서버에서 다시 판별(형식 후보·좌표계·막힘)하고 추천을 계산해 방식·뷰어·결과 형식·제공 방식 조건을 확인한다.
 * method 생략 = 추천 방식
 */
export async function startJob(o: { format: string; name: string; ext: string; data?: Uint8Array; file?: string; srs?: string; method?: string; intent?: Intent }) {

  if (!/^[a-z0-9-]+\/[a-z0-9-]+$/.test(o.format)) throw createError({ statusCode: 400, statusMessage: '형식은 유형/확장자 (예: vector-2d/shp).' })

  if (o.srs && !/^EPSG:\d{4,6}$/.test(o.srs)) throw createError({ statusCode: 400, statusMessage: '좌표계는 EPSG:번호 형식.' })

  if (o.method && !/^[a-z0-9-]{1,40}$/.test(o.method)) throw createError({ statusCode: 400, statusMessage: '방식·도구 이름 형식 아님.' })

  if (!/^\.[a-z0-9]{1,10}$/.test(o.ext)) throw createError({ statusCode: 400, statusMessage: '확장자를 알 수 없는 파일.' })
  const spec = uploadFormats.find(f => `${f.category}/${f.id}` === o.format)

  // 도구로 부르는 AI가 다음 행동을 고를 수 있게 무엇이 안 맞는지 말한다
  if (!spec || !('recipes' in spec.upload)) throw createError({ statusCode: 400, statusMessage: `업로드 변환이 없는 형식 id: ${o.format} → geo_formats의 형식 id 사용` })

  if (!spec.upload.accept.includes(o.ext)) throw createError({ statusCode: 400, statusMessage: `${o.format}은(는) ${o.ext} 파일을 받지 않음 (받는 확장자: ${spec.upload.accept.join(' ')}) → geo_identify가 준 형식 후보 사용` })

  if (!o.file && !o.data) throw createError({ statusCode: 400, statusMessage: '원본 파일이 필요합니다.' })

  const id = randomUUID()
  const dir = join(JOBS_DIR, id)
  const recipes = spec.upload.recipes

  await conversions.submit(id, async () => {
    const incoming = o.file ? (await stat(o.file)).size : o.data?.byteLength ?? 0

    if (incoming > UPLOAD_LIMIT) throw createError({ statusCode: 413, statusMessage: '파일 크기 한도를 넘었습니다.' })
    // SAFETY: 업로드 본문(readMultipartFormData의 Buffer)은 일반 ArrayBuffer 위의 바이트다 (SharedArrayBuffer 아님) — 타입만 넓게 선언됨
    const data = o.data as Uint8Array<ArrayBuffer> | undefined
    const found = await sniff(o.file ? await openAsBlob(o.file) : new Blob(data ? [data] : []), o.name, allFormats)

    if (!found.picks.includes(spec)) throw createError({ statusCode: 400, statusMessage: `이 파일은 ${o.format} 형식으로 판별되지 않음 — ${found.note ?? `후보: ${found.picks.map(f => `${f.category}/${f.id}`).join(', ')}`}` })

    if (found.blocked) throw createError({ statusCode: 400, statusMessage: found.blocked })
    const srs = o.srs ?? found.srs?.guess

    if (found.srs && !srs) throw createError({ statusCode: 400, statusMessage: `좌표계 필요: ${found.srs.why} → srs에 EPSG:번호` })
    const intent = o.intent ?? {}
    const facts = { bytes: incoming, count: found.count, srs: found.srs ?? null, schema: found.schema ?? null }
    let plan = recommend(spec, intent, facts, serviceEnabled())
    const recipe = recipes.find(r => r.id === (o.method ?? plan.recommended?.method))

    if (!recipe) throw createError({ statusCode: 400, statusMessage: o.method ? '지원하지 않는 변환 방식입니다.' : `조건에 맞는 방식 없음 — ${plan.conflict ?? ''}` })
    const way = publishesService(recipe) ? 'service' : 'file'

    if (way === 'service' && !serviceEnabled()) throw createError({ statusCode: 400, statusMessage: `공개 업로드는 파일 방식만 지원합니다. ${SERVICE_OFF}` })

    if (intent.delivery && intent.delivery !== way) throw createError({ statusCode: 400, statusMessage: `요청한 제공 방식(${intent.delivery})과 고른 방식(${recipe.title} = ${way}) 다름` })

    if (plan.intent.delivery !== way) plan = recommend(spec, { ...intent, delivery: way }, facts, serviceEnabled())
    const chosen = plan.candidates.find(c => c.method === recipe.id)

    if (!chosen || chosen.fit === 'unsupported') throw createError({ statusCode: 400, statusMessage: `${recipe.title}: ${chosen?.reasons[0] ?? '조건에 맞지 않는 방식'}` })
    await assertUploadSpace(incoming)
    await mkdir(join(dir, 'raw'), { recursive: true })
    const input = join(dir, 'raw', `input${o.ext}`)

    if (o.file) await copyFile(o.file, input)
    else if (o.data) await writeFile(input, o.data)
    const bytes = (await stat(input)).size

    if (bytes > UPLOAD_LIMIT) throw createError({ statusCode: 413, statusMessage: '파일 크기 한도를 넘었습니다.' })
    const kept: JobIntent = { priority: plan.intent.priority, reason: (plan.recommended ?? chosen).reasons.join(' · ') }

    if (plan.recommended) kept.recommended = plan.recommended.method

    if (intent.viewer) kept.viewer = intent.viewer

    if (intent.output) kept.output = intent.output

    // 최종본 형태는 파일 방식에만 (서비스 결과는 이 서버가 응답하는 주소라 HTML 폴더로 줄 수 없다)
    if (intent.form && way === 'file') kept.form = intent.form

    if (chosen.primary) kept.primary = chosen.primary.id
    const job: Job = { id, format: o.format, name: o.name.slice(0, 200), bytes, state: 'running', waiting: true, createdAt: new Date().toISOString(), method: recipe.id, intent: kept }

    if (srs) job.srs = srs

    if (ephemeralUploads()) job.ephemeral = true
    await updateJob(dir, job)
  })

  // 원본을 큐에 저장한 다음에는 대기 사본 정리 실패로 변환을 중복 요청하지 않도록 한다.
  const stageRoot = join(uploadDataRoot(), 'stage') + sep

  if (ephemeralUploads() && o.file && o.file.startsWith(stageRoot)) {
    await rm(dirname(o.file), { recursive: true, force: true }).catch(() => console.error('업로드 임시 사본 정리 실패'))
  }

  return id
}

/** 결과 파일 검사는 완료 뒤 한 번 (끝난 결과는 바뀌지 않는다) */
const checks = new Map<string, Promise<BundleCheck>>()

/**
 * 작업 상태 + 결과. 파일 방식: 주력 결과물(대상 뷰어용)·내려받기·리소스 주소·적용 코드·호스팅 조건·결과 검사.
 * 서비스 방식: 서비스 주소·발행/만료 시각·남은 시간·상태 (만료 차단은 요청마다 server/middleware/service-gate.ts). origin = 이 서버의 바깥 주소
 */
/** 뷰어가 그리는 결과: 대상 라이브러리면 그 주력 결과, 아니면 레시피의 뷰어별 결과. 적용 코드와 독립 HTML 지도가 같은 규칙 */
export function viewerOutput(job: Job, viewer: ViewerId): Output | undefined {
  const use = job.recipe?.viewers[viewer]
  const pick = job.intent?.viewer === viewer && job.intent.primary ? job.intent.primary : use && 'output' in use ? use.output : undefined

  return job.recipe?.outputs.find(o => o.id === pick)
}

export async function jobInfo(id: string, origin: string, now = Date.now()) {
  const dir = jobDir(id)

  if (!existsSync(join(dir, 'job.json'))) missingJob()
  const job: Job = JSON.parse(await readFile(join(dir, 'job.json'), 'utf8'))
  const deleteAt = await ephemeralExpiry(dir, job)
  const reportFile = join(dir, 'upload', 'report.json')
  const report: Report | null = existsSync(reportFile) ? await readFile(reportFile, 'utf8').then(JSON.parse).catch(() => null) : null
  const spec = uploadFormats.find(f => `${f.category}/${f.id}` === job.format)
  const recipes = spec && 'recipes' in spec.upload ? spec.upload.recipes : []
  const recipe = recipes.find(r => r.id === job.method) ?? recipes[0]
  const steps = recipe ? [...recipe.preprocess, ...recipe.convert] : []
  const done = report?.steps.length ?? 0
  const url = (o: Output) => (o.path.startsWith('/svc/') ? origin + o.path : `${origin}/api/jobs/${id}/files/${o.path}`)
  const intent = job.intent
  const viewer = intent?.viewer
  const use = viewer && recipe ? recipe.viewers[viewer] : undefined
  const primaryId = intent?.primary ?? (use && 'output' in use ? use.output : undefined)
  const outputs = job.state === 'done' ? job.recipe?.outputs ?? [] : []
  const s = job.service
  const state = s ? serviceState(s, now) : null
  const live = state === 'active'

  const list = await Promise.all(outputs.map(async o => {
    const d = !o.path.startsWith('/svc/') && downloadOf(o, job.name)
    const measured = report?.outputs.find(r => r.id === o.id)
    let check: BundleCheck | undefined

    if (d) {
      const key = `${id}:${o.id}`
      const pending = checks.get(key) ?? checkBundle(join(dir, 'upload'), o, d.path)

      checks.set(key, pending)
      check = await pending
    }

    return {
      id: o.id, label: o.label, kind: o.kind, kindLabel: kindLabels[o.kind], url: url(o), primary: o.id === primaryId, service: !d,
      // 서비스 주소는 만료되면 쓸 수 없다 → 화면이 복사·열기를 정상처럼 보이지 않게
      available: d ? true : live,
      crs: kindCrs[o.kind], bounds: o.bounds ?? null, layer: o.layer ?? null, features: measured?.features ?? null, minzoom: o.minzoom ?? null, maxzoom: o.maxzoom ?? null,
      ...(d && { download: `${origin}/api/jobs/${id}/download/${encodeURIComponent(o.id)}`, zip: d.zip, file: d.name, hosting: kindHosting[o.kind] }),
      ...(check && { check }),
    }
  }))

  list.sort((a, b) => Number(b.primary) - Number(a.primary))
  const primary = list.find(o => o.primary) ?? null
  const problems: string[] = []

  if (job.state === 'done' && primaryId && !primary) problems.push(`주력 결과물(${primaryId})이 결과에 없음`)

  if (primary?.check && !primary.check.ok) problems.push(...primary.check.problems)

  // 적용 코드: 고른 뷰어면 그 뷰어 하나, 미지정이면 이 방식이 그리는 뷰어마다. 주소는 내려받아 올린 곳 주소로 바꾸면 그대로.
  // site = 같은 코드로 만든 독립 HTML 지도 폴더(zip) 내려받기 — 파일 결과만
  const usages = job.state !== 'done' ? [] : viewers.flatMap(v => {
    const o = viewerOutput(job, v.id)

    if (!o || (viewer && viewer !== v.id)) return []

    return [{ viewer: v.id, name: v.name, output: o.id, ...usage(v.id, o, url(o), job.recipe?.view), site: o.path.startsWith('/') ? null : `${origin}/api/jobs/${id}/site?viewer=${v.id}` }]
  })

  // 이 결과의 손실·배치 제약: 시작할 때와 같은 조건으로 다시 계산 (목적 없는 예전 작업은 기본 조건)
  const plan = spec && recipe ? recommend(spec, { ...intent, delivery: isServerRecipe(recipe) ? 'service' : 'file' }, { bytes: job.bytes }, true) : null
  const limits = [...(plan?.candidates.find(c => c.method === recipe?.id)?.warnings ?? []), ...(plan?.notes ?? [])]

  return {
    job: id,
    name: job.name,
    state: job.state,
    format: job.format,
    method: recipe ? { id: recipe.id, title: recipe.title, way: isServerRecipe(recipe) ? 'server' : 'file' } : undefined,
    /** 제공 방식: file = 가져가 쓰는 결과 파일, service = 48시간 임시 공간 서비스 */
    delivery: recipe && isServerRecipe(recipe) ? 'service' : 'file',
    intent: intent ? { ...intent, viewerName: viewer ? viewerName(viewer) : null } : null,
    srs: job.srs,
    error: job.error,
    progress: { done, total: steps.length, current: job.waiting ? '변환 대기' : job.state === 'running' ? steps[done]?.title : undefined,
      queuePosition: job.waiting ? conversions.position(id) : undefined, ms: report?.totalMs ?? 0 },
    view: `${origin}/viz/${job.format}/view?job=${id}${viewer ? `&viewer=${viewer}` : ''}`,
    /** 엔진(Unreal) 실시간 보기 가능: 3D Tiles·지형 결과 (geo_engine) */
    engine: process.env.GEO_ENGINE_ENABLED === '1' && job.state === 'done' && !!job.recipe && !!engineOutput(job.recipe),
    /** 공개 배포: 원본·결과를 서버에서 지우는 시각 (내려받기를 마치면 앞당겨짐). 로컬 실행은 null = 보관 */
    expiresAt: deleteAt === null ? null : new Date(deleteAt).toISOString(),
    retained: !job.ephemeral,
    retention: job.ephemeral ? EPHEMERAL_RETENTION : fileRetention(),
    /** 서비스 방식: 발행 완료 후 48시간. 만료 뒤 서비스 주소는 410 */
    service: s ? {
      id: s.layer, layer: s.layer, status: state, hours: SERVICE_HOURS, publishedAt: s.publishedAt ?? null, expiresAt: s.expiresAt ?? null,
      remainingSec: live && s.expiresAt ? Math.max(0, Math.round((Date.parse(s.expiresAt) - now) / 1000)) : 0,
      cleanup: s.cleanup ?? null,
    } : null,
    primary,
    limits,
    outputs: list,
    usages,
    /** 독립 HTML 지도(결과 + index.html + 라이브러리 zip): 대상 라이브러리, 없으면 첫 뷰어. 최종본 형태 html이면 이것이 주 결과 */
    site: usages.find(u => u.viewer === viewer)?.site ?? usages.find(u => u.site)?.site ?? null,
    /** 끝났지만 결과가 약속과 다름 (주력 결과물 없음·검사 실패) → 완료로 안내하지 않는다 */
    problems,
  }
}
