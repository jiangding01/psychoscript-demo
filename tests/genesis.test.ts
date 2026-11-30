import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BASELINE, GENESIS_JSON } from '../worker/genesis.ts'
import { validateSnapshot } from '../worker/validate.ts'
import { RELAY_RUN_ID } from '../src/vm/relayProgram.ts'
import { createInitialSnapshot } from '../src/vm/relay.ts'
import { baselineOf } from '../scripts/genGenesis.ts'

const fixture = JSON.parse(readFileSync(new URL('./fixtures/browser-build.json', import.meta.url), 'utf8')) as Record<string, string>

describe('genesis 与基准', () => {
  it('build / hosts / bytecode 三项与浏览器实测一致（tests/fixtures/browser-build.json）', () => {
    assert.equal(BASELINE.build, fixture.build)
    assert.equal(BASELINE.hosts, fixture.hosts)
    assert.equal(BASELINE.bytecode, fixture.bytecode)
    assert.equal(BASELINE.sourceHash, fixture.sourceHash)
    assert.equal(BASELINE.limits, fixture.limits)
  })

  it('Node（noBuffer 预加载）现场生成的初始快照与固化的基准一致', async () => {
    assert.deepEqual(baselineOf(new TextDecoder().decode(await createInitialSnapshot())), { ...BASELINE })
  })

  it('runId 固定、limits 不带超时、genesis 自身通过校验', () => {
    assert.equal(BASELINE.runId, RELAY_RUN_ID)
    assert.equal(JSON.parse(BASELINE.limits).timeoutMs, null)
    assert.deepEqual(validateSnapshot(GENESIS_JSON), { ok: true })
  })

  it('format 由 genesis 派生：基准与 genesis 一致，format ± 1 被拒', () => {
    const snap = JSON.parse(GENESIS_JSON) as { format: number }
    assert.equal(BASELINE.format, snap.format)
    for (const f of [snap.format + 1, snap.format - 1]) {
      assert.deepEqual(validateSnapshot(JSON.stringify({ ...snap, format: f })), { ok: false, reason: 'bad-format' })
    }
  })
})
