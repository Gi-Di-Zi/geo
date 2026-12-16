import { privateParameters } from '#shared/public-pages'

// 정적 HTML이 일반 서버 미들웨어보다 먼저 반환되므로 요청 단계에서 적용한다.
export default defineNitroPlugin(nitro => {
  nitro.hooks.hook('request', event => {
    const { pathname, searchParams } = getRequestURL(event)

    if (privateParameters.some(key => searchParams.has(key))
      || /^\/(api|mcp|svc|__worker)(\/|$)/.test(pathname)) {
      setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
      setResponseHeader(event, 'Referrer-Policy', 'no-referrer')
    }
  })
})
