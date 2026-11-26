// 接力存储服务：DO（worker/index.ts）与 Node 测试共用。判定逻辑在 relayCore.ts（纯函数），这里负责
// 内存状态、持久化、gunzip + 校验，以及 await 之后的重新检查。存储接口可注入（测试用内存实现）。
import { gunzip, gzip } from '../src/vm/gzip.ts'
import { GENESIS_JSON } from './genesis.ts'
import { toBase64 } from './http.ts'
import type { PostOkDTO, ReportDTO, SnapDTO, StateDTO } from './protocol.ts'
import { applyPost, applyReport, checkPost, coolingUntil, emptyChain, GENESIS_V, headV, parentV, pruneCooldowns, takeToken } from './relayCore.ts'
import type { Chain, Device, Hits } from './relayCore.ts'
import { MAX_SNAPSHOT_BYTES, validateSnapshot } from './validate.ts'

/** DurableObjectStorage 里用到的那几个方法。 */
export type Storage = {
  get<T>(key: string): Promise<T | undefined>
  put(entries: Record<string, unknown>): Promise<void>
  delete(keys: string[]): Promise<unknown>
}

export type PostArgs = { prefix: string; colo: string; device: Device; parent: number; gz: Uint8Array }

export type PostResult =
  | { status: 'ok'; body: PostOkDTO }
  | { status: 'conflict' | 'self-extend'; state: StateDTO }
  | { status: 'cooldown'; until: number }
  | { status: 'rejected'; reason: string }
  | { status: 'rate-limited' }

export type ReportResult = { status: 'ok'; body: ReportDTO } | { status: 'rate-limited' }

/** Worker 通过 DO stub 调用的接口（api.ts 只依赖它）。 */
export type RelayApi = {
  getState(): Promise<StateDTO>
  post(args: PostArgs): Promise<PostResult>
  report(args: { prefix: string; v: number }): Promise<ReportResult>
}

export type ServiceOptions = {
  now?: () => number
  /** 测试用：校验完成之后、重新检查链头之前调用，用来模拟 gunzip 期间别的请求改了链头。 */
  afterValidate?: () => Promise<void>
}

let genesisGz: Promise<string> | null = null
const genesisB64 = () => (genesisGz ??= gzip(new TextEncoder().encode(GENESIS_JSON)).then(toBase64))

export type RelayService = RelayApi & { load(): Promise<void>; chain(): Chain }

export const createRelayService = (storage: Storage, opts: ServiceOptions = {}): RelayService => {
  const now = opts.now ?? (() => Date.now())
  let chain: Chain = emptyChain()
  const hits: Hits = new Map()

  const snap = async (v: number): Promise<SnapDTO> => {
    if (v === GENESIS_V) return { v, gz: await genesisB64() }
    const gz = await storage.get<ArrayBuffer | Uint8Array>(`snap:${v}`)
    if (!gz) throw new Error(`snapshot ${v} missing`)
    return { v, gz: toBase64(gz instanceof Uint8Array ? gz : new Uint8Array(gz)) }
  }

  const getState = async (): Promise<StateDTO> => {
    const c = chain
    const p = parentV(c)
    const [head, parent] = await Promise.all([snap(headV(c)), p === null ? null : snap(p)])
    return { head, parent, history: c.history, seq: c.seq }
  }

  // 先同步改内存再写盘：写盘期间进来的请求看到的已经是新链头。
  const save = async (next: Chain, puts: Record<string, unknown> = {}, deletes: string[] = []) => {
    chain = next
    await storage.put({ chain: next, ...puts })
    if (deletes.length) await storage.delete(deletes)
  }

  const post = async (args: PostArgs): Promise<PostResult> => {
    const t = now()
    if (takeToken(hits, chain, args.prefix, t) !== 'ok') return { status: 'rate-limited' }
    const pre = checkPost(chain, args.prefix, args.parent, t)
    if (pre === 'cooldown') return { status: 'cooldown', until: coolingUntil(chain, args.prefix, t)! }
    if (pre !== 'ok') return { status: pre, state: await getState() }
    let raw: Uint8Array
    try {
      raw = await gunzip(args.gz, MAX_SNAPSHOT_BYTES)
    } catch (e) {
      return { status: 'rejected', reason: e instanceof Error && e.message === 'too-large' ? 'too-large' : 'bad-gzip' }
    }
    const verdict = validateSnapshot(new TextDecoder().decode(raw))
    if (!verdict.ok) return { status: 'rejected', reason: verdict.reason }
    await opts.afterValidate?.()
    // gunzip 期间可能有别的请求改了链头（或让这个前缀进了冷却）：重新检查。
    const t2 = now()
    const again = checkPost(chain, args.prefix, args.parent, t2)
    if (again === 'cooldown') return { status: 'cooldown', until: coolingUntil(chain, args.prefix, t2)! }
    if (again !== 'ok') return { status: again, state: await getState() }
    const r = applyPost(chain, { prefix: args.prefix, device: args.device, colo: args.colo, bytes: raw.length, gzBytes: args.gz.length }, t2)
    await save(r.chain, { [`snap:${r.v}`]: args.gz.slice().buffer }, r.evicted.map((v) => `snap:${v}`))
    return { status: 'ok', body: { v: r.v, seq: r.chain.seq, history: r.chain.history } }
  }

  const report = async (args: { prefix: string; v: number }): Promise<ReportResult> => {
    const t = now()
    if (takeToken(hits, chain, args.prefix, t) !== 'ok') return { status: 'rate-limited' }
    const before = chain
    const r = applyReport(pruneCooldowns(before, t), args.prefix, args.v, t)
    if (r.chain !== before) await save(r.chain, {}, r.removed === null ? [] : [`snap:${r.removed}`])
    return { status: 'ok', body: { outcome: r.outcome, head: headV(chain) } }
  }

  const load = async () => {
    chain = (await storage.get<Chain>('chain')) ?? emptyChain()
  }

  return { getState, post, report, load, chain: () => chain }
}

/** 内存存储（测试与本地脚本用）。 */
export const memoryStorage = (): Storage & { data: Map<string, unknown> } => {
  const data = new Map<string, unknown>()
  return {
    data,
    get: async <T,>(key: string) => data.get(key) as T | undefined,
    put: async (entries) => {
      for (const [k, v] of Object.entries(entries)) data.set(k, structuredClone(v))
    },
    delete: async (keys) => {
      for (const k of keys) data.delete(k)
    },
  }
}
