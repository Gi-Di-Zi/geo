import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import ExcelJS from 'exceljs-community'
import { lifetime, storageKey } from '../../shared/workbench/expiry.ts'

const base = process.env.VIZ_TEST_URL || 'http://localhost:3000'

async function paste(page: Page, table: string) {
  await page.getByRole('textbox', { name: '표 붙여넣기' }).fill(table)
  await page.getByRole('button', { name: '표 확인하기' }).click()
}

async function capture(page: Page, name: string) {
  if (process.env.GEO_CAPTURE) await page.screenshot({ path: process.env.GEO_CAPTURE + '/' + name + '.png', fullPage: true })
}

test('표 검사·분석·개별 수정·다시 열기·만료와 오프라인 도구', { timeout: 75_000 }, async t => {
  const browser = await chromium.launch({ headless: true, ...(process.env.VIZ_BROWSER_PATH ? { executablePath: process.env.VIZ_BROWSER_PATH } : { channel: 'chrome' }) })

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1320, height: 950 } })
  const faults: string[] = [], sent: string[] = []

  page.on('pageerror', e => faults.push(e.message))
  page.on('request', request => {
    if (request.method() === 'POST') sent.push(request.url())
  })
  await page.route('https://fonts.**', route => route.abort())
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' })
  await capture(page, 'home')
  await page.goto(base + '/workbench', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.geo-canvas canvas').first()).toBeVisible()
  await capture(page, 'empty')
  await paste(page, '매장명,경도,위도,매출\n가게A,126.978,37.5665,10\n가게B,126.979,37.566,20\n가게C,37,126,30')
  await expect(page.getByRole('status')).toContainText('미표시 1')
  await expect(page.locator('tbody tr').first()).toContainText('서울특별시')
  await page.getByLabel('합계 낼 열').selectOption({ label: '매출' })
  await expect(page.locator('.bench-result')).toContainText('합계 30')
  await page.getByRole('button', { name: '가게B' }).click()
  await page.getByLabel('반경(m)').fill('500')
  await page.getByLabel('반경(m)').blur()
  await page.getByRole('button', { name: '수정' }).last().click()
  await page.locator('.bench-fix').getByLabel('경도').fill('127')
  await page.locator('.bench-fix').getByLabel('위도').fill('37')
  await page.getByRole('button', { name: '적용', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('미표시 0')
  await page.getByRole('button', { name: '반경 확대' }).click()
  await capture(page, 'table')
  const before = await page.evaluate(key => sessionStorage.getItem(key), storageKey)

  assert.ok(before)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('.bench-result')).toContainText('500m')
  await expect(page.locator('tbody tr').last()).toContainText('직접 수정')
  assert.equal(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)!).born, storageKey), JSON.parse(before).born)

  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 850 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    const check = page.locator('tbody tr').first().locator('td').nth(2)

    assert.ok(await check.evaluate(cell => cell.scrollWidth <= cell.clientWidth && !!cell.querySelector('button')))
    await capture(page, 'table-' + width)
  }

  assert.deepEqual(sent, [])
  const getCsv = page.waitForEvent('download')

  await page.getByRole('button', { name: '전체 결과 CSV' }).click()
  const csv = await readFile(await (await getCsv).path(), 'utf8')

  assert.match(csv, /직접 수정/)
  await page.locator('.bench-save summary').click()
  const getMap = page.waitForEvent('download')

  await page.getByRole('button', { name: '전체 표가 든 내 지도 저장' }).click()
  const saved = await getMap
  const archive = await saved.path() + '.html'

  await saved.saveAs(archive)
  const getTool = page.waitForEvent('download')

  await page.getByText('오프라인 도구 받기').click()
  const tool = await getTool
  const path = await tool.path() + '.html'

  await tool.saveAs(path)
  assert.ok(!(await readFile(path, 'utf8')).includes('가게A'))

  await page.evaluate(([key, age]) => {
    const s = JSON.parse(sessionStorage.getItem(String(key))!)

    s.born = Date.now() - Number(age)
    sessionStorage.setItem(String(key), JSON.stringify(s))
  }, [storageKey, lifetime])
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByLabel('표 붙여넣기')).toBeVisible()
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), storageKey), null)
  await page.route('**/api/link/resolve', async route => {
    const request = route.request().postDataJSON()

    assert.deepEqual(request.rows, [{ id: '0', original: {}, value: '가상로 1' }])
    await route.fulfill({ json: { rows: [{ inputId: '0', status: 'ok', output: { longitude: '126.98', latitude: '37.56', location_method: 'address_point' } }] } })
  })
  await paste(page, '주소,매출\n가상로 1,1234\n가상로 1,4567')
  await page.getByRole('button', { name: '1개 위치 조회' }).click()
  await expect(page.getByRole('status')).toContainText('같은 위치 2')
  await page.getByRole('button', { name: '지우기', exact: true }).click()
  await expect(page.getByLabel('표 붙여넣기')).toBeVisible()
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), storageKey), null)
  await page.getByRole('button', { name: '지도에서 지점 추가' }).click()
  await page.locator('.geo-canvas').click()
  await expect(page.getByRole('status')).toContainText('표시 1')
  await page.clock.install()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('status')).toContainText('표시 1')
  await page.clock.fastForward(lifetime)
  await expect(page.getByLabel('표 붙여넣기')).toBeVisible()
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), storageKey), null)
  const local = await browser.newPage()
  const network: string[] = []

  local.on('request', r => {
    if (/^https?:/.test(r.url())) network.push(r.url())
  })
  local.on('pageerror', e => faults.push(e.message))
  await local.context().setOffline(true)
  await local.goto(pathToFileURL(archive).href)
  await expect(local.locator('.bench-result')).toContainText('500m')
  await expect(local.locator('tbody tr').last()).toContainText('직접 수정')
  await local.goto(pathToFileURL(path).href)
  await paste(local, csv)
  await expect(local.getByRole('status')).toContainText('표시 3')
  await local.getByRole('button', { name: '지우기', exact: true }).click()
  const book = new ExcelJS.Workbook()

  book.addWorksheet('목록').addRows([['이름', '경도', '위도'], ['가', 127, 37]])
  book.addWorksheet('다른 표').addRows([['이름', '경도', '위도'], ['나', 127, 37]])
  await local.getByLabel('표 파일 선택').setInputFiles({ name: 'example.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(await book.xlsx.writeBuffer()) })
  await local.getByRole('button', { name: '다른 표' }).click({ timeout: 5000 })
  await expect(local.getByRole('status')).toContainText('표시 1')
  assert.deepEqual(network, [])
  assert.deepEqual(faults, [])
})
