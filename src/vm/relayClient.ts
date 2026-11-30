// 接力客户端（docs/tech-plan.md A、C）：
// - 首屏一次 GET 带齐链头、父快照与交接记录，接力复用它，不再重复拉取；409 响应里带最新状态。
// - 每次恢复都经 runChecked：先比对 build，再以 1.5 s 超时恢复、超时再以 5 s 重试一次；
//   只有「VM 抛出的非 SnapshotError 异常」或「页面全程可见且两次都超时」算恢复失败，才上报 /api/relay/report。
//   卸载引起的 abort、网络错误、build 不一致都不上报。
// - 链头坏了：用父快照（没有则 genesis）在本机接一棒只展示，不上传。
// - HTTP 非 2xx 抛 HttpError，只有 fetch 本身失败才是 NetworkError；所有请求与恢复都接受同一个 AbortSignal。
import { BASELINE, GENESIS_JSON } from '../../worker/genesis.ts'
import { DEVICE_HEADER, PARENT_HEADER, RELAY_HEADER, RELAY_HEADER_VALUE } from '../../worker/protocol.ts'
import type { ErrorDTO, Handoff, PostOkDTO, ReportDTO, ReportReqDTO, SnapDTO, StateDTO } from '../../worker/protocol.ts'
import { missingFeatures } from './features.ts'
import { gunzip, gzip } from './gzip.ts'
import { MAX_ATTEMPTS } from './relayConstants.ts'
import { peekSky, stepRelay } from './relay.ts'
import type { Report, Visitor } from './relay.ts'

export type { Handoff }

/** 一份快照：版本号 + 解压后的字节 + 传输时的 gzip 大小。 */
export type Snap = { v: number; bytes: Uint8Array; gzBytes: number }
/** 服务器状态（解码后）。 */
export type Remote = { head: Snap; parent: Snap | null; history: Handoff[]; seq: number }
/** 给界面用的元数据：当前链头版本、已发出的最大版本、交接记录。 */
export type RelayMeta = { version: number; seq: number; history: Handoff[] }

export const metaOf = (r: Remote): RelayMeta => ({ version: r.head.v, seq: r.seq, history: r.history })

// ---------- 错误（不用 class：带 name 的 Error + 类型守卫）----------

export type HttpError = Error & { name: 'HttpError'; status: number; code: string | null; body: ErrorDTO | null }
export type NetworkError = Error & { name: 'NetworkError' }

export const httpError = (status: number, body: ErrorDTO | null): HttpError =>
  Object.assign(new Error(`HTTP ${status}${body?.error ? ' ' + body.error : ''}`), { name: 'HttpError' as const, status, code: body?.error ?? null, body })
export const networkError = (cause: unknown): NetworkError =>
  Object.assign(new Error(cause instanceof Error ? cause.message : String(cause), { cause }), { name: 'NetworkError' as const })
export const abortError = (): DOMException => new DOMException('The operation was aborted.', 'AbortError')

const named = (e: unknown, name: string) => (e instanceof Error || e instanceof DOMException) && e.name === name
export const isHttpError = (e: unknown): e is HttpError => named(e, 'HttpError')
export const isNetworkError = (e: unknown): e is NetworkError => named(e, 'NetworkError')
export const isAbortError = (e: unknown): boolean => named(e, 'AbortError')

/** 可注入的 fetch（测试用 mock），默认用全局 fetch。 */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>
const globalFetch: FetchLike = (input, init) => fetch(input, init)

/** 发请求：fetch 本身失败才是 NetworkError；被 signal 打断时抛 AbortError；非 2xx 抛 HttpError。 */
const request = async (fetchImpl: FetchLike, url: string, init: RequestInit): Promise<Response> => {
  let res: Response
  try {
    res = await fetchImpl(url, init)
  } catch (e) {
    if (init.signal?.aborted || isAbortError(e)) throw abortError()
    throw networkError(e)
  }
  if (res.ok) return res
  let body: ErrorDTO | null = null
  try {
    const j = (await res.json()) as unknown
    if (j && typeof j === 'object' && typeof (j as ErrorDTO).error === 'string') body = j as ErrorDTO
  } catch {
    if (init.signal?.aborted) throw abortError()
  }
  throw httpError(res.status, body)
}

const readJson = async <T,>(res: Response, signal?: AbortSignal): Promise<T> => {
  try {
    return (await res.json()) as T
  } catch (e) {
    if (signal?.aborted) throw abortError()
    throw e instanceof SyntaxError ? e : networkError(e)
  }
}

const fromBase64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

const decodeSnap = async (s: SnapDTO): Promise<Snap> => {
  const gz = fromBase64(s.gz)
  return { v: s.v, bytes: await gunzip(gz), gzBytes: gz.length }
}

export const decodeState = async (s: StateDTO): Promise<Remote> => ({
  head: await decodeSnap(s.head),
  parent: s.parent ? await decodeSnap(s.parent) : null,
  history: s.history,
  seq: s.seq,
})

/** 内置 genesis（服务器不可用、只读降级时用它在本机跑）。 */
export const genesisSnap = (): Snap => ({ v: 0, bytes: new TextEncoder().encode(GENESIS_JSON), gzBytes: 0 })
export const genesisRemote = (): Remote => ({ head: genesisSnap(), parent: null, history: [], seq: 0 })

// ---------- 恢复检查 ----------

/** 恢复环境：可见性与超时信号，可注入（测试里用假时钟）。 */
export type ResumeEnv = {
  visible(): boolean
  /** 页面变为不可见时回调；返回取消订阅函数。 */
  onHidden(cb: () => void): () => void
  timeout(ms: number): AbortSignal
}

export const browserEnv: ResumeEnv = {
  visible: () => typeof document === 'undefined' || document.visibilityState === 'visible',
  onHidden: (cb) => {
    if (typeof document === 'undefined') return () => {}
    const h = () => {
      if (document.visibilityState !== 'visible') cb()
    }
    document.addEventListener('visibilitychange', h)
    return () => document.removeEventListener('visibilitychange', h)
  },
  timeout: (ms) => AbortSignal.timeout(ms),
}

/** 先 1.5 s，超时后再以 5 s 重试一次。 */
export const RESUME_TIMEOUTS: readonly number[] = [1500, 5000]

/**
 * 恢复失败的分类：
 * - vm-error：VM 抛出的非 SnapshotError 异常（含程序意外结束、交出的数据不合规）→ 上报
 * - timeout：页面全程可见，1.5 s 与 5 s 两次都超时 → 上报
 * - hidden：超时期间页面进过后台（节流会让它变慢）→ 不上报，提示重试
 * - incompatible：build 不一致、SnapshotError，或浏览器缺恢复所需的 API（见 features.ts）→ 不上报、不上传，直接停
 */
export type Failure = 'vm-error' | 'timeout' | 'hidden' | 'incompatible'
export type Checked<T> = { ok: true; value: T } | { ok: false; failure: Failure; error?: unknown }

export const isReportable = (f: Failure): boolean => f === 'vm-error' || f === 'timeout'

/** 快照 header 的 build / hosts 与本页面的基准一致才能恢复。 */
export const isCompatible = (bytes: Uint8Array): boolean => {
  try {
    const h = (JSON.parse(new TextDecoder().decode(bytes)) as { header?: { build?: unknown; hosts?: unknown } }).header
    return h?.build === BASELINE.build && h?.hosts === BASELINE.hosts
  } catch {
    return false
  }
}

const isSnapshotError = (e: unknown) => named(e, 'SnapshotError')

/** 带超时与可见性判定地执行一次恢复。外部 signal（卸载）被触发时抛 AbortError，不算失败。 */
export const runChecked = async <T,>(
  bytes: Uint8Array,
  task: (signal: AbortSignal) => Promise<T>,
  opts: { signal?: AbortSignal; env?: ResumeEnv; timeouts?: readonly number[]; features?: () => string[] } = {},
): Promise<Checked<T>> => {
  const env = opts.env ?? browserEnv
  const outer = opts.signal ?? new AbortController().signal
  if (outer.aborted) throw abortError()
  // 旧浏览器缺 API 时恢复会抛 TypeError，先检测，免得误判为快照坏了而上报。
  const missing = (opts.features ?? missingFeatures)()
  if (missing.length) return { ok: false, failure: 'incompatible', error: new Error('missing: ' + missing.join(', ')) }
  if (!isCompatible(bytes)) return { ok: false, failure: 'incompatible' }
  for (const ms of opts.timeouts ?? RESUME_TIMEOUTS) {
    let hidden = !env.visible()
    const off = env.onHidden(() => (hidden = true))
    const timer = env.timeout(ms)
    try {
      return { ok: true, value: await task(AbortSignal.any([outer, timer])) }
    } catch (e) {
      if (outer.aborted) throw abortError()
      if (isSnapshotError(e)) return { ok: false, failure: 'incompatible', error: e }
      if (isAbortError(e) && timer.aborted) {
        if (hidden || !env.visible()) return { ok: false, failure: 'hidden', error: e }
        continue
      }
      return { ok: false, failure: 'vm-error', error: e }
    } finally {
      off()
    }
  }
  return { ok: false, failure: 'timeout' }
}

// ---------- 请求 ----------

export type ClientOptions = {
  fetch?: FetchLike
  signal?: AbortSignal
  env?: ResumeEnv
  timeouts?: readonly number[]
  /** 特性检测（测试可注入），默认 features.missingFeatures。 */
  features?: () => string[]
}

export const fetchState = async (opts: ClientOptions = {}): Promise<Remote> => {
  const res = await request(opts.fetch ?? globalFetch, '/api/relay', { cache: 'no-store', signal: opts.signal })
  return decodeState(await readJson<StateDTO>(res, opts.signal))
}

/** 上报链头恢复失败（带本页 build，服务端只采纳同 build 的上报）。上报本身失败（网络、限流、build 不符）不影响页面，只记日志；只有卸载 abort 会抛出。 */
export const reportFailure = async (v: number, opts: ClientOptions = {}): Promise<ReportDTO | null> => {
  try {
    const res = await request(opts.fetch ?? globalFetch, '/api/relay/report', {
      method: 'POST',
      headers: { 'content-type': 'application/json', [RELAY_HEADER]: RELAY_HEADER_VALUE },
      body: JSON.stringify({ v, build: BASELINE.build } satisfies ReportReqDTO),
      signal: opts.signal,
    })
    return await readJson<ReportDTO>(res, opts.signal)
  } catch (e) {
    if (isAbortError(e)) throw e
    console.warn('[relay] 上报失败', e)
    return null
  }
}

/** 首屏结果。 */
export type Loaded =
  | { status: 'ok'; remote: Remote; report: Report }
  /** 链头恢复失败：展示父快照（或 genesis）的星空；父快照也坏了时 report 为 null。reported：上报是否被服务器收到。 */
  | { status: 'broken'; remote: Remote; report: Report | null; failure: Failure; reported: boolean }
  /** build 不一致：不上报、不上传。 */
  | { status: 'incompatible'; remote: Remote }
  /** 页面在后台导致超时：不上报，提示重试。 */
  | { status: 'retry'; remote: Remote }

/** 链头坏了时用来本地接一棒的快照：父快照，没有则 genesis。 */
export const fallbackOf = (r: Remote): Snap => r.parent ?? genesisSnap()

/** 只读出一份快照的星空（带超时与可见性判定）。 */
export const peekSnap = (snap: Snap, opts: ClientOptions = {}): Promise<Checked<Report>> => runChecked(snap.bytes, (s) => peekSky(snap.bytes, s), opts)

export const loadRelay = async (opts: ClientOptions = {}): Promise<Loaded> => {
  // 缺 DecompressionStream 等时连快照都解不开：先检测，直接按不兼容处理（不发请求、不上报）。
  if ((opts.features ?? missingFeatures)().length) return { status: 'incompatible', remote: genesisRemote() }
  const remote = await fetchState(opts)
  const head = await peekSnap(remote.head, opts)
  if (head.ok) return { status: 'ok', remote, report: head.value }
  if (head.failure === 'incompatible') return { status: 'incompatible', remote }
  if (head.failure === 'hidden') return { status: 'retry', remote }
  console.warn('[relay] 链头恢复失败，上报', head.failure, head.error)
  const reported = (await reportFailure(remote.head.v, opts)) !== null
  const p = await peekSnap(fallbackOf(remote), opts)
  return { status: 'broken', remote, report: p.ok ? p.value : null, failure: head.failure, reported }
}

/** 接力中的阶段事件（供 UI 展示进度）。 */
export type HandoffEvent =
  | { stage: 'downloaded'; attempt: number; meta: RelayMeta; bytes: number; gzBytes: number }
  | { stage: 'stepped'; attempt: number; report: Report; resumeMs: number; bytes: number }
  | { stage: 'packed'; attempt: number; gzBytes: number }
  | { stage: 'conflict'; attempt: number; meta: RelayMeta }

export type HandoffOptions = ClientOptions & {
  /** 阶段回调；返回 Promise 时 handoff 会等它结束再进入下一步。 */
  onEvent?: (e: HandoffEvent) => void | Promise<void>
}

export type HandoffOutcome =
  | { kind: 'uploaded'; report: Report; resumeMs: number; attempts: number; remote: Remote }
  /** 409 self-extend：你就是链头的上传者。这一棒只在本机展示，不上传。 */
  | { kind: 'self-extend'; report: Report; resumeMs: number; remote: Remote }
  /** 链头恢复失败（按条件上报；reported 为服务器是否收到），调用方改用 fallbackOf(remote) 本地接一棒。 */
  | { kind: 'broken'; remote: Remote; failure: Failure; reported: boolean }
  /** 连续冲突到上限。 */
  | { kind: 'conflict'; remote: Remote }
  | { kind: 'incompatible'; remote: Remote }
  /** 页面在后台导致超时，不上报，稍后重试。 */
  | { kind: 'retry'; remote: Remote }

export { MAX_ATTEMPTS }

/**
 * 接力：在 remote.head 上本机恢复并跑一步 → 上传（x-parent = 链头版本）。
 * 409 conflict 用响应里的最新状态重跑，最多 MAX_ATTEMPTS 次。
 * 抛出：HttpError（429 / 5xx / 400 / 403…）、NetworkError、AbortError。
 */
export const handoff = async (visitor: Visitor, start: Remote, opts: HandoffOptions = {}): Promise<HandoffOutcome> => {
  const fetchImpl = opts.fetch ?? globalFetch
  let remote = start
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const head = remote.head
    await opts.onEvent?.({ stage: 'downloaded', attempt, meta: metaOf(remote), bytes: head.bytes.length, gzBytes: head.gzBytes })
    const stepped = await runChecked(head.bytes, (s) => stepRelay(head.bytes, visitor, s), opts)
    if (!stepped.ok) {
      if (stepped.failure === 'incompatible') return { kind: 'incompatible', remote }
      if (stepped.failure === 'hidden') return { kind: 'retry', remote }
      console.warn('[relay] 链头恢复失败，上报', stepped.failure, stepped.error)
      const reported = (await reportFailure(head.v, opts)) !== null
      return { kind: 'broken', remote, failure: stepped.failure, reported }
    }
    const { bytes, report, resumeMs } = stepped.value
    await opts.onEvent?.({ stage: 'stepped', attempt, report, resumeMs, bytes: bytes.length })
    const gz = await gzip(bytes)
    await opts.onEvent?.({ stage: 'packed', attempt, gzBytes: gz.length })
    try {
      const res = await request(fetchImpl, '/api/relay', {
        method: 'POST',
        headers: { [PARENT_HEADER]: String(head.v), [DEVICE_HEADER]: visitor.device, 'content-type': 'application/gzip', [RELAY_HEADER]: RELAY_HEADER_VALUE },
        body: gz as BodyInit,
        signal: opts.signal,
      })
      const ok = await readJson<PostOkDTO>(res, opts.signal)
      const next: Remote = { head: { v: ok.v, bytes, gzBytes: gz.length }, parent: head, history: ok.history, seq: ok.seq }
      return { kind: 'uploaded', report, resumeMs, attempts: attempt, remote: next }
    } catch (e) {
      if (!isHttpError(e) || e.status !== 409 || !e.body?.state) throw e
      remote = await decodeState(e.body.state)
      if (e.code === 'self-extend') return { kind: 'self-extend', report, resumeMs, remote }
      await opts.onEvent?.({ stage: 'conflict', attempt, meta: metaOf(remote) })
    }
  }
  return { kind: 'conflict', remote }
}

export type LocalOutcome = { ok: true; report: Report; resumeMs: number } | { ok: false; failure: Failure }

/** 只在本机接一棒（链头坏了、只读降级）：不上传、不上报。 */
export const localStep = async (visitor: Visitor, base: Snap, opts: HandoffOptions = {}): Promise<LocalOutcome> => {
  const r = await runChecked(base.bytes, (s) => stepRelay(base.bytes, visitor, s), opts)
  if (!r.ok) return { ok: false, failure: r.failure }
  await opts.onEvent?.({ stage: 'stepped', attempt: 1, report: r.value.report, resumeMs: r.value.resumeMs, bytes: r.value.bytes.length })
  return { ok: true, report: r.value.report, resumeMs: r.value.resumeMs }
}

/** 界面对异常的分类（纯函数）。 */
export type ErrorClass =
  | { kind: 'aborted' }
  | { kind: 'network'; reason: string }
  /** 429 / 5xx：降级只读。 */
  | { kind: 'read-only'; status: number }
  | { kind: 'rejected'; reason: string }
  | { kind: 'runtime'; reason: string }

export const classifyError = (e: unknown): ErrorClass => {
  if (isAbortError(e)) return { kind: 'aborted' }
  if (isNetworkError(e)) return { kind: 'network', reason: e.message }
  if (isHttpError(e)) {
    if (e.status === 429 || e.status >= 500) return { kind: 'read-only', status: e.status }
    return { kind: 'rejected', reason: e.code ?? `http-${e.status}` }
  }
  return { kind: 'runtime', reason: e instanceof Error ? e.name : 'unknown' }
}
