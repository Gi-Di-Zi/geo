import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'

const capabilities = z.object({ project: z.literal('geo-link') })
let target = process.env.LINK_TEST_URL || 'http://localhost:3000'
let server: ReturnType<typeof spawn> | undefined

async function ready() {
  try {
    const response = await fetch(`${target}/api/link/capabilities`, { signal: AbortSignal.timeout(2000) })

    return response.ok && capabilities.safeParse(await response.json()).success
  } catch {
    return false
  }
}

async function prepareServer() {
  if (await ready()) return

  if (process.env.LINK_TEST_URL) throw new Error('LINK_TEST_URL 서버가 준비되지 않았습니다.')
  target = 'http://localhost:3017'

  if (await ready()) return
  server = spawn(process.execPath, ['node_modules/@nuxt/cli/bin/nuxi.mjs', 'dev', '--host', 'localhost', '--port', '3017'], {
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  })
  let log = ''
  const capture = (chunk: Buffer) => { log = (log + chunk.toString()).slice(-3000) }

  server.stderr?.on('data', capture)
  server.stdout?.on('data', capture)
  const deadline = Date.now() + 90_000

  while (!await ready()) {
    if (server.exitCode !== null || server.signalCode !== null || Date.now() > deadline) {
      throw new Error(`테스트 서버 시작 실패: ${log}`)
    }

    await delay(500)
  }
}

try {
  await prepareServer()

  const test = spawn(process.execPath, ['--test', '--test-concurrency=1', 'tests/link/*.test.ts'], {
    stdio: 'inherit', windowsHide: true, env: { ...process.env, LINK_TEST_URL: target },
  })

  const [code, signal] = await once(test, 'exit')

  if (signal) throw new Error(`주소 변환 시험이 ${signal} 신호로 중단되었습니다.`)
  process.exitCode = code ?? 1
} catch (error) {
  console.error(error instanceof Error ? error.message : '주소 변환 시험을 시작하지 못했습니다.')
  process.exitCode = 1
} finally {
  server?.kill()
}
