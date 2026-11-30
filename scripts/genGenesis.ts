// 生成 worker/genesis.ts（初始快照）、worker/baseline.ts（基准）与 worker/knownStrings.ts。
// 用法：npm run gen:genesis（即 node --import ./scripts/noBuffer.ts scripts/genGenesis.ts）。
// 程序（src/vm/relayProgram.ts）或 psychoscript 版本变化后需重新生成；verify 会检查两份文件是否过期，
// test 会断言基准与浏览器实测（tests/fixtures/browser-build.json，由 npm run parity -- --browser 采集）一致。
import { createInitialSnapshot } from '../src/vm/relay.ts'
import { collectKnown, render as renderKnown } from './genKnown.ts'

export type Baseline = { format: number; build: string; hosts: string; bytecode: string; sourceHash: string; runId: string; limits: string }

/** 从初始快照里取出基准（format 也从快照读，升级 psychoscript 后重跑 gen:genesis 即可，不在别处写死）。 */
export const baselineOf = (json: string): Baseline => {
  const snap = JSON.parse(json) as { format: number; header: { build: string; hosts: string; runId: string; limits: unknown; sources: { hash: string; bytecode: string }[] } }
  const h = snap.header
  return { format: snap.format, build: h.build, hosts: h.hosts, bytecode: h.sources[0]!.bytecode, sourceHash: h.sources[0]!.hash, runId: h.runId, limits: JSON.stringify(h.limits) }
}

/** 初始快照；budget.activeMs 取决于当时的耗时，归零后输出才稳定（activeMs 不参与任何判定，见 A1）。 */
export const genesisJson = async (): Promise<string> => {
  const snap = JSON.parse(new TextDecoder().decode(await createInitialSnapshot())) as { header: { budget: { activeMs: number } } }
  snap.header.budget.activeMs = 0
  return JSON.stringify(snap)
}

/** worker/baseline.ts：只有基准（首页主包可以引用，不会把 genesis 快照拖进来）。 */
export const renderBaseline = (json: string): string =>
  `// 由 scripts/genGenesis.ts 生成，勿手改。\n` +
  `// BASELINE：每份上传快照的 format 与 header 都必须与它完全相等（format / build / hosts / bytecode / sourceHash / runId / limits）。\n` +
  `export const BASELINE = ${JSON.stringify(baselineOf(json), null, 2)} as const\n`

/** worker/genesis.ts：genesis 快照本身（约 7 KB，只在 VM 异步块与 Worker 里用）。 */
export const renderGenesis = (json: string): string =>
  `// 由 scripts/genGenesis.ts 生成，勿手改。\n` +
  `// GENESIS_JSON：接力链的起点（程序停在第一次 nextVisitor 上，星空为空）；DO 的血缘栈为空时它就是链头（版本 0）。\n` +
  `export { BASELINE } from './baseline.ts'\n\n` +
  `export const GENESIS_JSON = ${JSON.stringify(json)}\n`

if (process.argv[1]?.endsWith('genGenesis.ts')) {
  const { writeFileSync } = await import('node:fs')
  const json = await genesisJson()
  writeFileSync(new URL('../worker/baseline.ts', import.meta.url), renderBaseline(json))
  writeFileSync(new URL('../worker/genesis.ts', import.meta.url), renderGenesis(json))
  const k = await collectKnown()
  writeFileSync(new URL('../worker/knownStrings.ts', import.meta.url), renderKnown(k))
  console.log('genesis', json.length, 'B', JSON.stringify(baselineOf(json)))
  console.log('knownStrings: strings', k.strings.length, 'keys', k.keys.length, 'types', k.types.length)
}
