import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'

const base = process.env.VIZ_TEST_URL || 'http://localhost:3000'
const file = (name: string, text: string) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) })
const oldFile = file('before.csv', 'id,lon,lat,name\nA,127,37,본점\nB,127.01,37,지점\nX,127,37.006,편의점\nX,127,37.007,마트\nD,127.004,37.002,센터')

const newFile = file('after.geojson', JSON.stringify({
  type: 'FeatureCollection',
  features: [
    ['C', 127.008, 37.005, '매장'], ['A', 127.003, 37.004, '신관'], ['D', 127.004, 37.002, '센터'],
  ].map(([code, x, y, name]) => ({ type: 'Feature', properties: { code, name }, geometry: { type: 'Point', coordinates: [x, y] } })),
}))

async function download(page: Page, label: string) {
  const pending = page.waitForEvent('download')

  await page.getByRole('button', { name: label + ' 내려받기', exact: true }).click()
  const result = await pending

  return readFile(await result.path(), 'utf8')
}

async function checkWidth(page: Page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
}

async function screenshot(page: Page, name: string) {
  if (process.env.VIZ_SCREENSHOTS_DIR) await page.screenshot({ path: process.env.VIZ_SCREENSHOTS_DIR + '/' + name + '.png', fullPage: true })
}

for (const width of [1440, 320]) {
  test(width + 'px에서 전송 없이 파일 비교, 두 시점의 지도, 변경 상세, 필터와 저장을 확인한다', { timeout: 45000 }, async t => {
    const browser = await chromium.launch(process.env.VIZ_BROWSER_PATH ? { executablePath: process.env.VIZ_BROWSER_PATH } : { channel: 'chrome' })

    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width, height: 860 } })
    const faults: string[] = []

    page.on('pageerror', error => faults.push(error.message))
    await page.route('**/*', route => {
      const request = route.request()

      if (request.method() === 'POST' || request.url().includes('tile.openstreetmap.org') || /before\.csv|after\.geojson/.test(request.url())) faults.push(request.url())

      return request.url().startsWith(base + '/') && request.method() === 'GET' ? route.continue() : route.abort()
    })

    assert.equal((await page.goto(base + '/compare', { waitUntil: 'networkidle' }))?.status(), 200)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('공간 파일 비교')
    await expect(page.getByRole('navigation', { name: '프로젝트' }).getByRole('link', { name: '공간 파일 비교' })).toHaveAttribute('aria-current', 'page')
    const before = page.getByLabel('이전 파일 선택', { exact: true })
    const after = page.getByLabel('이후 파일 선택', { exact: true })
    const start = page.getByRole('button', { name: '비교하기', exact: true })

    await expect(start).toBeDisabled()
    await checkWidth(page)
    await screenshot(page, 'setup-' + width)
    await before.setInputFiles(file('wrong.csv', 'id,x,y\n1,100000,200000'))
    await expect(page.getByRole('alert')).toContainText('2행')
    await before.setInputFiles(oldFile)
    await expect(page.getByLabel('이전 파일 식별자')).toHaveValue('p:id')
    await after.setInputFiles(newFile)
    await expect(page.getByLabel('이후 파일 식별자')).toHaveValue('')
    await expect(start).toBeDisabled()
    await page.getByLabel('이후 파일 식별자').selectOption('p:code')
    await page.getByLabel('배경지도 표시').uncheck()
    await page.getByLabel('점 이동 허용 오차').fill('1')
    await checkWidth(page)
    await start.click()
    const filters = page.getByRole('group', { name: '변경 유형' })
    const detail = page.getByRole('complementary', { name: '항목 상세' })

    await expect(filters.getByRole('button')).toHaveText(['변경 전체 3', '추가 1', '삭제 1', '위치·형상 1', '속성 1', '확인 필요 2', '동일 1'])

    for (const layer of ['earlier', 'later', 'movement']) {
      const canvas = page.locator('.' + layer + ' canvas')

      await expect(canvas).toBeVisible()
      await expect.poll(() => canvas.evaluate(node => node instanceof HTMLCanvasElement && node.getContext('2d')?.getImageData(0, 0, node.width, node.height).data.some(channel => channel > 0))).toBe(true)
    }

    await checkWidth(page)
    await screenshot(page, 'results-' + width)
    await page.getByRole('button', { name: '좌우 비교' }).click()
    const slider = page.getByRole('slider', { name: '이전과 이후 지도의 경계' })

    await slider.press('ArrowRight')
    await expect(slider).toHaveValue('51')
    await expect(page.locator('.earlier')).toHaveCSS('clip-path', /49%/)
    await expect(page.locator('.later')).toHaveCSS('clip-path', /51%/)
    await page.getByRole('button', { name: 'A', exact: true }).click()
    await expect(detail).toContainText('위치·형상 + 속성')
    await expect(detail).toContainText('본점')
    await expect(detail).toContainText('신관')
    const map = page.getByRole('region', { name: '변경 지도' })

    await expect(map).toBeInViewport({ ratio: 1 })
    const mapBox = await map.boundingBox()
    const headerBox = await page.getByRole('navigation', { name: '프로젝트' }).boundingBox()

    assert.ok(headerBox && mapBox && mapBox.y >= headerBox.y + headerBox.height)
    await checkWidth(page)
    await screenshot(page, 'split-' + width)
    await page.getByRole('button', { name: '겹쳐 보기' }).click()

    const csv = await download(page, 'CSV')

    assert.equal(csv.trim().split('\r\n').length, 4)
    assert.ok(csv.includes('본점') && csv.includes('신관') && !csv.includes('마트'))
    await filters.getByRole('button', { name: /속성/ }).click()
    await expect(page.getByText('목록 1건')).toBeVisible()
    const report = JSON.parse(await download(page, 'GeoJSON'))

    assert.equal(report.features.length, 1)
    assert.equal(report.features[0].properties.id, 'A')
    assert.equal(report.features[0].properties.tolerance_m, 1)
    assert.deepEqual(report.features[0].geometry.coordinates, [127.003, 37.004])

    await filters.getByRole('button', { name: /확인 필요/ }).click()
    await expect(page.getByText('식별자 중복')).toHaveCount(2)
    await page.getByLabel('식별자 검색').fill('Z')
    await expect(page.getByText('목록 0건')).toBeVisible()
    await expect(page.getByRole('button', { name: 'CSV 내려받기' })).toBeDisabled()
    await page.getByRole('button', { name: '파일·설정 변경' }).click()
    await expect(page.getByLabel('이후 파일 식별자')).toHaveValue('p:code')
    await expect(page.getByLabel('배경지도 표시')).not.toBeChecked()
    await after.setInputFiles(oldFile)
    await expect(page.getByLabel('이후 파일 식별자')).toHaveValue('p:id')
    await start.click()
    await expect(page.getByRole('status').filter({ hasText: '확정된 변경' })).toContainText('확정된 변경이 없습니다.')
    await expect(filters.getByRole('button', { name: /동일 3/ })).toBeVisible()
    await expect(filters.getByRole('button', { name: /확인 필요 4/ })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '파일·설정 변경' }).click()
    await page.getByLabel('이후 파일 식별자').selectOption('p:name')
    await start.click()
    await expect(page.getByRole('status').filter({ hasText: '연결된 항목이 없습니다' })).toContainText('선택한 식별자를 확인하세요')
    assert.deepEqual(faults, [])
  })
}
