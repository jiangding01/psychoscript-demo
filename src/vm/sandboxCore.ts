import { Host, Runtime } from 'psychoscript'
import { VM_TIMEOUT_MS } from './sandboxTypes.ts'
import type { SandboxOutcome, SandboxStatus } from './sandboxTypes.ts'

export type { SandboxOutcome, SandboxStatus }

/**
 * 在当前线程执行一段脚本；Worker 与 Node 验证共用。
 * hostClean 只对 Node 验证脚本有意义（执行线程就是宿主）；浏览器里的原型污染检查在主线程做，Worker 不上报它。
 */
export const executeSandbox = async (code: string, opts: { weather: boolean }): Promise<SandboxOutcome> => {
  const runtime = Runtime.make({
    limits: { timeoutMs: VM_TIMEOUT_MS, maxOutputBytes: 8000 },
    globals: () =>
      opts.weather
        ? { weather: { get: Host.fn(([city]) => ({ city, tempC: 7.5 }), { type: 'async' }) } }
        : {},
  })
  const t0 = performance.now()
  let status: SandboxStatus
  let result: unknown
  try {
    const r = await runtime.execute(code)
    if (r.ok) {
      status = 'ok'
      result = r.value
    } else {
      status = r.error.kind === 'TimeoutExceeded' ? 'timeout' : 'blocked'
      result = r.error.message
    }
  } catch (e) {
    status = 'blocked'
    result = String(e)
  }
  const hostClean = ({} as { pwned?: unknown }).pwned === undefined
  return { status, result, ms: performance.now() - t0, hostClean }
}
