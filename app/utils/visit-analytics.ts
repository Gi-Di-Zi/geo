const publicPages = new Set(['/', '/ai', '/link', '/link-reference', '/notes', '/qgis', '/viz', '/viz/concepts', '/viz/sources', '/viz/status', '/viz/tools', '/viz/upload', '/viz/why'])

export const geoAnalyticsHost = 'geospatial.kro.kr'
const website = 'ed476105-bbaf-4b96-862c-829e956b95af'
const collector = 'https://analytics.49.175.158.48.sslip.io/api/send'

export function publicVisit(path: string) {
  const clean = path.split(/[?#]/, 1)[0]?.replace(/\/$/, '') || '/'

  return publicPages.has(clean) ? clean : null
}

export function sendPublicVisit(host: string, path: string, allowed: boolean) {
  const url = publicVisit(path)

  if (!allowed || host !== geoAnalyticsHost || !url) return

  void fetch(collector, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'event', payload: { website, hostname: host, url, referrer: '' } }),
    credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true, signal: AbortSignal.timeout(5000),
  }).catch(() => undefined)
}
