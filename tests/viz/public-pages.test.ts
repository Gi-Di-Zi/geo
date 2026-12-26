import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium, expect } from '@playwright/test'
import { articles, articleUpdated, author, publicUrl } from '../../shared/public-pages.ts'
import { publicUploadNotice } from '../../shared/upload-retention.ts'

const base = (process.env.VIZ_TEST_URL || 'http://localhost:3000').replace(/\/$/, '')

test('공유 이미지와 브라우저·홈 화면 아이콘은 로그인 없이 열 수 있다', async () => {
  for (const [path, mime] of [
    ['/favicon.svg', /^image\/svg\+xml/],
    ['/favicon.ico', /^image\/(?:x-icon|vnd\.microsoft\.icon)/],
    ['/apple-touch-icon.png', /^image\/png/],
    ['/og.jpg', /^image\/jpeg/],
  ] as const) {
    const response = await fetch(base + path, { redirect: 'error' })

    assert.equal(response.status, 200, path)
    assert.match(response.headers.get('content-type') ?? '', mime)
    assert.ok((await response.arrayBuffer()).byteLength > 0)
  }
})

test('검색·AI 수집 정책과 사이트맵은 공개 페이지와 개인 요청을 분리한다', async () => {
  const headers = { accept: '*/*', 'user-agent': 'OAI-SearchBot' }
  const rules = await fetch(base + '/robots.txt', { headers })

  assert.equal(rules.status, 200)
  const robots = await rules.text()

  for (const name of ['Googlebot', 'Yeti', 'Bingbot', 'OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot', 'Applebot-Extended']) {
    assert.ok(robots.includes('User-agent: ' + name + '\n'), name)
  }

  assert.match(robots, /^Allow: \x2f$/m)
  assert.doesNotMatch(robots, /^Disallow: \x2f$/m)
  assert.ok(robots.includes('Sitemap: ' + publicUrl('/sitemap.xml')))
  const response = await fetch(base + '/sitemap.xml', { headers })

  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') ?? '', /xml/)
  const sitemap = await response.text()
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1])

  assert.equal(new Set(urls).size, urls.length)

  assert.ok(!urls.includes(publicUrl('/workbench')))

  for (const path of ['/', '/viz/upload', '/compare', '/notes', '/privacy', '/help', '/map', '/link/reference', '/viz/tools/gdal', '/viz/vector-2d/shp/view']) {
    assert.ok(urls.includes(publicUrl(path)), path)
  }

  for (const url of urls) {
    assert.ok(url)
    assert.equal(url, publicUrl(new URL(url).pathname))
    assert.doesNotMatch(url, /\/(?:api|mcp|svc|__worker|_nuxt)(?:\/|$)|\/collect$/)
  }

  for (const path of ['/link?search=1&q=private-query', '/viz/vector-2d/shp/view?job=private-job']) {
    const page = await fetch(base + path, { headers })

    assert.equal(page.status, 200)
    assert.match(page.headers.get('x-robots-tag') ?? '', /noindex/)
    assert.match(page.headers.get('referrer-policy') ?? '', /\bno-referrer\b/)
    assert.doesNotMatch((await page.text()).split('</head>')[0] ?? '', /private-query|private-job/)
  }
})

test('공개 노트의 원문과 검색용 작성자·날짜·출처가 일치한다', async () => {
  for (const article of Object.values(articles)) {
    const response = await fetch(base + article.path, { headers: { accept: '*/*', 'user-agent': 'Yeti' } })

    assert.equal(response.status, 200)
    const html = await response.text()
    const [head, body] = html.split('</head>')

    assert.ok(head && body)
    assert.ok(head.includes('"@type":"TechArticle"'))
    assert.ok(head.includes('"mainEntityOfPage":"' + publicUrl(article.path) + '"'))

    for (const value of [article.title, author.name, author.url, articleUpdated, ...article.sources.map(source => source.url)]) {
      assert.ok(head.includes(value) && body.includes(value), value)
    }
  }
})

test('좁은 화면에서 공개 안내와 비공개 삭제 요청을 키보드로 찾아간다', { timeout: 60_000 }, async t => {
  const browser = await chromium.launch({ headless: true, ...(process.env.VIZ_BROWSER_PATH ? { executablePath: process.env.VIZ_BROWSER_PATH } : { channel: 'chrome' }) })

  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 820 } })

  await page.route('https://**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  await page.goto(base + '/viz/upload')
  const link = page.getByRole('link', { name: '파일 보관·삭제 안내' })

  await link.focus()
  await link.press('Enter')
  await expect(page).toHaveURL(base + '/privacy#files')
  await expect(page.locator('#files')).toContainText(publicUploadNotice)
  await expect(page.locator('#location')).toContainText('Photon')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.getByRole('link', { name: '파일 삭제 요청 방법' }).click()
  await expect(page).toHaveURL(base + '/help#delete')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('도움말')
  await expect(page.locator('#contact, form, a[href^="mailto:"], a[href$="/geo/issues"]')).toHaveCount(0)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  const rights = page.getByRole('link', { name: '개인정보 열람·삭제 절차' })

  await rights.focus()
  await rights.press('Enter')
  await expect(page).toHaveURL(base + '/privacy#rights')
  await expect(page.locator('#rights')).toContainText(/개인정보 권리 행사 전용 주소.*@/)
  await expect(page.locator('#inquiries, a[href^="mailto:"]')).toHaveCount(0)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.goto(base + '/link?q=private-query')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer')
  const missing = await page.goto(base + '/missing-guide')

  assert.equal(missing?.status(), 404)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
  await expect(page.locator('a[href="/"]').first()).toBeVisible()
})

test('종료한 웹 문의 접수와 서비스 경로는 열리지 않는다', async () => {
  for (const path of ['/api/inquiries', '/auth/v2/feedback/service/inbox', '/auth/v2/feedback/service/summary']) {
    const response = await fetch(base + path, { redirect: 'error' })

    assert.equal(response.status, 404, path)
  }
})
