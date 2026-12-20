import { createTransport } from 'nodemailer'
import { z } from 'zod'
import type { SendReply } from './store.ts'

const smtp = z.object({
  SMTP_HOST: z.string().trim().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535),
  SMTP_FROM: z.email(),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),
}).refine(env => Boolean(env.SMTP_USER) === Boolean(env.SMTP_PASS))

export function mailSender(): SendReply | null {
  const result = smtp.safeParse(process.env)

  if (!result.success) return null
  const { SMTP_HOST: host, SMTP_PORT: port, SMTP_FROM: from, SMTP_USER: user, SMTP_PASS: pass } = result.data

  const transport = createTransport({
    host, port, secure: port === 465,
    requireTLS: port !== 465 && host !== '127.0.0.1' && host !== '::1',
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 3000, greetingTimeout: 3000, socketTimeout: 6000,
    disableFileAccess: true, disableUrlAccess: true,
  })

  return async (recipient, body) => {
    await transport.sendMail({
      from: { name: 'Geo', address: from }, to: { name: '', address: recipient },
      subject: '[Geo] 문의하신 내용에 답변드립니다', text: body,
    })
  }
}
