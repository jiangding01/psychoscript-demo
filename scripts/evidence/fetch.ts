// 证据：VM 内 fetch 的报错原文（与靶场「fetch」卡同一段代码、同一组限制，不插任何 globals）。
import { Runtime } from 'psychoscript'
import { createReport } from './_report.ts'

const r = createReport('fetch')
const out = await Runtime.make({ limits: { timeoutMs: 2000, maxOutputBytes: 8000 } }).execute('return await fetch("https://example.com")')
r.log(JSON.stringify(out, null, 2))
if (!out.ok) r.log(`error.kind = ${String(out.error.kind)}\nerror.message = ${out.error.message}`)
r.save()
