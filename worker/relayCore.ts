// 接力信任模型的纯逻辑（docs/tech-plan.md A3/A5）：严格血缘栈、只能接链头、禁止自接、多来源失败上报回滚、
// 回滚冷却、按前缀限流。DO（worker/index.ts）只负责持久化与调用这些函数；时间与前缀都由调用方注入，便于测试。

export const STACK_SIZE = 10
export const HISTORY_SIZE = 20
export const RATE_LIMIT = 10
export const RATE_WINDOW_MS = 60_000
/** 限流计数表 + 冷却表共用的上限。 */
export const TABLE_CAP = 5000
export const COOLDOWN_MS = 24 * 60 * 60 * 1000
/** 同一链头收到多少个不同前缀的失败上报就出栈。 */
export const REPORTS_TO_ROLLBACK = 2

export type Device = 'mobile' | 'desktop'

/** 血缘栈里的一份已接受快照（快照字节另存，键为 snap:<v>）。 */
export type Entry = {
  v: number
  parent: number
  uploader: string
  at: number
  device: Device
  colo: string
  bytes: number
  gzBytes: number
  /** 报告恢复失败的前缀（不含上传者、不含冷却中的前缀）。 */
  failReports: string[]
}

/** 对外公开的交接记录（不含上传者前缀）。 */
export type Handoff = { n: number; colo: string; device: Device; bytes: number; gzBytes: number; at: number; rolledBack?: true }

export type Chain = {
  /** 已发出的最大版本号；新快照版本 = seq + 1，回滚后也不复用，CAS 不会撞上旧版本。 */
  seq: number
  /** 最近接受的快照，末尾是链头；为空时链头是内置 genesis（版本 0）。 */
  stack: Entry[]
  history: Handoff[]
  /** 被回滚快照的上传者前缀 → 冷却截止时间。 */
  cooldowns: Record<string, number>
}

export const GENESIS_V = 0

export const emptyChain = (): Chain => ({ seq: 0, stack: [], history: [], cooldowns: {} })

export const headEntry = (c: Chain): Entry | null => c.stack.at(-1) ?? null
export const headV = (c: Chain): number => headEntry(c)?.v ?? GENESIS_V
/** 链头的父快照版本：栈里有两份以上取倒数第二份，只有一份时是 genesis，链头就是 genesis 时为 null。 */
export const parentV = (c: Chain): number | null => (c.stack.length >= 2 ? c.stack.at(-2)!.v : c.stack.length === 1 ? GENESIS_V : null)

const activeCooldowns = (c: Chain, now: number): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const [k, until] of Object.entries(c.cooldowns)) if (until > now) out[k] = until
  return out
}

export const coolingUntil = (c: Chain, prefix: string, now: number): number | null => {
  const until = Object.hasOwn(c.cooldowns, prefix) ? c.cooldowns[prefix]! : 0
  return until > now ? until : null
}

/** 清理过期冷却（返回新 Chain；没有变化时返回原对象）。 */
export const pruneCooldowns = (c: Chain, now: number): Chain => {
  const kept = activeCooldowns(c, now)
  return Object.keys(kept).length === Object.keys(c.cooldowns).length ? c : { ...c, cooldowns: kept }
}

// ---------- 限流（内存表）----------

/** 前缀 → 最近一分钟内的请求时间。 */
export type Hits = Map<string, number[]>

export type RateVerdict = 'ok' | 'limited' | 'full'

/**
 * 记一次 POST。每前缀每分钟最多 RATE_LIMIT 次；计数表与冷却表合计不超过 TABLE_CAP：
 * 满了先清过期项，仍满则拒绝新前缀（'full'，同样回 429），已有前缀不受影响。
 */
export const takeToken = (hits: Hits, c: Chain, prefix: string, now: number): RateVerdict => {
  const known = hits.get(prefix)
  if (known) {
    const recent = known.filter((t) => now - t < RATE_WINDOW_MS)
    if (recent.length >= RATE_LIMIT) {
      hits.set(prefix, recent)
      return 'limited'
    }
    recent.push(now)
    hits.set(prefix, recent)
    return 'ok'
  }
  const cooling = Object.keys(activeCooldowns(c, now)).length
  if (hits.size + cooling >= TABLE_CAP) {
    for (const [k, ts] of hits) if (ts.every((t) => now - t >= RATE_WINDOW_MS)) hits.delete(k)
    if (hits.size + cooling >= TABLE_CAP) return 'full'
  }
  hits.set(prefix, [now])
  return 'ok'
}

// ---------- 接力 ----------

export type PostCheck = 'ok' | 'cooldown' | 'conflict' | 'self-extend'

/** 上传前的状态检查（不含限流与快照校验）：冷却中 → 只能接链头 → 禁止自接。 */
export const checkPost = (c: Chain, prefix: string, parent: number, now: number): PostCheck => {
  if (coolingUntil(c, prefix, now) !== null) return 'cooldown'
  if (parent !== headV(c)) return 'conflict'
  const head = headEntry(c)
  if (head && head.uploader === prefix) return 'self-extend'
  return 'ok'
}

export type Upload = { prefix: string; device: Device; colo: string; bytes: number; gzBytes: number }

/** 接受一份快照：压栈成为新链头，栈超过 STACK_SIZE 时丢掉最旧的；返回被丢弃快照的版本号（要删掉其字节）。 */
export const applyPost = (c: Chain, u: Upload, now: number): { chain: Chain; v: number; evicted: number[] } => {
  const v = c.seq + 1
  const entry: Entry = { v, parent: headV(c), uploader: u.prefix, at: now, device: u.device, colo: u.colo, bytes: u.bytes, gzBytes: u.gzBytes, failReports: [] }
  const stack = [...c.stack, entry]
  const evicted = stack.splice(0, Math.max(0, stack.length - STACK_SIZE)).map((e) => e.v)
  const history = [...c.history, { n: v, colo: u.colo, device: u.device, bytes: u.bytes, gzBytes: u.gzBytes, at: now }].slice(-HISTORY_SIZE)
  return { chain: { ...pruneCooldowns(c, now), seq: v, stack, history }, v, evicted }
}

export type ReportOutcome =
  /** 上报的不是当前链头（已被接走或已回滚）。 */
  | 'stale'
  /** 链头是内置 genesis，不可回滚。 */
  | 'genesis'
  /** 上报者就是这份快照的上传者，不计数。 */
  | 'uploader'
  /** 上报者在冷却中，不计数。 */
  | 'cooldown'
  /** 同一前缀重复上报。 */
  | 'duplicate'
  | 'recorded'
  /** 达到 REPORTS_TO_ROLLBACK 个不同前缀：链头出栈，回到父快照；上传者前缀冷却 COOLDOWN_MS。 */
  | 'rolled-back'

export const applyReport = (c: Chain, prefix: string, v: number, now: number): { chain: Chain; outcome: ReportOutcome; removed: number | null } => {
  const head = headEntry(c)
  const same = (outcome: ReportOutcome) => ({ chain: c, outcome, removed: null })
  if (!head) return same(v === GENESIS_V ? 'genesis' : 'stale')
  if (head.v !== v) return same('stale')
  if (head.uploader === prefix) return same('uploader')
  if (coolingUntil(c, prefix, now) !== null) return same('cooldown')
  if (head.failReports.includes(prefix)) return same('duplicate')
  const failReports = [...head.failReports, prefix]
  if (failReports.length < REPORTS_TO_ROLLBACK) {
    return { chain: { ...c, stack: [...c.stack.slice(0, -1), { ...head, failReports }] }, outcome: 'recorded', removed: null }
  }
  const cooldowns = { ...activeCooldowns(c, now), [head.uploader]: now + COOLDOWN_MS }
  const history = c.history.map((h) => (h.n === head.v ? { ...h, rolledBack: true as const } : h))
  return { chain: { ...c, stack: c.stack.slice(0, -1), history, cooldowns }, outcome: 'rolled-back', removed: head.v }
}
