import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { pageHead } from '../../app/utils/page-head.ts'

test('canonical과 공유 주소에는 현재 화면의 경로만 남는다', () => {
  for (const path of ['/', '/viz', '/link/reference', '/viz/tools/gdal', '/viz/vector-2d/shp/view']) {
    const head = pageHead(`${path}/?type=vector#map`, '예시', '설명')
    const expected = `https://geospatial.kro.kr${path}`

    assert.deepEqual(head.link, [{ rel: 'canonical', href: expected }])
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
