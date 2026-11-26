// 来源前缀：IPv4 取完整地址，IPv6 取 /56。限流、禁止自接、失败上报去重、回滚冷却统一按它计。
// 为什么是 /56 而不是 /64：家庭宽带通常分到 /56（甚至 /48），同一户可以随手换出 256 个 /64，
// 按 /64 计时单个来源就能凑出「2 个不同前缀」完成回滚；/56 让这件事至少需要两户人家。
// 代价是同一 /56 下的多台设备共用额度、彼此算「自接」，与同一 NAT 出口的 IPv4 读者处境相同。
// 纯函数，Worker 与 Node 测试共用。

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

/** 把 IPv6 展开成 8 组小写、不补前导零的十六进制；不合法返回 null。支持内嵌 IPv4（::ffff:1.2.3.4）。 */
const expandV6 = (ip: string): string[] | null => {
  let s = ip.toLowerCase()
  const zone = s.indexOf('%')
  if (zone >= 0) s = s.slice(0, zone)
  const v4 = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s)
  if (v4) {
    const p = v4[1]!.split('.').map(Number)
    if (p.some((n) => n > 255)) return null
    s = s.slice(0, -v4[1]!.length) + ((p[0]! << 8) | p[1]!).toString(16) + ':' + ((p[2]! << 8) | p[3]!).toString(16)
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail]
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null
  return groups.map((g) => parseInt(g, 16).toString(16))
}

/** IP → 前缀；无法解析时原样返回（仍按字符串计数，不会放松限制）。 */
export const ipPrefix = (ip: string): string => {
  const s = ip.trim()
  const m = IPV4.exec(s)
  if (m) return m.slice(1).map(Number).join('.')
  if (s.includes(':')) {
    const g = expandV6(s)
    if (g) {
      // IPv4 映射地址（::ffff:a.b.c.d）按 IPv4 计
      if (g.slice(0, 5).every((x) => x === '0') && g[5] === 'ffff') {
        const a = parseInt(g[6]!, 16)
        const b = parseInt(g[7]!, 16)
        return [a >> 8, a & 255, b >> 8, b & 255].join('.')
      }
      const fourth = parseInt(g[3]!, 16) & 0xff00
      return [...g.slice(0, 3), fourth.toString(16)].join(':') + '::/56'
    }
  }
  return s
}
