import assert from 'node:assert/strict'
import test from 'node:test'
import { geoAnalyticsHost, publicVisit, sendPublicVisit } from '../../app/utils/visit-analytics.ts'

test('공개 화면에서 쿼리와 해시를 제외하고 지정한 프로덕션 방문만 수집', t => {
  const send = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }))
  assert.equal(publicVisit('/viz/upload?file=sample#position'), '/viz/upload')
  assert.equal(publicVisit('/jobs/private-id/'), null)
  sendPublicVisit('localhost', '/notes', true)
  sendPublicVisit(geoAnalyticsHost, '/notes', false)
  sendPublicVisit(geoAnalyticsHost, '/private-address', true)
  assert.equal(send.mock.callCount(), 0)
  sendPublicVisit(geoAnalyticsHost, '/viz/?address=private#map', true)
  assert.equal(send.mock.callCount(), 1)
  const [, request] = send.mock.calls[0]!.arguments
  assert.equal(request?.referrerPolicy, 'no-referrer')
  assert.equal(request?.credentials, 'omit')
  assert.deepEqual(JSON.parse(String(request?.body)).payload, {
    website: 'ed476105-bbaf-4b96-862c-829e956b95af', hostname: geoAnalyticsHost, url: '/viz', referrer: '',
  })
})
