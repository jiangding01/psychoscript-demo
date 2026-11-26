import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  COOLDOWN_MS, RATE_LIMIT, RATE_WINDOW_MS, REPORTS_TO_ROLLBACK, STACK_SIZE, TABLE_CAP,
  applyPost, applyReport, checkPost, emptyChain, headV, parentV, takeToken,
} from '../worker/relayCore.ts'
import type { Chain, Hits } from '../worker/relayCore.ts'
import { ipPrefix } from '../worker/prefix.ts'
import { parseVersion, readCapped } from '../worker/http.ts'

const T0 = 1_700_000_000_000
const up = (prefix: string) => ({ prefix, device: 'mobile' as const, colo: 'HKG', bytes: 50_000, gzBytes: 7_000 })

/** 依次由 prefixes 各接一棒（每次都接链头）。 */
const build = (...prefixes: string[]): Chain =>
  prefixes.reduce((c, p, i) => {
    assert.equal(checkPost(c, p, headV(c), T0 + i), 'ok')
    return applyPost(c, up(p), T0 + i).chain
  }, emptyChain())

describe('血缘栈：只能接链头、禁止自接', () => {
  it('空栈时链头是 genesis（0），没有父快照', () => {
    const c = emptyChain()
    assert.equal(headV(c), 0)
    assert.equal(parentV(c), null)
    assert.equal(checkPost(c, '1.1.1.1', 0, T0), 'ok')
  })

  it('接一棒后：新版本为 1、父快照是 genesis；再接一棒父快照为 1', () => {
    const c1 = build('1.1.1.1')
    assert.equal(headV(c1), 1)
    assert.equal(parentV(c1), 0)
    assert.equal(c1.stack[0]!.parent, 0)
    const c2 = build('1.1.1.1', '2.2.2.2')
    assert.equal(headV(c2), 2)
    assert.equal(parentV(c2), 1)
  })

  it('parent ≠ 链头被拒（conflict），genesis 只在栈空时可作 parent', () => {
    const c = build('1.1.1.1', '2.2.2.2')
    assert.equal(checkPost(c, '3.3.3.3', 1, T0), 'conflict')
    assert.equal(checkPost(c, '3.3.3.3', 0, T0), 'conflict')
    assert.equal(checkPost(c, '3.3.3.3', 99, T0), 'conflict')
    assert.equal(checkPost(c, '3.3.3.3', 2, T0), 'ok')
  })

  it('上传者前缀等于链头上传者前缀 → self-extend', () => {
    const c = build('1.1.1.1')
    assert.equal(checkPost(c, '1.1.1.1', 1, T0), 'self-extend')
  })

  it(`栈只留 ${STACK_SIZE} 份，最旧的被丢弃并返回其版本号`, () => {
    const ps = Array.from({ length: STACK_SIZE }, (_, i) => `10.0.0.${i % 2}`)
    const c = build(...ps)
    assert.equal(c.stack.length, STACK_SIZE)
    const r = applyPost(c, up('10.0.0.9'), T0 + 100)
    assert.equal(r.chain.stack.length, STACK_SIZE)
    assert.deepEqual(r.evicted, [1])
    assert.equal(r.chain.stack[0]!.v, 2)
  })
})

describe('失败上报与回滚', () => {
  const bad = build('1.1.1.1', '2.2.2.2') // 链头 2 由 2.2.2.2 上传，父快照 1

  it('1 个前缀上报：记录但不回滚', () => {
    const r = applyReport(bad, '3.3.3.3', 2, T0)
    assert.equal(r.outcome, 'recorded')
    assert.equal(headV(r.chain), 2)
  })

  it(`${REPORTS_TO_ROLLBACK} 个不同前缀上报：链头出栈，回到父快照且父快照完好`, () => {
    const r1 = applyReport(bad, '3.3.3.3', 2, T0)
    const r2 = applyReport(r1.chain, '4.4.4.4', 2, T0 + 1)
    assert.equal(r2.outcome, 'rolled-back')
    assert.equal(r2.removed, 2)
    assert.equal(headV(r2.chain), 1)
    assert.deepEqual(r2.chain.stack[0], bad.stack[0])
    assert.equal(r2.chain.history.find((h) => h.n === 2)?.rolledBack, true)
    assert.equal(r2.chain.seq, 2, 'seq 不回退，下一棒是 3，不复用 2')
    assert.equal(applyPost(r2.chain, up('5.5.5.5'), T0 + 2).v, 3)
  })

  it('同一前缀重复上报不计数', () => {
    const r1 = applyReport(bad, '3.3.3.3', 2, T0)
    const r2 = applyReport(r1.chain, '3.3.3.3', 2, T0)
    assert.equal(r2.outcome, 'duplicate')
    assert.equal(headV(r2.chain), 2)
  })

  it('上传者自己上报不计数', () => {
    const r = applyReport(bad, '2.2.2.2', 2, T0)
    assert.equal(r.outcome, 'uploader')
    assert.deepEqual(r.chain, bad)
    const r2 = applyReport(applyReport(bad, '3.3.3.3', 2, T0).chain, '2.2.2.2', 2, T0)
    assert.equal(headV(r2.chain), 2)
  })

  it('上报的不是链头（stale）或链头是 genesis：忽略', () => {
    assert.equal(applyReport(bad, '3.3.3.3', 1, T0).outcome, 'stale')
    assert.equal(applyReport(emptyChain(), '3.3.3.3', 0, T0).outcome, 'genesis')
  })

  it('回滚后上传者前缀冷却 24 小时：不能 POST，上报也不计数；过期后恢复', () => {
    const rolled = applyReport(applyReport(bad, '3.3.3.3', 2, T0).chain, '4.4.4.4', 2, T0).chain
    assert.equal(checkPost(rolled, '2.2.2.2', headV(rolled), T0 + 1), 'cooldown')
    assert.equal(checkPost(rolled, '2.2.2.2', headV(rolled), T0 + COOLDOWN_MS - 1), 'cooldown')
    // 冷却中的前缀对新链头的上报不计数
    const next = applyPost(rolled, up('5.5.5.5'), T0 + 10).chain
    assert.equal(applyReport(next, '2.2.2.2', headV(next), T0 + 11).outcome, 'cooldown')
    assert.equal(checkPost(rolled, '2.2.2.2', headV(rolled), T0 + COOLDOWN_MS), 'ok')
  })

  it('单来源最多造成一次回滚：冷却期间它的上传被拒', () => {
    let c = build('9.9.9.9', '2.2.2.2')
    c = applyReport(applyReport(c, '3.3.3.3', 2, T0).chain, '4.4.4.4', 2, T0).chain
    assert.equal(checkPost(c, '2.2.2.2', headV(c), T0 + 5), 'cooldown')
  })

  it('连续回滚到栈空：链头回到 genesis（0）', () => {
    let c = build('1.1.1.1', '2.2.2.2')
    for (const v of [2, 1]) c = applyReport(applyReport(c, '7.7.7.7', v, T0).chain, '8.8.8.8', v, T0).chain
    assert.equal(c.stack.length, 0)
    assert.equal(headV(c), 0)
    assert.equal(parentV(c), null)
    assert.equal(checkPost(c, '7.7.7.7', 0, T0), 'ok')
  })
})

describe('限流', () => {
  it(`每前缀每分钟 ${RATE_LIMIT} 次，窗口过去后恢复`, () => {
    const hits: Hits = new Map()
    const c = emptyChain()
    for (let i = 0; i < RATE_LIMIT; i++) assert.equal(takeToken(hits, c, '1.1.1.1', T0 + i), 'ok')
    assert.equal(takeToken(hits, c, '1.1.1.1', T0 + 20), 'limited')
    assert.equal(takeToken(hits, c, '2.2.2.2', T0 + 20), 'ok')
    assert.equal(takeToken(hits, c, '1.1.1.1', T0 + RATE_WINDOW_MS + 10), 'ok')
  })

  it('按 /56 聚合：同一 /56 下不同地址、不同 /64 共用额度', () => {
    const hits: Hits = new Map()
    const c = emptyChain()
    for (let i = 0; i < RATE_LIMIT; i++) assert.equal(takeToken(hits, c, ipPrefix(`2001:db8:1:${(i + 1).toString(16)}::${i + 1}`), T0), 'ok')
    assert.equal(takeToken(hits, c, ipPrefix('2001:db8:1:ff:ffff:ffff:ffff:ffff'), T0), 'limited')
    assert.equal(takeToken(hits, c, ipPrefix('2001:db8:1:100::1'), T0), 'ok')
  })

  it(`表满（${TABLE_CAP}）：先清过期项；仍满则拒绝新前缀，已有前缀不受影响；冷却表计入上限`, () => {
    const hits: Hits = new Map()
    const c = emptyChain()
    for (let i = 0; i < TABLE_CAP; i++) hits.set(`p${i}`, [T0])
    assert.equal(takeToken(hits, c, 'new', T0 + 1), 'full')
    assert.equal(takeToken(hits, c, 'p1', T0 + 1), 'ok')
    assert.equal(takeToken(hits, c, 'new', T0 + RATE_WINDOW_MS + 5), 'ok', '过期项被清掉后有空位')
    assert.ok(hits.size < TABLE_CAP)
    const h2: Hits = new Map()
    for (let i = 0; i < TABLE_CAP - 1; i++) h2.set(`p${i}`, [T0])
    const cooling: Chain = { ...c, cooldowns: { 'x.x.x.x': T0 + COOLDOWN_MS } }
    assert.equal(takeToken(h2, cooling, 'new', T0 + 1), 'full')
    assert.equal(takeToken(h2, c, 'new', T0 + 1), 'ok')
  })
})

describe('前缀与请求解析', () => {
  it('IPv4 取完整地址；IPv6 取 /56，写法不同但同一前缀时相等；IPv4 映射地址按 IPv4', () => {
    assert.equal(ipPrefix('203.0.113.7'), '203.0.113.7')
    assert.equal(ipPrefix('2001:db8:0:0:1::1'), '2001:db8:0:0::/56')
    assert.equal(ipPrefix('2001:0DB8::abcd'), '2001:db8:0:0::/56')
    assert.equal(ipPrefix('2001:db8:0:12ab::1'), '2001:db8:0:1200::/56')
    assert.equal(ipPrefix('2001:db8::1'), ipPrefix('2001:db8:0:ff:ffff::2'), '同一 /56 下的两个 /64')
    assert.notEqual(ipPrefix('2001:db8:0:1ff::1'), ipPrefix('2001:db8:0:200::1'))
    assert.equal(ipPrefix('::ffff:198.51.100.4'), '198.51.100.4')
    assert.equal(ipPrefix('fe80::1%eth0'), 'fe80:0:0:0::/56')
  })

  it('请求体流式读取：超过上限立即返回 too-large，不读完整个流', async () => {
    let pulled = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(ctl) {
        pulled++
        ctl.enqueue(new Uint8Array(16 * 1024))
        if (pulled > 100) ctl.close()
      },
    })
    assert.equal(await readCapped(stream, 64 * 1024), 'too-large')
    assert.ok(pulled <= 6, `只拉了 ${pulled} 块`)
    const ok = await readCapped(new Blob([new Uint8Array(1000)]).stream(), 64 * 1024)
    assert.ok(ok instanceof Uint8Array && ok.length === 1000)
  })

  it('版本号只接受非负安全整数', () => {
    assert.equal(parseVersion('12'), 12)
    assert.equal(parseVersion(0), 0)
    for (const v of ['-1', '1.5', 'abc', '', null, 1.5, -1, '1e3', Number.MAX_SAFE_INTEGER + 2]) assert.equal(parseVersion(v), null)
  })
})
