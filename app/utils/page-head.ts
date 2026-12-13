// 화면 주소만 공유한다. 주소 검색어, 선택 창과 결과 위치는 링크 정보에 넣지 않는다.
export function pageHead(path: string, title: string, description: string) {
  const url = new URL('https://geospatial.kro.kr/')

  url.pathname = path.split(/[?#]/, 1)[0]?.replace(/\/+$/, '') || '/'

  return {
    title,
    link: [{ rel: 'canonical' as const, href: url.href }],
    meta: [
      { name: 'description', content: description },
      { property: 'og:description', content: description },
      { property: 'og:title', content: title },
      { property: 'og:url', content: url.href },
    ],
  }
}
