// 证据：购物助理跑到 await approve() 挂起后的快照体积 / 记录数 / header。
// 浏览器口径：node --import ./scripts/noBuffer.ts scripts/evidence/surgery.ts；Node 口径：node scripts/evidence/surgery.ts
import { inspectSnapshot, runUntilApprove } from '../../src/vm/surgery.ts'
import { createReport } from './_report.ts'

const noBuffer = process.execArgv.some((a) => a.includes('noBuffer'))
const r = createReport(noBuffer ? 'surgery-browser' : 'surgery-node')
r.log(`口径: ${noBuffer ? '浏览器（预加载 noBuffer.ts）' : 'Node（有 Buffer）'}`)
const bytes = await runUntilApprove()
const i = await inspectSnapshot(bytes)
r.log(`toBytes 字节数: ${i.size}`)
r.log(`gzip 字节数: ${i.gzipSize}`)
r.log(`records 条数: ${i.recordCount}`)
r.log(`format: ${i.format}`)
r.log(`header.build: ${i.build}`)
r.log(`header.hosts: ${i.hosts}`)
r.log(`vars: ${JSON.stringify(i.vars)}`)
r.save()
