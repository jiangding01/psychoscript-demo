// 类型层面的负向测试：由 tsc --noEmit 检查，证明 en 多一个键、少一个键都会报错。
// 运行时只是走一遍恒等函数；一旦类型约束失效，@ts-expect-error 会变成「未使用」错误。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { en } from '../src/i18n/en.ts'
import { defineDict } from '../src/i18n/zh.ts'

describe('字典类型约束（见 tsc）', () => {
  it('同构的字典可以通过', () => {
    assert.equal(defineDict(en), en)
  })

  it('en 多一个键会报错', () => {
    // @ts-expect-error 顶层多键
    defineDict({ ...en, extra: 'x' })
    // @ts-expect-error 嵌套多键
    defineDict({ ...en, common: { ...en.common, extra: 'x' } })
    // 房间命名空间：保留全部已有键、只多一个键，确认报的是「多键」而不是「缺键」。
    // @ts-expect-error sandbox 多键
    defineDict({ ...en, sandbox: { ...en.sandbox, extra: 'x' } })
    // @ts-expect-error surgery 多键
    defineDict({ ...en, surgery: { ...en.surgery, extra: 'x' } })
    // @ts-expect-error surgery 嵌套多键
    defineDict({ ...en, surgery: { ...en.surgery, results: { ...en.surgery.results, extra: 'x' } } })
    // @ts-expect-error colorNames 多键
    defineDict({ ...en, relay: { ...en.relay, picker: { ...en.relay.picker, colorNames: { ...en.relay.picker.colorNames, '#000000': 'Black' } } } })
    // @ts-expect-error 步骤条提示多键（v4 新增命名空间）
    defineDict({ ...en, surgery: { ...en.surgery, steps: { ...en.surgery.steps, hints: { ...en.surgery.steps.hints, extra: 'x' } } } })
    // @ts-expect-error device 多键
    defineDict({ ...en, common: { ...en.common, device: { ...en.common.device, tablet: 'tablet' } } })
  })

  it('en 少一个键会报错', () => {
    const { footer: _footer, ...commonWithoutFooter } = en.common
    // @ts-expect-error 嵌套缺键
    defineDict({ ...en, common: commonWithoutFooter })
    const { meaning: _meaning, ...guideWithoutMeaning } = en.common.guide
    // @ts-expect-error 三步说明缺键（v4 新增命名空间）
    defineDict({ ...en, common: { ...en.common, guide: guideWithoutMeaning } })
    const { done: _done, ...hintsWithoutDone } = en.surgery.steps.hints
    // @ts-expect-error 步骤条提示缺键
    defineDict({ ...en, surgery: { ...en.surgery, steps: { ...en.surgery.steps, hints: hintsWithoutDone } } })
    const { mobile: _mobile, ...deviceWithoutMobile } = en.common.device
    // @ts-expect-error device 缺键
    defineDict({ ...en, common: { ...en.common, device: deviceWithoutMobile } })
    const { '#f5a623': _amber, ...colorsWithoutAmber } = en.relay.picker.colorNames
    // @ts-expect-error colorNames 缺键
    defineDict({ ...en, relay: { ...en.relay, picker: { ...en.relay.picker, colorNames: colorsWithoutAmber } } })
  })
})
