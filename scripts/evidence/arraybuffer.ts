// 证据：psychoscript 0.4.0 新增的 ArrayBuffer 在 VM 内做大分配时的行为（与靶场同一组限制：timeoutMs 1000、maxOutputBytes 8000）。
// 单次分配上限是 MAX_ARRAY_LENGTH（dist/runtime/limits.js:7，10,000,000 字节），VM 不设累计分配上限，只受 timeoutMs 和宿主内存约束。
// 运行：node --import ./scripts/noBuffer.ts scripts/evidence/arraybuffer.ts（浏览器口径，没有 Buffer 全局）
import { Runtime } from 'psychoscript'
import { createReport } from './_report.ts'

const r = createReport('arraybuffer')
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`

const cases: [label: string, code: string][] = [
  ['new ArrayBuffer(0)', 'return new ArrayBuffer(0).byteLength'],
  ['new ArrayBuffer(2**20)（1 MiB）', 'return new ArrayBuffer(2**20).byteLength'],
  ['new ArrayBuffer(10_000_000)（等于上限）', 'return new ArrayBuffer(10_000_000).byteLength'],
  ['new ArrayBuffer(10_000_001)（上限 + 1）', 'return new ArrayBuffer(10_000_001).byteLength'],
  ['new ArrayBuffer(2**24)（16 MiB）', 'return new ArrayBuffer(2**24).byteLength'],
  ['new ArrayBuffer(2**31)（2 GiB）', 'return new ArrayBuffer(2**31).byteLength'],
  ['new ArrayBuffer(2**53)', 'return new ArrayBuffer(2**53).byteLength'],
  ['new ArrayBuffer(-1)', 'return new ArrayBuffer(-1).byteLength'],
  ['可变长 { maxByteLength }', 'return new ArrayBuffer(8, { maxByteLength: 16 }).byteLength'],
  ['new Uint8Array(2**31)', 'return new Uint8Array(2**31).length'],
  ['循环分配 1 MiB × 2000（累计约 2 GiB）', 'const keep = []; for (let i = 0; i < 2000; i++) keep.push(new ArrayBuffer(2**20)); return keep.length'],
  ['循环分配 10_000_000 B × 300（累计约 3 GB）', 'const keep = []; for (let i = 0; i < 300; i++) keep.push(new ArrayBuffer(10_000_000)); return keep.length'],
  // 只分配不写入时操作系统按需给页，rss 基本不涨；写满一遍才真正提交内存（macOS 会压缩内容相同的页，rss 仍可能偏低）。
  // 各用例在同一进程里依次跑、中间不强制 GC，arrayBuffers 的前值可能含上一例尚未回收的内存。
  ['分配并写满 10_000_000 B × 100（累计约 1 GB）', 'const keep = []; for (let i = 0; i < 100; i++) { const b = new Uint8Array(10_000_000); b.fill(1); keep.push(b) } return keep.length'],
]

for (const [label, code] of cases) {
  const runtime = Runtime.make({ limits: { timeoutMs: 1000, maxOutputBytes: 8000 } })
  const before = process.memoryUsage()
  const t0 = performance.now()
  const out = await runtime.execute(code)
  const ms = performance.now() - t0
  const after = process.memoryUsage()
  const verdict = out.ok ? `ok，返回 ${JSON.stringify(out.value)}` : `${String(out.error.kind)}: ${out.error.message}`
  r.log(`${label}\n  代码: ${code}\n  结果: ${verdict}\n  耗时 ${ms.toFixed(0)} ms；宿主 arrayBuffers ${mb(before.arrayBuffers)} → ${mb(after.arrayBuffers)}，rss ${mb(before.rss)} → ${mb(after.rss)}`)
}
r.save()
