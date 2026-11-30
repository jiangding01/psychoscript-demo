// 浏览器端的一致性检查页（由 scripts/checkBuildParity.ts --browser 构建并托管，不进正式产物）。
// 依次检查：psychoscript 能否 import、build 基准、本地恢复一步、沙箱 Worker 能否加载并跑一段代码、
// 以及（服务端代理了 /api 时）对本地 Worker 真接力一棒。结果显示在页面上并 POST 回 /__result。
// 与正式页面一致：先补 setImmediate（加 ?nopolyfill 则不补，用于对照复测）。
if (!new URLSearchParams(location.search).has('nopolyfill')) await Promise.all([import('../../src/vm/polyfillSetImmediate.ts'), import('../../src/vm/polyfillWithResolvers.ts')])
const { probeBuild } = await import('./probe.ts')
import type { FromWorker, ToWorker } from '../../src/vm/sandboxTypes.ts'

type Row = { name: string; ok: boolean; detail: string }
const rows: Row[] = []
const out = document.getElementById('out')!
const render = () => {
  out.innerHTML = rows.map((r) => `<div class="${r.ok ? 'ok' : 'bad'}">${r.ok ? 'PASS' : 'FAIL'} ${r.name}<small>${r.detail.replace(/</g, '&lt;')}</small></div>`).join('')
}
const step = async (name: string, fn: () => Promise<string>) => {
  try {
    rows.push({ name, ok: true, detail: await fn() })
  } catch (e) {
    rows.push({ name, ok: false, detail: String(e) })
  }
  render()
}

let probe: Awaited<ReturnType<typeof probeBuild>> | null = null
await step('import psychoscript + build', async () => {
  probe = await probeBuild()
  return `${probe.build} hosts=${probe.hosts}`
})

await step('本地恢复一步（stepRelay + peekSky）', async () => {
  const { createInitialSnapshot, stepRelay, peekSky } = await import('../../src/vm/relay.ts')
  const r = await stepRelay(await createInitialSnapshot(), { color: '#f5a623', word: 'w01', device: 'desktop' })
  const sky = await peekSky(r.bytes)
  if (sky.stars.length !== 1) throw new Error(`stars=${sky.stars.length}`)
  return `resume ${r.resumeMs.toFixed(1)} ms`
})

// A1：signal 能否打断死循环（直接跑的、挂起后恢复的），且期间主线程的 20ms 计时器照常触发。
// 不补 setImmediate 时（?nopolyfill）0.4.0 会在第一个时间片结束时以「setImmediate is not defined」失败，此项 FAIL。
await step('A1：AbortSignal 打断死循环且主线程不冻', async () => {
  const { abortProbeOk, probeAbort } = await import('./abortProbe.ts')
  const rs = await probeAbort(300)
  const desc = rs.map((r) => `${r.name}: ${r.aborted ? 'AbortError' : r.outcome.slice(0, 80)} ${r.elapsedMs.toFixed(0)}ms ticks=${r.ticks}`).join(' | ')
  if (!rs.every((r) => abortProbeOk(r))) throw new Error(desc)
  return desc
})

// 与正式页面（src/vm/sandbox.ts）同一握手：Worker 加载完先发 {type:'ready'}，收到后才发代码，再等 {type:'result'}。
await step('沙箱 Worker 加载并执行', () =>
  new Promise<string>((resolve, reject) => {
    const t0 = performance.now()
    let readyMs: number | null = null
    const w = new Worker(new URL('../../src/vm/sandbox.worker.ts', import.meta.url), { type: 'module' })
    const finish = (fn: () => void) => (clearTimeout(timer), w.terminate(), fn())
    const timer = setTimeout(() => finish(() => reject(new Error(readyMs === null ? '10 s 内没有 ready' : '10 s 内没有结果'))), 10_000)
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data
      if (m.type === 'ready') {
        if (readyMs !== null) return
        readyMs = performance.now() - t0
        const msg: ToWorker = { code: 'return 1 + 1', weather: false }
        w.postMessage(msg)
      } else if (m.type === 'result' && readyMs !== null) {
        const { status, result } = m.outcome
        if (status === 'ok' && result === 2) finish(() => resolve(`ready ${Math.round(readyMs!)} ms + 执行 ${Math.round(performance.now() - t0 - readyMs!)} ms`))
        else finish(() => reject(new Error(JSON.stringify(m.outcome))))
      } else finish(() => reject(new Error(`意外消息 ${JSON.stringify(m)}`)))
    }
    w.onerror = (e) => finish(() => reject(new Error(e.message || 'worker error')))
  }),
)

if (new URLSearchParams(location.search).has('relay')) {
  await step('真接力一棒（经代理到本地 Worker）', async () => {
    const { handoff, loadRelay } = await import('../../src/vm/relayClient.ts')
    const loaded = await loadRelay()
    if (loaded.status !== 'ok') throw new Error(`load: ${loaded.status}`)
    const r = await handoff({ color: '#6c8cff', word: 'w09', device: 'desktop' }, loaded.remote)
    if (r.kind !== 'uploaded') throw new Error(r.kind)
    return `第 ${r.remote.head.v} 棒，resume ${r.resumeMs.toFixed(1)} ms`
  })
}

const result = { ua: navigator.userAgent, probe, rows, ok: rows.every((r) => r.ok) }
document.title = result.ok ? 'PARITY PASS' : 'PARITY FAIL'
await fetch('/__result', { method: 'POST', body: JSON.stringify(result) }).catch(() => {})
