// 记录类型白名单：records[i].t 必须在 KNOWN_TYPES 里。KNOWN_STRINGS 混有全局名（如 ArrayBuffer、Uint8Array），
// 只靠它判断 t 时，伪造的宿主对象记录可能混过去。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { GENESIS_JSON } from '../worker/genesis.ts'
import { KNOWN_STRINGS, KNOWN_TYPES } from '../worker/knownStrings.ts'
import { validateSnapshot } from '../worker/validate.ts'

type Snap = { records: unknown[] }
const forge = (f: (s: Snap) => void) => {
  const s = JSON.parse(GENESIS_JSON) as Snap
  f(s)
  return JSON.stringify(s)
}
const rejected = (text: string) => validateSnapshot(text)

describe('快照校验：记录类型白名单', () => {
  it('白名单来自真实快照：含 VM 对象与宿主副本，不含全局名', () => {
    for (const t of ['Vm', 'Obj', 'Object', 'Arr', 'Array', 'Frame']) assert.ok(KNOWN_TYPES.has(t), t)
    // 这几个名字在 KNOWN_STRINGS 里（全局名），但不是合法的记录类型。
    for (const t of ['ArrayBuffer', 'Uint8Array', 'TextDecoder']) {
      assert.ok(KNOWN_STRINGS.has(t), `${t} 应是已知字符串`)
      assert.ok(!KNOWN_TYPES.has(t), `${t} 不应是记录类型`)
    }
  })

  it('genesis 通过', () => {
    assert.deepEqual(validateSnapshot(GENESIS_JSON), { ok: true })
  })

  it('追加伪造的 ArrayBuffer 记录被拒', () => {
    assert.deepEqual(rejected(forge((s) => s.records.push({ t: 'ArrayBuffer', f: [8] }))), { ok: false, reason: 'unknown-type' })
  })

  it('把已有记录改成 Bytes / Uint8Array 被拒', () => {
    for (const t of ['Bytes', 'Uint8Array']) {
      const text = forge((s) => {
        const i = s.records.findIndex((r) => (r as { t: string }).t === 'Array')
        s.records[i] = { t, v: [] }
      })
      assert.deepEqual(rejected(text), { ok: false, reason: 'unknown-type' }, t)
    }
  })

  it('缺 t、t 非字符串、记录不是对象都被拒', () => {
    for (const bad of [{ v: [] }, { t: 1, v: [] }, ['Array'], 'Array', null]) {
      assert.deepEqual(rejected(forge((s) => s.records.push(bad))), { ok: false, reason: 'unknown-type' }, JSON.stringify(bad))
    }
  })
})
