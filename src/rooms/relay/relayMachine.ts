// 接力房间的交互状态机：纯函数 reducer，UI 只负责渲染与把 handoff 的阶段事件转成 action。
import type { Report } from '../../vm/relay.ts'
import type { Handoff, HandoffEvent, RelayMeta } from '../../vm/relayClient.ts'
import { MAX_ATTEMPTS } from '../../vm/relayConstants.ts'

export { MAX_ATTEMPTS }

export type Phase =
  | 'loading' // 首屏：读最新快照并 peek 星空
  | 'load-error'
  | 'idle' // 程序挂起在 await nextVisitor()，等读者接棒
  | 'downloading'
  | 'resuming' // 本机恢复 + 跑一步
  | 'landing' // 星星落下
  | 'suspending' // 程序再次挂起，快照打包
  | 'uploading'
  | 'done'
  | 'local-done' // 只在本机接了一棒（没有上传）
  | 'conflict-retry' // 409：有人先交棒；自动用最新快照重跑，超过上限后等读者手动继续
  | 'incompatible' // 快照与本页面的运行时 build 不一致：直接停，不上报不上传
  | 'error'

/**
 * 页面模式：
 * - online：正常接力
 * - broken：链头恢复失败（已上报），展示父快照；接一棒只在本机跑
 * - read-only：服务器返回 429 / 5xx，只能看、只能在本机跑
 */
export type Mode = 'online' | 'broken' | 'read-only'

/** 本机接一棒（不上传）的原因。 */
export type LocalReason = 'self-extend' | 'broken' | 'read-only'

export type RunInfo = {
  attempt: number
  downGz: number | null
  downRaw: number | null
  resumeMs: number | null
  starId: number | null
  upRaw: number | null
  upGz: number | null
}

export type RelayResult = { version: number; starId: number; resumeMs: number; upGz: number | null; attempts: number }

export type ErrorKind = 'load' | 'network' | 'rejected' | 'hidden' | 'runtime'

export type RelayState = {
  phase: Phase
  mode: Mode
  /** broken 模式下：失败上报是否已被服务器收到（决定提示文案）。 */
  reported: boolean
  /** 当前展示的星空。 */
  report: Report | null
  /** 本次接棒前的星空，冲突或失败时回退到它（去掉没被服务器收下的那颗星）。 */
  baseReport: Report | null
  meta: RelayMeta | null
  run: RunInfo | null
  conflict: { meta: RelayMeta; attempt: number; exhausted: boolean } | null
  result: RelayResult | null
  /** 最近一次本机接棒（未上传）的原因与星号。 */
  local: { reason: LocalReason; starId: number } | null
  lastResumeMs: number | null
  error: { kind: ErrorKind; reason: string } | null
}

export type RelayAction =
  | { type: 'LOADED'; report: Report | null; meta: RelayMeta; mode: 'online' | 'broken'; reported?: boolean }
  | { type: 'LOAD_FAILED'; kind: 'load' | 'hidden'; reason: string }
  | { type: 'LOAD_READ_ONLY'; report: Report | null; meta: RelayMeta | null }
  | { type: 'INCOMPATIBLE'; meta: RelayMeta | null }
  | { type: 'RELOAD' }
  | { type: 'START' }
  | { type: 'DOWNLOADED'; attempt: number; meta: RelayMeta; bytes: number; gzBytes: number }
  | { type: 'STEPPED'; attempt: number; report: Report; resumeMs: number; bytes: number }
  | { type: 'PACKED'; attempt: number; gzBytes: number }
  | { type: 'UPLOAD' }
  | { type: 'CONFLICT'; attempt: number; meta: RelayMeta }
  | { type: 'SUCCEEDED'; report: Report; meta: RelayMeta; resumeMs: number; attempts: number }
  /** 链头在接力中恢复失败，切换到 broken 模式；随后在父快照上本机接一棒（同一次恢复既用于展示也用于接棒）。 */
  | { type: 'HEAD_BROKEN'; meta: RelayMeta; reported: boolean }
  | { type: 'LOCAL_DONE'; reason: LocalReason; report: Report; resumeMs: number; meta?: RelayMeta }
  /** 429 / 5xx：降级只读。 */
  | { type: 'READ_ONLY' }
  | { type: 'FAILED'; kind: Exclude<ErrorKind, 'load'>; reason: string }
  /** 连续冲突到上限。 */
  | { type: 'EXHAUSTED'; meta: RelayMeta }

export const initialRelayState: RelayState = {
  phase: 'loading',
  mode: 'online',
  reported: false,
  report: null,
  baseReport: null,
  meta: null,
  run: null,
  conflict: null,
  result: null,
  local: null,
  lastResumeMs: null,
  error: null,
}

const BUSY: ReadonlySet<Phase> = new Set(['downloading', 'resuming', 'landing', 'suspending', 'uploading', 'conflict-retry'])
const STARTABLE: ReadonlySet<Phase> = new Set(['idle', 'done', 'local-done', 'error'])

/** 正在接力（按钮应禁用）。冲突且已用完自动重试时不算忙，读者可以手动继续。 */
export const isBusy = (s: RelayState): boolean => BUSY.has(s.phase) && !(s.phase === 'conflict-retry' && s.conflict?.exhausted)

/** 现在能否点「接住它」。 */
export const canStart = (s: RelayState): boolean => STARTABLE.has(s.phase) || (s.phase === 'conflict-retry' && !!s.conflict?.exhausted)

/** 这次接棒只在本机跑（不上传）。 */
export const isLocalOnly = (s: RelayState): boolean => s.mode !== 'online'

/** 刚因同网段（self-extend）被拒：主按钮降为次要样式，别再像「再接一棒」那样招呼人点。 */
export const isSelfExtended = (s: RelayState): boolean => s.phase === 'local-done' && s.local?.reason === 'self-extend'

const emptyRun = (attempt: number): RunInfo => ({ attempt, downGz: null, downRaw: null, resumeMs: null, starId: null, upRaw: null, upGz: null })

export const relayReducer = (s: RelayState, a: RelayAction): RelayState => {
  switch (a.type) {
    case 'LOADED':
      if (s.phase !== 'loading') return s
      return { ...s, phase: 'idle', mode: a.mode, reported: a.reported ?? false, report: a.report, baseReport: a.report, meta: a.meta, error: null }
    case 'LOAD_FAILED':
      if (s.phase !== 'loading') return s
      return { ...s, phase: 'load-error', error: { kind: a.kind, reason: a.reason } }
    case 'LOAD_READ_ONLY':
      if (s.phase !== 'loading') return s
      return { ...s, phase: 'idle', mode: 'read-only', report: a.report, baseReport: a.report, meta: a.meta, error: null }
    case 'INCOMPATIBLE':
      return { ...s, phase: 'incompatible', report: s.baseReport, meta: a.meta ?? s.meta, error: null }
    case 'RELOAD':
      if (s.phase !== 'load-error') return s
      return { ...s, phase: 'loading', error: null }
    case 'START':
      if (!canStart(s)) return s
      // 本机接的那一棒没有进服务器：基线仍是服务器的星空，不能拿本机那一棒当基线。
      return { ...s, phase: 'downloading', baseReport: s.phase === 'local-done' ? s.baseReport : s.report, run: emptyRun(1), conflict: null, result: null, local: null, error: null }
    case 'DOWNLOADED':
      if (s.phase !== 'downloading' && s.phase !== 'conflict-retry') return s
      return { ...s, phase: 'resuming', conflict: null, run: { ...emptyRun(a.attempt), downGz: a.gzBytes, downRaw: a.bytes } }
    case 'STEPPED':
      if ((s.phase !== 'resuming' && s.phase !== 'downloading') || !s.run) return s
      return {
        ...s,
        phase: 'landing',
        report: a.report,
        lastResumeMs: a.resumeMs,
        run: { ...s.run, resumeMs: a.resumeMs, starId: a.report.wakes, upRaw: a.bytes },
      }
    case 'PACKED':
      if (s.phase !== 'landing' || !s.run) return s
      return { ...s, phase: 'suspending', run: { ...s.run, upGz: a.gzBytes } }
    case 'UPLOAD':
      if (s.phase !== 'suspending') return s
      return { ...s, phase: 'uploading' }
    case 'CONFLICT':
      // 自动重试中：exhausted 只在 EXHAUSTED（重试全部用完）后成立。
      if (s.phase !== 'uploading') return s
      return { ...s, phase: 'conflict-retry', report: s.baseReport, meta: a.meta, conflict: { meta: a.meta, attempt: a.attempt, exhausted: false } }
    case 'EXHAUSTED':
      if (!BUSY.has(s.phase)) return s
      return { ...s, phase: 'conflict-retry', report: s.baseReport, meta: a.meta, conflict: { meta: a.meta, attempt: MAX_ATTEMPTS, exhausted: true } }
    case 'SUCCEEDED':
      if (s.phase !== 'uploading') return s
      return {
        ...s,
        phase: 'done',
        report: a.report,
        baseReport: a.report,
        meta: a.meta,
        lastResumeMs: a.resumeMs,
        conflict: null,
        result: { version: a.meta.version, starId: a.report.wakes, resumeMs: a.resumeMs, upGz: s.run?.upGz ?? null, attempts: a.attempts },
      }
    case 'HEAD_BROKEN':
      if (!BUSY.has(s.phase)) return s
      return { ...s, mode: 'broken', reported: a.reported, meta: a.meta }
    case 'LOCAL_DONE':
      if (!BUSY.has(s.phase)) return s
      // 本机这一棒不改变服务器状态：基线星空保持不变，下次接棒仍从服务器的链头（或父快照）开始。
      return {
        ...s,
        phase: 'local-done',
        report: a.report,
        meta: a.meta ?? s.meta,
        lastResumeMs: a.resumeMs,
        conflict: null,
        local: { reason: a.reason, starId: a.report.wakes },
      }
    case 'READ_ONLY':
      if (!BUSY.has(s.phase)) return s
      return { ...s, phase: 'idle', mode: 'read-only', report: s.baseReport }
    case 'FAILED':
      if (!BUSY.has(s.phase)) return s
      return { ...s, phase: 'error', report: s.baseReport, error: { kind: a.kind, reason: a.reason } }
  }
}

/** 把 relayClient.handoff 的阶段事件翻译成状态机 action。 */
export const actionFromHandoff = (e: HandoffEvent): RelayAction => {
  switch (e.stage) {
    case 'downloaded':
      return { type: 'DOWNLOADED', attempt: e.attempt, meta: e.meta, bytes: e.bytes, gzBytes: e.gzBytes }
    case 'stepped':
      return { type: 'STEPPED', attempt: e.attempt, report: e.report, resumeMs: e.resumeMs, bytes: e.bytes }
    case 'packed':
      return { type: 'PACKED', attempt: e.attempt, gzBytes: e.gzBytes }
    case 'conflict':
      return { type: 'CONFLICT', attempt: e.attempt, meta: e.meta }
  }
}

/** 当前链头对应的那一棒（服务端权威记录）；链头是 genesis 时为 null。 */
export const lastHandoff = (meta: RelayMeta | null): Handoff | null => (meta ? (meta.history.find((h) => h.n === meta.version) ?? null) : null)
