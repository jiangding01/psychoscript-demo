// 手术台页面的数字格式化（纯函数）。

/** 字节 → "6.07 KB"；不足 1 KB 显示 "812 B"。 */
export const formatKB = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(2)} KB`)

/** 1285 → "1,285"。 */
export const formatCount = (n: number): string => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** 80 → "¥80"，12.5 → "¥12.5"，-5 → "-¥5"（最多保留两位小数）。 */
export const formatMoney = (n: number): string => `${n < 0 ? '-' : ''}¥${Number(Math.abs(n).toFixed(2))}`

/** 幂等键 "149779f2-33c6-…:7" → "149779f2…:7"。 */
export const shortKey = (key: string): string => {
  const i = key.lastIndexOf(':')
  if (i < 0) return key.length > 12 ? `${key.slice(0, 8)}…` : key
  return `${key.slice(0, Math.min(8, i))}…${key.slice(i)}`
}
