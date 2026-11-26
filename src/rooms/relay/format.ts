// 遥测文案的纯格式化函数，数字统一千分位、KB 一位小数。
import type { Dict } from '../../i18n/zh.ts'
import type { Device, WordId } from '../../vm/choices.ts'
import type { Handoff } from '../../vm/relayClient.ts'

/** 1284 → "1,284"（不依赖运行环境的 ICU）。 */
export const formatCount = (n: number): string => {
  const sign = n < 0 ? '-' : ''
  return sign + String(Math.trunc(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** 字节 → "63.2 KB"；不足 1 KB 显示 "812 B"。 */
export const formatKB = (bytes: number | null | undefined): string => {
  if (bytes == null || !Number.isFinite(bytes)) return '—'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

/** 耗时 → "0.8 ms" / "3.2 ms" / "12 ms"。 */
export const formatMs = (ms: number | null | undefined): string => {
  if (ms == null || !Number.isFinite(ms)) return '—'
  if (ms < 0.1) return '<0.1 ms'
  if (ms < 10) return `${ms.toFixed(1)} ms`
  return `${Math.round(ms)} ms`
}

/** 设备 → 文案；未知设备原样显示。 */
export const deviceLabel = (device: string, t: Dict): string => Object.hasOwn(t.common.device, device) ? t.common.device[device as Device] : device

/** 预设词 ID → 文案；未知 ID 显示「·」。 */
export const wordLabel = (id: string, t: Dict): string => Object.hasOwn(t.relay.words, id) ? t.relay.words[id as WordId] : '·'

/** "HKG · 手机" */
export const coloDevice = (h: Pick<Handoff, 'colo' | 'device'>, t: Dict): string => `${h.colo} · ${deviceLabel(h.device, t)}`

/** "第 1,284 棒" / "Baton #1,284" */
export const formatBaton = (n: number, t: Dict): string => t.relay.format.baton(formatCount(n))

/** 相对时间：刚刚 / 3 分钟前 / 2 小时前 / 5 天前。 */
export const relativeTime = (at: number, now: number, t: Dict): string => {
  const f = t.relay.format
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 45) return f.justNow
  const m = Math.round(s / 60)
  if (m < 60) return f.minutesAgo(m)
  const h = Math.round(m / 60)
  if (h < 24) return f.hoursAgo(h)
  return f.daysAgo(Math.round(h / 24))
}

/** handoff 失败原因 → 给读者看的话（reason 码原样保留英文）。 */
export const failureMessage = (kind: 'load' | 'network' | 'rejected' | 'hidden' | 'runtime', reason: string, t: Dict): string => {
  const f = t.relay.failure
  if (kind === 'hidden') return f.hidden
  if (kind === 'runtime' || reason === 'runtime-error') return f.runtimeError
  if (reason === 'snapshot-incompatible') return f.incompatible
  if (kind === 'load') return f.load
  if (kind === 'network') return f.network
  switch (reason) {
    case 'too-large':
      return f.tooLarge
    case 'bad-gzip':
      return f.badGzip
    case 'cooldown':
      return f.cooldown
    default:
      return f.rejected(reason)
  }
}
