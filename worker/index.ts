import { DurableObject } from 'cloudflare:workers'
import { handleApi } from './api.ts'
import { DEV_IP_HEADER } from './protocol.ts'
import { createRelayService } from './service.ts'
import type { PostArgs, PostResult, RelayService, ReportResult } from './service.ts'
import type { StateDTO } from './protocol.ts'

type Env = { RELAY: DurableObjectNamespace<RelayStore>; ASSETS: Fetcher }

/**
 * DO 实例名：换名即从 genesis（第 0 棒）重新开始。
 * v5（站点 0.3.0，psychoscript 0.4.0）：快照 format 3 → 4、build 改变，旧快照无法恢复，接力从头开始；
 * 旧 relay-v4 实例数据保留未删，回滚 = 部署回 0.2.0（其 DO_NAME 为 relay-v4）。
 */
const DO_NAME = 'relay-v5'

// 只存快照与血缘栈，不在服务端执行程序（免费版 CPU 不够）。逻辑在 service.ts / relayCore.ts，这里只是 RPC 外壳。
export class RelayStore extends DurableObject<Env> {
  private service: RelayService

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.service = createRelayService(ctx.storage)
    void ctx.blockConcurrencyWhile(() => this.service.load())
  }

  getState(): Promise<StateDTO> {
    return this.service.getState()
  }

  post(args: PostArgs): Promise<PostResult> {
    return this.service.post(args)
  }

  report(args: { prefix: string; v: number }): Promise<ReportResult> {
    return this.service.report(args)
  }
}

/** 来源 IP。本地 dev 允许用 x-dev-ip 伪造（验证多来源上报）；import.meta.env.DEV 在生产构建里是 false，这个分支会被剔除。 */
const clientIp = (req: Request): string => {
  if (import.meta.env.DEV) {
    const dev = req.headers.get(DEV_IP_HEADER)
    if (dev) return dev
  }
  return req.headers.get('cf-connecting-ip') ?? 'unknown'
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    const stub = env.RELAY.get(env.RELAY.idFromName(DO_NAME))
    const colo = String((req as Request & { cf?: { colo?: string } }).cf?.colo ?? 'LOCAL')
    return handleApi(req, stub, clientIp(req), colo)
  },
} satisfies ExportedHandler<Env>
