import { Host, Runtime, fromBytes, toBytes } from 'psychoscript'
import type { Snapshot } from 'psychoscript'
import { gzip } from './gzip.ts'

// 购物助理：变量集中放在 order 对象里，方便在快照 records 里按 key 定位修改。
export const SURGERY_CODE = `
const order = { budget: 100, total: 0 }
const cart = await planCart()
order.total = cart.reduce((s, i) => s + i.price, 0)
if (order.total > order.budget) return { status: 'over budget', order }
const ok = await approve({ total: order.total })
if (!ok) return { status: 'rejected', order }
const placed = await placeOrder({ total: order.total })
return { status: 'ordered', placed, order }
`

export type CartId = 'beans' | 'filter'
/** 购物车：planCart 返回它，页面小票也读它，保证两边数字同源。name 是 VM 里看到的值。 */
export const CART: readonly { id: CartId; name: string; price: number }[] = [
  { id: 'beans', name: '咖啡豆', price: 68 },
  { id: 'filter', name: '滤纸', price: 12 },
]

export type Order = { id: number; key: string; total: number }
export type SurgeryVars = { budget: number | null; total: number | null }
export type Inspection = {
  format: number
  size: number
  gzipSize: number
  build: string
  hosts: string
  runId: string
  source: string
  sourceCount: number
  rootCount: number
  recordCount: number
  /** order 对象在 records 里的下标；找不到为 -1。 */
  orderIndex: number
  /** order 记录的 o 数组原样（[key, value, flags] 三元组平铺）。 */
  orderEntries: unknown[] | null
  vars: SurgeryVars
}

// 宿主侧的「订单系统」：模块级账本，demo 里可用 resetLedger 清空。
let ledger: Order[] = []
let nextId = 1
export const resetLedger = () => {
  ledger = []
  nextId = 1
}
export const getOrders = (): Order[] => [...ledger]

const makeRuntime = (opts: { approved: boolean; idempotency: boolean; onParked?: () => void }) =>
  Runtime.make({
    limits: { timeoutMs: 2000 },
    globals: () => ({
      planCart: Host.fn(
        () => CART.map((i) => ({ name: i.name, price: i.price })),
        { type: 'async' },
      ),
      approve: Host.fn(
        () => {
          if (opts.approved) return true
          opts.onParked?.()
          return new Promise(() => {})
        },
        { type: 'async', idempotent: true },
      ),
      placeOrder: Host.fn(
        ([arg], call) => {
          const total = (arg as unknown as { total: number }).total
          // 幂等：以 call.key（runId:序号）为幂等键，重复恢复返回同一订单
          if (opts.idempotency) {
            const hit = ledger.find((o) => o.key === call.key)
            if (hit) return { id: hit.id }
          }
          const o: Order = { id: nextId++, key: call.key, total }
          ledger.push(o)
          return { id: o.id }
        },
        { type: 'async' },
      ),
    }),
  })

/** 跑到 approve 等待人工批准处挂起，返回快照字节。 */
export const runUntilApprove = async (): Promise<Uint8Array> => {
  let parked!: () => void
  const parkedP = new Promise<void>((r) => (parked = r))
  const program = makeRuntime({ approved: false, idempotency: false, onParked: () => parked() }).program(SURGERY_CODE)
  const running = program.run()
  const ended = await Promise.race([parkedP.then(() => null), running])
  if (ended) throw new Error('program ended early: ' + JSON.stringify(ended))
  const outcome = await program.suspend()
  await running
  if (!('state' in outcome)) throw new Error('program finished instead of suspending')
  return toBytes(outcome.state)
}

export type SnapRecord = { t: string; o?: unknown[] }
export type Snap = {
  format?: number
  header: { build: string; hosts?: string; runId?: string; sources: { code: string }[] }
  roots?: unknown[]
  records: SnapRecord[]
}
const parse = (bytes: Uint8Array): Snap => JSON.parse(new TextDecoder().decode(bytes)) as Snap

/**
 * 找到 order 对象：t 为 'Obj' 的记录，自有属性数组 o 以 [key, value, flags] 三元组平铺，
 * 且键集合恰好是 budget、total 两个（多一个键、少一个键、只是值里出现 'budget' 的对象都不算）。
 */
export const findOrder = (snap: Pick<Snap, 'records'>): SnapRecord | undefined =>
  snap.records.find((r) => {
    if (r.t !== 'Obj' || !Array.isArray(r.o) || r.o.length % 3 !== 0) return false
    const keys: unknown[] = []
    for (let i = 0; i < r.o.length; i += 3) keys.push(r.o[i])
    return keys.length === 2 && keys.includes('budget') && keys.includes('total')
  })

const readVar = (o: unknown[], key: string): number | null => {
  for (let i = 0; i + 1 < o.length; i += 3) if (o[i] === key) return typeof o[i + 1] === 'number' ? (o[i + 1] as number) : null
  return null
}

export const inspectSnapshot = async (bytes: Uint8Array): Promise<Inspection> => {
  const snap = parse(bytes)
  const rec = findOrder(snap)
  return {
    format: snap.format ?? 0,
    size: bytes.length,
    gzipSize: (await gzip(bytes)).length,
    build: snap.header.build,
    hosts: snap.header.hosts ?? '',
    runId: snap.header.runId ?? '',
    source: snap.header.sources[0]?.code ?? '',
    sourceCount: snap.header.sources.length,
    rootCount: snap.roots?.length ?? 0,
    recordCount: snap.records.length,
    orderIndex: rec ? snap.records.indexOf(rec) : -1,
    orderEntries: rec?.o ?? null,
    vars: { budget: rec?.o ? readVar(rec.o, 'budget') : null, total: rec?.o ? readVar(rec.o, 'total') : null },
  }
}

/** 精确定位 order 对象里的 key 并改值（不做全局数字替换，否则会误伤记录引用）。 */
export const patchVar = (bytes: Uint8Array, key: 'budget' | 'total', value: number): Uint8Array => {
  const snap = parse(bytes)
  const rec = findOrder(snap)
  if (!rec?.o) throw new Error('order record not found')
  let hit = false
  for (let i = 0; i + 1 < rec.o.length; i += 3) {
    if (rec.o[i] === key) {
      rec.o[i + 1] = value
      hit = true
    }
  }
  if (!hit) throw new Error('key not found: ' + key)
  return new TextEncoder().encode(JSON.stringify(snap))
}

// ---- 签名：信封 = 32 字节 HMAC-SHA256 + 快照字节 ----
export const SIG_BYTES = 32
const toBuf = (b: Uint8Array) => b as unknown as BufferSource

export const makeHmacKey = (raw: Uint8Array = crypto.getRandomValues(new Uint8Array(32))): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', toBuf(raw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])

export const joinSigned = (sig: Uint8Array, bytes: Uint8Array): Uint8Array => {
  const out = new Uint8Array(SIG_BYTES + bytes.length)
  out.set(sig, 0)
  out.set(bytes, SIG_BYTES)
  return out
}
export const splitSigned = (env: Uint8Array) => ({ sig: env.slice(0, SIG_BYTES), bytes: env.slice(SIG_BYTES) })

/** 对快照字节算 HMAC-SHA256（不拼信封），用于展示「期望签名」。 */
export const signatureOf = async (bytes: Uint8Array, key: CryptoKey): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.sign('HMAC', key, toBuf(bytes)))

/** 字节 → 小写十六进制；fragment 取头尾各 4 位，如 9f3a…c21e。 */
export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
export const fragment = (b: Uint8Array): string => {
  const h = toHex(b)
  return h.length <= 8 ? h : `${h.slice(0, 4)}…${h.slice(-4)}`
}

export const signSnapshot = async (bytes: Uint8Array, key: CryptoKey): Promise<Uint8Array> =>
  joinSigned(new Uint8Array(await crypto.subtle.sign('HMAC', key, toBuf(bytes))), bytes)

/** 验签通过返回快照字节，否则返回 null。 */
export const verifySnapshot = async (envelope: Uint8Array, key: CryptoKey): Promise<Uint8Array | null> => {
  if (envelope.length <= SIG_BYTES) return null
  const { sig, bytes } = splitSigned(envelope)
  return (await crypto.subtle.verify('HMAC', key, toBuf(sig), toBuf(bytes))) ? bytes : null
}

export type ResumeResult =
  | { result: { ok: true; value: unknown } | { ok: false; error: { kind: string; message: string } }; orders: Order[] }
  | { result: { ok: false; error: { kind: 'BadSignature'; message: string } }; orders: Order[] }

/** 批准并恢复执行。传 hmacKey 时 bytes 须是签名信封，验签失败不执行。 */
export const resumeApproved = async (
  bytes: Uint8Array,
  opts: { hmacKey?: CryptoKey; idempotency?: boolean } = {},
): Promise<ResumeResult> => {
  let body = bytes
  if (opts.hmacKey) {
    const ok = await verifySnapshot(bytes, opts.hmacKey)
    if (!ok) return { result: { ok: false, error: { kind: 'BadSignature', message: '签名校验失败，快照被改动过，拒绝恢复' } }, orders: getOrders() }
    body = ok
  }
  const runtime = makeRuntime({ approved: true, idempotency: opts.idempotency ?? false })
  const r = await runtime.resume(fromBytes(body) as Snapshot).run()
  if ('state' in r) throw new Error('unexpected suspension')
  const result = r.ok ? { ok: true as const, value: r.value as unknown } : { ok: false as const, error: { kind: String(r.error.kind), message: r.error.message } }
  return { result, orders: getOrders() }
}
