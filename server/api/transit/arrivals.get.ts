import { createError, defineEventHandler, getQuery, setHeader } from 'h3'
import { loadBoard, requestSchema } from '../../services/arrivals'

export default defineEventHandler(async event => {
  setHeader(event, 'Cache-Control', 'no-store')
  const query = requestSchema.safeParse(getQuery(event))

  if (!query.success) throw createError({ statusCode: 400, statusMessage: 'Invalid transit stop or line' })

  try {
    return await loadBoard(query.data)
  } catch {
    throw createError({ statusCode: 503, statusMessage: 'Transit information unavailable' })
  }
})
