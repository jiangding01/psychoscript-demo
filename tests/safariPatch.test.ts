import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { PATCH_MARKER, patchLimitsSource } from '../vite/patchPsychoscript.ts'
import { checkPatched } from '../scripts/assertPatched.ts'

const N = 1 << 20
const BITS = BigInt(N)
const bound = 1n << BITS // Node（V8）能算出 2^(2^20)，用来对照

const original = (v: bigint) => v < bound && v > -bound
const patched = (v: bigint) => ((v < 0n ? -v : v) >> BITS) === 0n

describe('Safari 补丁：fitsBigIntSize 与原逻辑等价', () => {
  const cases: [string, bigint][] = [
    ['0', 0n],
    ['1', 1n],
    ['-1', -1n],
    ['2^53', 2n ** 53n],
    ['-2^64', -(2n ** 64n)],
    ['2^(2^20) − 1', bound - 1n],
    ['-(2^(2^20) − 1)', -(bound - 1n)],
    ['2^(2^20)', bound],
    ['-2^(2^20)', -bound],
    ['2^(2^20) + 1', bound + 1n],
    ['-(2^(2^20) + 1)', -(bound + 1n)],
  ]
  for (const [name, v] of cases) {
    it(name, () => assert.equal(patched(v), original(v)))
  }
  it('边界两侧的取值符合预期', () => {
    assert.equal(patched(bound - 1n), true)
    assert.equal(patched(-(bound - 1n)), true)
    assert.equal(patched(bound), false)
    assert.equal(patched(-bound), false)
  })
})

describe('patchLimitsSource', () => {
  const realPath = new URL(import.meta.resolve('psychoscript')).pathname.replace(/index\.js$/, 'runtime/limits.js')

  it('能在真实的 limits.js 上命中并替换，且替换后的函数与原逻辑一致', async () => {
    const out = patchLimitsSource(readFileSync(realPath, 'utf8'))
    assert.ok(out.includes(PATCH_MARKER))
    assert.ok(!/1n\s*<<\s*BigInt\(/.test(out))
    // 把替换后的源码当模块跑一遍（依赖的 ./model.js 换成真实路径）
    const dir = realPath.replace(/limits\.js$/, '')
    const src = out.replace(/from\s*["']\.\/([^"']+)["']/g, (_m, p: string) => `from "file://${dir}${p}"`)
    const mod = (await import(`data:text/javascript,${encodeURIComponent(src)}`)) as { fitsBigIntSize: (v: bigint) => boolean }
    for (const v of [0n, bound - 1n, -(bound - 1n), bound, -bound, bound + 1n, -(bound + 1n)]) assert.equal(mod.fitsBigIntSize(v), original(v))
  })

  it('上游原文变了就报错，不静默放过', () => {
    assert.throws(() => patchLimitsSource('export const fitsBigIntSize = (v) => true'), /上游实现已变化/)
  })
})

describe('assertPatched：能拦住未打补丁的产物', () => {
  const make = (files: Record<string, string>) => {
    const dir = mkdtempSync(`${tmpdir()}/assert-patched-`)
    mkdirSync(`${dir}/assets`, { recursive: true })
    for (const [name, body] of Object.entries(files)) writeFileSync(`${dir}/assets/${name}`, body)
    return dir
  }

  it('未打补丁：判为失败', () => {
    const dir = make({ 'a.js': 'var Nn=1<<20,Pn=1n<<BigInt(Nn);throw b(`Maximum BigInt size exceeded`)' })
    const r = checkPatched(dir)
    rmSync(dir, { recursive: true, force: true })
    assert.equal(r.problems.length, 2)
  })

  it('含运行时但缺标记：判为失败', () => {
    const dir = make({ 'a.js': 'throw b(`Maximum BigInt size exceeded`)' })
    const r = checkPatched(dir)
    rmSync(dir, { recursive: true, force: true })
    assert.equal(r.problems.length, 1)
  })

  it('已打补丁：通过', () => {
    const dir = make({ 'a.js': `var In=Object.assign(e=>(e<0n?-e:e)>>BigInt(Nn)===0n,{${PATCH_MARKER}:1});throw b(\`Maximum BigInt size exceeded\`)`, 'b.js': 'console.log(1)' })
    const r = checkPatched(dir)
    rmSync(dir, { recursive: true, force: true })
    assert.deepEqual(r.problems, [])
  })
})
