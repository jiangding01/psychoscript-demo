// 入口块断言的签名随基准 format 派生：签名必须能在 genesis 快照（原文与转义后的产物写法）里找到，否则断言会永远通过。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { checkEntry, genesisSignatures } from '../scripts/assertEntryChunk.ts'
import { BASELINE, GENESIS_JSON } from '../worker/genesis.ts'

describe('assertEntryChunk 签名', () => {
  it('签名由 BASELINE.format 拼出，genesis 原文能匹配到', () => {
    const [raw, escaped] = genesisSignatures()
    assert.ok(raw!.includes(`"format":${BASELINE.format},`))
    assert.ok(GENESIS_JSON.includes(raw!))
    // 打进 JS 产物后是字符串字面量（引号带反斜杠），与 worker/genesis.ts 源码里的写法相同。
    assert.ok(JSON.stringify(GENESIS_JSON).includes(escaped!))
  })

  it('含 genesis 的块被判出问题，不含的放行；其他 format 号不误判', () => {
    assert.equal(checkEntry(`const g = ${JSON.stringify(GENESIS_JSON)}`).length, 1)
    assert.equal(checkEntry(`const g = '${GENESIS_JSON}'`).length, 1)
    assert.deepEqual(checkEntry('console.log("hello")'), [])
    assert.deepEqual(checkEntry(`const g = ${JSON.stringify(GENESIS_JSON.replace(`"format":${BASELINE.format},`, `"format":${BASELINE.format + 1},`))}`), [])
  })
})
