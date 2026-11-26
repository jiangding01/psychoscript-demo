import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { abortProbeOk, probeAbort } from '../scripts/parity/abortProbe.ts'

// A1：AbortSignal 在 VM 时间片之间打断 while(true){}，期间事件循环照常让出。浏览器同项检查见 scripts/parity/page.ts。
describe('A1：signal 打断死循环', () => {
  it('直接跑的、挂起后恢复的死循环都在 300ms 左右以 AbortError（cause 为 TimeoutError）结束，计时器至少触发过一次', async () => {
    const rs = await probeAbort(300)
    for (const r of rs) assert.ok(abortProbeOk(r, 300, 1), JSON.stringify(r))
  })
})
