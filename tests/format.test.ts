import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { coloDevice, deviceLabel, failureMessage, formatBaton, formatCount, formatKB, formatMs, relativeTime, wordLabel } from '../src/rooms/relay/format.ts'
import { en } from '../src/i18n/en.ts'
import { zh } from '../src/i18n/zh.ts'

describe('遥测格式化', () => {
  it('formatCount 千分位', () => {
    assert.equal(formatCount(0), '0')
    assert.equal(formatCount(999), '999')
    assert.equal(formatCount(1284), '1,284')
    assert.equal(formatCount(1234567), '1,234,567')
    assert.equal(formatCount(-1284), '-1,284')
  })

  it('formatKB：<1KB 显示字节，其余一位小数 KB，空值显示破折号', () => {
    assert.equal(formatKB(812), '812 B')
    assert.equal(formatKB(1024), '1.0 KB')
    assert.equal(formatKB(64717), '63.2 KB')
    assert.equal(formatKB(null), '—')
    assert.equal(formatKB(undefined), '—')
    assert.equal(formatKB(Number.NaN), '—')
  })

  it('formatMs：<10ms 一位小数，≥10ms 取整，极小值兜底', () => {
    assert.equal(formatMs(0.04), '<0.1 ms')
    assert.equal(formatMs(0.77), '0.8 ms')
    assert.equal(formatMs(3.24), '3.2 ms')
    assert.equal(formatMs(12.6), '13 ms')
    assert.equal(formatMs(null), '—')
  })

  it('colo · 设备文案', () => {
    assert.equal(deviceLabel('mobile', zh), '手机')
    assert.equal(deviceLabel('desktop', zh), '桌面')
    assert.equal(deviceLabel('tv', zh), 'tv')
    assert.equal(coloDevice({ colo: 'HKG', device: 'mobile' }, zh), 'HKG · 手机')
    assert.equal(coloDevice({ colo: 'NRT', device: 'desktop' }, zh), 'NRT · 桌面')
  })

  it('formatBaton', () => {
    assert.equal(formatBaton(1285, zh), '第 1,285 棒')
  })

  it('relativeTime 分档', () => {
    const now = 1_000_000_000
    assert.equal(relativeTime(now - 10_000, now, zh), '刚刚')
    assert.equal(relativeTime(now + 5_000, now, zh), '刚刚')
    assert.equal(relativeTime(now - 3 * 60_000, now, zh), '3 分钟前')
    assert.equal(relativeTime(now - 2 * 3_600_000, now, zh), '2 小时前')
    assert.equal(relativeTime(now - 5 * 86_400_000, now, zh), '5 天前')
  })

  it('failureMessage 区分加载、网络、服务器拒收', () => {
    assert.match(failureMessage('load', '', zh), /快照/)
    assert.match(failureMessage('network', 'TypeError', zh), /网络/)
    assert.match(failureMessage('rejected', 'too-large', zh), /大小/)
    assert.match(failureMessage('rejected', 'bad-gzip', zh), /损坏/)
    assert.match(failureMessage('rejected', 'bad-header', zh), /bad-header/)
    assert.match(failureMessage('load', 'snapshot-incompatible', zh), /另一个版本/)
    assert.match(failureMessage('rejected', 'runtime-error', zh), /出了错/)
  })

  it('英文字典下的同一组格式化', () => {
    assert.equal(formatBaton(1285, en), 'Baton #1,285')
    assert.equal(coloDevice({ colo: 'HKG', device: 'mobile' }, en), 'HKG · mobile')
    const now = 1_000_000_000
    assert.equal(relativeTime(now - 3 * 60_000, now, en), '3 min ago')
    assert.equal(relativeTime(now - 86_400_000, now, en), '1 day ago')
    assert.match(failureMessage('rejected', 'bad-header', en), /bad-header/)
  })

  it('wordLabel：ID 取字典文案，未知 ID 显示「·」', () => {
    assert.equal(wordLabel('w02', zh), '晚安')
    assert.equal(wordLabel('w02', en), 'good night')
    assert.equal(wordLabel('w99', zh), '·')
    assert.equal(wordLabel('晚安', en), '·')
  })
})

describe('字典按 ID 取值：只认自有属性', () => {
  for (const id of ['constructor', '__proto__', 'toString']) {
    it(`wordLabel(${id}) 走未知兜底「·」`, () => {
      assert.equal(wordLabel(id, zh), '·')
      assert.equal(wordLabel(id, en), '·')
    })
    it(`deviceLabel(${id}) 原样显示`, () => {
      assert.equal(deviceLabel(id, zh), id)
      assert.equal(deviceLabel(id, en), id)
    })
  }
})
