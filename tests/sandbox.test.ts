import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ATTACKS, ATTACK_SUMMARY } from '../src/vm/attacks.ts'
import { runSandbox } from '../src/vm/sandbox.ts'
import type { Deps, WorkerLike } from '../src/vm/sandbox.ts'
import { installImmediate, makeImmediate } from '../src/vm/polyfillSetImmediate.ts'
import { HARD_TIMEOUT_MS, READY_TIMEOUT_MS, classifyRun, createGate, expectedVerdict, formatResult, summarize } from '../src/vm/sandboxTypes.ts'
import type { ToWorker, Verdict } from '../src/vm/sandboxTypes.ts'
import { en } from '../src/i18n/en.ts'
import { zh } from '../src/i18n/zh.ts'

describe('沙箱：结果分类', () => {
  it('四种 Worker 状态与加载失败各归各位', () => {
    assert.equal(classifyRun('blocked'), 'blocked')
    assert.equal(classifyRun('timeout'), 'timeout')
    assert.equal(classifyRun('killed'), 'killed')
    assert.equal(classifyRun('loadfail'), 'loadfail')
  })

  it('ok：按卡片声明显示隔离或放行；主线程原型被污染则是 leaked', () => {
    assert.equal(classifyRun('ok'), 'allowed')
    assert.equal(classifyRun('ok', { okAs: 'isolated' }), 'isolated')
    assert.equal(classifyRun('ok', { okAs: 'isolated', polluted: true }), 'leaked')
    assert.equal(classifyRun('ok', { polluted: true }), 'leaked')
  })

  it('污染只影响 ok：报错类不会因为 polluted 改判', () => {
    assert.equal(classifyRun('blocked', { polluted: true }), 'blocked')
  })

  it('formatResult：报错原样、返回值转 JSON、断电与加载失败没有原文', () => {
    assert.equal(formatResult('blocked', "ReferenceError: Unknown identifier 'fetch'."), "ReferenceError: Unknown identifier 'fetch'.")
    assert.equal(formatResult('ok', 'yes'), '"yes"')
    assert.equal(formatResult('ok', { city: '杭州', tempC: 7.5 }), '{"city":"杭州","tempC":7.5}')
    assert.equal(formatResult('ok', undefined), 'undefined')
    assert.equal(formatResult('killed', null), '')
    assert.equal(formatResult('loadfail', 'x'), '')
  })

  it('summarize：挡住 = 拦下 + 超时 + 隔离，放行与防不住单独计', () => {
    const vs: Verdict[] = ['blocked', 'blocked', 'timeout', 'isolated', 'allowed', 'killed']
    assert.deepEqual(summarize(vs), { total: 6, stopped: 4, blocked: 2, timeout: 1, isolated: 1, allowed: 1, gaps: 1 })
  })
})

describe('沙箱：ATTACKS 元数据', () => {
  it('ID 唯一，代码非空，预期状态合法', () => {
    assert.equal(new Set(ATTACKS.map((a) => a.id)).size, ATTACKS.length)
    for (const a of ATTACKS) {
      assert.ok(a.code.trim().length > 0, a.id)
      assert.ok(['ok', 'blocked', 'timeout', 'killed'].includes(a.expect), a.id)
    }
  })

  it('ATTACK_SUMMARY 按卡片真实预期计数，各类之和等于卡片总数；房间卡片文案里的数字与之一致', () => {
    const s = ATTACK_SUMMARY
    const count = (v: Verdict) => ATTACKS.filter((a) => expectedVerdict(a.expect, a.okAs) === v).length
    assert.equal(s.total, ATTACKS.length)
    assert.deepEqual(
      [s.blocked, s.timeout, s.isolated, s.allowed, s.gaps],
      [count('blocked'), count('timeout'), count('isolated'), count('allowed'), count('killed')],
    )
    assert.equal(s.blocked + s.timeout + s.isolated + s.allowed + s.gaps, s.total)
    for (const d of [zh, en]) {
      const relay = d.relay.rooms.sandbox(s)
      for (const n of [s.total, s.blocked, s.timeout, s.isolated, s.allowed, s.gaps]) assert.match(relay, new RegExp(`\\b${n}\\b|${n} 张`))
      assert.ok(relay.startsWith(String(s.total)), relay)
      assert.ok(d.sandbox.summary(s).includes(String(s.total)))
    }
  })

  it('expect 为 ok 的卡必须声明 okAs；其他卡不能带 okAs', () => {
    for (const a of ATTACKS) assert.equal(a.expect === 'ok', a.okAs !== undefined, a.id)
  })

  it('每张卡在中英文字典里都有非空标题与说明，且字典里没有多余的卡', () => {
    for (const d of [zh, en]) {
      const cards = d.sandbox.cards as Record<string, { title: string; note: string | ((s: number) => string) }>
      assert.deepEqual(Object.keys(cards).sort(), ATTACKS.map((a) => a.id).sort())
      for (const a of ATTACKS) {
        assert.ok(cards[a.id]!.title.trim().length > 0, `${a.id} title`)
        const note = cards[a.id]!.note
        assert.ok((typeof note === 'function' ? note(1) : note).trim().length > 0, `${a.id} note`)
      }
    }
  })

  it('统计数字由数据算出，且每类至少有一张卡（页面文案不写死）', () => {
    const s = summarize(ATTACKS.map((a) => expectedVerdict(a.expect, a.okAs)))
    assert.equal(s.total, ATTACKS.length)
    assert.ok(s.blocked > 0 && s.timeout > 0 && s.isolated > 0 && s.allowed > 0 && s.gaps > 0)
    assert.equal(s.stopped + s.allowed + s.gaps, s.total)
  })
})

/** 假时钟 + 假 Worker：时间只在 advance 时前进，Worker 的消息由测试手动发。 */
const harness = (opts: { polluted?: boolean } = {}) => {
  let t = 0
  let seq = 0
  const timers = new Map<number, { at: number; fn: () => void }>()
  const posted: ToWorker[] = []
  const w = {
    terminated: 0,
    postMessage: (m: ToWorker) => void posted.push(m),
    terminate() {
      this.terminated++
    },
    onmessage: null,
    onerror: null,
  } as WorkerLike & { terminated: number }
  const deps: Deps = {
    createWorker: () => w,
    now: () => t,
    setTimer: (fn, ms) => {
      const id = ++seq
      timers.set(id, { at: t + ms, fn })
      return id
    },
    clearTimer: (h) => void timers.delete(h as number),
    hostPolluted: () => opts.polluted ?? false,
  }
  const advance = (ms: number) => {
    const end = t + ms
    for (;;) {
      const next = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!next) break
      timers.delete(next[0])
      t = next[1].at
      next[1].fn()
    }
    t = end
  }
  const send = (data: unknown) => w.onmessage?.({ data })
  return { w, deps, advance, send, posted, pending: () => timers.size }
}

describe('沙箱：计时状态机', () => {
  it('ready 之前不发代码、不开 3 秒计时：等 9 秒也不会断电', async () => {
    const h = harness()
    let readyCalls = 0
    let result: unknown = 'pending'
    void runSandbox('1', { weather: false, onReady: () => readyCalls++ }, h.deps).then((r) => (result = r))
    h.advance(READY_TIMEOUT_MS - 1)
    assert.equal(h.posted.length, 0)
    assert.equal(readyCalls, 0)
    assert.equal(result, 'pending')
    assert.equal(h.w.terminated, 0)
  })

  it('ready 来得晚也行：ready 之后才开始 3 秒，且此时发出代码', async () => {
    const h = harness()
    const got: { status?: string } = {}
    void runSandbox('code', { weather: true }, h.deps).then((r) => (got.status = r.status))
    h.advance(8000)
    h.send({ type: 'ready' })
    assert.deepEqual(h.posted, [{ code: 'code', weather: true }])
    h.advance(HARD_TIMEOUT_MS - 1)
    assert.equal(got.status, undefined)
    h.advance(1)
    await Promise.resolve()
    assert.equal(got.status, 'killed')
    assert.equal(h.w.terminated, 1)
  })

  it('ready 超过 10 秒没来：判加载失败（不是断电），并 terminate', async () => {
    const h = harness()
    const p = runSandbox('1', { weather: false }, h.deps)
    h.advance(READY_TIMEOUT_MS)
    const r = await p
    assert.equal(r.status, 'loadfail')
    assert.equal(h.w.terminated, 1)
    assert.equal(h.pending(), 0)
    h.send({ type: 'ready' }) // 迟到的 ready 被忽略
    assert.equal(h.posted.length, 0)
  })

  it('ready 之前 Worker 报错：加载失败；之后报错：拦下', async () => {
    const a = harness()
    const pa = runSandbox('1', { weather: false }, a.deps)
    a.w.onerror?.({ message: 'boom' })
    assert.equal((await pa).status, 'loadfail')

    const b = harness()
    const pb = runSandbox('1', { weather: false }, b.deps)
    b.send({ type: 'ready' })
    b.w.onerror?.({ message: 'crash' })
    const r = await pb
    assert.equal(r.status, 'blocked')
    assert.equal(r.result, 'crash')
  })

  it('正常返回：清掉计时器、terminate 一次，并带上主线程的污染检查', async () => {
    const h = harness({ polluted: true })
    const p = runSandbox('x', { weather: false }, h.deps)
    h.send({ type: 'ready' })
    h.send({ type: 'result', outcome: { status: 'ok', result: 'yes', ms: 3 } })
    const r = await p
    assert.deepEqual(r, { status: 'ok', result: 'yes', ms: 3, polluted: true })
    assert.equal(h.w.terminated, 1)
    assert.equal(h.pending(), 0)
    h.advance(20000)
    assert.equal(h.w.terminated, 1)
  })

  it('ready 之前到的 result 被忽略；结果之后再来的消息也不会改写', async () => {
    const h = harness()
    const p = runSandbox('x', { weather: false }, h.deps)
    h.send({ type: 'result', outcome: { status: 'ok', result: 'early', ms: 1 } })
    h.send({ type: 'ready' })
    h.send({ type: 'result', outcome: { status: 'blocked', result: 'real', ms: 2 } })
    h.send({ type: 'result', outcome: { status: 'ok', result: 'late', ms: 3 } })
    assert.equal((await p).result, 'real')
  })

  it('中止：terminate 且不再 resolve', async () => {
    const h = harness()
    const ac = new AbortController()
    let resolved = false
    void runSandbox('x', { weather: false, signal: ac.signal }, h.deps).then(() => (resolved = true))
    ac.abort()
    h.advance(20000)
    await Promise.resolve()
    assert.equal(resolved, false)
    assert.equal(h.w.terminated, 1)
    assert.equal(h.pending(), 0)
  })
})

describe('沙箱：防重入闸门', () => {
  it('快速连点：只有第一次进得去，leave 之后才能再进', () => {
    const g = createGate()
    assert.equal(g.tryEnter(), true)
    assert.equal(g.tryEnter(), false)
    assert.equal(g.tryEnter(), false)
    assert.equal(g.isBusy(), true)
    g.leave()
    assert.equal(g.isBusy(), false)
    assert.equal(g.tryEnter(), true)
  })
})

describe('沙箱：setImmediate 补丁', () => {
  const fake = () => {
    let pending = 0
    const port1: { onmessage: (() => void) | null } = { onmessage: null }
    return {
      channel: { port1, port2: { postMessage: () => void pending++ } },
      flush: () => {
        while (pending > 0) {
          pending--
          port1.onmessage?.()
        }
      },
    }
  }

  it('先进先出，参数透传', () => {
    const f = fake()
    const { setImmediate } = makeImmediate(() => f.channel)
    const log: unknown[] = []
    setImmediate((a, b) => log.push(['a', a, b]), 1, 2)
    setImmediate(() => log.push('b'))
    assert.deepEqual(log, [])
    f.flush()
    assert.deepEqual(log, [['a', 1, 2], 'b'])
  })

  it('clearImmediate 取消目标且不影响其他项的顺序', () => {
    const f = fake()
    const { setImmediate, clearImmediate } = makeImmediate(() => f.channel)
    const log: string[] = []
    setImmediate(() => log.push('1'))
    const h = setImmediate(() => log.push('2'))
    setImmediate(() => log.push('3'))
    clearImmediate(h)
    clearImmediate({}) // 未知句柄：忽略
    f.flush()
    assert.deepEqual(log, ['1', '3'])
  })

  it('回调里再 setImmediate：排到后面，不在当前这一轮同步执行', () => {
    const f = fake()
    const { setImmediate } = makeImmediate(() => f.channel)
    const log: string[] = []
    setImmediate(() => {
      log.push('a')
      setImmediate(() => log.push('c'))
    })
    setImmediate(() => log.push('b'))
    f.flush()
    assert.deepEqual(log, ['a', 'b', 'c'])
  })

  it('installImmediate：宿主没有时装上，已有时不动', () => {
    const bare: { setImmediate?: unknown; clearImmediate?: unknown } = {}
    installImmediate(bare, () => fake().channel)
    assert.equal(typeof bare.setImmediate, 'function')
    assert.equal(typeof bare.clearImmediate, 'function')
    const own = () => 0
    const host = { setImmediate: own }
    installImmediate(host, () => assert.fail('已有 setImmediate 时不应创建通道'))
    assert.equal(host.setImmediate, own)
  })
})
