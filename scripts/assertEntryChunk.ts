// 构建产物断言：首页入口块不能含 psychoscript 运行时与 genesis 快照（它们应在接力的异步块里），并打印入口块 gzip 大小。
// 用法：node scripts/assertEntryChunk.ts [dist/client]（npm run build 末尾自动执行）。
import { readFileSync } from 'node:fs'
import { gzip } from '../src/vm/gzip.ts'
import { BASELINE } from '../worker/baseline.ts'

const RUNTIME_SIGNATURE = 'Maximum BigInt size exceeded'
/**
 * genesis 快照开头在产物里的样子：快照 JSON 以 `{"format":N,"header"` 开头，打进 JS 后通常是带反斜杠转义的字符串字面量。
 * N 取自基准（随 gen:genesis 更新），不写死，否则升级 psychoscript 后签名永远匹配不到、这道断言形同虚设。
 */
export const genesisSignatures = (format: number = BASELINE.format): string[] => {
  const raw = `{"format":${format},"header"`
  return [raw, JSON.stringify(raw).slice(1, -1)]
}
/** 入口块 gzip 上限（0.3.0 时约 96 KB，主要是中英两份字典；超了说明有重模块被静态引入）。 */
const MAX_GZIP = 100 * 1024

export const checkEntry = (src: string): string[] => {
  const problems: string[] = []
  if (src.includes(RUNTIME_SIGNATURE)) problems.push('入口块含 psychoscript 运行时（应只在异步块里）')
  if (genesisSignatures().some((sig) => src.includes(sig))) problems.push('入口块含 genesis 快照（应只在异步块里）')
  return problems
}

if (process.argv[1]?.endsWith('assertEntryChunk.ts')) {
  const dir = process.argv[2] ?? 'dist/client'
  const html = readFileSync(`${dir}/index.html`, 'utf8')
  const m = /<script[^>]+type="module"[^>]+src="\/?([^"]+)"/.exec(html)
  if (!m) {
    console.error('assertEntryChunk：index.html 里没找到入口脚本')
    process.exit(1)
  }
  const file = `${dir}/${m[1]}`
  const src = readFileSync(file, 'utf8')
  const gz = (await gzip(new TextEncoder().encode(src))).length
  const problems = checkEntry(src)
  if (gz > MAX_GZIP) problems.push(`入口块 gzip ${(gz / 1024).toFixed(1)} KB 超过 ${MAX_GZIP / 1024} KB`)
  if (problems.length) {
    for (const p of problems) console.error('FAIL ', p)
    process.exit(1)
  }
  console.log(`assertEntryChunk：${file} 不含运行时与 genesis，gzip ${(gz / 1024).toFixed(1)} KB`)
}
