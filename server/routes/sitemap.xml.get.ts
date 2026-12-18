import { tools } from '#shared/catalog/tools'
import { publicUrl } from '#shared/public-pages'
import { allFormats } from '../utils/catalog'

// 공개된 설명과 처리 단계만 열거한다. 요청 주소나 사용자별 작업 목록에서 URL을 만들지 않는다.
const pages = [
  '/', '/workbench', '/map', '/link', '/link/reference', '/notes', '/ai', '/qgis', '/privacy', '/help',
  '/viz', '/viz/concepts', '/viz/sources', '/viz/status', '/viz/tools', '/viz/upload', '/viz/why',
  ...tools.map(tool => '/viz/tools/' + tool.id),
  ...allFormats.flatMap(format => ['', '/preprocess', '/convert', '/view'].map(step => `/viz/${format.category}/${format.id}${step}`)),
]

const entries = pages.map(path => `  <url><loc>${publicUrl(path).replaceAll('&', '&amp;')}</loc></url>`)

const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...entries,
  '</urlset>',
].join('\n')

export default defineEventHandler(event => {
  setResponseHeader(event, 'Content-Type', 'application/xml; charset=utf-8')

  return sitemap
})
