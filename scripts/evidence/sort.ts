// 证据：VM 内 [10,9,1].sort() 的返回值。
import { Runtime } from 'psychoscript'
import { createReport } from './_report.ts'

const r = createReport('sort')
const out = await Runtime.make({ limits: { timeoutMs: 1000 } }).execute('return [10, 9, 1].sort()')
r.log(JSON.stringify(out))
r.log(out.ok ? `value = ${JSON.stringify(out.value)}` : `error = ${out.error.kind}: ${out.error.message}`)
r.save()
