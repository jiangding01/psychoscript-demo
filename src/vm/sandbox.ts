import { HARD_TIMEOUT_MS, READY_TIMEOUT_MS } from './sandboxTypes.ts'
import type { FromWorker, RunStatus, ToWorker } from './sandboxTypes.ts'

export { ATTACKS } from './attacks.ts'
export type { RunStatus, SandboxStatus } from './sandboxTypes.ts'
export type SandboxRun = { status: RunStatus; result: unknown; ms: number; polluted: boolean }

/** 状态机用到的 Worker 子集；测试里用假实现替换。 */
export type WorkerLike = {
  postMessage: (m: ToWorker) => void
  terminate: () => void
  onmessage: ((e: { data: unknown }) => void) | null
  onerror: ((e: { message?: string }) => void) | null
}

/** 可注入的外部依赖：Worker 工厂、时钟、定时器、主线程原型污染检查。 */
export type Deps = {
  createWorker: () => WorkerLike
  now: () => number
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (h: unknown) => void
  hostPolluted: () => boolean
}

export const realDeps: Deps = {
  createWorker: () => new Worker(new URL('./sandbox.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike,
  now: () => performance.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  // 原型污染要在主线程查：Worker 是另一个全局，它自己的检查证明不了页面没被污染。
  hostPolluted: () => ({} as { pwned?: unknown }).pwned !== undefined,
}

export type RunOptions = {
  weather: boolean
  /** Worker 发出 ready、3 秒计时开始的那一刻。 */
  onReady?: () => void
  /** 中止（如房间卸载）：terminate 并且不再 resolve。 */
  signal?: AbortSignal
}

/**
 * 每次运行新建一个 Worker，结束即 terminate。
 * - 收到 ready 才开始 3 秒硬超时计时（模块加载慢不算脚本的）；
 * - ready 在 10 秒内没来：判 loadfail（沙箱没加载起来），不是 killed；
 * - ready 之后 3 秒没有结果：terminate，判 killed（强制断电）。
 */
export const runSandbox = (code: string, opts: RunOptions, deps: Deps = realDeps): Promise<SandboxRun> =>
  new Promise((resolve) => {
    const w = deps.createWorker()
    const t0 = deps.now()
    let settled = false
    let readyAt: number | null = null
    let timer: unknown = null
    const done = (run: Omit<SandboxRun, 'polluted'> & { polluted?: boolean }) => {
      if (settled) return
      settled = true
      if (timer !== null) deps.clearTimer(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      w.onmessage = null
      w.onerror = null
      w.terminate()
      resolve({ polluted: false, ...run })
    }
    const onAbort = () => {
      if (settled) return
      settled = true
      if (timer !== null) deps.clearTimer(timer)
      w.onmessage = null
      w.onerror = null
      w.terminate()
    }
    if (opts.signal?.aborted) return onAbort()
    opts.signal?.addEventListener('abort', onAbort, { once: true })

    timer = deps.setTimer(() => done({ status: 'loadfail', result: null, ms: deps.now() - t0 }), READY_TIMEOUT_MS)

    w.onmessage = (e) => {
      const m = e.data as FromWorker
      if (m.type === 'ready') {
        if (readyAt !== null) return
        readyAt = deps.now()
        deps.clearTimer(timer)
        timer = deps.setTimer(() => done({ status: 'killed', result: null, ms: deps.now() - (readyAt ?? t0) }), HARD_TIMEOUT_MS)
        opts.onReady?.()
        w.postMessage({ code, weather: opts.weather })
      } else if (m.type === 'result' && readyAt !== null) {
        done({ ...m.outcome, polluted: deps.hostPolluted() })
      }
    }
    w.onerror = (e) => {
      // ready 之前出错 = 沙箱加载失败；之后出错 = 脚本把 Worker 弄崩了，按「拦下」算。
      if (readyAt === null) done({ status: 'loadfail', result: e.message ?? null, ms: deps.now() - t0 })
      else done({ status: 'blocked', result: e.message ?? '', ms: deps.now() - readyAt })
    }
  })
