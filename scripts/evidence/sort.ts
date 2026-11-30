// 证据：VM 内默认 sort 的行为（纯数字、对象数组无比较函数、对象数组有比较函数）。
import { Runtime } from 'psychoscript'
import { createReport } from './_report.ts'

const r = createReport('sort')
// 0.4.0 起：纯数字按数值排；对象数组不带比较函数会抛 TypeError；带比较函数正常。
for (const src of ['return [10, 9, 1].sort()', 'return [{ a: 2 }, { a: 1 }].sort()', 'return [{ a: 2 }, { a: 1 }].sort((x, y) => x.a - y.a)']) {
  const out = await Runtime.make({ limits: { timeoutMs: 1000 } }).execute(src)
  r.log(src)
  r.log(out.ok ? `  value = ${JSON.stringify(out.value)}` : `  error = ${out.error.kind}: ${out.error.message}`)
}
r.save()
