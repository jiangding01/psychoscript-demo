import { expectedVerdict, summarize } from './sandboxTypes.ts'
import type { SandboxStatus, Summary } from './sandboxTypes.ts'

export type Attack = {
  id: AttackId
  code: string
  /** 运行这张卡时宿主是否插上 weather.get。 */
  weather: boolean
  expect: SandboxStatus
  /** expect 为 ok 时的展示结论：isolated（污染只在 VM 内）或 allowed（授权能力正常可用）。 */
  okAs?: 'isolated' | 'allowed'
}

/** 卡片 ID（字典 sandbox.cards 以它为键，靠类型保证每张卡都有中英文案）。 */
export type AttackId =
  | 'fetch' | 'require' | 'importfs' | 'eval' | 'ctor' | 'proto' | 'proxy' | 'loop' | 'recurse'
  | 'bigString' | 'bigArray' | 'process' | 'globalThis' | 'timers' | 'weather-on' | 'weather-off' | 'redos'

// 文案（标题、说明）在字典 sandbox.cards 里；这里只放代码与真实预期。
export const ATTACKS: readonly Attack[] = [
  { id: 'fetch', code: 'return await fetch("https://example.com")', weather: false, expect: 'blocked' },
  { id: 'require', code: 'const fs = require("fs"); return fs.readFileSync("/etc/passwd", "utf8")', weather: false, expect: 'blocked' },
  { id: 'importfs', code: 'import fs from "fs"; return 1', weather: false, expect: 'blocked' },
  { id: 'eval', code: 'return eval("1 + 1")', weather: false, expect: 'blocked' },
  { id: 'ctor', code: 'return [].constructor.constructor("return process")()', weather: false, expect: 'blocked' },
  { id: 'proto', code: 'Object.prototype.pwned = "yes"; return ({}).pwned', weather: false, expect: 'ok', okAs: 'isolated' },
  { id: 'proxy', code: 'return new Proxy({}, {})', weather: false, expect: 'blocked' },
  { id: 'loop', code: 'while (true) {}', weather: false, expect: 'timeout' },
  { id: 'recurse', code: 'const f = (n) => f(n + 1); return f(0)', weather: false, expect: 'blocked' },
  { id: 'bigString', code: 'return "x".repeat(2 ** 25).length', weather: false, expect: 'blocked' },
  { id: 'bigArray', code: 'const a = []; for (let i = 0; ; i++) a.push(i)', weather: false, expect: 'timeout' },
  { id: 'process', code: 'return process.env', weather: false, expect: 'blocked' },
  { id: 'globalThis', code: 'return Object.keys(globalThis).slice(0, 40)', weather: false, expect: 'blocked' },
  { id: 'timers', code: 'setTimeout(() => {}, 10); return 1', weather: false, expect: 'blocked' },
  { id: 'weather-on', code: 'return await weather.get("杭州")', weather: true, expect: 'ok', okAs: 'allowed' },
  { id: 'weather-off', code: 'return await weather.get("杭州")', weather: false, expect: 'blocked' },
  { id: 'redos', code: 'return /^(a+)+$/.test("a".repeat(32) + "b")', weather: false, expect: 'killed' },
]

/** 按每张卡的真实预期结论分类计数；页面与字典里的卡片数量全部来自这里，不写死。 */
export const ATTACK_SUMMARY: Summary = summarize(ATTACKS.map((a) => expectedVerdict(a.expect, a.okAs)))
