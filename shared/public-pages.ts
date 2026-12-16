// 공개 사이트의 주소를 한 곳에서 결정한다. 요청 헤더, 검색어, 작업 번호를 공유 주소로 쓰지 않는다.
export const siteOrigin = 'https://geospatial.kro.kr'
export const privateParameters = ['job', 'q', 'search', 'embed']

export function publicUrl(path: string) {
  const url = new URL(siteOrigin)

  url.pathname = path.split(/[?#]/, 1)[0]?.replace(/\/+$/, '').replace(/^(\/viz\/[^/]+\/[^/]+)\/collect$/, '$1') || '/'

  return url.href
}

export const articles = {
  notes: {
    path: '/notes', title: '공간 데이터 개념 정리',
    sources: [
      { title: 'OGC GeoTIFF', url: 'https://www.ogc.org/standards/geotiff/' },
      { title: 'OGC GeoPackage', url: 'https://www.ogc.org/standards/geopackage/' },
    ],
  },
  concepts: {
    path: '/viz/concepts', title: '기본 개념',
    sources: [
      { title: 'OGC WMS', url: 'https://www.ogc.org/standards/wms/' },
      { title: 'OGC WMTS', url: 'https://www.ogc.org/standards/wmts/' },
    ],
  },
} as const

export const author = { name: 'Gi-Di-Zi', url: 'https://github.com/Gi-Di-Zi' }
export const articleUpdated = '2026-12-16'

function structuredData(url: string, title: string, description: string) {
  const article = Object.values(articles).find(entry => publicUrl(entry.path) === url)
  const creator = { '@type': 'Person', ...author }

  if (article) {
    return {
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      headline: article.title,
      inLanguage: 'ko-KR',
      mainEntityOfPage: url,
      dateModified: articleUpdated,
      author: creator,
      citation: article.sources.map(source => source.url),
    }
  }

  if (url === publicUrl('/')) {
    return {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'geo-web-bridge',
      inLanguage: 'ko-KR',
      url,
      creator,
    }
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    url,
    name: title,
    description,
    inLanguage: 'ko-KR',
    isPartOf: { '@type': 'WebSite', name: 'geo-web-bridge', url: publicUrl('/') },
  }
}

export function pageHead(path: string, title: string, description: string) {
  const url = publicUrl(path)
  const schema = structuredData(url, title, description)

  return {
    title,
    link: [
      { rel: 'canonical' as const, href: url },
      { rel: 'alternate' as const, hreflang: 'ko-KR', href: url },
      { rel: 'alternate' as const, hreflang: 'x-default', href: url },
    ],
    meta: [
      { name: 'description', content: description },
      { property: 'og:description', content: description },
      { property: 'og:title', content: title },
      { property: 'og:url', content: url },
      { property: 'og:type', content: schema['@type'] === 'TechArticle' ? 'article' : 'website' },
    ],
    script: [{
      key: 'page-schema', type: 'application/ld+json' as const, innerHTML: JSON.stringify(schema).replaceAll('<', '\\u003c'),
    }],
  }
}
