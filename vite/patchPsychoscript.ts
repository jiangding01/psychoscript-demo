// Safari 补丁：psychoscript 0.3.0 / 0.4.0 的 dist/runtime/limits.js（两版逐字相同） 在模块求值时计算 `1n << BigInt(1 << 20)`，
// Safari（JavaScriptCore）的 BigInt 上限约 2^20 位，这一行直接抛 RangeError，整个运行时加载失败。
// 这里在 load 钩子里定点替换：不再预先构造 2^(2^20)，改为「绝对值右移 2^20 位后为 0」，与原判定严格等价：
//   原：v < 2^N && v > -2^N  ⇔  |v| < 2^N  ⇔  (|v| >> N) === 0n
// 找不到原文（上游改了实现）时直接报错，不静默放过；产物里是否还有原式由 scripts/assertPatched.ts 再兜一层。
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/** 产物里用来确认补丁生效的标记（对象键名，压缩后仍保留）。 */
export const PATCH_MARKER = 'psychoscriptSafariPatch'

const TARGET = /[\\/]psychoscript[\\/]dist[\\/]runtime[\\/]limits\.js$/

const RULES: { name: string; re: RegExp; to: string }[] = [
  { name: 'bigintBound', re: /const bigintBound\s*=\s*1n\s*<<\s*BigInt\(\s*MAX_BIGINT_BITS\s*\)\s*;?/g, to: '' },
  { name: 'negativeBigintBound', re: /const negativeBigintBound\s*=\s*-\s*bigintBound\s*;?/g, to: '' },
  {
    name: 'fitsBigIntSize',
    re: /export const fitsBigIntSize\s*=\s*\(\s*value\s*\)\s*=>\s*value\s*<\s*bigintBound\s*&&\s*value\s*>\s*negativeBigintBound\s*;?/g,
    to:
      'export const fitsBigIntSize = Object.assign(' +
      '(value) => ((value < 0n ? -value : value) >> BigInt(MAX_BIGINT_BITS)) === 0n, ' +
      `{ ${PATCH_MARKER}: 1 });`,
  },
]

/** 对 limits.js 原文做替换；每条规则必须恰好命中一次，否则抛错。 */
export const patchLimitsSource = (src: string): string => {
  let out = src
  for (const r of RULES) {
    const hits = out.match(r.re)?.length ?? 0
    if (hits !== 1) {
      throw new Error(
        `[patch-psychoscript] limits.js 中「${r.name}」命中 ${hits} 次（应为 1 次）：psychoscript 上游实现已变化，Safari 补丁需要重新核对。`,
      )
    }
    out = out.replace(r.re, r.to)
  }
  if (/bigintBound/.test(out)) throw new Error('[patch-psychoscript] 替换后仍引用 bigintBound，补丁不完整。')
  return out
}

/** Vite 插件：同时注册到 plugins 与 worker.plugins。 */
export const patchPsychoscript = (): Plugin => ({
  name: 'patch-psychoscript-safari',
  enforce: 'pre',
  load(id) {
    const file = id.split('?')[0]!
    if (!TARGET.test(file)) return null
    return patchLimitsSource(readFileSync(file, 'utf8'))
  },
})
