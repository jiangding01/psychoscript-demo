// 程序经 nextVisitor / report 交给宿主的星空数据来自快照，不可信：渲染前先收窄类型。
// 任何一项不合规就整体判为坏数据（返回 null），由调用方当作「恢复失败」处理。
import { COLORS, DEVICES } from './choices.ts'
import type { ColorId, Device } from './choices.ts'
import { MAX_STARS } from './relayProgram.ts'

export type Star = { id: number; x: number; y: number; color: ColorId; word: string; device: Device }
export type Report = { wakes: number; stars: Star[]; edges: [number, number][] }

const COLOR_SET: ReadonlySet<string> = new Set(COLORS)
const DEVICE_SET: ReadonlySet<string> = new Set(DEVICES)
const MAX_WORD = 16

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const isUnit = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1

const parseStar = (v: unknown): Star | null => {
  if (!isObj(v)) return null
  const { id, x, y, color, word, device } = v
  if (!isId(id) || !isUnit(x) || !isUnit(y)) return null
  if (typeof color !== 'string' || !COLOR_SET.has(color)) return null
  if (typeof device !== 'string' || !DEVICE_SET.has(device)) return null
  // 词只存 ID；未知 ID 在界面上显示「·」，这里只限制类型与长度。
  if (typeof word !== 'string' || word.length > MAX_WORD) return null
  return { id, x, y, color: color as ColorId, word, device: device as Device }
}

/** 把宿主收到的值收窄成 Report；不合规返回 null。 */
export const parseReport = (v: unknown): Report | null => {
  if (!isObj(v)) return null
  const { wakes, stars, edges } = v
  if (!isId(wakes) || !Array.isArray(stars) || !Array.isArray(edges)) return null
  if (stars.length > MAX_STARS || edges.length > MAX_STARS) return null
  const out: Star[] = []
  for (const s of stars) {
    const star = parseStar(s)
    if (!star) return null
    out.push(star)
  }
  const pairs: [number, number][] = []
  for (const e of edges) {
    if (!Array.isArray(e) || e.length !== 2 || !isId(e[0]) || !isId(e[1])) return null
    pairs.push([e[0], e[1]])
  }
  return { wakes, stars: out, edges: pairs }
}
