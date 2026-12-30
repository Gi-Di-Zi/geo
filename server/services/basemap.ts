import { createError, getHeader, getQuery, removeResponseHeader, send, sendNoContent, setResponseHeaders, type H3Event } from 'h3'
import { z } from 'zod'
import { dailyCounter } from '../utils/upload-storage.ts'

const integer = z.string().regex(/^(0|[1-9]\d{0,5})$/).transform(Number)

const tile = z.object({
  basemap: z.enum(['vworld', 'satellite']),
  z: integer.pipe(z.number().min(6).max(19)), x: integer, y: integer,
}).strict()

export const basemapKey = () => process.env.VWORLD_KEY?.trim() || process.env.NUXT_PUBLIC_VWORLD_KEY?.trim()
const allowed = dailyCounter(10000)

// 국내 영역과 교차하는 타일만 요청한다. 없는 타일을 HTML 오류 페이지로 돌려주지 않는다.
export function tileAddress(query: Record<string, string | string[] | undefined>) {
  const parsed = tile.safeParse(query)

  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: '배경지도와 타일 좌표를 확인하세요.' })
  const { basemap, z, x, y } = parsed.data
  const n = 2 ** z
  const col = (lon: number) => Math.floor((lon + 180) / 360 * n)
  const row = (lat: number) => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * n / 2)

  if (x < col(124) || x > col(132) || y < row(39) || y > row(33)) return null

  return basemap === 'satellite'
    ? { path: `Satellite/${z}/${y}/${x}.jpeg`, mime: 'image/jpeg' }
    : { path: `Base/${z}/${y}/${x}.png`, mime: 'image/png' }
}

export async function fetchBasemapTile(address: NonNullable<ReturnType<typeof tileAddress>>, key: string) {
  const domain = process.env.VWORLD_DOMAIN || process.env.PUBLIC_URL

  // 인증키가 경로에 포함되므로 원천 URL·오류·응답 헤더는 전달하지 않는다.
  try {
    const result = await fetch(`https://api.vworld.kr/req/wmts/1.0.0/${encodeURIComponent(key)}/${address.path}`, {
      redirect: 'error', signal: AbortSignal.timeout(6500), headers: domain ? { Referer: domain } : {},
    })

    if (!result.ok || result.headers.get('content-type')?.split(';')[0] !== address.mime) {
      await result.body?.cancel()
      throw new Error('tile unavailable')
    }

    const data = Buffer.from(await result.arrayBuffer())
    const signature = address.mime === 'image/png' ? '89504e470d0a1a0a' : 'ffd8ff'

    if (!data.subarray(0, signature.length / 2).equals(Buffer.from(signature, 'hex'))) throw new Error('invalid tile')

    return data
  } catch {
    throw createError({ statusCode: 502, statusMessage: '배경지도를 불러오지 못했습니다. OSM으로 전환해 주세요.' })
  }
}

export async function serveBasemapTile(event: H3Event) {
  removeResponseHeader(event, 'Access-Control-Allow-Origin')
  const site = getHeader(event, 'sec-fetch-site')

  if (site && site !== 'same-origin') throw createError({ statusCode: 403, statusMessage: '이 사이트에서만 사용하는 배경지도입니다.' })
  const address = tileAddress(getQuery(event))
  const key = basemapKey()

  if (!key) throw createError({ statusCode: 503, statusMessage: 'VWorld 배경지도가 설정되지 않았습니다.' })

  if (!address) return sendNoContent(event)

  if (!allowed(getHeader(event, 'x-real-ip') || 'local', 1)) throw createError({ statusCode: 429, statusMessage: '배경지도 하루 요청 한도를 초과했습니다.' })
  const data = await fetchBasemapTile(address, key)
  setResponseHeaders(event, {
    'Content-Type': address.mime, 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
  })

  return send(event, data)
}
