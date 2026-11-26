import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { langFromNavigator, langFromSearch, parseLang, resolveLang } from '../src/i18n/index.ts'
import { en } from '../src/i18n/en.ts'
import { zh } from '../src/i18n/zh.ts'
import { WORDS } from '../src/vm/choices.ts'

/** 递归列出所有叶子键路径；数组按下标展开，函数算叶子。 */
const keys = (v: unknown, prefix = ''): string[] => {
  if (v && typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>)
    if (entries.length === 0) return [`${prefix}{}`]
    return entries.flatMap(([k, x]) => keys(x, prefix ? `${prefix}.${k}` : k))
  }
  return [`${prefix}:${typeof v}`]
}

describe('字典', () => {
  it('zh 与 en 的键集合（含叶子类型）完全一致', () => {
    assert.deepEqual(keys(en).sort(), keys(zh).sort())
  })

  it('非空字符串：不留空文案', () => {
    const empty = (d: unknown) => keys(d).filter((k) => k.endsWith(':string')).map((k) => k.slice(0, -7))
    for (const d of [zh, en]) {
      const blanks = empty(d).filter((path) => {
        const v = path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], d)
        return v === ''
      })
      assert.deepEqual(blanks, [])
    }
  })

  it('每个预设词 ID 都有中英文案', () => {
    for (const w of WORDS) {
      assert.ok(zh.relay.words[w])
      assert.ok(en.relay.words[w])
    }
  })

  it('预留 sandbox / surgery 命名空间', () => {
    assert.ok('sandbox' in zh && 'surgery' in zh && 'sandbox' in en && 'surgery' in en)
  })
})

describe('语言来源', () => {
  it('?lang= 解析', () => {
    assert.equal(langFromSearch('?lang=en'), 'en')
    assert.equal(langFromSearch('?x=1&lang=zh'), 'zh')
    assert.equal(langFromSearch('?lang=zh-CN'), 'zh')
    assert.equal(langFromSearch('?lang=EN'), 'en')
    assert.equal(langFromSearch('?lang=ja'), null)
    assert.equal(langFromSearch(''), null)
    assert.equal(parseLang(undefined), null)
  })

  it('navigator.languages 映射', () => {
    assert.equal(langFromNavigator(['zh-CN', 'en']), 'zh')
    assert.equal(langFromNavigator(['zh-TW']), 'zh')
    assert.equal(langFromNavigator(['zh-Hant-HK']), 'zh')
    assert.equal(langFromNavigator(['en-US']), 'en')
    assert.equal(langFromNavigator(['ja-JP', 'zh-CN']), 'zh')
    assert.equal(langFromNavigator(['ja-JP', 'fr']), 'en')
    assert.equal(langFromNavigator([]), 'zh')
  })

  it('优先级：?lang= → localStorage → navigator', () => {
    assert.equal(resolveLang({ search: '?lang=en', stored: 'zh', languages: ['zh-CN'] }), 'en')
    assert.equal(resolveLang({ search: '', stored: 'en', languages: ['zh-CN'] }), 'en')
    assert.equal(resolveLang({ search: '?lang=xx', stored: 'garbage', languages: ['zh-CN'] }), 'zh')
    assert.equal(resolveLang({ search: '', stored: null, languages: ['en-GB'] }), 'en')
  })
})

describe('懒加载房间加载失败文案', () => {
  it('中英文都有提示与刷新按钮文案', () => {
    for (const d of [zh, en]) {
      assert.ok(d.common.roomLoadError.text.length > 0)
      assert.ok(d.common.roomLoadError.reload.length > 0)
    }
  })
})

describe('引导文案（v4）', () => {
  it('三步说明、步骤条、靶场 idle 提示中英都非空', () => {
    for (const d of [zh, en]) {
      for (const v of Object.values(d.common.guide)) assert.ok(v.trim().length > 0)
      for (const v of Object.values(d.surgery.guide)) assert.ok(v.trim().length > 0)
      for (const v of Object.values(d.sandbox.guide)) assert.ok(v.trim().length > 0)
      assert.equal(d.surgery.steps.short.length, 4)
      for (const v of d.surgery.steps.short) assert.ok(v.trim().length > 0)
      for (const h of Object.values(d.surgery.steps.hints)) assert.ok((typeof h === 'function' ? h(80) : h).trim().length > 0)
      assert.ok(d.sandbox.result.idle('X').includes('X'))
      assert.ok(d.sandbox.result.idleCustom.trim().length > 0)
    }
  })

  it('手术台「你来试」与第 ① 步提示都带上快照原值', () => {
    for (const d of [zh, en]) {
      assert.ok(d.surgery.guide.try.includes('{total}'))
      assert.ok(d.surgery.steps.hints.edit(80).includes('80'))
      for (const k of ['scene', 'sceneNarrow'] as const) for (const slot of ['{budget}', '{total}', '{code}']) assert.ok(d.surgery.guide[k].includes(slot), `${k} ${slot}`)
    }
  })
})
