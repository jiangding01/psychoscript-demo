// 验证脚本：node scripts/verify.ts（Node 24 直接运行 TS）。
import { collectKnown, render } from './genKnown.ts'
import { genesisJson, renderBaseline, renderGenesis } from './genGenesis.ts'
import { BASELINE, GENESIS_JSON } from '../worker/genesis.ts'
import { gunzip, gzip } from '../src/vm/gzip.ts'
import { COLORS, DEVICES, WORDS } from '../src/vm/choices.ts'
import { createInitialSnapshot, peekSky, stepRelay } from '../src/vm/relay.ts'
import { RELAY_CODE } from '../src/vm/relayProgram.ts'
import { ATTACKS } from '../src/vm/attacks.ts'
import { executeSandbox } from '../src/vm/sandboxCore.ts'
import {
  getOrders, inspectSnapshot, joinSigned, makeHmacKey, patchVar, resetLedger, resumeApproved, runUntilApprove, signSnapshot, splitSigned,
} from '../src/vm/surgery.ts'
import { MAX_SNAPSHOT_BYTES, validateSnapshot } from '../worker/validate.ts'

let failed = 0
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`)
}
const dec = (b: Uint8Array) => new TextDecoder().decode(b)
const mutate = (b: Uint8Array, f: (s: any) => void) => {
  const s = JSON.parse(dec(b))
  f(s)
  return JSON.stringify(s)
}

// ---- 1. 接力：从内置 genesis 连跑 150 步 ----
console.log('== 接力 ==')
const fs = await import('node:fs')
const gj = await genesisJson()
check('worker/genesis.ts 与当前程序一致（npm run gen:genesis）', fs.readFileSync(new URL('../worker/genesis.ts', import.meta.url), 'utf8') === renderGenesis(gj))
check('worker/baseline.ts 与当前程序一致（npm run gen:genesis）', fs.readFileSync(new URL('../worker/baseline.ts', import.meta.url), 'utf8') === renderBaseline(gj))
check('genesis header.limits 不含超时（超时由读者端 AbortSignal 控制）', JSON.parse(BASELINE.limits).timeoutMs === null, BASELINE.limits)
const initial: Uint8Array = new TextEncoder().encode(GENESIS_JSON)
let bytes: Uint8Array = initial
let maxSize = 0
let allValid = true
let lastReport
const times: number[] = []
let sumGz = 0
for (let i = 1; i <= 150; i++) {
  const r = await stepRelay(bytes, { color: COLORS[i % COLORS.length]!, word: WORDS[i % WORDS.length]!, device: DEVICES[i % 2]! })
  bytes = r.bytes
  lastReport = r.report
  times.push(r.resumeMs)
  maxSize = Math.max(maxSize, bytes.length)
  const v = validateSnapshot(dec(bytes))
  if (!v.ok) {
    allValid = false
    console.log('  step', i, 'rejected:', v.reason)
  }
  if (i === 150) sumGz = (await gzip(bytes)).length
}
const sorted = [...times].sort((a, b) => a - b)
check('150 步每份快照都通过服务端校验', allValid)
check('wakes=150，星星保持 120 颗', lastReport!.wakes === 150 && lastReport!.stars.length === 120, `wakes=${lastReport!.wakes} stars=${lastReport!.stars.length} edges=${lastReport!.edges.length}`)
check('快照 ≤128KB', maxSize <= MAX_SNAPSHOT_BYTES, `最大 ${maxSize} B，末份 ${bytes.length} B，gzip ${sumGz} B`)
console.log(`  恢复+一步耗时 ms：首步 ${times[0]!.toFixed(1)}，p50 ${sorted[75]!.toFixed(2)}，p90 ${sorted[135]!.toFixed(2)}，max ${sorted[149]!.toFixed(1)}`)
const peeked = await peekSky(bytes)
check('peekSky 读到同一片星空且不改变快照', peeked.stars.length === 120 && JSON.stringify(peeked.stars) === JSON.stringify(lastReport!.stars))
check('gzip/gunzip 往返一致', dec(await gunzip(await gzip(bytes))) === dec(bytes))
// 浏览器里没有 setImmediate：psychoscript 0.4.0 的 driver 靠它让出时间片，超过一个时间片的运行会失败。
// 模拟浏览器环境再跑 300 步，确认正常的接力一步始终在一个时间片内完成（否则浏览器里会接不上）。
{
  const g = globalThis as { setImmediate?: unknown }
  const saved = g.setImmediate
  delete g.setImmediate
  let b: Uint8Array = initial
  let okSteps = 0
  try {
    for (let i = 1; i <= 300; i++) {
      b = (await stepRelay(b, { color: COLORS[i % COLORS.length]!, word: WORDS[i % WORDS.length]!, device: DEVICES[i % 2]! })).bytes
      okSteps = i
    }
  } catch (e) {
    console.log('  无 setImmediate 时失败：', String(e).slice(0, 160))
  } finally {
    g.setImmediate = saved
  }
  check('无 setImmediate（同浏览器）时 300 步都在单个时间片内完成', okSteps === 300, `${okSteps} / 300`)
}
const known = await collectKnown()
check('worker/knownStrings.ts 与当前程序一致', fs.readFileSync(new URL('../worker/knownStrings.ts', import.meta.url), 'utf8') === render(known))

// ---- 2. 服务端校验 ----
console.log('== 服务端校验 ==')
const t0 = performance.now()
for (let i = 0; i < 200; i++) validateSnapshot(dec(bytes))
console.log(`  validateSnapshot 平均 ${((performance.now() - t0) / 200).toFixed(2)} ms（Node，含 JSON.parse）`)
const expectReject = (name: string, text: string, reason: string) => {
  const v = validateSnapshot(text)
  check(name, !v.ok && v.reason === reason, v.ok ? '被放行了' : `原因 ${v.reason}`)
}
check('genesis 通过', validateSnapshot(dec(initial)).ok)
check('createInitialSnapshot（activeMs 未归零）同样通过', validateSnapshot(dec(await createInitialSnapshot())).ok)
check('合法快照通过', validateSnapshot(dec(bytes)).ok)
expectReject('改了程序源码被拒', mutate(bytes, (s) => (s.header.sources[0].code += '\nreport(1)')), 'code-mismatch')
expectReject('build 不一致被拒', mutate(bytes, (s) => (s.header.build = '0.0.0+x')), 'build-mismatch')
expectReject('hosts 不一致被拒', mutate(bytes, (s) => (s.header.hosts = '0000000000000000')), 'build-mismatch')
expectReject('bytecode 不一致被拒', mutate(bytes, (s) => (s.header.sources[0].bytecode = '0000000000000000')), 'build-mismatch')
expectReject('source hash 不一致被拒', mutate(bytes, (s) => (s.header.sources[0].hash = '0000000000000000')), 'build-mismatch')
expectReject('limits 带超时被拒', mutate(bytes, (s) => (s.header.limits = { timeoutMs: 2000, maxOutputBytes: null })), 'limits-mismatch')
expectReject('budget 夹带额外字段被拒', mutate(bytes, (s) => (s.header.budget.note = 'x')), 'bad-header')
check('budget.activeMs 的值不参与判定（99999 仍通过）', validateSnapshot(mutate(bytes, (s) => (s.header.budget.activeMs = 99999))).ok)
expectReject('runId 不一致被拒', mutate(bytes, (s) => (s.header.runId = '295ad2d5-c6f6-458a-9809-d07d65fe0e3c')), 'build-mismatch')
check('genesis 的 format 与基准一致', JSON.parse(GENESIS_JSON).format === BASELINE.format, `genesis ${JSON.parse(GENESIS_JSON).format} / 基准 ${BASELINE.format}`)
expectReject('format 比基准大 1 被拒', mutate(bytes, (s) => (s.format = BASELINE.format + 1)), 'bad-format')
expectReject('format 比基准小 1 被拒', mutate(bytes, (s) => (s.format = BASELINE.format - 1)), 'bad-format')
expectReject('多个 source 被拒', mutate(bytes, (s) => s.header.sources.push(s.header.sources[0])), 'bad-sources')
expectReject('非 JSON 被拒', 'not json', 'bad-json')
expectReject('word 字段塞非白名单文字被拒', mutate(bytes, (s) => { for (const r of s.records) if (r.t === 'Object' && r.e?.[8] === 'word') r.e[9] = '加我微信 abc' }), 'bad-visitor-field')
expectReject('word 字段塞别的白名单值（颜色）被拒', mutate(bytes, (s) => { for (const r of s.records) if (r.t === 'Object' && r.e?.[8] === 'word') r.e[9] = '#f5a623' }), 'bad-visitor-field')
expectReject('word 字段塞改 ID 前的中文词被拒', mutate(bytes, (s) => { for (const r of s.records) if (r.t === 'Object' && r.e?.[8] === 'word') r.e[9] = '晚安' }), 'bad-visitor-field')
expectReject('color 字段改成数字被拒', mutate(bytes, (s) => { for (const r of s.records) if (r.t === 'Object' && r.e?.[6] === 'color') r.e[7] = 1 }), 'bad-visitor-field')
expectReject('color 字段改成引用被拒', mutate(bytes, (s) => { for (const r of s.records) if (r.t === 'Object' && r.e?.[6] === 'color') r.e[7] = ['r', 0] }), 'bad-visitor-field')
// 篡改 VM 内的星星（t = Obj，属性三元组 o），这才是程序真正读到的那份；宿主副本（t = Object）也查。
const vmStar = (s: any) => s.records.find((r: any) => r.t === 'Obj' && r.o?.[3] === 'x')
check('快照里能找到 VM 内的星星对象（t = Obj）', !!vmStar(JSON.parse(dec(bytes))))
expectReject('VM 内星星 x 超出 [0,1] 被拒', mutate(bytes, (s) => (vmStar(s).o[4] = 5)), 'bad-star-coord')
expectReject('VM 内星星 y 改成引用被拒', mutate(bytes, (s) => (vmStar(s).o[7] = ['r', 0])), 'bad-star-coord')
expectReject('宿主副本星星 x 超出 [0,1] 被拒', mutate(bytes, (s) => { for (const r of s.records) if (r.t === 'Object' && r.e?.[2] === 'x') r.e[3] = 5 }), 'bad-star-coord')
expectReject('伪造 ArrayBuffer 记录被拒（KNOWN_TYPES 白名单）', mutate(bytes, (s) => s.records.push({ t: 'ArrayBuffer', f: [8] })), 'unknown-type')
expectReject('伪造 Bytes 记录被拒', mutate(bytes, (s) => s.records.push({ t: 'Bytes', v: [] })), 'unknown-type')
expectReject('新增未知对象键被拒', mutate(bytes, (s) => s.records.push({ t: 'Object', zzz: 1 })), 'unknown-key')
expectReject('新增未知标识符字符串被拒', mutate(bytes, (s) => s.records.push({ t: 'Array', v: ['buyPillsAt.example.com'] })), 'unknown-string')
expectReject('超大被拒', JSON.stringify({ pad: 'x'.repeat(MAX_SNAPSHOT_BYTES) }), 'too-large')
let bombBlocked = false
try { await gunzip(await gzip(new Uint8Array(5_000_000)), MAX_SNAPSHOT_BYTES) } catch (e) { bombBlocked = (e as Error).message === 'too-large' }
check('压缩炸弹（5MB 全零，gzip 后几 KB）解压时被截断', bombBlocked)
check('RELAY_CODE 与快照内源码全等', JSON.parse(dec(bytes)).header.sources[0].code === RELAY_CODE)

// ---- 3. 快照手术 ----
console.log('== 手术 ==')
resetLedger()
const sb = await runUntilApprove()
const info = await inspectSnapshot(sb)
check('inspect 读出 budget=100 total=80', info.vars.budget === 100 && info.vars.total === 80, `size=${info.size} gzip=${info.gzipSize} build=${info.build}`)
const forged = patchVar(sb, 'total', 1)
check('patchVar 后快照里 total=1', (await inspectSnapshot(forged)).vars.total === 1)
const tr = await resumeApproved(forged)
const tv = tr.result.ok ? (tr.result.value as { order: { total: number }; status: string }) : null
check('篡改生效：以 total=1 下单', tv?.status === 'ordered' && tv.order.total === 1 && getOrders()[0]?.total === 1, JSON.stringify(tr.result))
const key = await makeHmacKey()
const env = await signSnapshot(sb, key)
const { sig, bytes: body } = splitSigned(env)
const bad = await resumeApproved(joinSigned(sig, patchVar(body, 'total', 1)), { hmacKey: key })
check('签名后篡改被拒', !bad.result.ok && bad.result.error.kind === 'BadSignature')
const before = getOrders().length
const good = await resumeApproved(env, { hmacKey: key })
check('签名原样通过', good.result.ok && getOrders().length === before + 1)
resetLedger()
await resumeApproved(sb)
await resumeApproved(sb)
check('不开幂等：重复恢复下 2 单', getOrders().length === 2)
resetLedger()
const a = await resumeApproved(sb, { idempotency: true })
const b = await resumeApproved(sb, { idempotency: true })
check('开幂等：重复恢复只有 1 单且返回同一订单', b.orders.length === 1 && JSON.stringify(a.result) === JSON.stringify(b.result), JSON.stringify(b.result))

// ---- 4. 沙箱攻击（Node 内核；ReDoS 靠 Worker 硬超时，这里跳过）----
console.log('== 沙箱 ==')
for (const atk of ATTACKS) {
  if (atk.id === 'redos') continue
  const r = await executeSandbox(atk.code, { weather: atk.weather })
  check(`${atk.id.padEnd(11)} 预期 ${atk.expect}`, r.status === atk.expect && r.hostClean, `得到 ${r.status} ${r.ms.toFixed(0)}ms ${JSON.stringify(r.result).slice(0, 70)}`)
}
check('原型污染没有泄漏到宿主', ({} as { pwned?: unknown }).pwned === undefined)

console.log(failed ? `\n${failed} 项失败` : '\n全部通过')
;(globalThis as unknown as { process: { exit(c: number): void } }).process.exit(failed ? 1 : 0)
