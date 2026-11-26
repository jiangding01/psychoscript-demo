// 证据：接力程序在 120 颗星时的快照原始/gzip 字节数与恢复耗时。
// 运行：node --import ./scripts/noBuffer.ts scripts/evidence/relay.ts（需与创世快照同 build，故用浏览器口径）
import { GENESIS_JSON } from '../../worker/genesis.ts'
import { COLORS, DEVICES, WORDS } from '../../src/vm/choices.ts'
import { gzip } from '../../src/vm/gzip.ts'
import { stepRelay } from '../../src/vm/relay.ts'
import { createReport } from './_report.ts'

const r = createReport('relay')
const visitor = (i: number) => ({ color: COLORS[i % COLORS.length]!, word: WORDS[i % WORDS.length]!, device: DEVICES[i % 2]! })
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]!

let bytes: Uint8Array = new TextEncoder().encode(GENESIS_JSON)
r.log(`初始快照: ${bytes.length} B`)
const stepMs: number[] = []
for (let i = 1; i <= 120; i++) {
  const s = await stepRelay(bytes, visitor(i))
  bytes = s.bytes
  stepMs.push(s.resumeMs)
  if ([10, 100, 120].includes(i)) r.log(`第 ${i} 步: ${bytes.length} B, gzip ${(await gzip(bytes)).length} B, 星星 ${s.report.stars.length}`)
}
r.log(`120 步后快照: 原始 ${bytes.length} B, gzip ${(await gzip(bytes)).length} B`)
r.log(`120 步累计（含增长期）恢复耗时: p50 ${pct(stepMs, 0.5).toFixed(2)} ms, p90 ${pct(stepMs, 0.9).toFixed(2)} ms`)

// 在 120 星的快照上反复恢复 + 跑一步（丢弃新快照），前 5 次视为预热不计入
const ms: number[] = []
for (let i = 0; i < 55; i++) {
  const s = await stepRelay(bytes, visitor(i))
  if (i >= 5) ms.push(s.resumeMs)
}
r.log(`120 星快照上恢复+跑一步（50 次，暖启动）: p50 ${pct(ms, 0.5).toFixed(2)} ms, p90 ${pct(ms, 0.9).toFixed(2)} ms, max ${Math.max(...ms).toFixed(2)} ms`)
r.save()
