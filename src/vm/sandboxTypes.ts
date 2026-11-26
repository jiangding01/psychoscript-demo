// 沙箱的共用类型、常量与纯函数。不引用 psychoscript 与 Worker，主线程、Worker、Node 都能安全 import。

export type SandboxStatus = 'ok' | 'blocked' | 'timeout' | 'killed'
export type SandboxOutcome = { status: SandboxStatus; result: unknown; ms: number; hostClean: boolean }

/** VM 自己的执行上限（Runtime limits.timeoutMs）。 */
export const VM_TIMEOUT_MS = 1000
/** Worker ready 之后再给 3 秒，没返回就从外面 terminate（正则灾难回溯等 VM 管不到的情况）。 */
export const HARD_TIMEOUT_MS = 3000
/** Worker 启动并发出 ready 的上限；超时判「沙箱加载失败」，不是断电。 */
export const READY_TIMEOUT_MS = 10000

/** 主线程 → Worker。 */
export type ToWorker = { code: string; weather: boolean }
/** Worker → 主线程：先 ready，再给结果（hostClean 不过 Worker，原型污染由主线程自己查）。 */
export type FromWorker = { type: 'ready' } | { type: 'result'; outcome: Omit<SandboxOutcome, 'hostClean'> }

/** 一次运行的最终状态：Worker 报告的四种，加上「沙箱没加载起来」。 */
export type RunStatus = SandboxStatus | 'loadfail'

/** 展示用的结论：四态徽章 + 放行 + 加载失败 + 宿主被污染（隔离失效）。 */
export type Verdict = 'blocked' | 'timeout' | 'isolated' | 'killed' | 'allowed' | 'loadfail' | 'leaked'

/** 纯函数：运行状态 → 结论。ok 时若主线程原型被污染则是 leaked；否则 okAs（卡片声明的）或默认 allowed。 */
export const classifyRun = (status: RunStatus, opts: { okAs?: 'isolated' | 'allowed'; polluted?: boolean } = {}): Verdict => {
  switch (status) {
    case 'ok':
      return opts.polluted ? 'leaked' : (opts.okAs ?? 'allowed')
    case 'blocked':
    case 'timeout':
    case 'killed':
    case 'loadfail':
      return status
  }
}

/** 预期状态 → 卡片的预期结论。 */
export const expectedVerdict = (expect: SandboxStatus, okAs: 'isolated' | 'allowed' = 'allowed'): Verdict =>
  classifyRun(expect, { okAs })

/** 防重入的小闸门：tryEnter 成功返回 true 并上锁，leave 解锁。快速连点时只有第一次进得去。 */
export const createGate = () => {
  let busy = false
  return {
    tryEnter: (): boolean => (busy ? false : ((busy = true), true)),
    isBusy: () => busy,
    leave: () => {
      busy = false
    },
  }
}

export type Summary = {
  total: number
  /** 挡住的总数：blocked + timeout + isolated。 */
  stopped: number
  blocked: number
  timeout: number
  isolated: number
  /** 授权能力正常可用，不算攻击也不算漏洞。 */
  allowed: number
  /** 防不住、只能靠外部断电兜底的数量。 */
  gaps: number
}

/** 从卡片的预期结论统计「挡住 / 防不住」，页面上的数字全部来自这里。 */
export const summarize = (verdicts: readonly Verdict[]): Summary => {
  const n = (v: Verdict) => verdicts.filter((x) => x === v).length
  const blocked = n('blocked')
  const timeout = n('timeout')
  const isolated = n('isolated')
  return { total: verdicts.length, stopped: blocked + timeout + isolated, blocked, timeout, isolated, allowed: n('allowed'), gaps: n('killed') }
}

/** 结果面板里的原文：VM 报错原样（英文），正常返回值转 JSON；断电与加载失败没有 VM 原文。 */
export const formatResult = (status: RunStatus, result: unknown): string => {
  if (status === 'killed' || status === 'loadfail') return ''
  if (typeof result === 'string' && status !== 'ok') return result
  try {
    return JSON.stringify(result) ?? String(result)
  } catch {
    return String(result)
  }
}
