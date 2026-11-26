// A1 假设检查：AbortSignal 能否在 VM 步间打断 while(true){}，且执行期间宿主事件循环（主线程）不被冻住。
// 两种情形：直接跑的死循环；先停在宿主调用上挂起、恢复后才进入的死循环（接力里坏快照的样子）。
// Node 测试（tests/relayAbort.test.ts）与浏览器检查页（scripts/parity/page.ts）共用。
import { Host, Runtime, fromBytes, toBytes } from 'psychoscript'
import type { Snapshot } from 'psychoscript'

export type AbortProbe = { name: string; outcome: string; aborted: boolean; errorName: string; causeIsTimeout: boolean; elapsedMs: number; ticks: number }

const LOOP = 'while (true) {}'
const PARKED_LOOP = 'await nextVisitor()\nwhile (true) {}'

const measure = async (name: string, run: (signal: AbortSignal) => Promise<unknown>, ms: number): Promise<AbortProbe> => {
  let ticks = 0
  const timer = setInterval(() => ticks++, 20)
  const t0 = performance.now()
  const signal = AbortSignal.timeout(ms)
  let errorName = 'none'
  let causeIsTimeout = false
  let outcome = ''
  try {
    outcome = JSON.stringify(await run(signal)).slice(0, 300)
  } catch (e) {
    errorName = e instanceof Error || e instanceof DOMException ? e.name : typeof e
    const cause = (e as { cause?: unknown }).cause
    causeIsTimeout = cause instanceof DOMException && cause.name === 'TimeoutError'
  } finally {
    clearInterval(timer)
  }
  return { name, outcome, aborted: errorName === 'AbortError', errorName, causeIsTimeout, elapsedMs: performance.now() - t0, ticks }
}

/** 生成一份停在 nextVisitor 上的快照，恢复后会进入死循环。 */
const parkedLoopSnapshot = async (): Promise<Uint8Array> => {
  let parked!: () => void
  const p = new Promise<void>((r) => (parked = r))
  const rt = Runtime.make({
    limits: {},
    globals: () => ({ nextVisitor: Host.fn(() => (parked(), new Promise(() => {})), { type: 'async', idempotent: true }) }),
  })
  const program = rt.program(PARKED_LOOP)
  const running = program.run()
  await p
  const out = await program.suspend()
  await running
  if (!('state' in out)) throw new Error('did not suspend')
  return toBytes(out.state)
}

export const probeAbort = async (ms = 300): Promise<AbortProbe[]> => {
  const direct = await measure('direct', (signal) => Runtime.make({ limits: {} }).program(LOOP).run({ signal }), ms)
  const bytes = await parkedLoopSnapshot()
  const resumed = await measure(
    'resumed',
    (signal) =>
      Runtime.make({ limits: {}, globals: () => ({ nextVisitor: Host.fn(() => 1, { type: 'async', idempotent: true }) }) })
        .resume(fromBytes(bytes) as Snapshot)
        .run({ signal }),
    ms,
  )
  return [direct, resumed]
}

/**
 * 判定：被打断（AbortError 且原因是超时）、用时接近设定值、期间计时器至少触发 minTicks 次。
 * minTicks 默认取预期次数的一半（浏览器检查页用）；Node 全量并行测试会争抢 CPU，传 1 即可：
 * aborted && causeIsTimeout 已证明事件循环在让出，ticks 只需证明有过让出。
 */
export const abortProbeOk = (r: AbortProbe, ms = 300, minTicks = Math.floor(ms / 20 / 2)): boolean =>
  r.aborted && r.causeIsTimeout && r.elapsedMs >= ms - 5 && r.elapsedMs < ms + 500 && r.ticks >= minTicks
