// 제공 방식별 보장 확인. 서비스: 48시간 만료 판정·정리·재시도·소유 확인 (시계 주입, 정리 함수 대역 — 실제 GeoServer·PostGIS는 건드리지 않음).
// 파일: 내려받을 결과 폴더의 형식 머리글·참조 파일·절대 주소 검사 (임시 폴더에 만든 결과로)
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serviceTtlMs, SERVICE_HOURS } from '../../shared/conversion.ts'
import type { Job, ServiceRecord } from '../../shared/types.ts'
import { checkBundle } from '../../server/utils/bundle-check.ts'
import { serviceOf, serviceState, sweepServices } from '../../server/utils/service-expiry.ts'
import { availableUploadBytes, chargeDaily, DAILY_UPLOAD_BYTES, dailyCounter, scratchReady } from '../../server/utils/upload-storage.ts'
import { ConversionQueue } from '../../server/services/conversion-queue.ts'
import { fetchBasemapTile, tileAddress } from '../../server/services/basemap.ts'
import { chargeLinkLookups, linkHttpError, lookupRows } from '../../server/services/link/access.ts'
import { createError } from 'h3'
import { z } from 'zod'
import { once } from 'node:events'
import { posix } from 'node:path'
import archiver from 'archiver'
import { standaloneArchiveFolder } from '../../server/utils/standalone-archive.ts'
import { DOWNLOAD_GRACE_MINUTES, EPHEMERAL_PARTS, ephemeralExpiry, markDownloaded, RESULT_MINUTES, STAGE_MINUTES, STARTUP_GRACE_MINUTES, sweepEphemeral } from '../../server/utils/ephemeral.ts'
import { existsSync } from 'node:fs'
import { utimes } from 'node:fs/promises'
import { localImage } from '../../scripts/pipeline.ts'

test('변환 대기는 접수 순서를 보존하고 앞 작업이 종료된 뒤에만 다음 작업을 시작한다', async () => {
  const started: string[] = []
  const first = Promise.withResolvers<void>()
  const second = Promise.withResolvers<void>()

  const queue = new ConversionQueue(async id => {
    started.push(id)

    return { closed: id === 'one' ? first.promise : second.promise }
  }, 2)

  const save = async () => {}

  await Promise.all(['one', 'two', 'three'].map(id => queue.submit(id, save)))
  assert.deepEqual(started, ['one'])
  assert.deepEqual(queue.status, { busy: true, waiting: 2, limit: 2, full: true })
  assert.equal(queue.position('three'), 2)
  await assert.rejects(queue.submit('four', async () => assert.fail('대기열 초과 시 저장 금지')), { statusCode: 429 })
  first.resolve()
  await new Promise(done => setImmediate(done))
  assert.deepEqual(started, ['one', 'two'])
  assert.equal(queue.position('three'), 1)
  second.resolve()
  await new Promise(done => setImmediate(done))
  assert.deepEqual(started, ['one', 'two', 'three'])
  assert.equal(queue.status.busy, false)
})

test('원본 저장이나 변환 실행이 실패해도 다음 요청이 멈추지 않는다', async () => {
  const started: string[] = []
  const ended = Promise.withResolvers<void>()

  const queue = new ConversionQueue(async id => {
    started.push(id)

    if (id === 'bad') throw new Error('worker unavailable')

    return { closed: ended.promise }
  })

  await assert.rejects(queue.submit('missing', async () => { throw new Error('not saved') }), /not saved/)
  await assert.rejects(queue.submit('bad', async () => {}), /worker unavailable/)
  await queue.submit('ok', async () => {})
  ended.resolve()
  assert.deepEqual(started, ['bad', 'ok'])
})

test('여유 공간과 저장량 중 먼저 도달하는 한도에서 업로드를 차단한다', () => {
  const reserve = 10 * 1024 ** 3

  assert.equal(availableUploadBytes(reserve + 64, 0), 64)
  assert.equal(availableUploadBytes(reserve + 64, reserve - 10), 10)
  assert.equal(availableUploadBytes(reserve - 1, 0), 0)
})

test('공유 폴더나 링크를 임시 작업 폴더로 사용하지 않는다', { skip: process.platform !== 'linux' }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'scratch-check-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const shared = join(dir, 'shared')
  const link = join(dir, 'link')

  await mkdir(shared)
  await chmod(shared, 0o755)
  assert.equal(await scratchReady(shared), false)
  await chmod(shared, 0o700)
  await symlink(shared, link)
  assert.equal(await scratchReady(link), false)
  assert.equal(await scratchReady('relative'), false)
})

test('두 배경지도의 타일 순서와 국내 범위, 잘못된 입력을 확인한다', () => {
  const seoul = { basemap: 'vworld', z: '12', x: '3492', y: '1586' }

  assert.deepEqual(tileAddress(seoul), { path: 'Base/12/1586/3492.png', mime: 'image/png' })
  assert.deepEqual(tileAddress({ ...seoul, basemap: 'satellite' }), { path: 'Satellite/12/1586/3492.jpeg', mime: 'image/jpeg' })
  assert.equal(tileAddress({ ...seoul, x: '1' }), null)

  for (const invalid of [{ basemap: 'osm' }, { z: '20' }, { x: '../' }, { y: ['1'] }, { key: 'other' }]) {
    assert.throws(() => tileAddress({ ...seoul, ...invalid }), { statusCode: 400 })
  }
})

test('원천 오류와 가짜 이미지에 인증키나 외부 오류 본문이 포함돼도 사용자에게 전달하지 않는다', async t => {
  const original = globalThis.fetch
  const address = tileAddress({ basemap: 'vworld', z: '12', x: '3492', y: '1586' })

  assert.ok(address)
  t.after(() => { globalThis.fetch = original })
  const failure = { statusCode: 502, statusMessage: '배경지도를 불러오지 못했습니다. OSM으로 전환해 주세요.' }

  globalThis.fetch = async () => { throw new Error('not-a-real-key') }

  await assert.rejects(fetchBasemapTile(address, 'not-a-real-key'), failure)
  globalThis.fetch = async () => new Response('not-a-real-key', { headers: { 'content-type': 'image/png' } })
  await assert.rejects(fetchBasemapTile(address, 'not-a-real-key'), failure)
  globalThis.fetch = async () => new Response(Buffer.from('89504e470d0a1a0a', 'hex'), { headers: { 'content-type': 'image/png' } })
  assert.equal((await fetchBasemapTile(address, 'not-a-real-key')).length, 8)
})

test('변환 도구는 같은 Dockerfile에서만 이미지를 재사용한다', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'geo-tools-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'Dockerfile')
  await writeFile(file, 'FROM python:3\n')
  const before = localImage('local:tools', dir)
  assert.ok(before)
  assert.match(before.tag, /^geo-web\/tools:[a-f0-9]{64}$/)
  assert.deepEqual(localImage('local:tools', dir), before)

  await writeFile(file, 'FROM python:3\nRUN pip install h3==4.5.0\n')
  const after = localImage('local:tools', dir)
  assert.ok(after)
  assert.notEqual(after.tag, before.tag)
  assert.equal(after.context, dir)
  assert.equal(localImage('local:tippecanoe', dir)?.tag, 'geo-web/tippecanoe')
  assert.equal(localImage('postgis/postgis:18-3.6', dir), undefined)
})

const HOUR = 3600_000
const T0 = Date.parse('2026-11-02T00:00:00Z')

const archiveNames = [
  ['map.csv', 'map-cesium'], ['data.tar.gz', 'data.tar-cesium'],
  ['a/../../outside.csv', 'outside-cesium'], ['a\\..\\..\\outside.csv', 'outside-cesium'],
  ['/absolute/map.csv', 'map-cesium'], ['C:\\private\\map.csv', 'map-cesium'],
  ['\\\\server\\share\\map.csv', 'map-cesium'], ['../..', 'result-cesium'],
  ['', 'result-cesium'], ['.csv', 'result-cesium'], ['한글 🧭.csv', '한글 🧭-cesium'],
  ['bad:name?.csv', 'bad_name_-cesium'], ['trailing. .csv', 'trailing-cesium'],
] as const

test('독립 HTML 지도 ZIP은 업로드 표시명에서 경로를 제거하고 Unicode 이름을 보존한다', () => {
  for (const [name, expected] of archiveNames) assert.equal(standaloneArchiveFolder(name, 'cesium'), expected)
})

test('실제 archiver ZIP의 모든 항목은 안전한 단일 폴더 안에 남는다', async () => {
  for (const [name, folder] of archiveNames) {
    const archive = archiver('zip')
    const chunks: Buffer[] = []

    archive.on('data', (part: Buffer) => chunks.push(part))
    const ended = once(archive, 'end')

    archive.append('fixture HTML', { name: `${standaloneArchiveFolder(name, 'cesium')}/index.html` })
    archive.append('fixture data', { name: `${standaloneArchiveFolder(name, 'cesium')}/data/result.csv` })
    await archive.finalize()
    await ended
    const zip = Buffer.concat(chunks)
    const footer = zip.length - 22

    assert.equal(zip.readUInt32LE(footer), 0x06054b50)
    assert.equal(zip.readUInt16LE(footer + 10), 2)
    let offset = zip.readUInt32LE(footer + 16)

    for (let index = 0; index < 2; index++) {
      assert.equal(zip.readUInt32LE(offset), 0x02014b50)
      const length = zip.readUInt16LE(offset + 28)
      const path = zip.subarray(offset + 46, offset + 46 + length).toString('utf8')

      assert.equal(posix.normalize(path), path)
      assert.equal(path.startsWith(`${folder}/`), true)
      assert.equal(path.includes('\\'), false)
      assert.equal(path.split('/').includes('..'), false)
      offset += 46 + length + zip.readUInt16LE(offset + 30) + zip.readUInt16LE(offset + 32)
    }
  }
})

async function jobsDir(t: test.TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'geo-jobs-'))

  t.after(() => rm(dir, { recursive: true, force: true }))

  return dir
}

/** 서비스 작업 하나를 디스크에 (pipeline runJob이 쓰는 모양) */
async function serviceJob(dir: string, id: string, service: ServiceRecord, layer = service.layer) {
  const job: Job = { id, format: 'vector-2d/geojson', name: 'a.geojson', bytes: 10, state: 'done', createdAt: new Date(T0).toISOString(), method: 'geoserver', layer, service }

  await mkdir(join(dir, id), { recursive: true })
  await writeFile(join(dir, id, 'job.json'), JSON.stringify(job))

  return job
}

const readJob = async (dir: string, id: string): Promise<Job> => JSON.parse(await readFile(join(dir, id, 'job.json'), 'utf8'))

const published = (layer: string, at = T0): ServiceRecord => ({ layer, publishedAt: new Date(at).toISOString(), expiresAt: new Date(at + SERVICE_HOURS * HOUR).toISOString(), status: 'active' })

test('이용 기간 = 정확히 48시간(172800초), 시험 단축은 production이 아닐 때만', () => {
  assert.equal(serviceTtlMs({}), 172_800_000)
  assert.equal(serviceTtlMs({ NODE_ENV: 'production', GEO_SERVICE_TTL_SEC_FOR_TEST: '30' }), 172_800_000)
  assert.equal(serviceTtlMs({ NODE_ENV: 'development', GEO_SERVICE_TTL_SEC_FOR_TEST: '30' }), 30_000)
})

test('만료 판정은 시각으로: 48시간 전 active, 지난 뒤 expired (정리 작업과 무관)', () => {
  const s = published('up_aaaaaaaa')

  assert.equal(serviceState(s, T0 + 47 * HOUR), 'active')
  assert.equal(serviceState(s, T0 + 48 * HOUR - 1), 'active')
  assert.equal(serviceState(s, T0 + 48 * HOUR), 'expired')
  // 저장 상태가 active로 남아 있어도(정리 전·서버 재시작) 만료 뒤엔 active가 아니다
  assert.equal(serviceState({ ...s }, T0 + 100 * HOUR), 'expired')
  assert.equal(serviceState({ ...s, status: 'deleted' }, T0), 'deleted')
})

test('정리: 만료 전에는 안 지우고, 만료 뒤 자기 레이어만 지운 뒤 deleted (재시작 = 디스크에서 다시 읽음)', async t => {
  const dir = await jobsDir(t)
  const mine = 'aaaaaaaa-0000-4000-8000-000000000001', other = 'bbbbbbbb-0000-4000-8000-000000000002'

  await serviceJob(dir, mine, published('up_aaaaaaaa'))
  await serviceJob(dir, other, published('up_bbbbbbbb', T0 + 10 * HOUR))
  const dropped: string[] = []
  const drop = async (layer: string) => { dropped.push(layer) }

  assert.deepEqual(await sweepServices(dir, T0 + 47 * HOUR, drop), [])
  assert.equal((await serviceOf(dir, 'up_aaaaaaaa'))?.status, 'active')
  const results = await sweepServices(dir, T0 + 49 * HOUR, drop)

  assert.deepEqual(dropped, ['up_aaaaaaaa'])
  assert.deepEqual(results.map(r => r.result), ['deleted'])
  const after = await readJob(dir, mine)

  assert.equal(after.service?.status, 'deleted')
  assert.equal(after.service?.publishedAt, new Date(T0).toISOString())
  assert.equal(after.service?.expiresAt, new Date(T0 + 48 * HOUR).toISOString())
  // 다른 작업의 서비스는 그대로, 다시 돌려도 지운 것을 또 지우지 않음 (멱등)
  assert.equal(serviceState((await readJob(dir, other)).service!, T0 + 49 * HOUR), 'active')
  await sweepServices(dir, T0 + 50 * HOUR, drop)
  assert.deepEqual(dropped, ['up_aaaaaaaa'])
  // 서버가 꺼져 있던 동안 만료된 것도 다음 정리에서
  await sweepServices(dir, T0 + 200 * HOUR, drop)
  assert.deepEqual(dropped, ['up_aaaaaaaa', 'up_bbbbbbbb'])
})

test('정리 실패 → failed + 기록 + 다음 시도 시각, 그 뒤 재시도 성공 → deleted', async t => {
  const dir = await jobsDir(t)
  const id = 'cccccccc-0000-4000-8000-000000000003'

  await serviceJob(dir, id, published('up_cccccccc'))
  let fail = true
  const drop = async () => { if (fail) throw new Error('GeoServer 응답 없음') }
  const first = await sweepServices(dir, T0 + 49 * HOUR, drop)

  assert.equal(first[0]?.result, 'failed')
  const failed = (await readJob(dir, id)).service

  assert.equal(failed?.status, 'failed')
  assert.equal(failed?.cleanup?.error, 'GeoServer 응답 없음')
  assert.equal(failed?.cleanup?.attempts, 1)
  assert.ok(failed?.cleanup?.next)
  // 다음 시도 시각 전에는 다시 부르지 않고, 실패한 서비스는 열리지 않는다
  assert.deepEqual(await sweepServices(dir, T0 + 49 * HOUR + 60_000, drop), [])
  assert.notEqual(serviceState(failed!, T0 + 49 * HOUR), 'active')
  fail = false
  const retried = await sweepServices(dir, Date.parse(failed!.cleanup!.next!) + 1, drop)

  assert.equal(retried[0]?.result, 'deleted')
  assert.equal((await readJob(dir, id)).service?.cleanup?.attempts, 2)
})

test('정리 도중 멈춘 deleting·발행 실패 기록도 정리, 소유를 확인할 수 없는 레이어는 지우지 않음', async t => {
  const dir = await jobsDir(t)
  const stuck = 'dddddddd-0000-4000-8000-000000000004', half = 'eeeeeeee-0000-4000-8000-000000000005', odd = 'ffffffff-0000-4000-8000-000000000006'

  await serviceJob(dir, stuck, { ...published('up_dddddddd'), status: 'deleting' })
  await serviceJob(dir, half, { layer: 'up_eeeeeeee', status: 'failed' })
  // 기록의 레이어가 이 작업 id로 만든 이름이 아님 (샘플·남의 레이어일 수 있음)
  await serviceJob(dir, odd, published('geo_sample'), 'geo_sample')
  const dropped: string[] = []
  const results = await sweepServices(dir, T0 + 49 * HOUR, async layer => { dropped.push(layer) })

  assert.deepEqual(dropped.sort(), ['up_dddddddd', 'up_eeeeeeee'])
  assert.equal(results.find(r => r.job === odd)?.result, 'skipped')
  const kept = (await readJob(dir, odd)).service

  assert.equal(kept?.status, 'failed')
  assert.equal(kept?.cleanup?.stop, true)
  // 한 번 멈춘 것은 다시 시도하지 않는다
  await sweepServices(dir, T0 + 300 * HOUR, async layer => { dropped.push(layer) })
  assert.ok(!dropped.includes('geo_sample'))
})

test('파일 결과 검사: 3D Tiles 참조 파일·외부 tileset, 빠진 파일·절대 주소는 문제로', async t => {
  const out = await mkdtemp(join(tmpdir(), 'geo-out-'))

  t.after(() => rm(out, { recursive: true, force: true }))
  await mkdir(join(out, 'tiles', 'sub'), { recursive: true })
  await writeFile(join(out, 'tiles', 'a.b3dm'), 'b3dm')
  await writeFile(join(out, 'tiles', 'sub', 'b.pnts'), 'pnts')
  await writeFile(join(out, 'tiles', 'sub', 'tileset.json'), JSON.stringify({ root: { content: { uri: 'b.pnts' } } }))
  await writeFile(join(out, 'tiles', 'tileset.json'), JSON.stringify({ root: { content: { url: 'a.b3dm' }, children: [{ content: { uri: 'sub/tileset.json' } }] } }))
  const o = { id: 'tiles', kind: '3dtiles' as const, path: 'tiles/tileset.json', label: '3D Tiles', why: '' }
  const ok = await checkBundle(out, o, 'tiles')

  assert.equal(ok.ok, true, ok.problems.join())
  assert.equal(ok.files, 4)
  await writeFile(join(out, 'tiles', 'tileset.json'), JSON.stringify({ root: { content: { uri: 'missing.b3dm' }, children: [{ content: { uri: 'http://localhost:3000/api/jobs/x/files/c.b3dm' } }] } }))
  const bad = await checkBundle(out, o, 'tiles')

  assert.equal(bad.ok, false)
  assert.ok(bad.problems.some(p => p.includes('missing.b3dm')))
  assert.ok(bad.problems.some(p => p.includes('절대 주소')))
})

test('파일 결과 검사: quantized-mesh layer.json + 타일, PMTiles·GeoJSON 머리글, 없는 결과', async t => {
  const out = await mkdtemp(join(tmpdir(), 'geo-out-'))

  t.after(() => rm(out, { recursive: true, force: true }))
  await mkdir(join(out, 'terrain', '0', '0'), { recursive: true })
  await writeFile(join(out, 'terrain', 'layer.json'), JSON.stringify({ tiles: ['{z}/{x}/{y}.terrain'] }))
  await writeFile(join(out, 'terrain', '0', '0', '0.terrain'), 'mesh')
  assert.equal((await checkBundle(out, { id: 'mesh', kind: 'quantized-mesh', path: 'terrain', label: '', why: '' }, 'terrain')).ok, true)
  await writeFile(join(out, 'data.pmtiles'), Buffer.concat([Buffer.from('PMTiles'), Buffer.from([3])]))
  assert.equal((await checkBundle(out, { id: 'tiles', kind: 'pmtiles', path: 'data.pmtiles', label: '', why: '' }, 'data.pmtiles')).ok, true)
  await writeFile(join(out, 'data.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'a', height: 3 }, geometry: null }] }))
  const geojson = await checkBundle(out, { id: 'features', kind: 'geojson', path: 'data.geojson', label: '', why: '' }, 'data.geojson')

  assert.equal(geojson.ok, true)
  assert.deepEqual(geojson.fields, ['name', 'height'])
  assert.equal((await checkBundle(out, { id: 'x', kind: 'mvt', path: 'none/{z}/{x}/{y}.pbf', label: '', why: '' }, 'none')).ok, false)
})

test('공개 업로드 한도: 접속자마다 하루 1GiB, 다른 접속자·다음 날은 따로', () => {
  const day = Date.parse('2026-11-03T05:00:00Z')

  assert.equal(chargeDaily('1.1.1.1', DAILY_UPLOAD_BYTES - 10, day), true)
  assert.equal(chargeDaily('1.1.1.1', 11, day), false)
  assert.equal(chargeDaily('1.1.1.1', 10, day), true)
  assert.equal(chargeDaily('2.2.2.2', DAILY_UPLOAD_BYTES, day), true)
  assert.equal(chargeDaily('1.1.1.1', 1, day + 24 * HOUR), true)
})

test('주소·코드 변환: 외부 원천(위치·우편번호·경계)을 부르는 줄만 하루 한도에 센다', () => {
  assert.equal(lookupRows({ text: '1111010100100010000\n\n서울 강남구 테헤란로 152', options: { target: 'all' } }), 2)
  assert.equal(lookupRows({ rows: [{}, {}, {}], options: { inputType: 'location' } }), 3)
  assert.equal(lookupRows({ codes: ['11', '11110'] }), 2)
  // lookups=false는 전체 결과의 사전 전용 모드다. 직접 위치 조회를 무료로 만들지는 않는다.
  assert.equal(lookupRows({ rows: [{}, {}], options: { inputType: 'location', target: 'address', lookups: false } }), 2)
  assert.equal(lookupRows({ rows: [{}, {}], options: { target: 'location', lookups: false } }), 2)
  assert.equal(lookupRows({ rows: [{}, {}], options: { target: 'all', lookups: false } }), 0)
  // 사전만 쓰는 변환은 세지 않는다
  assert.equal(lookupRows({ text: '1111010100100010000', options: { target: 'pnu' } }), 0)
})

test('행 한도는 빈 입력·손상·NaN으로 초기화되지 않고 다음 UTC 날짜에만 갱신한다', () => {
  const charge = dailyCounter(2)
  const day = Date.parse('2026-11-08T00:00:00Z')

  assert.equal(charge('fixture', 2, day), true)

  for (const amount of [Number.NaN, -1, Infinity, 0.5]) assert.equal(charge('fixture', amount, day), false)
  assert.equal(charge('fixture', 0, day), true)
  assert.equal(charge('fixture', 1, Number.NaN), false)
  assert.equal(charge('fixture', 1, day), false)
  assert.equal(charge('fixture', 1, day + 24 * HOUR), true)
  assert.equal(lookupRows({ rows: [], options: { target: 'location' } }), 0)

  for (const raw of ['{"rows":"corrupt"}', '{"rows":[],"options":{"target":null}}']) {
    assert.throws(() => lookupRows(JSON.parse(raw)), { code: 'INVALID_INPUT' })
  }
})

test('공개 위치 한도는 동시 요청도 순차 차감하고 손상 입력이 소진된 한도를 돌려주지 않는다', async () => {
  const originalMode = process.env.GEO_PUBLIC_CONVERSIONS
  const originalClock = Date.now
  const day = Date.parse('2026-11-08T00:00:00Z')

  process.env.GEO_PUBLIC_CONVERSIONS = '1'
  Date.now = () => day

  try {
    chargeLinkLookups('fixture-concurrent', { rows: Array.from({ length: 1998 }, () => ({})), options: { target: 'location' } })
    const outcomes = await Promise.allSettled([1, 2, 3].map(() => Promise.resolve().then(() => chargeLinkLookups('fixture-concurrent', { rows: [{}], options: { target: 'location' } }))))

    assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 2)
    assert.equal(outcomes.filter(result => result.status === 'rejected').length, 1)
    assert.throws(() => chargeLinkLookups('fixture-concurrent', JSON.parse('{"rows":"corrupt"}')), { code: 'INVALID_INPUT' })
    assert.throws(() => chargeLinkLookups('fixture-concurrent', { rows: [{}], options: { target: 'location' } }), { code: 'DAILY_LOOKUP_LIMIT' })
    Date.now = () => day + 24 * HOUR
    chargeLinkLookups('fixture-concurrent', { rows: [{}], options: { target: 'location' } })
  } finally {
    Date.now = originalClock

    if (originalMode === undefined) delete process.env.GEO_PUBLIC_CONVERSIONS
    else process.env.GEO_PUBLIC_CONVERSIONS = originalMode
  }
})

test('입력 검증·기존 HTTP 오류는 유지하고 예상하지 못한 오류 내용은 응답에 노출하지 않는다', () => {
  const invalid = z.object({ value: z.string() }).safeParse({ value: 1 })

  assert.equal(invalid.success, false)

  if (!invalid.success) assert.throws(() => linkHttpError(invalid.error), { statusCode: 400 })
  const original = createError({ statusCode: 409, statusMessage: 'fixture conflict' })

  assert.throws(() => linkHttpError(original), error => error === original)
  assert.throws(() => linkHttpError(new Error('fixture-private-value')), { statusCode: 500, message: '주소 연계 처리 중 오류가 발생했습니다.' })
})


test('Coolify 설정 경로만 release로 전환하며 데이터·키 bind와 web 격리는 유지한다', async () => {
  const compose = JSON.parse(await readFile(new URL('../../deploy/compose.coolify.json', import.meta.url), 'utf8'))

  assert.deepEqual(compose.services.web.volumes, [
    '/srv/storage/sda/apps/geo/source/public/data:/public-data:ro',
    '/srv/storage/sda/apps/geo/worker-config/nginx-key.conf:/etc/nginx/private/worker-key.conf:ro',
    { type: 'bind', source: '${GEO_PUBLIC_NGINX_CONF:-/srv/storage/sda/apps/geo/source/deploy/public.nginx.conf}', target: '/etc/nginx/conf.d/default.conf', read_only: true },
    { type: 'bind', source: '${GEO_WORKER_PROXY_CONF:-/srv/storage/sda/apps/geo/source/deploy/worker.proxy.conf}', target: '/etc/nginx/geo-worker-proxy.conf', read_only: true },
  ])
  assert.deepEqual(compose.services.app.volumes, ['/srv/storage/sda/apps/geo/source/public/data:/app/.output/public/data:ro'])
  assert.equal(compose.services.app.image, '${GEO_VERIFIED_IMAGE:?verified image is required}')
  assert.equal(compose.services.web.read_only, true)
  assert.deepEqual(compose.services.web.cap_drop, ['ALL'])
  assert.deepEqual(compose.services.web.security_opt, ['no-new-privileges:true'])
  assert.equal(compose.services.web.mem_limit, '64m')
  assert.equal(compose.services.web.pids_limit, 64)
  assert.deepEqual(Object.keys(compose.services).sort(), ['app', 'web'])
})

// 공개 배포 업로드는 서버에 남기지 않는다: 내려받은 뒤 짧게, 안 받아도 일정 시간 뒤 원본·결과를 작업 폴더째 지운다 (시계 주입, 임시 폴더)
const MIN = 60_000
const JOB_A = '00000000-0000-4000-8000-00000000000a'
const JOB_B = '00000000-0000-4000-8000-00000000000b'
const JOB_C = '00000000-0000-4000-8000-00000000000c'
const JOB_D = '00000000-0000-4000-8000-00000000000d'

async function fakeJob(jobs: string, id: string, job: Partial<Job>, finished: number) {
  const dir = join(jobs, id)

  await mkdir(join(dir, 'raw'), { recursive: true })
  await writeFile(join(dir, 'raw', 'input.csv'), 'x,y\n1,2\n')
  await writeFile(join(dir, 'job.json'), JSON.stringify({ id, format: 'attribute/csv', name: 'a.csv', bytes: 8, state: 'done', createdAt: new Date(finished).toISOString(), ...job }))
  await utimes(join(dir, 'job.json'), finished / 1000, finished / 1000)

  return dir
}

test('공개 업로드: 내려받지 않은 결과는 완료 뒤 정한 시간에, 내려받은 결과는 유예 뒤 원본째 지운다', async () => {
  const root = await mkdtemp(join(tmpdir(), 'geo-ephemeral-'))
  const jobs = join(root, 'jobs')
  const stage = join(root, 'stage')

  try {
    const a = await fakeJob(jobs, JOB_A, { ephemeral: true }, T0)
    const b = await fakeJob(jobs, JOB_B, { ephemeral: true }, T0)
    await fakeJob(jobs, JOB_C, { ephemeral: true, state: 'running' }, T0 - 600 * MIN)
    await fakeJob(jobs, JOB_D, {}, T0 - 600 * MIN)

    assert.equal(await ephemeralExpiry(a, JSON.parse(await readFile(join(a, 'job.json'), 'utf8'))), T0 + RESULT_MINUTES * MIN)
    await markDownloaded(b, T0 + 2 * MIN)
    await markDownloaded(b, T0 + 9 * MIN) // 처음 내려받은 시각만 센다
    assert.equal(await ephemeralExpiry(b, JSON.parse(await readFile(join(b, 'job.json'), 'utf8'))), T0 + (2 + DOWNLOAD_GRACE_MINUTES) * MIN)

    assert.deepEqual(await sweepEphemeral(jobs, stage, T0 + 5 * MIN), { jobs: [], staged: [] })
    assert.deepEqual((await sweepEphemeral(jobs, stage, T0 + (2 + DOWNLOAD_GRACE_MINUTES) * MIN)).jobs, [JOB_B])
    assert.ok(existsSync(a) && !existsSync(b))
    assert.deepEqual((await sweepEphemeral(jobs, stage, T0 + RESULT_MINUTES * MIN)).jobs, [JOB_A])
    assert.ok(!existsSync(a))
    // 실행 중 작업과 임시 표시가 없는 예전 작업은 오래돼도 남긴다
    assert.deepEqual((await sweepEphemeral(jobs, stage, T0 + 10_000 * MIN)).jobs, [])
    assert.ok(existsSync(join(jobs, JOB_C, 'raw', 'input.csv')) && existsSync(join(jobs, JOB_D, 'raw', 'input.csv')))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('공개 업로드: 변환을 시작하지 않은 임시 대기 파일과 조각만 정한 시간 뒤 지우고, 예전 파일은 남기며, 폴더가 없으면 만들지 않는다', async () => {
  const root = await mkdtemp(join(tmpdir(), 'geo-ephemeral-'))
  const stage = join(root, 'stage')

  try {
    assert.deepEqual(await sweepEphemeral(join(root, 'jobs'), stage, T0), { jobs: [], staged: [] })
    assert.ok(!existsSync(stage) && !existsSync(join(root, 'jobs')))

    const staged = async (id: string, at: number, ephemeral: boolean) => {
      await mkdir(join(stage, id), { recursive: true })
      await writeFile(join(stage, id, 'input.csv'), 'x,y\n')
      await writeFile(join(stage, id, 'stage.json'), JSON.stringify({ id, name: 'a.csv', bytes: 4, ext: '.csv', file: 'x', ...(ephemeral && { ephemeral }) }))
      await utimes(join(stage, id, 'stage.json'), at / 1000, at / 1000)
    }

    await staged(JOB_A, T0, true)
    await staged(JOB_B, T0 + 20 * MIN, true)
    // 정리 규칙 이전에 맡긴 파일(임시 표시 없음)은 오래돼도 남긴다 — 운영의 기존 업로드 보존
    await staged(JOB_D, T0 - 600 * MIN, false)
    await mkdir(join(stage, EPHEMERAL_PARTS), { recursive: true })
    await mkdir(join(stage, '_parts'), { recursive: true })
    await mkdir(join(stage, 'keep-me'), { recursive: true })
    await writeFile(join(stage, EPHEMERAL_PARTS, JOB_C), 'part')
    await writeFile(join(stage, '_parts', JOB_C), 'old part')
    await utimes(join(stage, EPHEMERAL_PARTS, JOB_C), T0 / 1000, T0 / 1000)
    await utimes(join(stage, '_parts', JOB_C), T0 / 1000, T0 / 1000)

    const swept = await sweepEphemeral(join(root, 'jobs'), stage, T0 + STAGE_MINUTES * MIN)

    assert.deepEqual(swept.staged.sort(), [`${EPHEMERAL_PARTS}/${JOB_C}`, JOB_A].sort())
    assert.ok(existsSync(join(stage, JOB_B)) && existsSync(join(stage, JOB_D, 'input.csv')) && existsSync(join(stage, '_parts', JOB_C)) && existsSync(join(stage, 'keep-me')))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('공개 업로드 정리: 잠금을 못 잡으면(변환·배포·백업 중) 건너뛰고, 작업자가 뜨기 전부터 있던 작업은 보호 시간 동안 남긴다', async () => {
  const root = await mkdtemp(join(tmpdir(), 'geo-ephemeral-'))
  const jobs = join(root, 'jobs')
  const stage = join(root, 'stage')

  try {
    await fakeJob(jobs, JOB_A, { ephemeral: true }, T0)
    const expired = T0 + RESULT_MINUTES * MIN
    const busy = async () => false

    // 잠금을 다른 쪽이 잡고 있으면 지우지 않고 다음 차례로
    assert.deepEqual((await sweepEphemeral(jobs, stage, expired, { remove: busy })).jobs, [])
    assert.ok(existsSync(join(jobs, JOB_A, 'raw', 'input.csv')))

    // 작업자가 완료 뒤에 떴으면 그 전부터 있던 작업은 보호 시간 동안 남김 → 보호 시간이 지나면 지움
    const startedAt = expired - MIN

    assert.deepEqual((await sweepEphemeral(jobs, stage, expired, { startedAt })).jobs, [])
    assert.deepEqual((await sweepEphemeral(jobs, stage, startedAt + STARTUP_GRACE_MINUTES * MIN, { startedAt })).jobs, [JOB_A])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
