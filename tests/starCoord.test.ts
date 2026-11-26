// 回归：篡改 VM 快照里「非首颗」星星的坐标（t = Obj 的属性三元组 o），validate.ts 必须拒绝（bad-star-coord）。
// 只改 VM 内那份（程序真正读写的），不动宿主副本（t = Object 的 e），确保拦下它的是对 o 的扫描。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { GENESIS_JSON } from '../worker/genesis.ts'
import { validateSnapshot } from '../worker/validate.ts'
import { COLORS, DEVICES, WORDS } from '../src/vm/choices.ts'
import { stepRelay } from '../src/vm/relay.ts'

type Rec = { t?: string; o?: unknown[] }
type Snap = { records: Rec[] }

/** VM 内的星星对象：属性表 o 是 [键, 值, 标志…]，星星以 x 开头（o[3] === 'x'），按 records 顺序排列。 */
const vmStars = (s: Snap) => s.records.filter((r) => r.t === 'Obj' && r.o?.[3] === 'x')
const coordIndex = (o: unknown[], key: 'x' | 'y') => {
  for (let i = 0; i + 1 < o.length; i += 3) if (o[i] === key) return i + 1
  return -1
}

describe('快照校验：VM 内非首颗星星的坐标', async () => {
  let bytes: Uint8Array = new TextEncoder().encode(GENESIS_JSON)
  for (let i = 0; i < 3; i++) {
    bytes = (await stepRelay(bytes, { color: COLORS[i % COLORS.length]!, word: WORDS[i % WORDS.length]!, device: DEVICES[i % 2]! })).bytes
  }
  const text = new TextDecoder().decode(bytes)
  const tamper = (key: 'x' | 'y', value: unknown) => {
    const s = JSON.parse(text) as Snap
    const stars = vmStars(s)
    assert.ok(stars.length >= 2, `至少要有 2 颗 VM 内星星，实际 ${stars.length}`)
    const o = stars[stars.length - 1]!.o!
    const i = coordIndex(o, key)
    assert.ok(i > 0, `星星上找不到 ${key}`)
    o[i] = value
    return JSON.stringify(s)
  }

  it('未篡改的快照通过', () => {
    assert.deepEqual(validateSnapshot(text), { ok: true })
  })

  it('非首颗星星 x 超出 [0,1] 被拒', () => {
    assert.deepEqual(validateSnapshot(tamper('x', 5)), { ok: false, reason: 'bad-star-coord' })
  })

  it('非首颗星星 y 改成负数被拒', () => {
    assert.deepEqual(validateSnapshot(tamper('y', -0.5)), { ok: false, reason: 'bad-star-coord' })
  })
})
