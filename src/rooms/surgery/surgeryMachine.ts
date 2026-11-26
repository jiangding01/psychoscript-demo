// 快照手术台的交互状态机：纯函数 reducer；真正恢复快照的副作用在 useSurgery.ts。
import type { Inspection } from '../../vm/surgery.ts'

export type SnapInfo = Omit<Inspection, 'source'> & {
  /** 快照上原始签名的头尾片段，如 9f3a…c21e。 */
  sig: string
}

export type Outcome =
  | { kind: 'paid'; orderId: number; paid: number; key: string; deduped: boolean }
  | { kind: 'bad-signature'; expected: string; got: string }
  /** VM 或宿主抛出的错误原文（英文，不翻译）。 */
  | { kind: 'error'; message: string }

export type Run = { n: number; hmac: boolean; idem: boolean; total: number; outcome: Outcome }

export type Phase = 'booting' | 'ready' | 'resuming' | 'failed'

export type SurgeryState = {
  phase: Phase
  snap: SnapInfo | null
  /** 输入框里的原文（可能不合法）。 */
  input: string
  hmac: boolean
  idem: boolean
  runs: Run[]
  /** 切开关前的那一轮结果（灰显保留作对照，最多一轮）；新结果出来后清空。 */
  prev: Run[]
  /** 已经用改过的价恢复过、且结果不是 error：步骤条据此判断 ③「看小票」已完成，不依赖当前 runs。 */
  tamperSeen: boolean
  error: string | null
}

export const initialSurgeryState: SurgeryState = { phase: 'booting', snap: null, input: '', hmac: false, idem: false, runs: [], prev: [], tamperSeen: false, error: null }

export type SurgeryAction =
  | { type: 'BOOTED'; snap: SnapInfo }
  | { type: 'BOOT_FAILED'; message: string }
  | { type: 'INPUT'; value: string }
  | { type: 'SET_HMAC'; on: boolean }
  | { type: 'SET_IDEM'; on: boolean }
  /** fresh：先清掉之前的结果（「恢复两次」从头开始）。 */
  | { type: 'RESUME'; fresh?: boolean }
  | { type: 'RESUMED'; outcome: Outcome }
  | { type: 'RESET' }

// ---- 输入校验 ----
export type TotalError = 'empty' | 'format' | 'decimals' | 'range'
export type TotalCheck = { ok: true; value: number } | { ok: false; reason: TotalError }
export const TOTAL_LIMIT = 1_000_000

/** 只接受 -?整数(.小数)：拒绝空串、字母、科学计数、十六进制、千分位、Infinity、NaN；最多两位小数；绝对值不超过 100 万。 */
export const validateTotal = (input: string): TotalCheck => {
  const s = input.trim()
  if (s === '') return { ok: false, reason: 'empty' }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false, reason: 'format' }
  const frac = s.split('.')[1]
  if (frac && frac.length > 2) return { ok: false, reason: 'decimals' }
  const value = Number(s)
  if (Math.abs(value) > TOTAL_LIMIT) return { ok: false, reason: 'range' }
  return { ok: true, value: value === 0 ? 0 : value }
}

/** 数值 → 输入框文本。 */
export const totalToInput = (n: number | null): string => (n == null ? '' : String(n))

const clearRuns = (s: SurgeryState, patch: Partial<SurgeryState>): SurgeryState => ({ ...s, ...patch, runs: [], prev: [] })

/** 切开关：当前结果挪进「上一轮」灰显保留（没有新结果时保留已有的上一轮）。 */
const shelveRuns = (s: SurgeryState, patch: Partial<SurgeryState>): SurgeryState => ({ ...s, ...patch, runs: [], prev: s.runs.length > 0 ? s.runs : s.prev })

export const canResume = (s: SurgeryState): boolean => s.phase === 'ready' && validateTotal(s.input).ok

export const surgeryReducer = (s: SurgeryState, a: SurgeryAction): SurgeryState => {
  switch (a.type) {
    case 'BOOTED':
      if (s.phase !== 'booting') return s
      // 开局填原值（80），让用户自己动手把它改掉：引导第 ① 步才有意义。
      return { ...s, phase: 'ready', snap: a.snap, input: totalToInput(a.snap.vars.total), error: null }
    case 'BOOT_FAILED':
      return s.phase === 'booting' ? { ...s, phase: 'failed', error: a.message } : s
    // 换了输入就是一次新实验：旧结果不再对应当前金额，清掉。
    case 'INPUT':
      return s.phase === 'ready' ? clearRuns(s, { input: a.value }) : s
    // 切开关：旧结果挪进「上一轮」作对照（开签名前 / 后一目了然）。
    case 'SET_HMAC':
      return s.phase === 'ready' ? shelveRuns(s, { hmac: a.on }) : s
    case 'SET_IDEM':
      return s.phase === 'ready' ? shelveRuns(s, { idem: a.on }) : s
    case 'RESUME':
      if (!canResume(s)) return s
      return { ...s, phase: 'resuming', runs: a.fresh ? [] : s.runs }
    case 'RESUMED': {
      if (s.phase !== 'resuming') return s
      const check = validateTotal(s.input)
      if (!check.ok) return { ...s, phase: 'ready' }
      const run: Run = { n: s.runs.length + 1, hmac: s.hmac, idem: s.idem, total: check.value, outcome: a.outcome }
      // 只有「改过价且被照单全收」才算看过篡改的后果；被签名拒绝不算（关签名后还得去看它照单全收）。
      const tampered = s.snap !== null && check.value !== s.snap.vars.total && a.outcome.kind === 'paid'
      return { ...s, phase: 'ready', runs: [...s.runs, run], prev: [], tamperSeen: s.tamperSeen || tampered }
    }
    case 'RESET':
      if (s.phase !== 'ready' || !s.snap) return s
      return clearRuns(s, { input: totalToInput(s.snap.vars.total), tamperSeen: false })
  }
}

/** 结果区没有当前结果时的播报文案键：只剩上一轮灰显结果用 shelved，否则 empty。 */
export const emptyNoteKey = (prev: readonly Run[]): 'empty' | 'shelved' => (prev.length > 0 ? 'shelved' : 'empty')

// ---- 结果归纳 ----
export type VerdictCode = 'rejected' | 'tamperPaid' | 'tamperDouble' | 'tamperDedup' | 'double' | 'dedup' | 'paid' | 'error'
export type Verdict = { code: VerdictCode; tone: 'sage' | 'coral'; orders: number; total: number; paid: number }

/** 把一次实验里所有恢复归纳成一句结论；没有恢复过返回 null。orders 是新增订单数（幂等命中的不算）。 */
export const verdictOf = (runs: readonly Run[], originalTotal: number | null): Verdict | null => {
  if (runs.length === 0) return null
  const placed = runs.flatMap((r) => (r.outcome.kind === 'paid' && !r.outcome.deduped ? [r.outcome.paid] : []))
  const paidRuns = runs.filter((r) => r.outcome.kind === 'paid').length
  const orders = placed.length
  const total = placed.reduce((a, b) => a + b, 0)
  const paid = placed[0] ?? 0
  const base = { orders, total, paid }
  if (runs.every((r) => r.outcome.kind === 'bad-signature')) return { code: 'rejected', tone: 'sage', ...base }
  if (orders === 0) return { code: 'error', tone: 'coral', ...base }
  const tampered = runs.some((r) => r.total !== originalTotal)
  if (orders >= 2) return { code: tampered ? 'tamperDouble' : 'double', tone: 'coral', ...base }
  if (paidRuns >= 2) return tampered ? { code: 'tamperDedup', tone: 'coral', ...base } : { code: 'dedup', tone: 'sage', ...base }
  return tampered ? { code: 'tamperPaid', tone: 'coral', ...base } : { code: 'paid', tone: 'sage', ...base }
}
