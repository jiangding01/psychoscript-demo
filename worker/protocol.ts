// /api/relay 的请求与响应形状（Worker 与浏览器共用，只有类型）。
import type { Handoff, ReportOutcome } from './relayCore.ts'

export type { Handoff, ReportOutcome }

/** 一份快照：版本号 + gzip 字节的 base64。版本 0 是内置 genesis。 */
export type SnapDTO = { v: number; gz: string }

/** GET /api/relay（以及 409 响应里的 state）：一次带齐链头、父快照与交接记录。 */
export type StateDTO = { head: SnapDTO; parent: SnapDTO | null; history: Handoff[]; seq: number }

/** POST /api/relay 成功。 */
export type PostOkDTO = { v: number; seq: number; history: Handoff[] }

/** 非 2xx 的响应体。409 时带 state（conflict：链头已变；self-extend：你就是链头的上传者）；403 cooldown 时带 until。 */
export type ErrorDTO = { error: string; state?: StateDTO; until?: number }

/**
 * POST /api/relay/report 的请求体：上报哪一棒恢复失败，以及上报页面自己的 build。
 * build 缺失或与服务端当前基准不同（例如部署瞬间仍开着的旧页面）时服务端返回 409 build-mismatch，不计数。
 */
export type ReportReqDTO = { v: number; build: string }

/** POST /api/relay/report 的响应。 */
export type ReportDTO = { outcome: ReportOutcome; head: number }

/** 请求头：POST 时声明「我接的是哪一棒」与设备。 */
export const PARENT_HEADER = 'x-parent'
export const DEVICE_HEADER = 'x-device'
/** 写接口（上传、上报）必须带的自定义头：跨站请求带它会触发 CORS 预检，从而被浏览器拦下（见 worker/api.ts）。 */
export const RELAY_HEADER = 'x-relay'
export const RELAY_HEADER_VALUE = '1'
/** 仅本地 dev（import.meta.env.DEV）生效：用它代替 cf-connecting-ip 伪造来源前缀，便于本地验证上报与回滚。生产构建里这段代码被整体剔除。 */
export const DEV_IP_HEADER = 'x-dev-ip'
