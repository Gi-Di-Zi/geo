import ExcelJS from 'exceljs-community'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium, expect } from '@playwright/test'
import geojson from '../../shared/catalog/vector-2d/geojson.ts'
import { fileUploadRecipes } from '../../shared/conversion.ts'

const base = process.env.VIZ_TEST_URL || 'http://localhost:3000'
const launch = () => chromium.launch(process.env.VIZ_BROWSER_PATH ? { executablePath: process.env.VIZ_BROWSER_PATH } : { channel: 'chrome' })
const file = (name: string, text: string) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) })

test('배경지도는 서버가 허용한 것만 열고 저장 공간과 대기열을 전송 전에 확인한다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 860 } })
  const tiles: string[] = []
  const uploads: string[] = []
  const queue = { busy: true, waiting: 1, full: false, limit: 4 }
  let uploadBytes = 0

  await page.route('https://**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  await page.route('**/api/jobs/capabilities', route => route.fulfill({ json: { vworld: true, uploadBytes, queue, service: false, conversionConfigured: true } }))
  await page.route('**/api/jobs/capabilities?*', route => {
    tiles.push(route.request().url())

    return route.fulfill({ status: 204 })
  })
  await page.route('**/api/jobs', route => {
    uploads.push(route.request().method())

    return route.abort()
  })
  await page.goto(base + '/viz/upload')
  await expect(page.getByText(/서버 저장 공간이 부족/)).toBeVisible()
  await page.getByLabel('파일 선택', { exact: true }).setInputFiles(file('sample.csv', '경도,위도,name\n126.98,37.56,시청'))
  await expect(page.getByRole('button', { name: '정상 1건 GeoJSON 저장' })).toBeVisible()
  const start = page.getByRole('button', { name: '지도에서 보기', exact: true })

  await expect(page.getByText(/서버 저장 공간이 부족/)).toBeVisible()
  await expect(start).toBeDisabled()
  await page.getByRole('button', { name: '확장자·도구·지도 설정 변경' }).click()
  await page.getByRole('button', { name: /OpenLayers 2D/ }).click()
  await page.locator('#basemap').selectOption('satellite')
  await page.getByRole('button', { name: '원본 미리보기 · OpenLayers' }).click()
  await expect.poll(() => tiles.length).toBeGreaterThan(0)
  assert.ok(tiles.every(url => url.startsWith(base + '/api/jobs/capabilities?basemap=satellite&z=')))
  await page.keyboard.press('Escape')
  uploadBytes = 1024
  await page.getByRole('button', { name: '상태 다시 확인' }).click()
  await expect(page.getByText(/2번째로 대기/)).toBeVisible()
  await expect(start).toBeEnabled()
  queue.waiting = 4
  queue.full = true
  await start.click()
  await expect(page.getByText(/4건이 대기 중/)).toBeVisible()
  await expect(start).toBeDisabled()
  assert.deepEqual(uploads, [])
})

test('국내외 좌표가 섞인 파일은 VWorld를 선택해도 OSM으로 미리 본다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage()
  const tiles: string[] = []

  await page.route('**/api/jobs/capabilities', route => route.fulfill({ json: { vworld: true, conversionConfigured: false } }))
  await page.route('**/api/jobs/capabilities?*', route => {
    tiles.push(route.request().url())

    return route.abort()
  })
  await page.route('https://**/*', route => route.request().url().startsWith(base + '/') ? route.fallback() : route.abort())
  await page.goto(base + '/viz/upload')
  await expect(page.locator('#basemap option[value="vworld"]')).toBeEnabled()
  await page.getByLabel('파일 선택', { exact: true }).setInputFiles(file('places.csv', 'lon,lat,name\n126.98,37.56,서울\n139.69,35.68,도쿄'))
  await expect(page.getByRole('button', { name: '정상 2건 GeoJSON 저장' })).toBeVisible()
  await page.getByRole('button', { name: /OpenLayers 2D/ }).click()
  await page.locator('#basemap').selectOption('vworld')
  await page.getByRole('button', { name: '원본 미리보기 · OpenLayers' }).click()
  await expect(page.getByRole('dialog').getByRole('link', { name: /OpenStreetMap/ })).toBeVisible()
  await expect(page.locator('#basemap')).toHaveValue('osm')
  assert.deepEqual(tiles, [])
})

test('작업을 다시 열어도 대기 순번에서 자동으로 변환 진행 화면으로 넘어간다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage()
  const id = '00000000-0000-4000-8000-000000000003'
  let queuePosition = 2

  await page.route('**/api/jobs/' + id, route => route.fulfill({ json: {
    job: { id, format: 'attribute/csv', method: 'gdal', name: 'test.csv', bytes: 20, state: 'running',
      createdAt: new Date().toISOString(), waiting: queuePosition > 0, queuePosition },
    report: null, live: '', now: Date.now(), deleteAt: null,
  } }))
  await page.goto(base + '/viz/attribute/csv/view?job=' + id)
  await expect(page.getByText('변환 대기 2번째')).toBeVisible()
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
  queuePosition = 1
  await expect(page.getByText('변환 대기 1번째')).toBeVisible()
  queuePosition = 0
  await expect(page.getByText('변환 중', { exact: true })).toBeVisible()
})

test('지도 만들기 페이지와 독립 실행 도구는 더 이상 제공하지 않는다', async () => {
  for (const path of ['/workbench', '/geo-workbench.html']) {
    const r = await fetch(base + path, { redirect: 'manual' })

    assert.equal(r.status, 404, path)
  }
})

test('업로드 전에도 확장자, 도구, 지도 선택이 가능하며 파일과 맞지 않는 설정은 전송하지 않는다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 820 } })
  const errors: string[] = []

  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/jobs')) errors.push('미리 전송') })
  await page.route('**/api/jobs/capabilities', route => route.fulfill({ json: { service: false, ephemeral: true, downloadGraceMinutes: 10, resultMinutes: 30 } }))
  await page.goto(base + '/viz/upload?format=attribute/csv&viewer=maplibre&form=html')
  await expect(page.getByRole('status').filter({ hasText: '민감한 자료' })).toContainText('첫 다운로드 완료 10분 후')
  const format = page.getByLabel('확장자 선택')
  const tools = page.getByRole('group', { name: '도구 선택' })
  const maps = page.getByRole('group', { name: '지도 선택' })
  const input = page.getByLabel('파일 선택', { exact: true })
  const start = page.getByRole('button', { name: '지도에서 보기' })

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('공간 파일 시각화')
  await expect(format).toHaveValue('attribute/csv')
  await expect(maps.getByRole('button', { name: /^MapLibre 2/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(start).toBeDisabled()
  await expect(page.locator('#delivery')).toHaveCount(0)
  await format.selectOption('vector-25d/geojson')
  await tools.getByRole('button', { name: /mago/ }).click()
  await expect(maps.getByRole('button', { name: /OpenLayers/ })).toBeDisabled()
  await expect(maps.getByRole('button', { name: /MapLibre 미지원/ })).toBeDisabled()
  await expect(maps.locator('[aria-pressed=true]:enabled')).toHaveCount(1)
  await format.selectOption('model-3d/i3dm')
  await expect(maps.getByRole('button', { name: /CesiumJS/ })).toHaveAttribute('aria-pressed', 'true')
  await input.setInputFiles(file('points.csv', 'name,address\na,b'))
  await expect(page.getByRole('alert')).toContainText('좌표 열')
  await expect(start).toBeDisabled()
  await input.setInputFiles(file('points.csv', 'x,y\n200000,450000'))
  await expect(format).toHaveValue('attribute/csv')
  await expect(format.locator('option:enabled')).toHaveCount(1)
  await expect(start).toBeDisabled()
  await page.getByLabel('원본 좌표계').fill('EPSG:5186')
  await expect(start).toBeEnabled()
  await page.getByText('처리 목적과 다운로드 설정').click()
  await expect(page.getByLabel('먼저 표시할 결과')).toHaveValue('html')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.getByRole('button', { name: '파일 빼기' }).click()
  await expect(start).toBeDisabled()
  await expect(page.getByLabel('원본 좌표계')).toHaveCount(0)
  await format.selectOption('raster/tif')
  await page.route('**/api/jobs/capabilities', route => route.fulfill({ json: { service: true, ephemeral: false } }))
  await page.goto(base + '/viz/upload?format=attribute/csv&delivery=service')
  await expect(page.getByLabel('제공 방식')).toHaveValue('service')
  await expect(tools.getByRole('button', { name: /GeoServer/ }).first()).toBeEnabled()
  await page.getByLabel('제공 방식').selectOption('file')
  await expect(tools.getByRole('button', { name: /GeoServer/ })).toHaveCount(0)
  assert.deepEqual(errors, [])
})

test('선택한 도구로 한 번만 전송하고 시험 응답의 점 레이어를 OpenLayers로 그린다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage()
  const recipe = fileUploadRecipes(geojson).find(r => r.id === 'gdal')

  assert.ok(recipe)
  const center = [126.98, 37.56]
  const points = JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: center } }] })
  const id = 'a0000000-0000-4000-8000-000000000001'
  const bodies: string[] = []
  const referrers: string[] = []

  await page.route('https://**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  await page.route('https://tile.openstreetmap.org/**', route => {
    referrers.push(route.request().headers().referer ?? '')

    return route.abort()
  })
  await page.route('**/api/jobs', route => {
    bodies.push(route.request().postDataBuffer()?.toString() ?? '')

    return route.fulfill({ json: { id } })
  })
  await page.route('**/api/jobs/' + id, route => route.fulfill({ json: {
    job: { id, method: 'gdal', state: 'done', intent: { viewer: 'ol', primary: 'features' }, recipe: { ...recipe, view: { center, zoom: 12 } } },
    report: null, now: Date.now(),
  } }))
  await page.route('**/api/jobs/' + id + '/files/**', route => route.fulfill({ contentType: 'application/geo+json', body: points }))
  await page.route('**/data/status.json', route => route.fulfill({ json: [
    { format: 'vector-2d/geojson', recipes: [{ id: 'gdal', state: 'done' }] },
  ] }))
  await page.goto(base + '/viz/upload')
  await page.getByLabel('확장자 선택').selectOption('vector-2d/geojson')
  const tools = page.getByRole('group', { name: '도구 선택' })

  await tools.getByRole('button', { name: /tippecanoe/ }).click()
  await tools.getByRole('button', { name: /GDAL/ }).click()
  await page.getByRole('button', { name: /OpenLayers/ }).click()
  await page.getByLabel('배경지도').selectOption('osm')
  await expect(page.getByRole('link', { name: /같은 형식의 공개 예시/ })).toHaveAttribute('href', '/viz/vector-2d/geojson/view?tool=gdal&viewer=ol')
  await page.getByLabel('파일 선택', { exact: true }).setInputFiles(file('point.geojson', points))
  await page.getByRole('button', { name: '지도에서 보기' }).click()
  await expect(page).toHaveURL(base + '/viz/vector-2d/geojson/view?job=' + id + '&viewer=ol')
  assert.equal(bodies.length, 1)

  for (const [name, value] of [['format', 'vector-2d/geojson'], ['viewer', 'ol'], ['method', 'gdal']]) {
    assert.ok(bodies[0]?.includes('name="' + name + '"\r\n\r\n' + value + '\r\n'))
  }

  assert.ok(bodies[0]?.includes(points))
  await expect(page.locator('summary[title="뷰어 전환"]')).toContainText('OpenLayers')
  await expect(page.locator('summary[title="배경지도"]')).toContainText('OSM')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  await expect(page.getByRole('link', { name: '© OpenStreetMap', exact: true })).toBeVisible()
  const layer = page.locator('.ol-layer canvas').last()

  await expect(layer).toBeInViewport()
  await expect.poll(() => referrers.length).toBeGreaterThan(0)
  assert.deepEqual([...new Set(referrers)], [new URL(base).origin + '/'])
  await expect.poll(() => layer.evaluate(el => {
    if (!(el instanceof HTMLCanvasElement)) return 0

    return el.getContext('2d')?.getImageData(el.width / 2, el.height / 2, 1, 1).data[3] ?? 0
  })).toBeGreaterThan(0)
  await page.getByText('결과 내려받기', { exact: true }).click()
  await expect(page.getByRole('link', { name: /GeoJSON 내려받기/ })).toHaveAttribute('href', '/api/jobs/' + id + '/download/features')
  await page.getByRole('link', { name: '다른 파일 보기' }).click()
  await expect(page.getByLabel('확장자 선택')).toHaveValue('vector-2d/geojson')
  await expect(page.getByRole('button', { name: '지도에서 보기' })).toBeDisabled()
})

test('위경도 CSV와 GeoJSON 원본을 서버에 보내지 않고 선택한 지도에서 본다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 375, height: 820 } })
  const errors: string[] = []

  page.on('pageerror', e => errors.push(e.name))
  page.on('request', request => { if (request.method() === 'POST') errors.push('업로드 발생') })
  await page.route('https://**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  await page.goto(base + '/viz/upload', { waitUntil: 'networkidle' })

  const input = page.getByLabel('파일 선택', { exact: true })
  const show = page.getByRole('button', { name: '원본 미리보기 · OpenLayers' })
  const modal = page.getByRole('dialog', { name: '원본 미리보기' })

  for (const example of [
    file('points.csv', '경도,위도,name\n126.98,37.56,"test, a"'),
    file('point.geojson', '{"type":"Feature","geometry":{"type":"Point","coordinates":[126.98,37.56]},"properties":{"name":"test"}}'),
  ]) {
    await input.setInputFiles(example)
    await expect(page.locator('.inspection strong')).toBeVisible()

    if (example.name === 'points.csv') {
      const settings = page.getByRole('button', { name: '확장자·도구·지도 설정 변경' })

      await expect(settings).toHaveAttribute('aria-expanded', 'false')
      await settings.click()
      await expect(page.getByRole('button', { name: '상세 설정 접기' })).toHaveAttribute('aria-expanded', 'true')
    }

    await page.getByRole('button', { name: /OpenLayers 2D/ }).click()
    await show.click()
    await expect(modal).toBeVisible()
    const layer = modal.locator('.ol-layer canvas').last()

    await expect(layer).toBeInViewport()
    await expect.poll(() => layer.evaluate(el => {
      if (!(el instanceof HTMLCanvasElement)) return 0

      return el.getContext('2d')?.getImageData(el.width / 2, el.height / 2, 1, 1).data[3] ?? 0
    })).toBeGreaterThan(0)
    await modal.getByLabel('미리보기 색상').selectOption({ label: '빨강' })
    await expect.poll(() => layer.evaluate(el => {
      if (!(el instanceof HTMLCanvasElement)) return []
      const pixel = el.getContext('2d')?.getImageData(el.width / 2, el.height / 2, 1, 1)

      return pixel ? Array.from(pixel.data.slice(0, 3)) : []
    })).toEqual([218, 37, 37])
    assert.equal(await modal.evaluate(el => el.scrollWidth > el.clientWidth), false)
    await page.keyboard.press('Escape')
    await expect(modal).toHaveCount(0)
    await page.getByRole('button', { name: '파일 빼기' }).click()
  }

  await input.setInputFiles(file('invalid.csv', 'longitude,latitude\n,37'))
  await expect(page.locator('.inspection strong')).toContainText('CSV')
  await expect(show).toHaveCount(0)
  await expect(page.getByText('2행 · 경도 누락')).toBeVisible()
  await expect(page.getByRole('button', { name: '지도에서 보기' })).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('좌표와 파일 형식')
  await expect(modal).toHaveCount(0)
  await input.setInputFiles(file('projected.csv', 'x,y\n200000,450000'))
  await expect(page.getByLabel('원본 좌표계')).toBeVisible()
  await expect(show).toHaveCount(0)
  assert.deepEqual(errors, [])
})

test('파일 다운로드를 선택하면 지도를 열지 않고 결과를 받으며 같은 작업을 지도에서 다시 볼 수 있다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 850 } })
  const recipe = fileUploadRecipes(geojson).find(r => r.id === 'gdal')

  assert.ok(recipe)
  const center = [126.98, 37.56]
  const points = JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: center } }] })
  const id = 'a0000000-0000-4000-8000-000000000003'
  const bodies: string[] = []
  const errors: string[] = []
  let polls = 0, tiles = 0

  page.on('pageerror', e => errors.push(e.message))
  await page.route('https://**/*', route => {
    if (route.request().url().includes('tile.openstreetmap.org')) tiles++

    return route.request().url().startsWith(base + '/') ? route.continue() : route.abort()
  })
  await page.route('**/api/jobs/capabilities', route => route.fulfill({ json: { service: true, ephemeral: true, downloadGraceMinutes: 10, resultMinutes: 30 } }))
  await page.route('**/api/jobs', route => {
    bodies.push(route.request().postDataBuffer()?.toString() ?? '')

    return route.fulfill({ json: { id } })
  })
  await page.route('**/api/jobs/' + id, route => route.fulfill({ json: {
    job: {
      id, name: 'layer.geojson', method: 'gdal', state: ++polls === 1 ? 'running' : 'done',
      createdAt: new Date().toISOString(), intent: { primary: 'features', form: 'files' }, recipe: { ...recipe, view: { center, zoom: 12 } },
    },
    report: null, live: '', now: Date.now(),
  } }))
  await page.route('**/api/jobs/' + id + '/download/features', route => route.fulfill({
    contentType: 'application/octet-stream',
    headers: { 'Content-Disposition': `attachment; filename="features.geojson"; filename*=UTF-8''layer.geojson` },
    body: points,
  }))
  await page.route('**/api/jobs/' + id + '/files/**', route => route.fulfill({ contentType: 'application/geo+json', body: points }))
  await page.goto(base + '/viz/upload?format=vector-2d/geojson&delivery=service', { waitUntil: 'networkidle' })
  await expect(page.getByRole('radio', { name: '지도에서 보기' })).toBeChecked()
  await expect(page.getByLabel('제공 방식')).toHaveValue('service')
  await page.getByRole('radio', { name: '파일 다운로드' }).check()
  await expect(page.getByLabel('제공 방식')).toHaveCount(0)
  await expect(page.getByRole('group', { name: '지도 선택' })).toHaveCount(0)
  await expect(page.getByLabel('배경지도')).toHaveCount(0)
  const start = page.getByRole('button', { name: '파일 다운로드', exact: true })

  await expect(start).toBeDisabled()
  await page.getByRole('button', { name: /GDAL/ }).click()
  await page.getByLabel('파일 선택', { exact: true }).setInputFiles(file('layer.geojson', points))
  await expect(start).toBeEnabled()
  assert.equal(bodies.length, 0)
  await start.click()
  await expect(page).toHaveURL(base + '/viz/vector-2d/geojson/view?job=' + id + '&result=download')
  const result = page.getByRole('region', { name: '내 파일 결과 내려받기' })
  const link = result.getByRole('link', { name: /GeoJSON 내려받기/ })

  await expect(link).toBeVisible({ timeout: 12000 })
  await expect(link).toHaveAttribute('href', '/api/jobs/' + id + '/download/features')
  await expect(page.locator('canvas')).toHaveCount(0)
  assert.equal(tiles, 0)
  assert.equal(bodies.length, 1)
  assert.ok(bodies[0]?.includes('name="delivery"\r\n\r\nfile\r\n'))
  assert.ok(!bodies[0]?.includes('name="viewer"'))
  const pending = page.waitForEvent('download')

  await link.click()
  const saved = await pending

  assert.equal(saved.suggestedFilename(), 'layer.geojson')
  assert.equal(await readFile(await saved.path(), 'utf8'), points)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)

  if (process.env.VIZ_SCREENSHOTS_DIR) await page.screenshot({ path: process.env.VIZ_SCREENSHOTS_DIR + '/download.png', fullPage: true })
  await result.getByRole('link', { name: '지도에서 보기' }).click()
  await expect(page.locator('summary[title="뷰어 전환"]')).toBeVisible()
  await expect(page).toHaveURL(base + '/viz/vector-2d/geojson/view?job=' + id)
  assert.equal(bodies.length, 1)
  assert.deepEqual(errors, [])
})

test('모바일에서 파일을 먼저 고르고 오류 목록과 정상 항목을 전송 전에 확인한다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const sent: string[] = []

  await page.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  await page.route('**/api/jobs', route => {
    sent.push(route.request().postDataBuffer()?.toString() ?? '')

    return route.fulfill({ status: 422, json: { message: '테스트 종료' } })
  })
  await page.goto(base + '/viz/upload', { waitUntil: 'networkidle' })
  await expect(page.locator('label.drop')).toBeInViewport({ ratio: 1 })
  const input = page.getByLabel('파일 선택', { exact: true })
  const submit = page.getByRole('button', { name: '지도에서 보기' })
  const sample = file('시설.csv', 'id,경도,위도,name\nA,127,37,센터\nB,127,,비공개\nC,127.1,37.1,분점')

  await input.setInputFiles(sample)
  await expect(page.getByText('전체 3건 · 정상 2건 · 오류 1건')).toBeVisible()
  await expect(submit).toBeDisabled()
  await expect(page.getByText('3행 · 위도 누락')).toBeVisible()
  const pending = page.waitForEvent('download')

  await page.getByRole('button', { name: /오류 목록 CSV 받기/ }).click()
  const saved = await pending
  const report = await readFile(await saved.path(), 'utf8')

  assert.match(report, /3,"위도 누락"/)
  assert.doesNotMatch(report, /비공개/)
  await page.getByRole('button', { name: /정상 항목 미리보기/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('checkbox', { name: /정상 2건만 서버에 전송/ }).check()
  await expect(submit).toBeEnabled()
  await input.setInputFiles(file('다른.csv', 'id,x,y\nA,127,37\nB,127,'))
  await expect(page.getByText('전체 2건 · 정상 1건 · 오류 1건')).toBeVisible()
  await expect(submit).toBeDisabled()
  await input.setInputFiles(sample)
  await page.getByRole('checkbox', { name: /정상 2건만 서버에 전송/ }).check()
  assert.equal(sent.length, 0)
  await submit.click()
  await expect.poll(() => sent.length).toBe(1)
  assert.ok(sent[0]?.includes('A,127,37,센터'))
  assert.ok(sent[0]?.includes('C,127.1,37.1,분점'))
  assert.ok(!sent[0]?.includes('비공개'))

  if (process.env.VIZ_SCREENSHOTS_DIR) await page.screenshot({ path: process.env.VIZ_SCREENSHOTS_DIR + '/quality-upload.png', fullPage: true })
})

test('엑셀 시트를 바꾸면 좌표 열과 검사 결과가 바뀌고 선택한 표만 전송한다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 840 } })
  const book = new ExcelJS.Workbook()

  book.addWorksheet('시설').addRows([['id', '경도', '위도'], ['이전값', 128, 38]])
  book.addWorksheet('두번째').addRows([['id', '가로', '세로'], ['001', 127, 37], ['002', 126, 36]])
  book.addWorksheet('숨김', { state: 'hidden' }).addRow(['비공개'])
  const sent: string[] = []

  await page.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  await page.route('**/api/jobs', route => {
    sent.push(route.request().postDataBuffer()?.toString() ?? '')

    return route.fulfill({ status: 422, json: { message: '시험 완료' } })
  })
  await page.goto(base + '/viz/upload', { waitUntil: 'networkidle' })
  await page.getByLabel('확장자 선택').selectOption('xlsx')
  await page.getByLabel('파일 선택', { exact: true }).setInputFiles({
    name: '목록.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(await book.xlsx.writeBuffer()),
  })
  await expect(page.getByText('전체 1건 · 정상 1건 · 오류 0건')).toBeVisible()
  const sheet = page.getByLabel('엑셀 시트')

  await expect(sheet.locator('option')).toHaveText(['시설', '두번째'])
  await expect(page.getByText(/엑셀 원본과 선택한 시트의 CSV는 각각 최대 2MiB/)).toBeVisible()
  await sheet.selectOption({ label: '두번째' })
  const submit = page.getByRole('button', { name: '지도에서 보기' })

  await expect(submit).toBeDisabled()
  await page.getByLabel('경도 (X)').selectOption({ label: '가로' })
  await page.getByLabel('위도 (Y)').selectOption({ label: '세로' })
  await expect(page.getByText('전체 2건 · 정상 2건 · 오류 0건')).toBeVisible()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.getByRole('button', { name: /원본 미리보기/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  assert.deepEqual(sent, [])

  if (process.env.VIZ_SCREENSHOTS_DIR) await page.screenshot({ path: process.env.VIZ_SCREENSHOTS_DIR + '/sheet-mobile.png', fullPage: true })
  await submit.click()
  await expect.poll(() => sent.length).toBe(1)
  assert.match(sent[0]!, /127,37,001/)
  assert.match(sent[0]!, /attribute\/csv/)
  assert.doesNotMatch(sent[0]!, /비공개|이전값|\.xlsx/)
  // 요청을 받은 직후에는 아직 전송 중이라 파일 입력이 잠겨 있다.
  await expect(page.getByRole('alert')).toHaveText('시험 완료')
  const input = page.getByLabel('파일 선택', { exact: true })

  await expect(input).toBeEnabled()
  const csv = file('large.csv', 'id,lon,lat\n' + 'a,127,37\n'.repeat(10001))

  await input.setInputFiles(csv)
  await expect(page.getByText('large.csv', { exact: true })).toBeVisible()
  await expect(page.getByText(/좌표·도형 검사 미완료/)).toBeVisible()
  await expect(submit).toBeEnabled()
  assert.equal(sent.length, 1)
})

test('주소로 위치를 찾을 때 전송 전 확인, 중복 제거, 직접 입력과 GeoJSON 저장을 지원한다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage()
  const queries: string[] = []

  await page.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  await page.route('**/api/jobs', route => {
    queries.push('업로드')

    return route.abort()
  })
  await page.route('https://api.poesis.kr/**', route => {
    queries.push(new URL(route.request().url()).searchParams.get('q') ?? '')

    return route.fulfill({ json: { error: '', results: [{ ko_common: '서울특별시 중구', ko_doro: '중앙로 10', ko_jibeon: '가동 1', postcode5: '00000' }] } })
  })
  await page.route('https://photon.komoot.io/**', route => {
    queries.push(new URL(route.request().url()).searchParams.get('q') ?? '')

    return route.fulfill({ json: { features: [{
      properties: { countrycode: 'KR', street: '중앙로', housenumber: '10', postcode: '00000' },
      geometry: { type: 'Point', coordinates: [127, 37] },
    }] } })
  })
  await page.goto(base + '/viz/upload', { waitUntil: 'networkidle' })
  const input = page.getByLabel('파일 선택', { exact: true })

  await input.setInputFiles(file('목록.csv', 'id,주소\n001,서울 중구 중앙로 10 101호\n002,서울 중구 중앙로 10 202호\n003,미지정'))
  const lookup = page.getByRole('button', { name: '주소 조회 · 1건' })

  await expect(lookup).toBeVisible()
  assert.deepEqual(queries, [])
  await lookup.click()
  await expect(page.getByText('전체 3건 · 정상 2건 · 오류 1건')).toBeVisible()
  await expect(page.getByRole('button', { name: '지도에서 보기' })).toBeDisabled()
  await page.getByRole('button', { name: '직접 입력' }).click()
  await page.getByLabel('경도', { exact: true }).fill('128')
  await page.getByLabel('위도', { exact: true }).fill('38')
  await expect(page.getByText('전체 3건 · 정상 3건 · 오류 0건')).toBeVisible()
  const pending = page.waitForEvent('download')

  await page.getByRole('button', { name: '정상 3건 GeoJSON 저장' }).click()
  const saved = await pending
  const result = await readFile(await saved.path(), 'utf8')

  assert.match(result, /"coordinates":\[128,38\]/)
  assert.match(result, /"id":"001"/)
  assert.deepEqual(queries, ['서울 중구 중앙로 10', '서울특별시 중구 중앙로 10'])

  if (process.env.VIZ_SCREENSHOTS_DIR) await page.screenshot({ path: process.env.VIZ_SCREENSHOTS_DIR + '/addresses.png', fullPage: true })
  await input.setInputFiles(file('빈표.csv', 'id,주소\nA,주소 없음'))
  await expect(page.getByRole('button', { name: /GeoJSON 저장/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '지도에서 보기' })).toBeDisabled()
})

test('서버 변환이 없는 환경에서도 모바일에서 자료를 보내지 않고 한 CSV의 연말·연초를 비교한다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 360, height: 760 }, hasTouch: true })
  const posts: string[] = []

  await page.route('**/api/jobs/capabilities', route => route.fulfill({ json: { conversionConfigured: false, service: false } }))
  await page.route('**/*', route => {
    if (route.request().method() === 'POST') {
      posts.push(route.request().url())

      return route.abort()
    }

    return route.fallback()
  })
  await page.goto(base + '/viz/upload', { waitUntil: 'networkidle' })
  await expect(page.getByText(/현재 서버 변환을 사용할 수 없습니다/)).toBeVisible()
  await page.getByLabel('파일 선택', { exact: true }).setInputFiles(file('dates.csv', 'id,lon,lat,date,name\nA,127,37,01/01/2026,신관\nA,127,37,12/31/2025,본관'))
  const options = page.getByRole('button', { name: '확장자·도구·지도 설정 변경' })

  await expect(options).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByLabel('확장자 선택')).toBeHidden()
  await options.tap()
  await expect(page.getByLabel('확장자 선택')).toBeVisible()
  await page.getByRole('button', { name: '상세 설정 접기' }).tap()
  await expect(page.getByRole('button', { name: '지도에서 보기' })).toBeDisabled()
  await expect(page.getByRole('button', { name: /원본 미리보기/ })).toBeEnabled()

  if (process.env.VIZ_SCREENSHOTS_DIR) {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await page.screenshot({ path: process.env.VIZ_SCREENSHOTS_DIR + '/mobile-transfer.png', fullPage: true })
  }

  await page.getByRole('button', { name: '이 자료로 비교하기' }).tap()
  await expect(page).toHaveURL(base + '/compare')
  await expect(page.getByLabel('1번째 파일 식별자')).toHaveValue('p:id')
  await page.getByLabel('시점 열').selectOption('p:date')
  await page.getByLabel('배경지도 표시').uncheck()
  await page.getByRole('button', { name: '비교하기', exact: true }).click()
  await expect(page.getByRole('slider', { name: '시점 선택' })).toHaveAttribute('aria-valuetext', '01/01/2026')
  await expect(page.getByRole('region', { name: '시계열 타임라인' })).toContainText('12/31/2025 → 01/01/2026')
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByLabel('1번째 파일 식별자')).toHaveCount(0)
  assert.deepEqual(posts, [])
})

test('예시 결과를 불러오지 못할 때만 재시도와 서울 체험을 제공한다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage()
  let requests = 0

  await page.route('**/data/attribute/csv/*/report.json', route => {
    requests++

    return route.fulfill({ status: 404, json: {} })
  })
  await page.goto(base + '/viz/attribute/csv/view', { waitUntil: 'networkidle' })
  const warning = page.getByRole('status').filter({ hasText: '예시 결과를 불러오지 못했습니다' })

  await expect(warning).toBeVisible()
  const previous = requests

  await warning.getByRole('button', { name: '다시 시도' }).click()
  await expect.poll(() => requests).toBeGreaterThan(previous)
  await warning.getByRole('link', { name: '서울 두 분기 비교하기' }).click()
  await expect(page.getByRole('region', { name: '시계열 타임라인' })).toBeVisible()

  await page.route('**/data/status.json', route => route.fulfill({ status: 404, json: {} }))
  await page.goto(base + '/viz/attribute/csv', { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: '확장자 다시 고르기' }).click()
  await expect(page).toHaveURL(base + '/viz?type=attribute')
  const picker = page.getByRole('dialog')

  await expect(picker).toBeVisible()
  await expect(picker.getByText('확인 필요').first()).toBeVisible()
  await expect(picker.getByRole('link', { name: '서울 자치구 자료로 체험하기' })).toHaveAttribute('href', '/viz/upload?example=seoul')
})
