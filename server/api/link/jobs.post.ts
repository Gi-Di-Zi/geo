import { z } from 'zod'
import { linkAccess, linkHandler, readLinkJson } from '../../services/link/access.ts'
import { LinkServiceError } from '../../services/link/files.ts'
import { startLinkJob } from '../../services/link/jobs.ts'
import { linkInputSchema } from '../../services/link/service.ts'
export default linkHandler(async event => {
  const raw = await readLinkJson(event)
  const wrapped = raw.input !== undefined
    ? z.object({ input: linkInputSchema, idempotencyKey: z.string().optional() }).strict().parse(raw)
    : { input: Object.fromEntries<unknown>(Object.entries(raw).filter(([key]) => key !== 'idempotencyKey')), idempotencyKey: raw.idempotencyKey }
  const access = linkAccess(event)
  const key = z.string().optional().safeParse(wrapped.idempotencyKey)
  if (!key.success) throw new LinkServiceError('INVALID_IDEMPOTENCY_KEY', '중복 요청 키 형식이 올바르지 않습니다.')
  const { accessToken, ...job } = await startLinkJob(wrapped.input, access, key.data)
  return job
})
