import { randomUUID } from 'node:crypto'
import { statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { inquiryCategories, inquiryMessageLimit } from '../../../shared/inquiries.ts'

export const submission = z.strictObject({
  requestId: z.uuidv4(),
  category: z.enum(Object.keys(inquiryCategories)),
  email: z.string().trim().max(254).pipe(z.email()),
  message: z.string().trim().min(1).max(inquiryMessageLimit),
  consent: z.literal(true),
})

const status = z.enum(['open', 'answered', 'closed'])
const cursor = z.tuple([z.iso.datetime(), z.uuid()])

export const inboxQuery = z.strictObject({
  status: status.or(z.literal('all')).default('all'),
  limit: z.string().regex(/^(?:[1-9]|[1-4]\d|50)$/).default('20').transform(Number),
  before: z.base64url().min(1).max(512).optional(),
})

export const replyRequest = z.strictObject({
  feedbackId: z.uuid(), requestId: z.uuidv4(), body: z.string().trim().min(1).max(5000),
})

export const changeRequest = z.strictObject({ feedbackId: z.uuid(), status: z.enum(['open', 'closed']) })

export type SendReply = (recipient: string, body: string) => Promise<void>

export class InquiryError extends Error {
  constructor(message: 'request_conflict' | 'not_found' | 'invalid_request' | 'operator_unavailable' | 'rate_limited') {
    super(message)
  }
}

export function openInquiries(directory: string) {
  if (!isAbsolute(directory) || (statSync(directory).mode & 0o077) !== 0) throw new InquiryError('operator_unavailable')
  const db = new DatabaseSync(join(directory, 'inquiries.sqlite'))

  db.exec(`
    PRAGMA busy_timeout = 2000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS inquiries (
      id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, category TEXT NOT NULL,
      email TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed')),
      answered_at TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS inquiry_feed ON inquiries(created_at, id);
    CREATE TABLE IF NOT EXISTS replies (
      id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE,
      inquiry_id TEXT NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
      body TEXT NOT NULL, created_at TEXT NOT NULL,
      mail_status TEXT NOT NULL CHECK (mail_status IN ('sending','sent','failed'))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS inquiry_replies ON replies(inquiry_id, created_at);
  `)

  return db
}

function transaction<T>(db: DatabaseSync, action: () => T) {
  db.exec('BEGIN IMMEDIATE')

  try {
    const result = action()
    db.exec('COMMIT')

    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function submitInquiry(db: DatabaseSync, input: z.infer<typeof submission>, admit: () => boolean) {
  return transaction(db, () => {
    const previous = db.prepare('SELECT id, email, category, message FROM inquiries WHERE request_id = ?').get(input.requestId)

    if (previous) {
      if (previous.email !== input.email || previous.category !== input.category || previous.message !== input.message) {
        throw new InquiryError('request_conflict')
      }

      return { id: z.uuid().parse(previous.id) }
    }

    if (!admit()) throw new InquiryError('rate_limited')
    const id = randomUUID()
    db.prepare('INSERT INTO inquiries (id, request_id, category, email, message, created_at) VALUES (?,?,?,?,?,?)')
      .run(id, input.requestId, input.category, input.email, input.message, new Date().toISOString())

    return { id }
  })
}

export function summary(db: DatabaseSync) {
  const totals = db.prepare(`
    SELECT count(*) FILTER (WHERE status='open') AS open,
           count(*) FILTER (WHERE status='answered') AS answered,
           count(*) FILTER (WHERE status='closed') AS closed,
           (SELECT id FROM inquiries ORDER BY created_at DESC, id DESC LIMIT 1) AS latestId,
           max(created_at) AS latestCreatedAt FROM inquiries
  `).get()

  return { schemaVersion: 1, ...totals }
}

function decodeCursor(value: string) {
  try {
    return cursor.parse(JSON.parse(Buffer.from(value, 'base64url').toString()))
  } catch {
    throw new InquiryError('invalid_request')
  }
}

export function inbox(db: DatabaseSync, query: z.infer<typeof inboxQuery>) {
  const [time, id] = query.before ? decodeCursor(query.before) : [null, null]

  const rows = db.prepare(`
    SELECT id, category, status, message, created_at AS createdAt, answered_at AS answeredAt,
      substr(email, 1, CASE WHEN instr(email,'@') > 3 THEN 2 ELSE 1 END) || '***' ||
      substr(email, instr(email,'@')) AS contactEmailMasked
    FROM inquiries WHERE (? = 'all' OR status = ?) AND (? IS NULL OR (created_at, id) < (?, ?))
    ORDER BY created_at DESC, id DESC LIMIT ?
  `).all(query.status, query.status, time, time, id, query.limit + 1)

  const replies = db.prepare(`
    SELECT id, body, created_at AS createdAt, mail_status AS mailStatus FROM replies
    WHERE inquiry_id = ? ORDER BY created_at, rowid
  `)

  const items = rows.slice(0, query.limit).map(row => ({
    ...row, page: '/help', nickname: null, clientInfo: null, mailStatus: null,
    replies: replies.all(z.uuid().parse(row.id)),
  }))

  const last = rows[query.limit - 1]

  const nextBefore = last && rows.length > query.limit
    ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString('base64url') : null

  return { schemaVersion: 1, items, nextBefore }
}

export function changeStatus(db: DatabaseSync, input: z.infer<typeof changeRequest>) {
  const result = db.prepare(`
    UPDATE inquiries SET status = CASE
      WHEN ? = 'closed' THEN 'closed' WHEN answered_at IS NULL THEN 'open' ELSE 'answered' END
    WHERE id = ? RETURNING status
  `).get(input.status, input.feedbackId)

  if (!result) throw new InquiryError('not_found')

  return { status: status.parse(result.status) }
}

const delivery = z.object({ replyId: z.uuid(), mailStatus: z.enum(['sent', 'failed', 'sending']) })

export async function replyToInquiry(db: DatabaseSync, input: z.infer<typeof replyRequest>, send: SendReply | null) {
  // SMTP 호출 전에 요청 ID와 답장을 함께 확정한다. 전송 중 연결이 끊겨도 같은 메일을 다시 보내지 않는다.
  const pending = transaction(db, () => {
    const previous = db.prepare('SELECT id AS replyId, mail_status AS mailStatus, inquiry_id, body FROM replies WHERE request_id = ?')
      .get(input.requestId)

    if (previous) {
      if (previous.inquiry_id !== input.feedbackId || previous.body !== input.body) throw new InquiryError('request_conflict')

      return { existing: delivery.parse(previous) }
    }

    const inquiry = db.prepare('SELECT email FROM inquiries WHERE id = ?').get(input.feedbackId)

    if (!inquiry) throw new InquiryError('not_found')

    if (!send) throw new InquiryError('operator_unavailable')
    const replyId = randomUUID()
    const now = new Date().toISOString()

    db.prepare("INSERT INTO replies (id, request_id, inquiry_id, body, created_at, mail_status) VALUES (?,?,?,?,?,'sending')")
      .run(replyId, input.requestId, input.feedbackId, input.body, now)
    db.prepare("UPDATE inquiries SET status='answered', answered_at=? WHERE id=?").run(now, input.feedbackId)

    return { replyId, recipient: z.email().parse(inquiry.email), send }
  })

  if (pending.existing) return pending.existing
  const { replyId } = pending
  let mailStatus = 'sent'

  try {
    await pending.send(pending.recipient, input.body)
  } catch {
    mailStatus = 'failed'
  }

  db.prepare('UPDATE replies SET mail_status=? WHERE id=?').run(mailStatus, replyId)

  return { replyId, mailStatus }
}
