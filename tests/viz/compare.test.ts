import ExcelJS from 'exceljs-community'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import { packageExample, shpExample } from '../vector-fixtures.ts'

const base = process.env.VIZ_TEST_URL || 'http://localhost:3000'
const launch = () => chromium.launch(process.env.VIZ_BROWSER_PATH ? { executablePath: process.env.VIZ_BROWSER_PATH } : { channel: 'chrome' })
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
    const browser = await launch()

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
    const input = page.getByLabel('비교 파일 선택', { exact: true })

    await expect(page.locator('input[type=file]')).toHaveCount(1)
    assert.ok(await input.evaluate(node => node instanceof HTMLInputElement && node.multiple))
    const start = page.getByRole('button', { name: '비교하기', exact: true })

    await expect(start).toBeDisabled()
    await checkWidth(page)
    await screenshot(page, 'setup-' + width)
    await input.setInputFiles(file('wrong.csv', 'id,x,y\n1,100000,200000'))
    await expect(page.getByRole('alert')).toContainText('2행')
    await input.setInputFiles(oldFile)
    await expect(page.getByLabel('1번째 파일 식별자')).toHaveValue('p:id')
    await input.setInputFiles(newFile)
    await expect(page.getByLabel('2번째 파일 식별자')).toHaveValue('')
    await expect(start).toBeDisabled()
    await page.getByLabel('2번째 파일 식별자').selectOption('p:code')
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
    await expect(page.getByLabel('2번째 파일 식별자')).toHaveValue('p:code')
    await expect(page.getByLabel('배경지도 표시')).not.toBeChecked()
    await page.getByRole('button', { name: 'after.geojson 빼기' }).click()
    await input.setInputFiles({ ...oldFile, name: 'repeat.csv' })
    await expect(page.getByLabel('2번째 파일 식별자')).toHaveValue('p:id')
    await start.click()
    await expect(page.getByRole('status').filter({ hasText: '확정된 변경' })).toContainText('확정된 변경이 없습니다.')
    await expect(filters.getByRole('button', { name: /동일 3/ })).toBeVisible()
    await expect(filters.getByRole('button', { name: /확인 필요 4/ })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: '파일·설정 변경' }).click()
    await page.getByLabel('2번째 파일 식별자').selectOption('p:name')
    await start.click()
    await expect(page.getByRole('status').filter({ hasText: '연결된 항목이 없습니다' })).toContainText('선택한 식별자를 확인하세요')
    assert.deepEqual(faults, [])
  })
}

test('여러 파일을 한 번에 넣고 타임라인에서 이동, 재생, 비교 기준 변경과 시점별 저장을 한다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const faults: string[] = []

  page.on('pageerror', error => faults.push(error.message))
  page.on('request', request => {
    if (request.method() === 'POST' || request.url().includes('tile.openstreetmap.org')) faults.push(request.url())
  })
  await page.goto(base + '/compare', { waitUntil: 'networkidle' })
  const input = page.getByLabel('비교 파일 선택')
  const sample = (month: string, name: string, lon: number) => file(month + '.csv', 'code,lon,lat,name\nA,' + lon + ',37,' + name)

  await input.setInputFiles([sample('10월', '매장', 127), sample('7월', '이전', 127.01), sample('2월', '매장', 127)])
  await expect(page.getByLabel('1번째 시점 이름')).toHaveValue('2월')
  await page.getByRole('button', { name: '10월.csv 위로' }).click()
  await expect(page.getByLabel('2번째 시점 이름')).toHaveValue('10월')
  await page.getByRole('button', { name: '10월.csv 아래로' }).click()
  await page.getByLabel('공통 식별자').selectOption('p:code')
  await page.getByLabel('배경지도 표시').uncheck()
  await page.getByLabel('3번째 시점 이름').fill('7월')
  const start = page.getByRole('button', { name: '비교하기', exact: true })

  await start.click()
  await expect(page.getByRole('alert')).toContainText('중복')
  await page.getByLabel('3번째 시점 이름').fill('10월')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await screenshot(page, 'files-1440')
  await start.click()
  const slider = page.getByRole('slider', { name: '시점 선택' })
  const filters = page.getByRole('group', { name: '변경 유형' })

  await expect(slider).toHaveAttribute('aria-valuetext', '2월')
  await expect(page.getByText('첫 시점 1건')).toBeVisible()
  await expect(page.getByRole('button', { name: '이전 시점' })).toBeDisabled()
  await page.getByRole('button', { name: '다음 시점' }).click()
  await expect(slider).toHaveValue('1')
  await expect(filters.getByRole('button', { name: /변경 전체/ })).toHaveText('변경 전체 1')
  await page.getByRole('button', { name: '좌우 비교' }).click()
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuetext', '10월')
  await expect(page.getByRole('button', { name: '다음 시점' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '좌우 비교' })).toHaveAttribute('aria-pressed', 'true')
  const change = JSON.parse(await download(page, 'GeoJSON')).features[0].properties

  assert.equal(change.before_time, '7월')
  assert.equal(change.after_time, '10월')
  assert.equal(change.change, '위치·형상 + 속성')
  await page.getByLabel('비교 기준').selectOption('start')
  await expect(filters.getByRole('button', { name: /동일/ })).toHaveText('동일 1')
  assert.ok((await download(page, 'CSV')).includes('"2월","10월"'))
  await page.getByRole('button', { name: '재생', exact: true }).click()
  await expect(slider).toHaveValue('0')
  await expect(slider).toHaveValue('1')
  await page.getByRole('button', { name: '일시 정지' }).click()
  await expect(slider).toHaveValue('1')
  await page.getByRole('button', { name: '재생', exact: true }).click()
  await expect(slider).toHaveValue('2')
  await expect(page.getByRole('button', { name: '재생', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '파일·설정 변경' }).click()
  await page.getByRole('button', { name: '모두 빼기' }).click()
  await page.setViewportSize({ width: 320, height: 840 })
  await input.setInputFiles(file('series.csv', 'id,lon,lat,date\nA,127.005,37,2025\nA,127,37,2024\nA,127.005,37,2026'))
  await page.getByLabel('시점 열').selectOption('p:date')
  await checkWidth(page)
  await start.click()
  await slider.press('ArrowRight')
  await expect(slider).toHaveAttribute('aria-valuetext', '2025')
  await expect(filters.getByRole('button', { name: /속성/ })).toHaveText('속성 0')
  await expect(filters.getByRole('button', { name: /위치·형상/ })).toHaveText('위치·형상 1')
  await checkWidth(page)
  await screenshot(page, 'timeline-320')
  await slider.press('ArrowRight')
  await expect(filters.getByRole('button', { name: /동일/ })).toHaveText('동일 1')
  assert.deepEqual(faults, [])
})

test('시점 파일의 좌표 오류와 제외할 열을 확인한 뒤 변경분과 검토 대상을 나눈다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 360, height: 840 } })
  const posts: string[] = []

  page.on('request', request => {
    if (request.method() === 'POST') posts.push(request.url())
  })
  await page.goto(base + '/compare', { waitUntil: 'networkidle' })
  const header = '관리번호,경도,위도,요금,데이터기준일자\n'

  await page.getByLabel('비교 파일 선택').setInputFiles([
    file('10월.csv', header + '001,127,37,100,10\n002,127,38,100,10\n003,128,37,100,10'),
    file('11월.csv', header + '001,127,37,100,11\n002,127,38,200,11\n003,128,,100,11'),
  ])
  await expect(page.getByLabel('공통 식별자')).toHaveValue('p:관리번호')
  await expect(page.getByText('4행 · 위도 누락')).toBeVisible()
  const compare = page.getByRole('button', { name: '비교하기', exact: true })

  await expect(compare).toBeDisabled()
  await page.getByLabel('오류 1건을 제외하고 정상 항목만 비교').check()
  await page.locator('summary').filter({ hasText: '비교할 속성' }).click()
  await page.getByRole('button', { name: '기준일·수정일 제외' }).click()
  await expect(page.getByRole('checkbox', { name: '데이터기준일자' })).not.toBeChecked()
  await expect(page.getByRole('checkbox', { name: '요금' })).toBeChecked()
  await page.getByLabel('배경지도 표시').uncheck()
  await checkWidth(page)
  await screenshot(page, 'quality-compare')
  await compare.click()
  const filters = page.getByRole('group', { name: '변경 유형' })

  await expect(filters.getByRole('button')).toHaveText(['변경 전체 1', '추가 0', '삭제 0', '위치·형상 0', '속성 1', '확인 필요 1', '동일 1'])
  await filters.getByRole('button', { name: /변경 전체/ }).click()
  const report = JSON.parse(await download(page, 'GeoJSON'))

  assert.equal(report.features.length, 1)
  assert.deepEqual(report.features[0].properties.fields, ['요금'])
  assert.deepEqual(report.features[0].properties.ignored_fields, ['데이터기준일자'])
  await page.getByRole('button', { name: '파일·설정 변경' }).click()
  await page.locator('summary').filter({ hasText: '비교할 속성' }).click()
  await page.getByRole('button', { name: '모두 선택' }).click()
  await compare.click()
  await expect(filters.getByRole('button', { name: /변경 전체/ })).toHaveText('변경 전체 2')
  assert.deepEqual(posts, [])
})

test('SHP와 다중 레이어 GeoPackage를 전송 없이 모바일 타임라인으로 비교한다', { timeout: 60000 }, async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 360, height: 810 } })
  const faults: string[] = []

  page.on('pageerror', error => faults.push(error.message))
  await page.route('**/*', route => {
    if (route.request().method() !== 'GET') faults.push('파일 전송 시도')

    return route.request().url().startsWith(base + '/') && route.request().method() === 'GET' ? route.continue() : route.abort()
  })
  await page.goto(base + '/compare', { waitUntil: 'networkidle' })
  const input = page.getByLabel('비교 파일 선택')

  await input.setInputFiles({ name: '2024.zip', mimeType: 'application/zip', buffer: Buffer.from(await shpExample()) })
  await expect(page.getByText('2024.zip', { exact: true })).toBeVisible()
  await input.setInputFiles({ name: '경계.gpkg', mimeType: 'application/octet-stream', buffer: Buffer.from(await packageExample()) })
  await expect(page.getByRole('checkbox', { name: /2025.*5186/ })).toBeChecked()
  await page.getByRole('button', { name: '선택한 2개 추가' }).click()
  await expect(page.getByLabel('1번째 시점 이름')).toHaveValue('2024')
  await expect(page.getByLabel('3번째 시점 이름')).toHaveValue('2026')
  await input.setInputFiles(file('깨진.gpkg', 'bad'))
  await expect(page.getByRole('alert')).toContainText('GeoPackage')
  await expect(page.getByLabel('3번째 시점 이름')).toHaveValue('2026')
  await page.getByLabel('배경지도 표시').uncheck()
  await page.getByRole('button', { name: '비교하기', exact: true }).click()
  const slider = page.getByRole('slider', { name: '시점 선택' })

  await expect(slider).toHaveAttribute('aria-valuetext', '2024')
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuetext', '2026')
  await checkWidth(page)
  assert.deepEqual(faults, [])
})

test('엑셀 한 파일에서 비교할 시트만 골라 여러 시점을 탐색한다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 820 } })
  const book = new ExcelJS.Workbook()
  const faults: string[] = []

  for (const year of [2026, 2024, 2023, 2025]) book.addWorksheet(String(year)).addRows([['id', 'x', 'y', '연도'], ['001', 127, 37, year]])
  book.addWorksheet('안내').addRows([['설명'], ['제외']])
  book.addWorksheet('숨김', { state: 'hidden' }).addRows([['id', 'x', 'y'], ['002', 128, 37]])
  page.on('pageerror', error => faults.push(error.message))
  await page.route('**/*', route => {
    if (route.request().method() === 'POST') faults.push('전송 시도')

    return route.request().url().startsWith(base + '/') && route.request().method() === 'GET' ? route.continue() : route.abort()
  })
  await page.goto(base + '/compare', { waitUntil: 'networkidle' })
  const input = page.getByLabel('비교 파일 선택')

  await input.setInputFiles({ name: '목록.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(await book.xlsx.writeBuffer()) })
  await expect(page.getByRole('checkbox', { name: /안내/ })).toBeDisabled()
  await expect(page.getByRole('checkbox', { name: /숨김/ })).toHaveCount(0)
  await page.getByRole('checkbox', { name: /2023/ }).uncheck()
  await checkWidth(page)
  await screenshot(page, 'sheet-compare')
  await page.getByRole('button', { name: '선택한 3개 추가' }).click()
  await expect(page.getByLabel('1번째 시점 이름')).toHaveValue('2024')
  await expect(page.getByLabel('3번째 시점 이름')).toHaveValue('2026')
  await input.setInputFiles(file('손상.xlsx', '손상'))
  await expect(page.getByRole('alert')).toContainText('엑셀 파일')
  await expect(page.getByLabel('3번째 시점 이름')).toHaveValue('2026')
  await page.getByLabel('배경지도 표시').uncheck()
  await page.getByRole('button', { name: '비교하기', exact: true }).click()
  const slider = page.getByRole('slider', { name: '시점 선택' })

  await expect(slider).toHaveAttribute('aria-valuetext', '2024')
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuetext', '2026')
  await checkWidth(page)
  assert.deepEqual(faults, [])
})

test('시점 추가는 전체 날짜를 정렬하고 직접 정한 순서는 편집 후에도 유지한다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } })
  const input = page.getByLabel('비교 파일 선택')
  const sample = (month: string) => file('시설_2026-' + month + '.csv', 'id,lon,lat,name\nA,127,37,' + month)
  const label = (i: number) => page.getByLabel(i + '번째 시점 이름')
  const start = page.getByRole('button', { name: '비교하기', exact: true })

  await page.goto(base + '/compare', { waitUntil: 'networkidle' })
  await input.setInputFiles([sample('03'), sample('01')])
  await expect(label(1)).toHaveValue('시설_2026-01')
  await input.setInputFiles(sample('02'))
  await expect(label(2)).toHaveValue('시설_2026-02')
  await expect(label(3)).toHaveValue('시설_2026-03')
  await page.getByLabel('배경지도 표시').uncheck()
  await page.getByRole('button', { name: '시설_2026-03.csv 위로' }).click()
  await expect(label(2)).toHaveValue('시설_2026-03')
  await start.click()
  await page.getByRole('button', { name: '파일·설정 변경' }).click()
  await input.setInputFiles(sample('04'))
  await expect(label(4)).toHaveValue('시설_2026-04')
  await expect(label(2)).toHaveValue('시설_2026-03')
  await page.getByRole('button', { name: '날짜·이름순 정렬' }).click()
  await expect(label(2)).toHaveValue('시설_2026-02')
  await checkWidth(page)
  await start.click()
  await page.getByRole('button', { name: '시점별 변화 요약' }).click()
  const periods = page.locator('#intervals').getByRole('button')

  await expect(periods).toHaveCount(3)
  await expect(periods.last()).toContainText('시설_2026-03 → 시설_2026-04')
  await expect(periods.last()).toContainText('변경 1건')
  await page.getByLabel('비교 기준').selectOption('start')
  await expect(periods.last()).toContainText('시설_2026-01 → 시설_2026-04')
  await page.getByLabel('비교 기준').selectOption('previous')
  await periods.last().click()
  await expect(page.getByRole('slider', { name: '시점 선택' })).toHaveValue('3')
  await checkWidth(page)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await screenshot(page, 'intervals-360')
  await expect(page.getByText('저장 범위 · 현재 목록 전체')).toBeVisible()
  const data = JSON.parse(await download(page, 'GeoJSON')).features[0].properties

  assert.equal(data.before_time, '시설_2026-03')
  assert.equal(data.after_time, '시설_2026-04')
})

test('한 시점 열의 월·일 순서를 확인하고 날짜 형식을 바꾸면 화면과 내려받는 순서가 함께 바뀐다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } })
  const input = page.getByLabel('비교 파일 선택')
  const start = page.getByRole('button', { name: '비교하기', exact: true })
  const order = page.getByLabel('날짜 형식')

  await page.goto(base + '/compare', { waitUntil: 'networkidle' })
  await input.setInputFiles(file('dates.csv', 'id,lon,lat,date\nA,127,37,01/02/2026\nA,128,37,02/01/2026'))
  await page.getByLabel('시점 열').selectOption('p:date')
  await page.getByLabel('배경지도 표시').uncheck()
  await expect(start).toBeDisabled()
  await expect(page.getByText(/월과 일을 구분할 수 없습니다/)).toBeVisible()
  await order.selectOption('dmy')
  await checkWidth(page)
  await start.click()
  const slider = page.getByRole('slider', { name: '시점 선택' })

  await expect(slider).toHaveAttribute('aria-valuetext', '01/02/2026')
  assert.ok((await download(page, 'CSV')).includes('"02/01/2026","01/02/2026"'))
  await page.getByRole('button', { name: '파일·설정 변경' }).click()
  await expect(order).toHaveValue('dmy')
  await order.selectOption('mdy')
  await start.click()
  await expect(slider).toHaveAttribute('aria-valuetext', '02/01/2026')
  assert.ok((await download(page, 'CSV')).includes('"01/02/2026","02/01/2026"'))
})
