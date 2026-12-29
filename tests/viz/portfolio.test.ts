import { readFile } from 'node:fs/promises'
import ExcelJS from 'exceljs-community'
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium, expect, type Page } from '@playwright/test'
import { z } from 'zod'

// 실행 중인 dev/preview 서버의 탐색·표시 검사. 실제 변환 산출물 검사를 대신하지 않는다.
const base = process.env.VIZ_TEST_URL || 'http://localhost:3000'

const examples = [
  { name: 'CityGML → 3D Tiles', path: '/viz/model-3d/citygml' },
  { name: 'LAS 점군 → 웹 시각화', path: '/viz/pointcloud/las' },
  { name: '같은 CSV, 파일과 서버로', path: '/viz/attribute/csv' },
]

const launch = () => chromium.launch({ headless: true, ...(process.env.VIZ_BROWSER_PATH ? { executablePath: process.env.VIZ_BROWSER_PATH } : { channel: 'chrome' }) })

async function selectTopic(page: Page, label: string) {
  const select = page.getByRole('combobox', { name: '분석 주제', exact: true })

  const [id] = await select.selectOption({ label })

  await expect(page).toHaveURL(base + '/map' + (id === 'home' ? '' : '?topic=' + id))
  await expect(select.locator('option:checked')).toHaveText(label)
  await expect(page.getByRole('group', { name: '주제별 기능' }).getByRole('button')).toHaveText(['지도 보기', '경로 탐색'])
}

async function openView(page: Page, label: '동네 추천' | '모임 장소' | '산책 코스' | '경로 탐색') {
  const views = { '동네 추천': 'destination', '모임 장소': 'meeting', '산책 코스': 'walk', '경로 탐색': 'route' }
  const topic = page.getByRole('combobox', { name: '분석 주제', exact: true })
  const id = await topic.inputValue()
  const button = page.getByRole('group', { name: '주제별 기능' }).getByRole('button', { name: '경로 탐색', exact: true })

  await expect(page.getByRole('group', { name: '주제별 기능' }).getByRole('button')).toHaveText(['지도 보기', '경로 탐색'])
  await button.click()
  await expect(page).toHaveURL(base + '/map?' + (id === 'home' ? '' : 'topic=' + id + '&') + 'view=' + views[label])
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(topic).toHaveValue(id)
}

test('홈은 상단 메뉴 없이 네 카드를 표시하고 하위 화면은 도구와 예시 메뉴를 유지한다', { timeout: 60_000 }, async t => {
  const browser = await launch(); t.after(() => browser.close())
  const page = await browser.newPage()
  const faults: string[] = []
  page.on('pageerror', error => faults.push(error.message))

  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })

    for (const path of ['/', '/viz']) {
      assert.equal((await page.goto(base + path))?.status(), 200)
      await expect(page.locator('h1')).toHaveText(path === '/' ? '공간 데이터 도구' : '공간 데이터 시각화')
      await expect(page.locator('a[href="/workbench"], a[href="/geo-workbench.html"], a[href="/map?tab=analysis"]')).toHaveCount(0)
      const nav = page.getByRole('navigation', { name: '프로젝트', exact: true })
      const section = page.getByRole('region', { name: path === '/' ? '대표 예시' : '대표 예시로 시작하기', exact: true })

      for (const example of examples) {
        const link = section.getByRole('link', { name: new RegExp(example.name) })
        await expect(link).toHaveAttribute('href', example.path + '/view')
        await expect(link.locator('img')).toBeVisible()
        await expect.poll(() => link.locator('img').evaluate(img => img instanceof HTMLImageElement ? img.naturalWidth : 0)).toBeGreaterThan(0)
      }

      const tools = [['공간 파일 시각화', '/viz/upload'], ['주소-코드 찾기', '/link'], ['공간 파일 비교', '/compare']] as const

      if (path === '/') {
        const data = page.getByRole('navigation', { name: '데이터 도구', exact: true })
        const cards = data.locator('.tool')
        const trigger = data.getByRole('button', { name: '데이터 활용 예시', exact: true })

        await expect(nav).toHaveCount(0)
        await expect(page.locator('.flow-bar, .menu-trigger, .projects')).toHaveCount(0)
        await expect(data.getByRole('button')).toHaveCount(1)
        await expect(data.getByRole('link')).toHaveCount(3)
        await expect(cards).toHaveCount(4)
        await expect(data.locator('svg.art')).toHaveCount(4)
        await expect(cards.locator('strong')).toHaveText([...tools.map(([name]) => name), '데이터 활용 예시'])
        await expect(trigger).toHaveAttribute('aria-expanded', 'false')
        await expect(trigger).toBeInViewport({ ratio: 1 })

        for (const [i, [name, href]] of tools.entries()) {
          const card = cards.nth(i)

          await expect(card).toHaveAccessibleName(name)
          await expect(card.locator('strong')).toHaveText(name)
          await expect(card).toHaveAttribute('href', href)
          await expect(card).toBeInViewport({ ratio: 1 })
        }

        const rows = await cards.evaluateAll(items => new Set(items.map(item => item.getBoundingClientRect().top)).size)

        assert.equal(rows, width > 960 ? 1 : 2)
        await expect(page.getByRole('button', { name: /펼쳐 보기/ })).toHaveCount(0)
        await expect(page.getByRole('heading', { name: '처리 구성' })).toHaveCount(0)
        await expect(page.getByRole('link', { name: '분석 지도 열기' })).toHaveAttribute('href', '/map')
        await expect(page.locator('a[href="/qgis"]')).toHaveText('QGIS 플러그인')
        await expect(page.locator('a[href="/ai"]')).toHaveText('AI 대화에서 쓰기 (MCP)')
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, width + 'px 홈 카드')
        continue
      }

      const links = nav.getByRole('list', { name: '데이터 도구' })

      await expect(links.getByRole('link')).toHaveText(tools.map(([name]) => name))

      for (const [label, target] of tools) {
        const link = links.getByRole('link', { name: label, exact: true })

        await expect(link).toBeInViewport()
        await expect(link).toHaveAttribute('href', target)
        await expect(link).not.toContainText('개발 중')
      }

      assert.equal(await links.locator('li').evaluateAll(items => new Set(items.map(item => item.getBoundingClientRect().top)).size), 1)
      await expect(nav.getByRole('link', { name: /분석 지도/ })).toHaveCount(0)
      await expect(nav).not.toContainText(/지도 실험실|공간 분석/)
      await expect(nav.getByText('배우기')).toHaveCount(0)

      const menu = nav.getByRole('button', { name: '데이터 활용 예시' })

      await menu.focus()
      await menu.press('Enter')
      await expect(nav.locator('a[href^="/map"]')).toHaveCount(1)
      await expect(nav.getByRole('link', { name: /분석 지도.*서울 주거/ })).toHaveAttribute('href', '/map')
      await expect(nav.getByRole('link', { name: '개념 정리노트' })).toHaveAttribute('href', '/notes')
      await page.keyboard.press('Escape')
      await expect(nav.getByRole('link', { name: /분석 지도/ })).toHaveCount(0)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${path}: ${width}px 가로 넘침`)
    }
  }

  // 키보드로 카드 안의 예시를 탐색해도 홈 위치가 바뀌지 않는다.
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(base, { waitUntil: 'networkidle' })
    const data = page.getByRole('navigation', { name: '데이터 도구', exact: true })
    const sample = page.getByRole('region', { name: '서울 주말 외식 결제' })
    const trigger = data.getByRole('button', { name: '데이터 활용 예시', exact: true })
    const menu = data.getByRole('list')

    await data.getByRole('link').first().focus()
    await page.keyboard.press('Tab')
    await expect(data.getByRole('link', { name: '주소-코드 찾기' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(data.getByRole('link', { name: '공간 파일 비교' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(trigger).toBeFocused()
    const before = await data.boundingBox()
    const scroll = await page.evaluate(() => scrollY)
    await page.keyboard.press('Enter')
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await expect(menu.getByRole('link')).toHaveCount(4)

    for (const [name, href] of [['분석 지도', '/map'], ['공간 데이터 시각화 예시', '/viz'], ['개념 정리노트', '/notes'], ['데이터 받는 곳', '/viz/sources']] as const) {
      const link = menu.getByRole('link', { name, exact: true })
      await page.keyboard.press('Tab')
      await expect(link).toBeFocused()
      await expect(link).toHaveAttribute('href', href)
      await expect(link).toBeInViewport({ ratio: 1 })
    }

    await expect(page).toHaveURL(base + '/')
    assert.deepEqual(await data.boundingBox(), before)
    assert.equal(await page.evaluate(() => scrollY), scroll)
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')

    await page.goto(base + '/#examples')
    await expect(page.getByRole('heading', { name: '데이터 활용 예시', exact: true })).toBeInViewport()
    await expect(sample).toBeInViewport()
    await expect(sample.getByLabel('자치구 선택').locator('option')).toHaveCount(25)
    await sample.getByLabel('자치구 선택').selectOption({ label: '강남구' })
    await expect(sample.locator('output')).toHaveText('6,883,602건')
    await sample.getByRole('button', { name: '1분기' }).click()
    await expect(sample.locator('output')).toHaveText('6,596,050건')
    await expect(sample.getByRole('link', { name: '이 자료로 시각화' })).toHaveAttribute('href', '/viz/upload?example=seoul&quarter=1')
    await expect(sample.getByRole('link', { name: '두 분기 비교하기' })).toHaveAttribute('href', '/compare?example=seoul')
    await expect(page.getByRole('region', { name: '대표 예시', exact: true })).toBeVisible()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, width + 'px 홈 지도')
  }

  await page.getByRole('navigation', { name: '시작', exact: true }).getByRole('link', { name: '처리 단계 보기' }).click()
  await expect(page).toHaveURL(base + '/viz#examples')
  await expect(page.getByRole('heading', { name: '대표 예시로 시작하기' })).toBeInViewport()

  // 외부 도구 연결: 버튼 하나 → QGIS(베타)·AI(MCP) 두 갈래, Esc로 닫힘
  await page.getByRole('button', { name: '외부 도구 연결' }).click()
  const qgis = page.getByRole('link', { name: /QGIS 연결/ })
  await expect(qgis).toContainText('베타')
  await expect(qgis).toHaveAttribute('href', '/qgis')
  await expect(page.getByRole('link', { name: /AI 연결 \(MCP\)/ })).toHaveAttribute('href', '/ai')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('link', { name: /QGIS 연결/ })).toBeHidden()
  assert.deepEqual(faults, [])
})

test('기존 유형 선택과 대표 예시의 수집·전처리·변환·결과 경로가 유지된다', { timeout: 60_000 }, async t => {
  const browser = await launch(); t.after(() => browser.close())
  const page = await browser.newPage()
  await page.goto(base + '/viz')
  await page.getByRole('button', { name: /속성 데이터/ }).click()
  const picker = page.getByRole('dialog', { name: '속성 데이터', exact: true })
  await expect(picker).toBeVisible()
  await picker.getByRole('link', { name: /CSV/ }).click()
  await expect(page).toHaveURL(base + '/viz/attribute/csv')

  for (const example of examples) {
    for (const [suffix, heading] of [['', '수집'], ['/preprocess', '전처리'], ['/convert', '웹 형태 변환']]) {
      assert.equal((await page.goto(base + example.path + suffix))?.status(), 200)
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
      await expect(page.getByRole('navigation', { name: '프로젝트' }).getByRole('link', { name: '공간 파일 시각화' })).toBeInViewport()
      await expect(page.getByRole('navigation', { name: '변환 단계' }).getByRole('link', { name: /시각화·렌더링/ })).toHaveAttribute('href', example.path + '/view')
    }

    // 데이터가 없는 환경에서도 경로·메뉴만 검사한다. 지도 로드 성공으로 보고하지 않는다.
    assert.equal((await page.goto(base + example.path + '/view'))?.status(), 200)
    await expect(page.getByRole('region', { name: '렌더러별 결과 (웹 뷰어 4종)', exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: '렌더러별 결과 (웹 뷰어 4종 + 엔진)', exact: true })).toHaveCount(0)
  }

  assert.equal((await page.goto(base + '/link'))?.status(), 200)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page).not.toHaveTitle(/개발 중/)
  assert.equal((await page.goto(base + '/link/reference'))?.status(), 200)
  await expect(page.locator('header .eyebrow')).not.toContainText('개발 중')
  await expect(page).not.toHaveTitle(/개발 중/)
})

test('프로덕션 MCP 리소스에 설치 SDK가 포함된다 (외부 자산 경로 회귀)', async () => {
  const response = await fetch(base + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'ui://geo/app.html' } }),
  })

  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.error, undefined)
  const html = z.string().min(1).parse(body.result?.contents?.[0]?.text)
  assert.match(html, /globalThis\.McpApps/)
  assert.ok(!html.includes('__MCP_APPS_SDK__'), 'SDK 치환 자리 표시자가 남으면 안 됨')
})

test('홈 본문에서 노트 목록과 다섯 질문으로 직접 이동하고 첫 질문을 새로고침해도 열린다', { timeout: 90_000 }, async t => {
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const faults: string[] = []
  page.on('pageerror', error => faults.push(error.message))

  const notebook = page.getByRole('region', { name: '개념 정리노트', exact: true })

  const topics = [
    ['좌표계', 'crs'], ['벡터 타일', 'vtile'], ['래스터', 'raster'], ['3D Tiles', 'tiles3d'], ['BIM', 'bim'],
  ] as const

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto(base)
    const all = notebook.getByRole('link', { name: '개념 정리노트', exact: true })
    await expect(all).toBeVisible()
    await all.scrollIntoViewIfNeeded()
    await expect(all).toBeInViewport()
    await expect(all).toHaveAttribute('href', '/notes')
    await all.click()
    await expect(page).toHaveURL(base + '/notes')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('공간 데이터 개념 정리')

    for (const [name, id] of topics) {
      await page.getByRole('link', { name: '소개로' }).click()
      const link = notebook.getByRole('link', { name, exact: true })
      await expect(link).toHaveAttribute('href', '/notes#' + id)
      await link.click()
      await expect(page).toHaveURL(base + '/notes#' + id)
      const title = page.locator('details#' + id + '[open] > summary')
      await expect(title).toContainText(name)
      await expect(title).toBeInViewport()

      if (id === 'crs') {
        await page.reload()
        await expect(title).toBeInViewport()
      }

      await expect.poll(() => page.evaluate(note => {
        const bar = document.querySelector('.flow-bar')
        const item = document.querySelector('details#' + note + ' > summary')

        return !!bar && !!item && item.getBoundingClientRect().top >= bar.getBoundingClientRect().bottom - 1
      }, id)).toBe(true)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, name)
    }
  }

  assert.deepEqual(faults, [])
})

test('업로드 보관 안내는 서버 응답을 따르고 조회 실패 시 기간을 단정하지 않는다', async t => {
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const status = page.getByRole('status').filter({ hasText: '민감한 자료' })

  const cases = [
    { settings: { ephemeral: true, resultMinutes: 25, downloadGraceMinutes: 7 }, expected: /첫 다운로드 완료 7분 후.*변환 완료 25분 후/ },
    { settings: { ephemeral: false }, expected: /운영자가 정리할 때까지/ },
    { settings: null, expected: /보관 기간을 확인할 수 없습니다/ },
  ]

  for (const { settings, expected } of cases) {
    await page.route('**/api/jobs/capabilities', route => settings
      ? route.fulfill({ json: { service: false, ...settings } })
      : route.fulfill({ status: 404 }), { times: 1 })
    const response = await page.goto(base + '/viz/upload')
    assert.ok(response)
    assert.doesNotMatch(await response.text(), /운영자가 정리할 때까지/)
    await expect(status).toHaveText(expected)
  }

  await page.route('**/api/jobs/capabilities', route => route.fulfill({ json: { service: false, ephemeral: false } }))
  await page.getByRole('button', { name: '서버 설정 다시 확인' }).click()
  await expect(status).toHaveText(/운영자가 정리할 때까지/)

  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))

  for (const path of ['/ai', '/qgis']) {
    await page.goto(base + path)
    await expect(page.getByRole('main')).toHaveCount(1)
    await expect(page.getByText(/첫 다운로드 완료 10분 후.*변환 완료 30분 후/)).toBeVisible()
    await page.locator('.addr button').click()
    await expect(page.locator('.addr button')).toContainText('직접 선택해 복사하세요')
  }
})

test('분석 지도는 역 이름으로 대중교통을 찾고 후보 전환과 출발지 변경을 반영한다', { timeout: 60_000 }, async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } })
  const faults: string[] = []
  const lookups: string[] = []

  page.on('pageerror', error => faults.push(error.message))
  page.on('request', request => {
    if (['api.poesis.kr', 'photon.komoot.io', 'routing.openstreetmap.de'].includes(new URL(request.url()).hostname)) lookups.push(request.url())
  })
  await page.route('https://bus.go.kr/sbus/bus/**', route => {
    const params = new URL(route.request().url()).searchParams
    const headers = { 'Access-Control-Allow-Origin': '*' }
    const resultList = []

    if (params.get('stopId') === '101000005') {
      resultList.push({ stnid: 101000005, rtnm: '402', ord: 59, adirection: '장지공영차고지', avgs1: '곧 도착', avgs2: '7분', mktm: Date.now() })
    } else if (params.get('subwayId') === '1004') {
      resultList.push({ subwayId: 1004, updnLineSe: 1, statnNm: '회현', trainSttus: '출발', trainLineNm: '오이도', directAt: 0, arvlDt: Date.now() })
    } else {
      return route.fulfill({ headers, status: 503, json: {} })
    }

    return route.fulfill({ headers, json: { ResponseVO: { code: 0, data: { resultList } } } })
  })
  await page.goto(base)
  await page.getByRole('link', { name: '분석 지도 열기' }).click()
  await expect(page).toHaveURL(base + '/map')
  await expect(page.locator('.ol-viewport')).toBeVisible()
  await selectTopic(page, '외지인 방문')
  await openView(page, '경로 탐색')
  await expect(page).toHaveURL(base + '/map?topic=popularity&view=route')
  await page.reload()
  await expect(page.locator('.ol-viewport')).toBeVisible()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByRole('textbox', { name, exact: true })

  await expect(button('대중교통')).toHaveAttribute('aria-pressed', 'true')
  await expect(button('경로 찾기')).toBeEnabled()

  for (const [label, keyword] of [['출발', '서울역'], ['도착', '강남역']] as const) {
    const input = field(label)

    await input.fill(keyword)
    await input.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(input).toHaveValue(keyword)
  }

  await button('경로 찾기').click()
  const result = page.getByRole('region', { name: '탐색 결과' })

  await expect(result).toContainText('사당')
  await expect(result).toContainText('환승 1회')
  await expect(result.locator('.arrival b')).toHaveText(/약 \d+분 후/)
  await expect(result.locator('.arrival')).toContainText('오이도행')
  await expect(result).toContainText('실시간 정보 조회 실패')
  const options = result.locator('.option')

  const legend = page.getByRole('group', { name: '경로 기호' })

  await expect(legend).toContainText('지하철')
  await expect(legend).not.toContainText('버스')
  await expect(options).toHaveCount(3)
  await expect(options.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(options.locator('.criteria')).toHaveText(['최적 경로', '최소 환승', '최소 도보'])
  await expect(options.nth(2).locator('.criteria')).toBeInViewport()
  await options.nth(2).click()
  await expect(options.first()).toHaveAttribute('aria-pressed', 'false')
  await expect(options.nth(2)).toHaveAttribute('aria-pressed', 'true')
  await expect(result.locator('h3')).toHaveText('3번 경로 상세 안내')
  await expect(result.locator('ol')).toContainText('5712번 버스')
  await result.getByRole('button', { name: /환승 없음/ }).click()
  await expect(result.locator('h3')).toHaveText('2번 경로 상세 안내')
  await expect(legend).toContainText('버스')
  await expect(legend).not.toContainText('지하철')
  await expect(legend.locator('.bus svg rect')).toBeVisible()
  await expect(result.locator('.bar .bus').first()).toHaveCSS('border-top-style', 'dashed')
  await expect(result).toContainText('402번 버스')
  await expect(result.locator('.arrival b')).toHaveText('곧 도착')
  await expect(result).not.toContainText('오이도행')

  async function changeTransit(name: string) {
    await page.locator('.edit').click()
    await button('경로 옵션').click()
    await button(name).click()
    await button('경로 찾기').click()
  }

  await changeTransit('버스 + 지하철')
  await expect(result.locator('ol')).toContainText('신분당선')
  await expect(result.locator('.option:has(.bar .rail):has(.bar .bus)')).toHaveCount(3)
  await changeTransit('버스')
  await expect(result.locator('.bar .rail')).toHaveCount(0)
  await expect(result.locator('.bar .bus').first()).toBeVisible()
  await page.getByRole('button', { name: /서울역.*강남역.*경로 수정/ }).click()
  await expect(field('출발')).toBeFocused()
  await button('검색 패널 접기').click()
  await expect(field('출발')).not.toBeVisible()
  await button('검색 패널 펼치기').click()
  await button('출발지와 도착지 바꾸기').click()
  await expect(result).toHaveCount(0)
  await expect(legend).toHaveCount(0)
  await expect(field('출발')).toHaveValue('강남역')
  await button('경로 옵션').click()
  await button('지하철').click()
  await button('경로 찾기').click()
  await expect(result).toContainText('사당')
  await expect(result).not.toContainText('버스')
  await expect(button('초기화')).toHaveCount(0)
  await expect(button('출발 장소 검색')).toHaveCount(0)
  await button('출발 지우기').click()
  await expect(button('출발 장소 검색')).toBeVisible()
  await button('도착 지우기').click()
  await expect(field('출발')).toHaveValue('')
  await expect(field('도착')).toHaveValue('')
  await button('경로 찾기').click()
  await expect(page.getByRole('alert')).toContainText('출발지')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  assert.deepEqual(lookups, [])
  assert.deepEqual(faults, [])
})

test('다른 주제로 이동하면 진행 중인 길찾기만 중단하고 입력과 완료된 경로를 유지한다', { timeout: 35_000 }, async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByRole('textbox', { name, exact: true })

  await page.route('https://vector.openstreetmap.org/**', route => route.fulfill({
    body: Buffer.alloc(0), contentType: 'application/vnd.mapbox-vector-tile', headers: { 'Access-Control-Allow-Origin': '*' },
  }))
  await page.route('https://bus.go.kr/**', route => route.abort())
  const road = 'https://routing.openstreetmap.de/**'
  const gate = Promise.withResolvers<void>()

  t.after(() => gate.resolve())
  await page.route(road, async route => {
    await gate.promise
    await route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  await page.goto(base + '/map?topic=popularity&view=route')
  await expect(button('경로 찾기')).toBeEnabled()

  for (const [label, keyword] of [['출발', '서울역'], ['도착', '강남역']] as const) {
    await field(label).fill(keyword)
    await field(label).press('ArrowDown')
    await page.keyboard.press('Enter')
  }

  await button('도보').click()
  const request = page.waitForRequest(road)

  await button('경로 찾기').click()
  await request
  await selectTopic(page, '주거 만족도와 월세')
  await openView(page, '동네 추천')
  await selectTopic(page, '외지인 방문')
  await openView(page, '경로 탐색')
  await expect(button('경로 찾기')).toBeEnabled()
  await expect(field('출발')).toHaveValue('서울역')
  await expect(field('도착')).toHaveValue('강남역')
  gate.resolve()
  await button('대중교통').click()
  await button('경로 찾기').click()
  const result = page.getByRole('region', { name: '탐색 결과' })

  await expect(result).toBeVisible()
  await selectTopic(page, '산책로 노면과 경사')
  await openView(page, '산책 코스')
  await selectTopic(page, '외지인 방문')
  await openView(page, '경로 탐색')
  await expect(result).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('도로명 출발지와 지번 도착지를 검색하고 건물 위치가 확인된 주소로 길을 찾는다', { timeout: 45_000 }, async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 810 }, locale: 'en-US' })
  const queries: string[] = []
  const headers = { 'Access-Control-Allow-Origin': '*' }

  const rows = [
    { ko_common: '서울특별시 중구', ko_doro: '중앙로 12', ko_jibeon: '가동 7-1', postcode5: '00001' },
    { ko_common: '서울특별시 강남구', ko_doro: '중앙길 25', ko_jibeon: '나동 19', postcode5: '00002' },
  ]

  await page.route('https://api.poesis.kr/post/**', route => {
    const query = new URL(route.request().url()).searchParams.get('q')!

    queries.push(query)

    return route.fulfill({ headers, json: { error: '', results: rows } })
  })
  let wrong = true

  await page.route('https://photon.komoot.io/api/**', route => {
    const query = new URL(route.request().url()).searchParams.get('q')!

    queries.push(query)
    const start = query.endsWith('중앙로 12')
    const properties = { countrycode: 'KR', state: '서울특별시', city: start ? '중구' : '강남구', street: start ? '중앙로' : '중앙길', housenumber: wrong ? '3' : start ? '12' : '25' }
    const geometry = { type: 'Point', coordinates: start ? [126.972, 37.555] : [127.028, 37.497] }

    return route.fulfill({ headers, json: { features: [{ properties, geometry }] } })
  })
  await page.route('https://bus.go.kr/sbus/bus/**', route => route.abort())
  await page.goto(base + '/map?topic=popularity&view=route')
  await expect(page.locator('.ol-viewport')).toBeVisible()
  const start = page.getByRole('textbox', { name: '출발' })
  const end = page.getByRole('textbox', { name: '도착' })
  const hit = page.locator('.choices button').first()

  await start.fill('중앙로12 101동 502호')
  assert.deepEqual(queries, [])
  await start.press('Enter')
  await expect(hit.locator('strong')).toHaveText('서울특별시 중구 중앙로 12')
  await expect(hit.locator('small')).toHaveText('지번 가동 7-1')
  await hit.click()
  await expect(page.locator('.choices')).toContainText('건물 위치를 확인할 수 없습니다')
  await expect(start).toHaveValue('중앙로12 101동 502호')
  wrong = false
  await hit.click()
  await expect(start).toHaveValue('서울특별시 중구 중앙로 12')
  await end.fill('나동 19')
  await page.getByRole('button', { name: '도착 장소 검색' }).click()
  await expect(hit.locator('strong')).toHaveText('서울특별시 강남구 나동 19')
  await expect(hit.locator('small')).toHaveText('도로명 중앙길 25')
  await end.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(end).toHaveValue('서울특별시 강남구 나동 19')
  await expect(page.locator('.picked strong')).toHaveText(['서울특별시 중구 중앙로 12', '서울특별시 강남구 나동 19'])
  await expect(page.locator('.picked small')).toHaveText(['지번 가동 7-1', '도로명 중앙길 25'])
  await expect(start).toHaveAccessibleDescription('지번 가동 7-1')
  await expect(end).toHaveAccessibleDescription('도로명 중앙길 25')
  await start.focus()
  await expect(page.locator('.picked').first()).toBeHidden()
  await expect(start).toHaveValue('서울특별시 중구 중앙로 12')
  assert.deepEqual(queries, ['중앙로 12', '서울특별시 중구 중앙로 12', '서울특별시 중구 중앙로 12', '나동 19', '서울특별시 강남구 중앙길 25'])
  await page.getByRole('button', { name: '경로 찾기' }).click()
  await expect(page.locator('.option')).toHaveCount(3)
  await expect(page.locator('.edit span')).toHaveText(['중앙로 12', '나동 19'])
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)

  await page.locator('.edit').click()
  await page.getByRole('button', { name: '출발지와 도착지 바꾸기' }).click()
  await expect(page.locator('.picked small')).toHaveText(['도로명 중앙길 25', '지번 가동 7-1'])
  await selectTopic(page, '상권 인기')
  await openView(page, '모임 장소')
  const place = page.getByRole('textbox', { name: '도착', exact: true })

  await place.fill('나동 19')
  await place.press('Enter')
  await hit.click()
  await expect(page.locator('.picked strong')).toHaveText('서울특별시 강남구 나동 19')
  await expect(page.locator('.picked small')).toHaveText('도로명 중앙길 25')
  await expect(page.locator('.panel')).not.toContainText(/\d+\.\d+,\s*\d+\.\d+/)
  await expect(end).toHaveAccessibleDescription('도로명 중앙길 25')
  await selectTopic(page, '외지인 방문')
  await openView(page, '경로 탐색')
  await expect(start).toHaveAccessibleDescription('도로명 중앙길 25')
})

test('두 입력칸에서 각각 내 위치를 선택하며 검색과 지우기 버튼은 한 자리만 쓴다', { timeout: 35_000 }, async t => {
  const browser = await launch()

  t.after(() => browser.close())

  const page = await browser.newPage({
    viewport: { width: 320, height: 810 }, permissions: ['geolocation'],
    geolocation: { longitude: 126.972, latitude: 37.555 },
  })

  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByRole('textbox', { name, exact: true })

  await page.goto(base + '/map?topic=popularity&view=route')
  await expect(button('경로 찾기')).toBeEnabled()
  await expect(page.getByText('경로 계산 방식과 데이터 출처')).toHaveCount(0)
  await expect(page.locator('.locate')).toHaveText(['', ''])
  await expect(page.locator('.traffic')).toHaveCount(0)
  await expect(page.locator('.filters')).toBeHidden()

  for (const name of ['장소 표시', '지하철역 표시', '버스 정류장 표시']) {
    const enabled = name !== '버스 정류장 표시'

    await expect(button(name)).toHaveAttribute('aria-pressed', String(enabled))
    await expect(button(name).locator('img')).toHaveAttribute('src', /^data:image\/svg\+xml/)
    await button(name).click()
    await expect(button(name)).toHaveAttribute('aria-pressed', String(!enabled))
    await button(name).click()
    await expect(button(name)).toHaveAttribute('aria-pressed', String(enabled))
  }

  await button('현재 위치로 이동').click()
  await expect(page.locator('.hint')).toHaveText('현재 위치')
  await expect(field('출발')).toHaveValue('')
  await expect(field('도착')).toHaveValue('')
  await button('경로 옵션').click()
  await expect(page.locator('.filters button')).toHaveText(['전체', '버스', '지하철', '버스 + 지하철'])
  const direct = page.getByRole('checkbox', { name: '환승 없이' })

  await direct.check()
  await expect(button('버스 + 지하철')).toBeDisabled()
  await direct.uncheck()
  await button('버스 + 지하철').click()
  await expect(direct).toBeDisabled()
  await button('전체').click()
  await page.keyboard.press('Escape')
  await expect(button('경로 옵션')).toBeFocused()
  await expect(page.locator('.filters')).toBeHidden()
  await button('도착지에 내 위치 사용').click()
  await expect(field('도착')).toHaveValue('내 위치')
  await expect(field('출발')).toHaveValue('')
  await expect(button('도착 장소 검색')).toHaveCount(0)
  await button('출발지에 내 위치 사용').click()
  await expect(field('출발')).toHaveValue('내 위치')
  await button('경로 찾기').click()
  await expect(page.getByRole('alert')).toContainText('너무 가깝습니다')
  await button('도착 지우기').click()
  await field('도착').fill('강남')
  await expect(button('도착 지우기')).toHaveCount(0)
  await expect(button('도착 장소 검색')).toBeVisible()
  await field('도착').press('Escape')
  await expect(page.locator('.choices')).toHaveCount(0)
  await button('도보').click()
  await expect(page.locator('.filters')).toHaveCount(0)
  await button('경로 옵션').click()
  const hills = page.getByRole('checkbox', { name: '오르막 고려' })

  await hills.check()
  await button('자전거').click()
  await expect(hills).not.toBeChecked()
  await page.getByRole('checkbox', { name: '자전거길만 타기' }).check()
  await button('자동차').click()
  await page.getByRole('checkbox', { name: '실시간 교통 상황' }).check()
  await expect(page.locator('.traffic')).toBeVisible()
  await button('도보').click()
  await expect(page.locator('.traffic')).toHaveCount(0)
  await expect(hills).toBeChecked()
  await button('대중교통').click()
  await expect(page.locator('.filters')).toBeVisible()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
})

test('빈 지도와 드래그는 길찾기 입력을 유지하고 표시된 장소만 지정할 수 있다', { timeout: 35_000 }, async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 850 }, reducedMotion: 'reduce' })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByRole('textbox', { name, exact: true })
  const map = page.locator('.canvas .map')

  await page.route('https://vector.openstreetmap.org/**', route => route.fulfill({
    body: Buffer.alloc(0), contentType: 'application/vnd.mapbox-vector-tile', headers: { 'Access-Control-Allow-Origin': '*' },
  }))
  await page.route('**/seoul-transit-v5.json', route => route.fulfill({ json: {
    stops: [{ name: '중앙', point: [126.992, 37.553], code: '' }, { name: '동쪽', point: [127.004, 37.553], code: '' }],
    lines: [{ name: '2호선', kind: 'rail', stops: [0, 1], times: [300] }],
  } }))
  await page.goto(base + '/map?topic=popularity&view=route')
  await expect(button('경로 찾기')).toBeEnabled()
  await expect(page.locator('.ol-viewport')).toBeVisible()
  await expect(page.getByText(/만든 사람/)).toHaveCount(0)
  await expect(page.locator('.hint')).toHaveCount(0)
  const box = await map.boundingBox()

  assert.ok(box)
  const x = box.x + box.width / 2, y = box.y + box.height / 2

  // 중심에서 동쪽으로 약 70px 떨어진 역이 휠 한 눈금마다 두 배 거리로 이동한다.
  const motion = button('지도 애니메이션')
  const icon = button('지하철역 표시').locator('img')

  await expect(motion).toHaveAttribute('aria-pressed', 'true')
  await expect(icon).not.toHaveCSS('transition-duration', '0s')

  async function stationAt(offset: number, vertical = 0) {
    await expect.poll(async () => {
      await page.mouse.move(x + offset, y + vertical)

      return map.evaluate(node => getComputedStyle(node).cursor)
    }, { timeout: 1800, intervals: [50] }).toBe('pointer')
  }

  await stationAt(70)
  await page.mouse.move(x, y)
  await page.mouse.wheel(0, -100)
  await stationAt(140)
  await button('축소').click()
  await stationAt(70)
  await page.mouse.move(x, y)
  await page.mouse.wheel(0, -40)
  await page.mouse.wheel(0, -60)
  await stationAt(140)
  await button('축소').click()
  await stationAt(70)
  await motion.click()
  await expect(icon).toHaveCSS('transition-duration', '0s')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(icon).toHaveCSS('transition-duration', '0s')
  await motion.click()
  await expect(icon).not.toHaveCSS('transition-duration', '0s')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(icon).not.toHaveCSS('transition-duration', '0s')
  await page.mouse.click(x - 100, y)
  // OpenLayers는 더블클릭과 구별한 뒤 250ms 후 singleclick을 전달한다.
  await page.waitForTimeout(400)
  await expect(field('출발')).toHaveValue('')
  await expect(field('도착')).toHaveValue('')
  await expect(map).toHaveCSS('cursor', 'grab')
  await page.mouse.move(x, y)
  await expect(map).toHaveCSS('cursor', 'pointer')
  await page.mouse.down()
  await page.mouse.move(x + 80, y, { steps: 16 })
  await expect(map).toHaveCSS('cursor', 'grabbing')
  // 손을 멈춘 뒤 놓아 관성 이동 없이 같은 역을 다시 누른다.
  await page.waitForTimeout(180)
  await page.mouse.up()
  await page.waitForTimeout(400)
  await expect(page.getByRole('combobox', { name: '분석 주제' })).toHaveValue('popularity')
  await expect(button('경로 탐색')).toHaveAttribute('aria-pressed', 'true')
  await expect(field('출발')).toHaveValue('')
  await page.mouse.move(x, y)
  await expect(map).toHaveCSS('cursor', 'grab')
  await page.mouse.move(x + 75, y)
  await expect(map).toHaveCSS('cursor', 'pointer')
  await page.mouse.click(x + 75, y)
  await expect(page.getByRole('heading', { name: '중앙역' })).toBeVisible()
  await expect(button('도착지로')).toBeVisible()
  await expect(page.getByRole('combobox', { name: '분석 주제' })).toHaveValue('popularity')
  await expect(button('경로 탐색')).toHaveAttribute('aria-pressed', 'true')
  await expect(field('출발')).toHaveValue('')
  await expect(field('도착')).toHaveValue('')
  // 장소 창을 닫으면 진행 중인 이동도 취소된다. 아래는 280ms 이동을 마친 역의 위치를 검사한다.
  await page.waitForTimeout(350)
  await button('장소 선택 닫기').click()
  await expect(button('도착지로')).toHaveCount(0)
  // 선택 핀이 사라진 다음 프레임에 역이 그려지므로 같은 위치로 이동해 다시 판별한다.
  await stationAt(-7, 23)
  await expect(map).toHaveCSS('cursor', 'pointer')
  await page.mouse.click(x - 7, y + 23)
  await button('도착지로').click()
  await expect(field('출발')).toHaveValue('')
  await expect(field('도착')).toHaveValue('중앙역')
  await page.mouse.click(x - 100, y)
  await page.waitForTimeout(400)
  await expect(field('출발')).toHaveValue('')
  await expect(field('도착')).toHaveValue('중앙역')
})

test('분석 주제는 패널 밖에서 전환하며 도착지 후보와 모임의 출발지별 경로를 보여 준다', { timeout: 65_000 }, async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 850 }, reducedMotion: 'reduce' })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByRole('textbox', { name, exact: true })
  const candidates = page.locator('.candidate')
  const people = page.locator('.people button')

  async function choose(label: string, value: string) {
    const input = field(label)

    await input.fill(value)
    await input.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(input).toHaveValue(value)
  }

  await page.route('https://bus.go.kr/sbus/bus/**', route => route.abort())
  await page.route('https://vector.openstreetmap.org/**', route => route.fulfill({
    body: Buffer.alloc(0), contentType: 'application/vnd.mapbox-vector-tile', headers: { 'Access-Control-Allow-Origin': '*' },
  }))
  const requests: string[] = []

  page.on('request', request => {
    const path = new URL(request.url()).pathname

    if (/\/(seoul-areas|korea-(housing|business|visits))-v\d+\.json$/.test(path)) requests.push(path)
  })
  await page.goto(base + '/map?view=destination')
  await expect(button('동네 추천받기')).toBeEnabled()
  await expect(button('장소 찾기')).toHaveCount(0)
  await expect(page.locator('.panel .subject')).toHaveCount(0)
  await button('검색 패널 접기').click()
  await openView(page, '동네 추천')
  const regional = page.getByRole('region', { name: '지역 비교 지도' })

  await expect(button('지역 비교 켜기')).toBeVisible()
  await expect(regional).toHaveCount(0)
  assert.deepEqual(requests, [])
  await button('지역 비교 켜기').click()
  await expect(regional).toContainText('서울 25개 구 중앙값')
  assert.deepEqual(requests, ['/seoul-areas-v2.json'])
  await expect(regional.getByRole('img', { name: '주거 만족도 6단계' }).locator('i')).toHaveCount(6)
  await button('월세').click()
  await expect(regional).toContainText('자료 없음')
  const budget = page.getByRole('spinbutton', { name: '월세 상한' })

  await budget.fill('55')
  await expect(regional).toContainText('상한 55만 원')
  await expect(regional.getByRole('img', { name: '월세 6단계' })).toBeVisible()
  await budget.fill('')
  await button('지역 비교 끄기').click()
  await expect(regional).toHaveCount(0)
  await button('지역 비교 켜기').click()
  await expect(regional).toContainText('서울 25개 구 중앙값')
  await expect(button('전국 보기')).toHaveCount(0)
  await button('월세').click()
  assert.deepEqual(requests.filter(path => path.includes('korea-')), [])
  await button('서울 전체').click()
  await expect(regional).toContainText('서울 동별 중앙값')
  await button('주거 만족도').click()
  await button('검색 패널 펼치기').click()
  await choose('출발', '서울역')
  await page.getByRole('checkbox', { name: '환승 없이' }).check()
  await button('지하철').click()
  const limit = page.getByRole('spinbutton', { name: '최대 이동 시간' })

  await limit.fill('0')
  await button('동네 추천받기').click()
  await expect(page.getByRole('alert')).toContainText('180분')
  await limit.fill('30')
  await expect(button('집 구하기')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('combobox', { name: '추천 기준' })).toHaveCount(0)
  await button('동네 추천받기').click()
  await expect(candidates).toHaveCount(5)
  await expect(candidates.first()).toContainText(/월세 중앙값 [0-9.]+만 원/)
  const navigation = await page.getByRole('group', { name: '지도 도구' }).boundingBox()
  const layers = await page.getByRole('group', { name: '지도에 표시할 항목' }).boundingBox()

  assert.ok(navigation && layers && navigation.y + navigation.height < layers.y)
  await expect(page.locator('.details')).toHaveCount(0)
  await candidates.first().click()
  const drawer = page.getByRole('region', { name: '선택한 경로' })

  await expect(drawer).toBeVisible()
  await expect(page.locator('.basis')).toHaveCount(0)
  await expect(drawer.getByRole('link', { name: /월세 매물 보기/ })).toHaveAttribute('href', /^https:\/\/realty[.]daangn[.]com\/map\//)
  await button('추천 근거').click()
  await expect(page.locator('.basis')).toContainText(/주거 만족도.*보증금 중앙값.*신규 월세 계약.*서울서베이/)
  await expect(page.locator('.results')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(candidates.first()).toBeFocused()
  await page.getByRole('spinbutton', { name: '월세 상한' }).fill('1')
  await button('동네 추천받기').click()
  await expect(page.getByRole('alert')).toContainText('월세')
  await button('만남의 장소 찾기').click()
  await expect(regional).toHaveCount(0)
  await button('지역 비교 켜기').click()
  await expect(regional).toContainText('외식업 점포')
  await page.setViewportSize({ width: 1280, height: 812 })
  await button('동네 추천받기').click()
  await expect(drawer).toBeVisible()
  const socialMetrics = /외식업 [0-9,]+곳.*주말 추정 결제 [0-9,]+건/

  await expect(candidates.first()).toContainText(socialMetrics)
  const left = await page.locator('.panel').boundingBox()
  const right = await drawer.boundingBox()

  assert.ok(left && right && left.x + left.width <= right.x && Math.abs(left.y - right.y) < 5)
  await button('추천 근거').click()
  await expect(page.locator('.basis')).toContainText(/음식점.*주말 추정 결제.*전분기 대비/)
  await button('경로').click()
  await page.setViewportSize({ width: 390, height: 850 })
  await button('상세 닫기').click()
  await button('직장 찾기').click()
  await expect(regional).toHaveCount(0)
  await button('지역 비교 켜기').click()
  await expect(regional).toContainText('10인 이상 사업체')
  await expect(candidates).toHaveCount(0)
  const crowd = page.getByRole('combobox', { name: '혼잡 피하기' })

  await crowd.selectOption('morning')
  await button('동네 추천받기').click()
  await expect(candidates.first()).toContainText(/직장인구 [0-9,]+명.*10인 이상 사업체 [0-9,]+곳/)
  await candidates.first().click()
  await button('추천 근거').click()
  await expect(page.locator('.basis')).toContainText(/직장인구.*명.*10인 이상 사업체.*곳.*지하철 최대 [0-9]{1,2}(?:[.][0-9])?%/)
  await button('상세 닫기').click()
  await crowd.selectOption('evening')
  await expect(candidates).toHaveCount(0)
  await button('동네 추천받기').click()
  await expect(candidates).toHaveCount(5)
  await candidates.nth(1).click()
  await expect(page.locator('.option')).toContainText('환승 없음')
  await expect(candidates.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.results h2')).toContainText(await candidates.nth(1).locator('span').first().evaluate(node => node.firstChild!.textContent!))
  await button('상세 닫기').click()
  await selectTopic(page, '상권 인기')
  await openView(page, '모임 장소')
  await expect(regional).toHaveCount(0)
  await button('지역 비교 켜기').click()
  await expect(regional).toContainText('상권 인기')
  await expect(page.locator('.origin')).toHaveCount(1)
  await choose('출발지 1', '서울역')
  await button('모임 장소 추천').click()
  await expect(page.getByRole('alert')).toContainText('출발지')
  await button('출발지 추가').click()
  await choose('출발지 2', '강남역')
  await button('모임 장소 추천').click()
  await expect(page.getByRole('combobox', { name: '추천 기준' })).toHaveValue('popular')
  await expect(candidates.first()).toContainText('최장')
  await expect(candidates.first()).toContainText(socialMetrics)
  await candidates.first().click()
  await button('추천 근거').click()
  await expect(page.locator('.basis')).toContainText('주말 추정 결제')
  await button('경로').click()
  await expect(people).toHaveCount(2)
  await people.last().click()
  await expect(page.locator('.results h2')).toContainText('출발지 2 경로')
  await button('상세 닫기').click()
  await button('조건 수정').click()
  await field('도착').fill('시청역')
  await field('도착').press('Escape')
  await button('모임 장소 추천').click()
  await expect(page.getByRole('alert')).toContainText('도착지')
  await choose('도착', '시청역')
  await expect(limit).toHaveCount(0)
  await button('출발지별 경로 찾기').click()
  await expect(candidates).toHaveCount(0)
  await expect(people).toHaveCount(2)
  await expect(people.nth(0)).toContainText(/서울역.*분/)
  await expect(people.nth(1)).toContainText(/강남역.*분/)
  await expect(drawer.locator('h3').first()).toHaveText('시청역까지')
  await expect(button('시청역까지 길찾기')).toHaveCount(0)
  await expect(button('경로 탐색')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: '이동 수단' })).toHaveCount(0)
  await expect(drawer.locator('.results h2')).toContainText('출발지 1 경로')
  await people.nth(1).click()
  await expect(drawer.locator('.results h2')).toContainText('출발지 2 경로')
  await selectTopic(page, '주거 만족도와 월세')
  await expect(page.getByRole('region', { name: '서울 분석 지도' })).toBeVisible()
  await expect(drawer).toBeHidden()
  await openView(page, '동네 추천')
  await expect(field('출발')).toHaveValue('서울역')
  await expect(candidates.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await selectTopic(page, '상권 인기')
  await openView(page, '모임 장소')
  await expect(drawer).toBeVisible()
  await expect(button('추천 근거')).toHaveCount(0)
  await button('상세 닫기').click()
  await expect(field('도착')).toHaveValue('시청역')
  await button('출발지 1 삭제').click()
  await expect(field('출발지 1')).toHaveValue('강남역')
  await expect(people).toHaveCount(0)
  await button('도착 지우기').click()
  await expect(button('모임 장소 추천')).toBeVisible()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
})

test('산책 코스는 시간 또는 반환점을 선택하고 도보로 출발지에 복귀한다', { timeout: 45_000 }, async t => {
  const browser = await launch(); t.after(() => browser.close())

  const page = await browser.newPage({
    viewport: { width: 390, height: 830 }, reducedMotion: 'reduce',
    permissions: ['geolocation'], geolocation: { latitude: 37.5665, longitude: 126.9781 },
  })

  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const result = page.getByRole('region', { name: '산책 코스 결과' })
  const requests: URLSearchParams[] = []
  const faults: string[] = []

  page.on('pageerror', e => faults.push(e.message))
  await page.route('https://routing.openstreetmap.de/**', route => route.abort('failed'))
  await page.route('https://brouter.de/brouter**', async route => {
    const params = new URL(route.request().url()).searchParams
    const path = params.get('lonlats')!.split('|').map(point => [...point.split(',').map(Number), 12])

    requests.push(params)
    await route.fulfill({ json: { features: [{
      geometry: { type: 'LineString', coordinates: path },
      properties: {
        'total-time': '1800', 'filtered ascend': '18', 'track-length': '2300',
        messages: [['Distance', 'WayTags'], ['1840', 'highway=footway surface=paved'], ['460', 'highway=pedestrian']],
        voicehints: [[2, 2, 0, 65]],
      },
    }] } })
  })

  await page.goto(base + '/map?topic=popularity&view=route', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.ol-viewport')).toBeVisible()
  await selectTopic(page, '산책로 노면과 경사')
  await openView(page, '산책 코스')
  await expect(page.getByRole('group', { name: '이동 수단' })).toHaveCount(0)
  await button('출발지에 내 위치 사용').click()
  await expect(page.getByRole('textbox', { name: '출발' })).toHaveValue('내 위치')
  const time = page.getByRole('spinbutton', { name: '산책 시간' })

  await expect(time).toHaveValue('30')
  await button('흥미로운 반환점').click()
  await expect(page.getByText(/쉬는 시간은 제외/)).toBeVisible()
  await time.fill('0')
  await button('산책 코스 찾기').click()
  await expect(page.getByRole('alert')).toContainText('10분')
  assert.equal(requests.length, 0)
  await button('30분').click()
  await button('러닝·조깅').click()
  await button('산책 코스 찾기').click()
  await expect.poll(() => requests.length).toBe(1)
  await expect(result).toHaveCount(0)
  await expect(page.getByRole('group', { name: '산책 방향' })).toHaveCount(0)
  await expect(result).toBeVisible({ timeout: 9000 })
  await expect(result).toContainText('포장 보행로 80%')
  await expect(result).toContainText('순환 코스')
  await expect(result).toContainText('내 위치 출발 · 30분 목표')
  const choices = result.getByRole('group', { name: '코스 선택' }).getByRole('button')

  await expect(choices).toHaveCount(3)
  await expect(result).toContainText('코스 후보 3개')
  await expect(result).toContainText('쪽 반환점')
  await expect(choices.locator('svg')).toHaveCount(3)
  await expect(choices.locator('[stroke-dasharray]')).toHaveCount(0)
  await page.route('https://tiles.openfreemap.org/**', route => route.abort())
  await page.route('https://s3.amazonaws.com/elevation-tiles-prod/**', route => route.abort())
  const display = page.getByRole('combobox', { name: '산책 지도 표시' })

  await display.selectOption('surface')
  await expect(page.locator('.guide')).toContainText('비포장')
  await expect(page.locator('.guide')).toContainText('블록·돌')
  await expect(page.locator('.guide')).toContainText('자갈')
  await display.selectOption('grade')
  await expect(page.locator('.guide')).toContainText('내리막')
  await expect(page.locator('.guide')).toContainText('급오르막')
  await expect(page.locator('.guide .key b')).toHaveCount(6)
  await display.selectOption('normal')
  const directions = page.getByRole('group', { name: '산책 방향' })

  await directions.getByText('가는 길').click()
  await expect(button('가는 길')).toHaveAttribute('aria-pressed', 'true')
  await directions.getByText('오는 길').click()
  await expect(button('오는 길')).toHaveAttribute('aria-pressed', 'true')
  await choices.nth(1).click()
  await expect(directions.getByText('전체')).toHaveAttribute('aria-pressed', 'true')
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await result.getByText('코스 선정 기준').click()
  await expect(result).toContainText('20%는 노면 정보')
  await button('반환점으로').click()
  await expect(directions).toHaveCount(0)
  await expect(result).toHaveCount(0)
  await expect(time).toHaveCount(0)
  await expect(button('흥미로운 반환점')).toHaveCount(0)
  const turn = page.getByRole('textbox', { name: '반환점' })

  await turn.fill('서울역')
  await turn.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(turn).toHaveValue('서울역')
  await button('산책 코스 찾기').click()
  await expect(result).toContainText('서울역', { timeout: 9000 })
  await expect(directions).toBeVisible()
  assert.ok(requests.some(p => p.get('lonlats')?.split('|').length === 3))
  await expect(button('반환점까지 길찾기')).toHaveCount(0)
  await expect(button('경로 탐색')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: '이동 수단' })).toHaveCount(0)
  await expect(result.locator('.stops')).toContainText('서울역 → 내 위치 복귀')
  await selectTopic(page, '주거 만족도와 월세')
  await expect(page.getByRole('region', { name: '서울 분석 지도' })).toBeVisible()
  await selectTopic(page, '산책로 노면과 경사')
  await openView(page, '산책 코스')
  await expect(turn).toHaveValue('서울역')
  await expect(directions).toBeVisible()

  for (const params of requests) {
    const places = params.get('lonlats')!.split('|')

    assert.equal(places[0], places.at(-1))
    assert.equal(params.get('profile'), 'hiking-beta')
  }

  await button('포장 보행로').click()
  await expect(result).toHaveCount(0)
  await button('산책 코스 찾기').click()
  await button('지도 보기').click()
  await openView(page, '산책 코스')
  await expect(turn).toHaveValue('서울역')
  await expect(result).toHaveCount(0)
  await expect(button('산책 코스 찾기')).toBeEnabled()
  assert.deepEqual(faults, [])
})

test('서울 경계와 교통망을 독립적으로 다시 받고 서울 밖의 출발지는 경로 요청 전에 차단한다', { timeout: 45_000 }, async t => {
  const browser = await launch()

  t.after(() => browser.close())

  const page = await browser.newPage({
    viewport: { width: 1280, height: 820 },
    permissions: ['geolocation'], geolocation: { latitude: 35.163, longitude: 129.16 },
  })

  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByRole('textbox', { name, exact: true })
  const regional = page.getByRole('region', { name: '지역 비교 지도' })
  let boundaries = 0, transit = 0, externalRoutes = 0

  await page.route('**/seoul-areas-*.json', route => ++boundaries === 1 ? route.abort() : route.continue())
  await page.route('**/seoul-transit-*.json', route => ++transit === 1 ? route.abort() : route.continue())
  await page.route(/routing[.]openstreetmap[.]de|brouter[.]de/, route => {
    externalRoutes++

    return route.abort()
  })
  await page.route('https://vector.openstreetmap.org/**', route => route.fulfill({
    body: Buffer.alloc(0), contentType: 'application/vnd.mapbox-vector-tile', headers: { 'Access-Control-Allow-Origin': '*' },
  }))
  await page.goto(base + '/map?tab=analysis')
  await button('지역 자료 다시 불러오기').click()
  await expect(regional).toContainText('서울 25개 구 중앙값')
  assert.equal(boundaries, 2)
  assert.equal(transit, 0)
  await openView(page, '동네 추천')
  await expect(button('다시 받기')).toBeVisible()
  await button('직장 찾기').click()
  await button('지역 비교 켜기').click()
  await expect(regional).toContainText('서울 동별 중앙값')
  await expect(button('전국 보기')).toHaveCount(0)
  await button('다시 받기').click()
  await expect(button('동네 추천받기')).toBeEnabled()
  assert.equal(transit, 2)
  await button('출발지에 내 위치 사용').click()
  await expect(field('출발')).toHaveValue('내 위치')
  await button('동네 추천받기').click()
  await expect(page.getByRole('alert')).toContainText('서울 밖')
  await selectTopic(page, '산책로 노면과 경사')
  await openView(page, '산책 코스')
  await button('출발지에 내 위치 사용').click()
  await expect(field('출발')).toHaveValue('내 위치')
  await button('산책 코스 찾기').click()
  await expect(page.getByRole('alert')).toContainText('서울 밖')
  await selectTopic(page, '10인 이상 사업체')
  await openView(page, '경로 탐색')
  await button('출발지에 내 위치 사용').click()
  await expect(field('출발')).toHaveValue('내 위치')
  await field('도착').fill('서울역')
  await field('도착').press('ArrowDown')
  await page.keyboard.press('Enter')
  await button('자동차').click()
  await button('경로 찾기').click()
  await expect(page.getByRole('alert')).toContainText('서울 밖')
  assert.equal(externalRoutes, 0)
  assert.equal(boundaries, 2)
})

test('데이터 활용 예시의 분석 주제 하나로 서울 통계와 추천을 고르고 선택한 역까지 길을 찾는다', { timeout: 60_000 }, async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1320, height: 920 } })
  const errors: string[] = [], requests: string[] = []

  page.on('pageerror', error => errors.push(error.message))
  page.on('console', event => {
    if (/hydration|mismatch/i.test(event.text())) errors.push(event.text())
  })
  page.on('request', request => {
    const path = new URL(request.url()).pathname

    if (/seoul-transit|korea-(housing|business|visits)|^\/api\//.test(path)) requests.push(path)
  })
  await page.route('https://vector.openstreetmap.org/**', route => route.fulfill({
    body: Buffer.alloc(0), contentType: 'application/vnd.mapbox-vector-tile', headers: { 'Access-Control-Allow-Origin': '*' },
  }))
  await page.goto(base, { waitUntil: 'networkidle' })
  const nav = page.getByRole('navigation', { name: '프로젝트' })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByRole('textbox', { name, exact: true })

  await button('데이터 활용 예시').click()
  await expect(page).toHaveURL(base + '/')
  await page.getByRole('navigation', { name: '데이터 도구' }).getByRole('link', { name: '분석 지도', exact: true }).click()
  await expect(page).toHaveURL(base + '/map')
  await expect(page.getByRole('heading', { level: 1, name: '분석 지도' })).toBeAttached()
  const topic = page.getByRole('combobox', { name: '분석 주제', exact: true })
  const analysis = page.getByRole('region', { name: '서울 분석 지도' })
  const region = analysis.getByLabel('지역 선택', { exact: true })
  const result = analysis.locator('.readout')

  await expect(topic).toHaveCount(1)
  await expect(topic.locator('optgroup')).toHaveCount(0)
  await expect(topic.locator('option')).toHaveText(['주거 만족도와 월세', '상권 인기', '10인 이상 사업체', '숙박·음식점업', '외지인 방문', '산책로 노면과 경사', '실시간 도로 혼잡도'])
  await expect(analysis.locator('canvas').first()).toBeVisible()
  const map = analysis.locator('.canvas .ol-viewport')

  await expect(analysis.getByRole('group', { name: '주제별 기능' }).getByRole('button')).toHaveText(['지도 보기', '경로 탐색'])
  await expect(analysis.getByRole('group', { name: '지도 도구' })).toBeVisible()
  await expect(analysis.getByRole('group', { name: '지도에 표시할 항목' })).toBeVisible()
  await button('정보 패널 접기').click()
  await expect(analysis.locator('.data-title')).toBeHidden()
  await expect(map).toBeVisible()
  await button('정보 패널 펼치기').click()
  await expect(analysis.locator('.data-title')).toBeVisible()
  await expect(analysis).toContainText('2025 서울서베이')
  await expect(analysis.locator('.leaders button')).toHaveCount(5)
  await analysis.locator('.leaders button').first().click()
  await expect(result).toContainText('1위 / 25개 구')
  await button('월세').click()
  await region.selectOption({ label: '종로구 청운효자동' })
  await expect(result).toContainText('62.5만 원')
  await expect(result).toContainText('410개 동')

  for (const [label, location, value, count] of [['상권 인기', '종로구 청운효자동', '57점', 425], ['10인 이상 사업체', '종로구 청운효자동', '76곳', 425], ['숙박·음식점업', '강남구', '7,271곳', 25], ['외지인 방문', '강남구', '18,490,304명', 25]] as const) {
    await selectTopic(page, label)
    await expect(region.locator('option')).toHaveCount(count + 1)
    await region.selectOption({ label: location })
    await expect(result).toContainText(value)
    await expect(result).toContainText(count === 425 ? '425개 동' : '25개 구')
    await expect(region).not.toContainText('부산')
  }

  for (const width of [1024, 871, 820, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    await expect(topic).toBeInViewport()
    await expect.poll(() => analysis.locator('aside').evaluate(panel => panel.scrollWidth - panel.clientWidth)).toBe(0)
    const go = button('선택한 곳까지 길찾기')

    await expect.poll(() => go.evaluate(el => el.getBoundingClientRect().right <= innerWidth)).toBe(true)
    await expect(analysis.locator('canvas').first()).toBeInViewport()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await expect(nav.getByRole('link', { name: '공간 파일 시각화' })).toBeInViewport()
  }

  await page.reload()
  await expect(topic).toHaveValue('popularity')
  await expect(analysis).toContainText('2026년 11월 한국관광공사')
  await button('데이터 활용 예시').click()
  await expect(nav.getByRole('link', { name: /분석 지도/ })).toHaveAttribute('aria-current', 'page')
  await page.keyboard.press('Escape')
  await region.selectOption({ label: '강남구' })
  const originalMap = await map.elementHandle()
  const target = analysis.getByLabel('길찾기 도착지')

  await target.selectOption({ label: '학동역 · 7호선' })
  assert.deepEqual(requests, [])
  await button('선택한 곳까지 길찾기').click()
  await expect(topic).toHaveValue('popularity')
  await expect(page).toHaveURL(base + '/map?topic=popularity&view=route')
  await expect(field('도착')).toHaveValue('학동역')
  await expect(map).toHaveCount(1)
  assert.ok(await originalMap.evaluate(node => node.isConnected))
  await expect(button('경로 찾기')).toBeEnabled()
  assert.equal(requests.length, 1)
  assert.match(requests[0]!, /seoul-transit/)
  await field('출발').fill('서울역')
  await field('출발').press('ArrowDown')
  await page.keyboard.press('Enter')
  await button('경로 찾기').click()
  await expect(page.getByRole('region', { name: '탐색 결과' })).toBeVisible()
  await page.goBack()
  await expect(topic).toHaveValue('popularity')
  await expect(result).toContainText('강남구')
  await expect(target.locator('option:checked')).toContainText('학동역')
  await openView(page, '경로 탐색')
  await expect(field('도착')).toHaveValue('학동역')

  await selectTopic(page, '주거 만족도와 월세')
  await button('월세').click()
  await region.selectOption({ label: '종로구 청운효자동' })
  await button('선택한 곳까지 길찾기').click()
  await expect(button('경로 탐색')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: '신교동까지 대중교통 경로' })).toBeVisible()
  await field('출발').fill('서울역')
  await field('출발').press('ArrowDown')
  await page.keyboard.press('Enter')
  await button('경로 찾기').click()
  await expect(page.locator('.details')).toContainText('상세 안내')
  await button('상세 닫기').click()
  await button('도착지 지우고 동네 추천받기').click()
  await expect(button('동네 추천받기')).toBeEnabled()
  await expect(field('출발')).toHaveValue('서울역')
  await page.goBack()
  await expect(result).toContainText('62.5만 원')
  await expect(button('지하철역 표시')).toHaveAttribute('aria-pressed', 'true')
  await button('지하철역 표시').click()
  await expect(button('지하철역 표시')).toHaveAttribute('aria-pressed', 'false')
  assert.deepEqual(errors, [])
})

test('상권 점수에서 모임 장소로, 산책로와 실시간 혼잡도에서 경로 탐색으로 이어진다', { timeout: 50_000 }, async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 840 } })
  const topic = page.getByLabel('분석 주제', { exact: true })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const errors: string[] = []
  const traffic: URL[] = []

  page.on('pageerror', error => errors.push(error.message))
  await page.route('https://vector.openstreetmap.org/**', route => route.fulfill({
    body: Buffer.alloc(0), contentType: 'application/vnd.mapbox-vector-tile', headers: { 'Access-Control-Allow-Origin': '*' },
  }))
  await page.route('https://tiles.openfreemap.org/**', route => route.abort())
  await page.route('https://s3.amazonaws.com/elevation-tiles-prod/**', route => route.abort())
  await page.route('https://topisgeo.eseoul.go.kr:8443/**', route => {
    traffic.push(new URL(route.request().url()))

    return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"/>' })
  })
  await page.goto(base + '/map?topic=social')
  const region = page.getByLabel('지역 선택', { exact: true })

  await expect(topic).toHaveValue('social')
  await region.selectOption({ label: '종로구 청운효자동' })
  await expect(page.locator('.readout')).toContainText('외식업 345곳 · 주말 추정 결제 190,457건 · 전 분기 대비 +8.7%')
  await expect(page.locator('.readout')).toContainText('164위 / 425개 동')
  await expect(button('경로 탐색')).toHaveAttribute('aria-pressed', 'false')
  await expect(button('모임 장소')).toHaveCount(0)
  await button('선택한 곳까지 길찾기').click()
  await expect(page.getByRole('heading', { name: '모임 장소', exact: true })).toBeVisible()
  await expect(topic).toHaveValue('social')
  await expect(page.getByRole('textbox', { name: '도착', exact: true })).toHaveValue('신교동')
  await button('지도 보기').click()
  await expect(region).toHaveValue('11110515')
  await expect(button('선택한 곳까지 길찾기')).toHaveCount(1)
  await openView(page, '모임 장소')
  await expect(page.getByRole('textbox', { name: '도착', exact: true })).toHaveValue('신교동')

  for (const label of ['외지인 방문', '10인 이상 사업체', '주거 만족도와 월세']) {
    await openView(page, '모임 장소')
    await expect(page.getByRole('textbox', { name: '도착', exact: true })).toHaveValue('신교동')
    await selectTopic(page, label)
    await expect(page.locator('.leaders button')).toHaveCount(5)
    await selectTopic(page, '상권 인기')
    await expect(page.locator('.leaders button')).toHaveCount(5)
  }

  await selectTopic(page, '산책로 노면과 경사')
  const display = page.getByLabel('산책 지도 표시')

  await expect(display).toHaveValue('surface')
  await expect(page.locator('#road-key')).toContainText('비포장')
  await display.selectOption('grade')
  await expect(page.locator('#road-key')).toContainText('급경사')
  await openView(page, '산책 코스')
  await expect(display).toHaveValue('grade')
  await expect(page.getByLabel('산책 시간')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 820 })
  await display.selectOption('surface')
  await expect.poll(() => page.locator('.guide .key').evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0)
  await expect.poll(() => page.locator('.canvas').evaluate(node =>
    node.querySelector('.layers')!.getBoundingClientRect().bottom <= node.querySelector('.ol-attribution')!.getBoundingClientRect().top)).toBe(true)
  assert.equal(traffic.length, 0)
  await selectTopic(page, '실시간 도로 혼잡도')
  await expect(page.locator('#road-key')).toContainText('정체')
  await expect(page.locator('.road-data')).toContainText('예상 소요 시간에는 반영되지 않습니다')
  assert.equal(traffic[0]?.searchParams.get('LAYERS'), 'utopis:VW_MAP_TRAFFIC4')
  await openView(page, '경로 탐색')
  await expect(button('자동차')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.canvas .traffic')).toBeVisible()
  await button('경로 옵션').click()
  await expect(page.getByRole('checkbox', { name: '실시간 교통 상황' })).toBeChecked()
  await page.reload()
  await expect(topic).toHaveValue('traffic')
  await expect(button('자동차')).toHaveAttribute('aria-pressed', 'true')

  for (const [query, label] of [['view=route', '동네 추천'], ['topic=social&view=route', '모임 장소'], ['topic=walk&view=route', '산책 코스']] as const) {
    await page.goto(base + '/map?' + query)
    await expect(button('경로 탐색')).toHaveAttribute('aria-pressed', 'true')
    await expect(button(label)).toHaveCount(0)
    await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible()
    await expect(page.getByRole('group', { name: '이동 수단' })).toHaveCount(0)
  }

  for (const [id, label, view] of [['meeting', 'social', '모임 장소'], ['destination', 'home', '동네 추천'], ['route', 'traffic', '경로 탐색']] as const) {
    await page.goto(base + '/map?topic=' + id)
    await expect(button('경로 탐색')).toHaveAttribute('aria-pressed', 'true')

    if (view !== '경로 탐색') await expect(page.getByRole('heading', { name: view, exact: true })).toBeVisible()
    await expect(topic).toHaveValue(label)
  }

  assert.deepEqual(errors, [])
})

test('홈 체험 자료는 선택한 분기 파일을 열고 두 분기를 자치구로 연결하며 사용자 자료를 전송하지 않는다', { timeout: 45000 }, async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 840 } })
  const errors: string[] = []

  page.on('pageerror', err => errors.push(err.message))
  await page.route('**/*', route => {
    const request = route.request()

    if (request.method() === 'POST') errors.push('전송 시도')

    return request.url().startsWith(base + '/') && request.method() === 'GET' ? route.continue() : route.abort()
  })
  await page.goto(base, { waitUntil: 'networkidle' })
  const sample = page.getByRole('region', { name: '서울 주말 외식 결제' })

  await sample.getByRole('button', { name: '1분기' }).click()
  await sample.getByRole('link', { name: '이 자료로 시각화' }).click()
  await expect(page.getByText('서울 외식업 2026년 1분기.geojson', { exact: true })).toBeVisible()
  await expect(page.getByText('전체 25건 · 정상 25건 · 오류 0건')).toBeVisible()
  const pending = page.waitForEvent('download')

  await page.getByRole('button', { name: '체험 자료 GeoJSON 저장' }).click()
  const download = await pending

  assert.equal(download.suggestedFilename(), '서울 외식업 2026년 1분기.geojson')
  await page.getByRole('button', { name: /원본 미리보기/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '파일 빼기' }).click()
  await expect(page).toHaveURL(base + '/viz/upload')
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByRole('button', { name: '지도에서 보기' })).toBeDisabled()
  await page.goto(base, { waitUntil: 'networkidle' })
  await sample.getByRole('link', { name: '두 분기 비교하기' }).click()
  const filters = page.getByRole('group', { name: '변경 유형' })

  await expect(filters.getByRole('button', { name: /속성/ })).toHaveText('속성 25')
  await expect(filters.getByRole('button', { name: /위치·형상/ })).toHaveText('위치·형상 0')
  await page.getByRole('button', { name: '강남구', exact: true }).click()
  const detail = page.getByRole('complementary', { name: '항목 상세' })

  await expect(detail).toContainText('주말 외식 추정 결제 건수')
  await expect(detail).toContainText(/6,?596,?050/)
  await expect(detail).toContainText(/6,?883,?602/)
  await page.getByLabel('식별자 검색').fill('강남구')
  const report = page.waitForEvent('download')

  await page.getByRole('button', { name: '엑셀 보고서 저장' }).click()
  const book = new ExcelJS.Workbook()
  const contents = await readFile(await (await report).path())

  await book.xlsx.load(new Uint8Array(contents).buffer)
  assert.equal(book.getWorksheet('비교 요약')?.getCell('B8').value, 1)
  assert.equal(book.getWorksheet('항목별 변경')?.getCell('A2').value, '강남구')
  assert.equal(book.getWorksheet('항목별 변경')?.getCell('H2').value, '6596050')
  assert.equal(book.getWorksheet('항목별 변경')?.getCell('I2').value, '6883602')
  await page.getByRole('button', { name: '파일·설정 변경' }).click()
  await expect(page.getByLabel('1번째 파일 식별자')).toHaveValue('p:자치구')
  await page.getByRole('button', { name: '모두 빼기' }).click()
  await expect(page.getByRole('button', { name: '비교하기', exact: true })).toBeDisabled()
  await expect(page).toHaveURL(base + '/compare')
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByRole('region', { name: '시계열 타임라인' })).toHaveCount(0)
  assert.deepEqual(errors, [])
})

test('홈 지도 자료를 못 읽어도 도구는 열리고 다시 시도할 수 있다', async t => {
  const browser = await launch()

  t.after(() => browser.close())
  const page = await browser.newPage()
  let attempts = 0

  await page.route('**/seoul-areas-dining-*.json', route => ++attempts === 1 ? route.abort() : route.continue())
  await page.goto(base, { waitUntil: 'networkidle' })
  const tools = page.getByRole('navigation', { name: '데이터 도구', exact: true })
  const trigger = tools.getByRole('button', { name: '데이터 활용 예시' })
  await expect(tools.getByRole('link')).toHaveCount(3)
  await trigger.click()
  await expect(tools.getByRole('list').getByRole('link')).toHaveCount(4)
  await page.getByRole('button', { name: '다시 시도', exact: true }).click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByLabel('자치구 선택').locator('option')).toHaveCount(25)
  assert.equal(attempts, 2)
})
