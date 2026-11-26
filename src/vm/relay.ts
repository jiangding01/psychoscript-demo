import { Host, Runtime, fromBytes, toBytes } from 'psychoscript'
import type { Snapshot } from 'psychoscript'
import { parseReport } from './report.ts'
import type { Report } from './report.ts'
import { RELAY_CODE, RELAY_RUN_ID } from './relayProgram.ts'

export { gzip, gunzip } from './gzip.ts'
export type { Report, Star } from './report.ts'

export type Device = 'mobile' | 'desktop'
export type Visitor = { color: string; word: string; device: Device }

type Mode = { kind: 'init' } | { kind: 'step'; visitor: Visitor } | { kind: 'peek' }

/** 快照里的数据不合规（星空形状不对等）：按「恢复失败」处理。 */
const badReport = () => Object.assign(new Error('relay program handed over malformed data'), { name: 'RelayDataError' })

// 在 nextVisitor 上停住：init 不交付访客；step 交付一次访客；peek 只读取程序此刻传出的星空。
// 限制用 limits: {}（不设快照内置超时，见 docs/tech-plan.md A1）：超时由调用方经 signal 控制，
// 被打断时 run 以 AbortError reject，原样抛给调用方。
const runOnce = async (bytes: Uint8Array | null, mode: Mode, signal?: AbortSignal) => {
  let parked!: () => void
  const parkedP = new Promise<void>((r) => (parked = r))
  let delivered = false
  let report: unknown = null
  let sawSky: unknown = null
  const runtime = Runtime.make({
    limits: {},
    globals: () => ({
      nextVisitor: Host.fn(
        ([sky]) => {
          if (mode.kind === 'step' && !delivered) {
            delivered = true
            return mode.visitor
          }
          sawSky = sky
          parked()
          return new Promise(() => {})
        },
        { type: 'async', idempotent: true },
      ),
      report: Host.fn(([r]) => {
        report = r
      }),
    }),
  })
  const program = bytes ? runtime.resume(fromBytes(bytes) as Snapshot) : runtime.program(RELAY_CODE, { runId: RELAY_RUN_ID })
  const t0 = performance.now()
  const running = program.run({ signal })
  const ended = await Promise.race([parkedP.then(() => null), running])
  if (ended) throw new Error('relay program ended: ' + JSON.stringify(ended).slice(0, 300))
  const outcome = await program.suspend()
  await running
  if (!('state' in outcome)) throw new Error('program finished instead of suspending')
  const out = toBytes(outcome.state)
  return { bytes: out, ms: performance.now() - t0, report, sawSky }
}

/** 生成第一份快照（程序停在第一次 nextVisitor 上，星空为空）。只在构建期（scripts/genGenesis.ts）与测试里用。 */
export const createInitialSnapshot = async (): Promise<Uint8Array> => (await runOnce(null, { kind: 'init' })).bytes

/** 交付一位访客并跑到下一次停住，返回新快照与星空报告。 */
export const stepRelay = async (
  bytes: Uint8Array,
  visitor: Visitor,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; report: Report; resumeMs: number }> => {
  const r = await runOnce(bytes, { kind: 'step', visitor }, signal)
  const report = parseReport(r.report)
  if (!report) throw badReport()
  return { bytes: r.bytes, report, resumeMs: r.ms }
}

/** 只恢复、不交付访客，拿到当前星空；产生的新快照直接丢弃，不改变原快照。 */
export const peekSky = async (bytes: Uint8Array, signal?: AbortSignal): Promise<Report> => {
  const r = await runOnce(bytes, { kind: 'peek' }, signal)
  const report = parseReport(r.sawSky)
  if (!report) throw badReport()
  return report
}
