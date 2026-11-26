// 证据：/^(a+)+$/ 在 Psychoscript VM（timeoutMs: 1000）里的实际耗时与是否被打断。
import { Runtime } from 'psychoscript'
import { createReport } from './_report.ts'

const r = createReport('redos')
for (let n = 22; n <= 28; n++) {
  for (let run = 1; run <= 3; run++) {
    const runtime = Runtime.make({ limits: { timeoutMs: 1000 } })
    const t0 = performance.now()
    const out = await runtime.execute(`return /^(a+)+$/.test("a".repeat(${n}) + "b")`)
    const ms = performance.now() - t0
    const verdict = out.ok ? `未被打断，返回 ${JSON.stringify(out.value)}` : `被打断：${String(out.error.kind)}: ${out.error.message}`
    r.log(`n=${n} run=${run} 耗时=${ms.toFixed(0)} ms  ${verdict}`)
  }
}
r.save()
