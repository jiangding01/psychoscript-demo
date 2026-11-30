// 纯函数的快照校验，Worker 与 Node 验证共用。目标：CPU 尽量 <3ms，只做 JSON.parse + 一次遍历。
import { COLORS, DEVICES, WORDS } from '../src/vm/choices.ts'
import { RELAY_CODE } from '../src/vm/relayProgram.ts'
import { BASELINE } from './baseline.ts'
import { KNOWN_KEYS, KNOWN_STRINGS, KNOWN_TYPES } from './knownStrings.ts'

export const MAX_SNAPSHOT_BYTES = 128 * 1024
const MAX_RECORDS = 3000
const HEADER_KEYS = ['budget', 'build', 'hosts', 'limits', 'metadata', 'runId', 'sources']
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const HEX16 = /^[0-9a-f]{16}$/

const COLOR_SET: ReadonlySet<string> = new Set(COLORS)
const WORD_SET: ReadonlySet<string> = new Set(WORDS)
const DEVICE_SET: ReadonlySet<string> = new Set(DEVICES)
const SLOT_SETS: Record<string, ReadonlySet<string>> = { color: COLOR_SET, word: WORD_SET, device: DEVICE_SET }

/** 基准：构建期由 scripts/genGenesis.ts 从 genesis 快照固化（worker/baseline.ts），每份快照的 format 与 header 都必须与之完全相等。 */
export type Reference = { format: number; build: string; hosts: string; bytecode: string; sourceHash: string; runId: string; limits: string }
export type Verdict = { ok: true } | { ok: false; reason: string }

const bad = (reason: string): Verdict => ({ ok: false, reason })
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** 星星坐标：程序里的 x / y 由 hash 算出，必须是 [0,1] 内的有限数（字面量数字，不能是引用或特殊数值编码）。 */
const COORD_KEYS: ReadonlySet<string> = new Set(['x', 'y'])
const isUnit = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1

/**
 * 遍历 records：所有字符串必须是已知标识符、runId 派生键，或落在访客可选集合里；
 * 任意数组里紧跟在 color / word / device 之后的值必须是各自集合里的字符串字面量（数字、引用一律拒绝）。
 */
const walk = (v: unknown, runId: string): string | null => {
  if (typeof v === 'string') {
    if (KNOWN_STRINGS.has(v) || COLOR_SET.has(v) || WORD_SET.has(v) || DEVICE_SET.has(v)) return null
    if (v === runId || (v.startsWith(runId + ':') && /^\d+$/.test(v.slice(runId.length + 1)))) return null
    return 'unknown-string'
  }
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const k = v[i]
      if (typeof k === 'string' && Object.hasOwn(SLOT_SETS, k)) {
        const val = v[i + 1]
        if (typeof val !== 'string' || !SLOT_SETS[k]!.has(val)) return 'bad-visitor-field'
      }
      const r = walk(k, runId)
      if (r) return r
    }
    return null
  }
  if (isObj(v)) {
    for (const [k, x] of Object.entries(v)) {
      if (!KNOWN_KEYS.has(k)) return 'unknown-key'
      const r = walk(x, runId)
      if (r) return r
    }
  }
  return null
}

/**
 * 星星坐标检查，两种存法都要查：
 * - VM 内的对象（t = Obj 等，程序真正读写的那份）：属性表 o 是 [键, 值, 标志, 键, 值, 标志…]，步长 3；
 * - 宿主副本（t = Object，交给 nextVisitor / report 的参数）：属性表 e 是 [键, 值…]，步长 2。
 * x / y 的值必须是 [0,1] 内的有限数字面量（引用、特殊数值编码一律拒绝）。
 */
const checkCoords = (records: unknown[]): string | null => {
  const scan = (arr: unknown[], step: number): boolean => {
    for (let i = 0; i + 1 < arr.length; i += step) {
      if (typeof arr[i] === 'string' && COORD_KEYS.has(arr[i] as string) && !isUnit(arr[i + 1])) return false
    }
    return true
  }
  for (const r of records) {
    if (!isObj(r)) continue
    if (Array.isArray(r.o) && !scan(r.o, 3)) return 'bad-star-coord'
    if (r.t === 'Object' && Array.isArray(r.e) && !scan(r.e, 2)) return 'bad-star-coord'
  }
  return null
}

/** 每条记录必须是对象，且 t 是合法快照里出现过的类型（白名单由 gen:genesis 生成）。伪造的 ArrayBuffer / Bytes 等记录在这里被拒。 */
const checkTypes = (records: unknown[]): string | null => {
  for (const r of records) if (!isObj(r) || typeof r.t !== 'string' || !KNOWN_TYPES.has(r.t)) return 'unknown-type'
  return null
}

export const validateSnapshot = (text: string, ref: Reference = BASELINE): Verdict => {
  if (text.length > MAX_SNAPSHOT_BYTES) return bad('too-large')
  try {
    let snap: unknown
    try {
      snap = JSON.parse(text)
    } catch {
      return bad('bad-json')
    }
    if (!isObj(snap)) return bad('bad-shape')
    if (Object.keys(snap).sort().join() !== 'format,header,records,roots') return bad('bad-shape')
    // format 来自 genesis（build 全等已是主校验，这里是冗余检查，也让格式错误得到更准确的原因）。
    if (snap.format !== ref.format) return bad('bad-format')
    const h = snap.header
    if (!isObj(h) || Object.keys(h).sort().join() !== HEADER_KEYS.join()) return bad('bad-header')
    const { build, hosts, runId, sources, limits, budget, metadata } = h
    if (typeof build !== 'string' || typeof hosts !== 'string' || typeof runId !== 'string' || !UUID.test(runId)) return bad('bad-header')
    if (metadata !== null) return bad('bad-header')
    if (JSON.stringify(limits) !== ref.limits) return bad('limits-mismatch')
    // budget 只做形状检查（防止夹带数据），activeMs 的值不参与任何判定：超时由读者端 AbortSignal 控制。
    if (!isObj(budget) || Object.keys(budget).join() !== 'activeMs' || typeof budget.activeMs !== 'number' || !Number.isFinite(budget.activeMs)) return bad('bad-header')
    if (!Array.isArray(sources) || sources.length !== 1) return bad('bad-sources')
    const s = sources[0]
    if (!isObj(s) || Object.keys(s).sort().join() !== 'bytecode,code,hash,id' || s.id !== 'main') return bad('bad-sources')
    if (s.code !== RELAY_CODE) return bad('code-mismatch')
    if (typeof s.hash !== 'string' || !HEX16.test(s.hash) || typeof s.bytecode !== 'string' || !HEX16.test(s.bytecode)) return bad('bad-sources')
    if (build !== ref.build || hosts !== ref.hosts || runId !== ref.runId || s.hash !== ref.sourceHash || s.bytecode !== ref.bytecode) return bad('build-mismatch')
    if (!Array.isArray(snap.roots) || !Array.isArray(snap.records) || snap.records.length > MAX_RECORDS) return bad('bad-records')
    const r = checkTypes(snap.records) ?? walk(snap.records, runId) ?? walk(snap.roots, runId) ?? checkCoords(snap.records)
    if (r) return bad(r)
    return { ok: true }
  } catch {
    return bad('bad-shape')
  }
}
