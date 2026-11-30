// /api/* 的 HTTP 层：同源与请求头校验、请求体流式读取、参数解析、状态码映射。
// 只依赖 RelayApi 接口（生产是 DO stub，测试是内存服务），来源 IP 由调用方给出（见 index.ts 的 clientIp）。
import { BASELINE } from './baseline.ts'
import { parseVersion, readCapped } from './http.ts'
import { ipPrefix } from './prefix.ts'
import { DEVICE_HEADER, PARENT_HEADER, RELAY_HEADER, RELAY_HEADER_VALUE } from './protocol.ts'
import type { ErrorDTO, ReportReqDTO } from './protocol.ts'
import type { RelayApi } from './service.ts'

/** 上传体（gzip）上限，流式读取，超过立即 413。 */
export const MAX_GZ_BYTES = 64 * 1024
export const MAX_REPORT_BYTES = 256

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
const error = (dto: ErrorDTO, status: number) => json(dto, status)

/**
 * 写接口的跨站防护（防 CSRF：第三方页面用 no-cors 的 text/plain 简单请求不会触发预检，若不拦就能替路人发上报）：
 * 1. 必须带自定义头 x-relay: 1 —— 跨站请求带自定义头必然触发 CORS 预检，而我们不响应预检，浏览器不会发出正式请求；
 * 2. Content-Type 必须是接口要求的非简单类型（上报 application/json，上传 application/gzip），同样迫使预检；
 * 3. Sec-Fetch-Site 必须是 same-origin；浏览器没带该头时（旧浏览器）检查 Origin 与请求的 origin 相同；两者都没有一律拒绝。
 * 非浏览器客户端（curl、脚本）本来就不受同源策略约束，伪造这些头没有意义，它们受前缀限流与多来源规则约束。
 */
export const checkWriteRequest = (req: Request, contentType: string): string | null => {
  if (req.headers.get(RELAY_HEADER) !== RELAY_HEADER_VALUE) return 'missing-relay-header'
  const ct = (req.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
  if (ct !== contentType) return 'bad-content-type'
  const site = req.headers.get('sec-fetch-site')
  if (site !== null) return site === 'same-origin' ? null : 'cross-site'
  const origin = req.headers.get('origin')
  if (origin === null) return 'missing-origin'
  return origin === new URL(req.url).origin ? null : 'cross-site'
}

export const handleApi = async (req: Request, api: RelayApi, ip: string, colo = 'LOCAL'): Promise<Response> => {
  const url = new URL(req.url)
  const prefix = ipPrefix(ip)

  if (url.pathname === '/api/relay') {
    if (req.method === 'GET') return json(await api.getState())
    if (req.method !== 'POST') return error({ error: 'method-not-allowed' }, 405)
    const denied = checkWriteRequest(req, 'application/gzip')
    if (denied) return error({ error: denied }, 403)
    const parent = parseVersion(req.headers.get(PARENT_HEADER))
    if (parent === null) return error({ error: 'bad-parent' }, 400)
    const device = req.headers.get(DEVICE_HEADER)
    if (device !== 'mobile' && device !== 'desktop') return error({ error: 'bad-device' }, 400)
    if (Number(req.headers.get('content-length') ?? 0) > MAX_GZ_BYTES) return error({ error: 'too-large' }, 413)
    const gz = await readCapped(req.body, MAX_GZ_BYTES)
    if (gz === 'too-large') return error({ error: 'too-large' }, 413)
    const r = await api.post({ prefix, colo, device, parent, gz })
    switch (r.status) {
      case 'ok':
        return json(r.body)
      case 'conflict':
      case 'self-extend':
        return error({ error: r.status, state: r.state }, 409)
      case 'cooldown':
        return error({ error: 'cooldown', until: r.until }, 403)
      case 'rate-limited':
        return error({ error: 'rate-limited' }, 429)
      case 'rejected':
        return error({ error: r.reason }, 400)
    }
  }

  if (url.pathname === '/api/relay/report') {
    if (req.method !== 'POST') return error({ error: 'method-not-allowed' }, 405)
    const denied = checkWriteRequest(req, 'application/json')
    if (denied) return error({ error: denied }, 403)
    if (Number(req.headers.get('content-length') ?? 0) > MAX_REPORT_BYTES) return error({ error: 'too-large' }, 413)
    const body = await readCapped(req.body, MAX_REPORT_BYTES)
    if (body === 'too-large') return error({ error: 'too-large' }, 413)
    let v: number | null = null
    let build: unknown = undefined
    try {
      const dto = JSON.parse(new TextDecoder().decode(body)) as Partial<Record<keyof ReportReqDTO, unknown>>
      v = parseVersion(dto.v)
      build = dto.build
    } catch {
      v = null
    }
    if (v === null) return error({ error: 'bad-version' }, 400)
    // 只采纳与当前基准同一 build 的上报：换存储实例后版本号从头编，旧页面报的 v 可能恰好撞上新链的同号快照。
    if (build !== BASELINE.build) return error({ error: 'build-mismatch' }, 409)
    const r = await api.report({ prefix, v })
    return r.status === 'ok' ? json(r.body) : error({ error: 'rate-limited' }, 429)
  }

  return error({ error: 'not-found' }, 404)
}
