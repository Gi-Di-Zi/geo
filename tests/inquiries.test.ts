import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { TestContext } from 'node:test'
import { createApp, createRouter, toNodeListener } from 'h3'
import { z } from 'zod'
import { publicInquiries, serviceInquiries } from '../server/services/inquiries/http.ts'
import {
  changeStatus, inbox, inboxQuery, openInquiries, replyToInquiry, submission, submitInquiry, summary,
} from '../server/services/inquiries/store.ts'

function directory(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'geo-inquiry-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))

  return dir
}

function contact(email = 'ab@example.test') {
  return submission.parse({ category: 'question', requestId: randomUUID(), email, message: '  test message  ', consent: true })
}

test('접수 재시도는 한도와 건수를 중복 계산하지 않고 재시작 뒤에도 같은 접수 번호를 준다', t => {
  const dir = directory(t)
  const db = openInquiries(dir)
  const input = contact()
  const result = submitInquiry(db, input, () => true)
  db.close()
  const reopened = openInquiries(dir)
  t.after(() => reopened.close())

  assert.deepEqual(submitInquiry(reopened, input, () => false), result)
  assert.throws(() => submitInquiry(reopened, { ...input, message: 'changed' }, () => true), /request_conflict/)
  assert.throws(() => submitInquiry(reopened, contact(), () => false), /rate_limited/)
  assert.equal(summary(reopened).open, 1)
})

test('같은 시각에 접수된 문의도 빠짐없이 조회하고 답장 주소와 내부 키를 숨긴다', t => {
  const db = openInquiries(directory(t))
  t.after(() => db.close())

  for (const name of ['a', 'bc', 'def']) submitInquiry(db, contact(name + '@example.test'), () => true)
  db.exec("UPDATE inquiries SET created_at = '2026-12-20T00:00:00.000Z'")
  const first = inbox(db, inboxQuery.parse({ limit: '2' }))
  const second = inbox(db, inboxQuery.parse({ limit: '2', before: first.nextBefore }))
  const items = [...first.items, ...second.items]

  assert.equal(second.nextBefore, null)
  assert.equal(new Set(items.map(item => item.id)).size, 3)
  assert.deepEqual(items.map(item => item.contactEmailMasked).sort(), ['a***@example.test', 'b***@example.test', 'de***@example.test'])
  assert.doesNotMatch(JSON.stringify(items), /request_id|"email"|def@/)
  assert.throws(() => inbox(db, inboxQuery.parse({ before: 'bad' })), /invalid_request/)
})

test('답장 수신자는 저장한 주소로 고정하고 동시·실패·완료 재시도는 다시 발송하지 않는다', async t => {
  const db = openInquiries(directory(t))
  t.after(() => db.close())
  const { id: feedbackId } = submitInquiry(db, contact(), () => true)
  const input = { feedbackId, requestId: randomUUID(), body: 'reply' }
  const deliveries: string[] = []
  const send = async (email: string, body: string) => { deliveries.push(email + ' ' + body) }

  await assert.rejects(replyToInquiry(db, input, null), /operator_unavailable/)
  const pending = replyToInquiry(db, input, send)
  const duplicate = await replyToInquiry(db, input, send)
  const sent = await pending

  assert.equal(duplicate.mailStatus, 'sending')
  assert.equal(duplicate.replyId, sent.replyId)
  assert.equal(sent.mailStatus, 'sent')
  assert.deepEqual(await replyToInquiry(db, input, null), sent)
  await assert.rejects(replyToInquiry(db, { ...input, body: 'modified' }, send), /request_conflict/)
  await assert.rejects(replyToInquiry(db, { ...input, feedbackId: randomUUID() }, send), /request_conflict/)
  const failedInput = { ...input, requestId: randomUUID() }
  const failed = await replyToInquiry(db, failedInput, async () => { throw new Error('fixture') })

  assert.equal(failed.mailStatus, 'failed')
  assert.deepEqual(await replyToInquiry(db, failedInput, send), failed)
  assert.deepEqual(deliveries, ['ab@example.test reply'])
  assert.deepEqual(changeStatus(db, { feedbackId, status: 'closed' }), { status: 'closed' })
  assert.equal(inbox(db, inboxQuery.parse({ status: 'open' })).items.length, 0)
  assert.deepEqual(changeStatus(db, { feedbackId, status: 'open' }), { status: 'answered' })
  assert.deepEqual(inbox(db, inboxQuery.parse({})).items[0]?.replies.map(reply => reply.mailStatus), ['sent', 'failed'])
})

test('접수·통합 문의함 HTTP 계약, 권한 분리와 입력 제한', async t => {
  const app = createApp()
  const router = createRouter()
  const prefix = '/auth/v2/feedback/service/'
  router.use('/api/inquiries', publicInquiries)
  router.use(prefix + ':operation', serviceInquiries)
  app.use(router)
  const server = createServer(toNodeListener(app))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close() })
  const address = server.address()

  const { port } = z.object({ port: z.number() }).parse(address)
  const base = 'http://127.0.0.1:' + port
  const url = base + '/api/inquiries'
  const service = base + prefix
  const token = randomUUID()
  const restricted = randomUUID()
  const digest = (value: string) => createHash('sha256').update(value).digest('hex')
  const headers = { authorization: 'Bearer ' + token }
  const limited = { headers: { authorization: 'Bearer ' + restricted } }

  const post = (body: string, origin = base) => ({
    method: 'POST', headers: { ...headers, origin, 'content-type': 'application/json' }, body,
  })

  const previous = process.env
  process.env = {}
  t.after(() => { process.env = previous })

  assert.deepEqual(await (await fetch(url)).json(), { available: false })
  assert.equal((await fetch(url, post('{}'))).status, 503)
  assert.equal((await fetch(service + 'inbox', { headers })).status, 404)
  process.env.GEO_INQUIRY_DIR = directory(t)
  process.env.SMTP_FROM = 'geo@example.test'
  process.env.SMTP_HOST = '127.0.0.1'
  process.env.SMTP_PORT = '1025'
  process.env.FEEDBACK_SERVICE_SUMMARY_TOKEN_SHA256 = digest(restricted)
  assert.equal((await fetch(service + 'inbox', limited)).status, 403)
  assert.deepEqual(await (await fetch(url)).json(), { available: false })
  process.env.FEEDBACK_SERVICE_INBOX_TOKEN_SHA256 = digest(token)
  assert.deepEqual(await (await fetch(url)).json(), { available: true })
  assert.equal((await fetch(service + 'summary')).status, 401)
  assert.equal((await fetch(service + 'summary', post('{}'))).status, 405)
  assert.equal((await fetch(service + 'inbox?limit=51', { headers })).status, 400)
  const input = contact('author@example.test')
  const payload = JSON.stringify(input)

  assert.equal((await fetch(url, post(payload, 'https://another.example'))).status, 403)

  for (const invalid of [{ email: 'bad' }, { message: '  ' }, { category: 'unknown' }, { consent: false }, { status: 'closed' }]) {
    assert.equal((await fetch(url, post(JSON.stringify({ ...input, ...invalid })))).status, 400)
  }

  const response = await fetch(url, post(payload))
  const { id } = z.strictObject({ id: z.uuid() }).parse(await response.json())
  const counts = await fetch(service + 'summary', limited)

  assert.equal(counts.headers.get('cache-control'), 'no-store')
  assert.equal(counts.headers.get('access-control-allow-origin'), null)
  assert.equal(counts.headers.get('set-cookie'), null)
  assert.deepEqual(await counts.json(), {
    schemaVersion: 1, open: 1, closed: 0, answered: 0, latestId: id, latestCreatedAt: (await (await fetch(service + 'summary', { headers })).json()).latestCreatedAt,
  })
  const page = await (await fetch(service + 'inbox?status=open&limit=20', { headers })).text()

  assert.match(page, /au\*\*\*@example.test/)
  assert.doesNotMatch(page, /author@/)
  const reply = { feedbackId: id, requestId: randomUUID(), body: 'hello' }

  assert.equal((await fetch(service + 'reply', post(JSON.stringify({ ...reply, to: 'other@example.test' })))).status, 400)
  assert.equal((await fetch(service + 'reply', post(JSON.stringify({ ...reply, body: '가'.repeat(6000) })))).status, 400)
  assert.equal((await fetch(service + 'reply', post(' '.repeat(16384) + JSON.stringify(reply)))).status, 400)
  const close = post(JSON.stringify({ feedbackId: id, status: 'closed' }))

  assert.equal((await fetch(service + 'status', { ...close, headers: { ...close.headers, ...limited.headers } })).status, 403)
  assert.deepEqual(await (await fetch(service + 'status', close)).json(), { status: 'closed' })
  assert.deepEqual(await (await fetch(service + 'status', post(JSON.stringify({ feedbackId: id, status: 'open' })))).json(), { status: 'open' })
})
