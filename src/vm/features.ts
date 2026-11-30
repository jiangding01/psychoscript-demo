// 恢复快照前的特性检测：旧浏览器缺这些 API 时，恢复会抛 TypeError / ReferenceError，
// 若不先检测，会被误判为「快照坏了」并上报。缺任何一项 → 归为 incompatible（只读、不上报、不上传）。
//
// 清单来源（psychoscript 0.4.0 源码与本项目代码里宿主侧实际调用的 API；升级时按 README「升级步骤」重新审计）：
// - Promise.withResolvers：上游 runtime/execute.ts（startProgram / run 的计时）——main.tsx 已 polyfill，这里仍检测
// - Object.hasOwn：上游 runtime/modules.ts、snapshot/codec.ts、runtime/extensions.ts；本项目 report.ts、format.ts
// - AbortSignal.any / AbortSignal.timeout：本项目 relayClient.runChecked
// - CompressionStream / DecompressionStream：本项目 gzip.ts（快照传输）
// - TextEncoder / TextDecoder：快照编解码
// - setImmediate：上游 runtime/driver.ts 让出时间片——main.tsx 已 polyfill，这里仍检测
// - Array.prototype.at：本项目 Sky / relayCore
// 0.4.0 相对 0.3.0 新增的宿主调用（对比两版 dist 的方法调用、静态成员与 new 构造，只有下面几项；都是 ES2015，
// 有 CompressionStream 的浏览器必然具备，列入是为了让审计结论可检验，不会额外排除浏览器）：
// - DataView（setFloat64 / getUint32）：dist/stdlib/array.js:100-104，模块求值时即创建，数组默认 sort 的数值键
// - ArrayBuffer 构造与 ArrayBuffer.prototype.slice：dist/stdlib/typed-array.js:56、:76；dist/runtime/objects.js:736；
//   dist/stdlib/web.js:31（宿主副本复制内存）
// 程序内才会用到的 replaceAll / isWellFormed / toReversed 等由 VM 的标准库按需调用，接力程序不用，不列入。

type Probe = [name: string, ok: (g: Record<string, unknown>) => boolean]

const fn = (v: unknown) => typeof v === 'function'
const get = (o: unknown, k: string): unknown => (o != null ? (o as Record<string, unknown>)[k] : undefined)

export const REQUIRED_FEATURES: readonly Probe[] = [
  ['Promise.withResolvers', (g) => fn(get(g.Promise, 'withResolvers'))],
  ['Object.hasOwn', (g) => fn(get(g.Object, 'hasOwn'))],
  ['AbortSignal.any', (g) => fn(get(g.AbortSignal, 'any'))],
  ['AbortSignal.timeout', (g) => fn(get(g.AbortSignal, 'timeout'))],
  ['CompressionStream', (g) => fn(g.CompressionStream)],
  ['DecompressionStream', (g) => fn(g.DecompressionStream)],
  ['TextEncoder', (g) => fn(g.TextEncoder)],
  ['TextDecoder', (g) => fn(g.TextDecoder)],
  ['setImmediate', (g) => fn(g.setImmediate)],
  ['Array.prototype.at', (g) => fn(get(get(g.Array, 'prototype'), 'at'))],
  ['DataView.prototype.setFloat64', (g) => fn(get(get(g.DataView, 'prototype'), 'setFloat64'))],
  ['ArrayBuffer.prototype.slice', (g) => fn(get(get(g.ArrayBuffer, 'prototype'), 'slice'))],
]

/** 缺失的特性名；为空表示可以恢复。g 可注入（测试）。 */
export const missingFeatures = (g: Record<string, unknown> = globalThis as unknown as Record<string, unknown>): string[] =>
  REQUIRED_FEATURES.filter(([, ok]) => {
    try {
      return !ok(g)
    } catch {
      return true
    }
  }).map(([name]) => name)
