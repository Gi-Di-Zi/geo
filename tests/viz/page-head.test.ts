import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { pageHead } from '../../shared/public-pages.ts'

test('canonical과 공유 주소에는 현재 화면의 경로만 남는다', () => {
  for (const path of ['/', '/viz', '/link/reference', '/viz/tools/gdal', '/viz/vector-2d/shp/view']) {
    const head = pageHead(`${path}/?type=vector#map`, '예시', '설명')
    const expected = `https://geospatial.kro.kr${path}`

    assert.deepEqual(head.link, [
      { rel: 'canonical', href: expected },
      { rel: 'alternate', hreflang: 'ko-KR', href: expected },
      { rel: 'alternate', hreflang: 'x-default', href: expected },
    ])
    assert.equal(head.meta.find(row => row.property === 'og:url')?.content, expected)
    assert.equal(head.meta.find(row => row.property === 'og:title')?.content, head.title)
    assert.equal(head.meta.find(row => row.property === 'og:description')?.content, '설명')
    assert.equal(head.meta.find(row => row.name === 'description')?.content, '설명')
  }
})

test('각 페이지에 고유한 설명이 있고 시각화 목록은 도표의 툴팁과 제목을 구분한다', () => {
  const pages = new URL('../../app/pages/', import.meta.url)
  const descriptions = new Set<string>()

  for (const file of readdirSync(pages, { recursive: true })) {
    if (!file.endsWith('.vue')) continue
    const source = readFileSync(new URL(file, pages), 'utf8')

    if (file.includes('[')) {
      assert.match(source, /pageHead\(route.path,/)
      continue
    }

    const path = '/' + file.replace(/index\.vue$|\.vue$/, '').replace(/\/$/, '').replace('link-reference', 'link/reference')
    const match = source.match(/pageHead\('([^']+)', '([^']+)', '([^']+)'\)/)

    assert.ok(match)
    assert.equal(match[1], path)
    assert.ok(match[3] && !descriptions.has(match[3]))
    descriptions.add(match[3])

    if (path === '/viz') assert.equal(match[2], '유형별 공간 데이터 시각화 예시')
  }

  const diagram = readFileSync(new URL('../components/RouteMap.vue', pages), 'utf8')

  assert.doesNotMatch(diagram, /<title>/)
  assert.match(diagram, /<title v-if="showTooltips">/)
})

test('수집 단계 별칭과 개인 작업 URL을 정규 주소로 공개하지 않는다', () => {
  const head = pageHead('/viz/vector-2d/shp/collect?job=private#result', '수집', '형식')

  assert.equal(head.link[0]?.href, 'https://geospatial.kro.kr/viz/vector-2d/shp')
  assert.doesNotMatch(JSON.stringify(head), /private|#result|\/collect/)
})

test('노트와 기본 개념에만 글 구조화 데이터를 사용한다', () => {
  for (const path of ['/notes', '/viz/concepts']) {
    const data = pageHead(path, '글', '설명').script[0]?.innerHTML

    assert.ok(data)
    assert.match(data, /"@type":"TechArticle"/)
    assert.match(data, /"dateModified":"/)
    assert.match(data, /"citation":\[/)
  }

  assert.match(pageHead('/', '홈', '설명').script[0]?.innerHTML ?? '', /"@type":"WebSite"/)
  const map = pageHead('/map?q=private', '지도', '설명').script[0]?.innerHTML ?? ''

  assert.match(map, /"@type":"WebPage"/)
  assert.doesNotMatch(map, /private|TechArticle/)
})
