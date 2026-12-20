import { createHash, timingSafeEqual } from 'node:crypto'
import { defineEventHandler, getHeader, getQuery, getRequestURL, getRouterParam, setResponseHeaders, setResponseStatus } from 'h3'
import type { H3Event } from 'h3'
import { dailyCounter } from '../../utils/upload-storage.ts'
import { readLimitedBody } from '../link/access.ts'
import { mailSender } from './mail.ts'
import {
  changeRequest, changeStatus, inbox, inboxQuery, InquiryError, openInquiries, replyRequest, replyToInquiry,
  submission, submitInquiry, summary,
} from './store.ts'

const limit = dailyCounter(10)
const digest = /^[a-f0-9]{64}$/
let database: ReturnType<typeof openInquiries> | undefined

function storage() {
  const directory = process.env.GEO_INQUIRY_DIR

  if (!directory) throw new InquiryError('operator_unavailable')
  database ??= openInquiries(directory)

  return database
}

function fail(event: H3Event, code: number, error: string) {
  setResponseStatus(event, code)

  return { error }
}

function handleError(event: H3Event, error: Error) {
  if (error instanceof InquiryError) {
    switch (error.message) {
      case 'invalid_request': return fail(event, 400, error.message)
      case 'not_found': return fail(event, 404, error.message)
      case 'request_conflict': return fail(event, 409, error.message)
      case 'rate_limited': return fail(event, 429, error.message)
    }
  }

  return fail(event, 503, 'operator_unavailable')
}

async function readJson(event: H3Event) {
  if (!/^application\/json(?:\s*;|$)/i.test(getHeader(event, 'content-type') ?? '')) return null

  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readLimitedBody(event, 16 * 1024)))
  } catch {
    return null
  }
}

function inboxDigest() {
  const value = process.env.FEEDBACK_SERVICE_INBOX_TOKEN_SHA256 ?? ''

  return digest.test(value) && value !== process.env.FEEDBACK_SERVICE_SUMMARY_TOKEN_SHA256 ? value : ''
}

const privateHeaders = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' }

export const publicInquiries = defineEventHandler(async event => {
  setResponseHeaders(event, privateHeaders)

  try {
    if (event.method !== 'GET' && event.method !== 'POST') return fail(event, 405, 'method_not_allowed')
    const available = Boolean(inboxDigest() && mailSender() && storage())

    if (event.method === 'GET') return { available }

    if (!available) return fail(event, 503, 'operator_unavailable')

    if (getHeader(event, 'origin') !== getRequestURL(event).origin) return fail(event, 403, 'forbidden')
    const input = submission.safeParse(await readJson(event))

    if (!input.success) return fail(event, 400, 'invalid_request')

    const client = process.env.GEO_INQUIRY_TRUST_PROXY === '1'
      ? getHeader(event, 'x-real-ip') : event.node.req.socket.remoteAddress

    return submitInquiry(storage(), input.data, () => limit(client || 'unknown', 1))
  } catch (error) {
    return handleError(event, error instanceof Error ? error : new Error())
  }
})

function scope(event: H3Event) {
  const full = inboxDigest()
  const counts = process.env.FEEDBACK_SERVICE_SUMMARY_TOKEN_SHA256 ?? ''

  if (!full && !digest.test(counts)) return 'disabled'
  const token = /^Bearer ([!-~]{1,8192})$/i.exec(getHeader(event, 'authorization') ?? '')?.[1]

  if (!token) return 'unauthorized'
  const hash = createHash('sha256').update(token).digest()

  if (full && timingSafeEqual(hash, Buffer.from(full, 'hex'))) return 'inbox'

  if (digest.test(counts) && timingSafeEqual(hash, Buffer.from(counts, 'hex'))) return 'summary'

  return 'unauthorized'
}

export const serviceInquiries = defineEventHandler(async event => {
  setResponseHeaders(event, privateHeaders)
  const operation = getRouterParam(event, 'operation')
  const access = scope(event)

  if (access === 'disabled' || !operation || !['summary', 'inbox', 'reply', 'status'].includes(operation)) {
    return fail(event, 404, 'not_found')
  }

  if (access === 'unauthorized') return fail(event, 401, 'unauthorized')

  if (access === 'summary' && operation !== 'summary') return fail(event, 403, 'forbidden')
  const method = operation === 'summary' || operation === 'inbox' ? 'GET' : 'POST'

  if (event.method !== method) return fail(event, 405, 'method_not_allowed')

  try {
    if (operation === 'summary') return summary(storage())

    if (operation === 'inbox') {
      const query = inboxQuery.safeParse(getQuery(event))

      if (query.success) return inbox(storage(), query.data)
    } else if (operation === 'status') {
      const input = changeRequest.safeParse(await readJson(event))

      if (input.success) return changeStatus(storage(), input.data)
    } else {
      const input = replyRequest.safeParse(await readJson(event))

      if (input.success) return await replyToInquiry(storage(), input.data, mailSender())
    }

    return fail(event, 400, 'invalid_request')
  } catch (error) {
    return handleError(event, error instanceof Error ? error : new Error())
  }
})
