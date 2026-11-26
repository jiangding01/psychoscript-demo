# Psychoscript 演示站

[Psychoscript](https://github.com/anomalyco/psychoscript) 是 OpenCode 开源的、可挂起的 JavaScript 字节码虚拟机：程序可以在任意 `await` 处挂起，序列化成字节，换一台机器、过一段时间再原样恢复。本站用三个小房间把这件事做成可玩的演示。VM 全部在浏览器里运行，服务端只存快照。

当前依赖 psychoscript 0.3.0（npm）。

## 三个房间

| 房间 | 路由 | 演示的特性 |
|---|---|---|
| 接力 | `#/` | **挂起与恢复**：每位访客恢复上一位挂起的 VM，让它多走一步后再挂起、上传。快照来自陌生人，所以顺带演示服务端如何信任（或不信任）一份快照 |
| 快照手术台 | `#/surgery` | **快照是可读可改的数据**：改动快照里的变量再恢复，结果随之改变；再加宿主层的 HMAC-SHA256 签名与幂等键，看篡改和重放如何被挡住 |
| 沙箱靶场 | `#/sandbox` | **默认隔离**：17 张攻击卡（`fetch`、`require`、`eval`、原型污染、死循环、超大字符串、ReDoS 等）逐个运行，看哪些被挡下、哪些靠宿主兜底 |

支持简体中文与 English，右上角切换，或用 `?lang=zh` / `?lang=en`。

## 架构

```
┌──────────────── 浏览器 ────────────────┐          ┌──────── Cloudflare ────────┐
│  React 页面                            │  HTTPS   │  Worker（/api/*）          │
│   ├─ Psychoscript VM（恢复 → 跑一步    │ ───────► │   · 校验快照（JSON 解析 +  │
│   │   → 挂起 → toBytes）               │          │     一次遍历，不跑 VM）    │
│   ├─ 沙箱 Web Worker（每次新建，       │ ◄─────── │   · 限流 / 冷却 / 防跨站   │
│   │   3 秒后强制终止）                 │  快照    │          │                 │
│   └─ 补丁：Safari BigInt、setImmediate │          │  Durable Object（SQLite）  │
└────────────────────────────────────────┘          │   · 只存快照与谱系栈       │
                                                    └────────────────────────────┘
```

静态资源由同一个 Worker 托管；只有 `/api/*` 先进入 Worker 代码。

## 本地开发

```sh
git clone https://github.com/jiangding01/psychoscript-demo.git
cd psychoscript-demo
npm ci              # 需要 Node 24+（脚本直接运行 .ts）
npm run dev         # 本地开发（Vite + 本地 workerd）
npm test            # 单元测试
npm run verify      # 服务端校验与创世快照的 Node 验证脚本
npm run typecheck   # 类型检查
npm run build       # 构建，并断言 Safari 补丁、生产 Worker 与入口 chunk
npm run parity      # Node 侧的 build ID 与 tests/fixtures/browser-build.json 比对
```

`npm run parity -- --browser` 会起一个检查页，用要测的浏览器（例如 Safari）打开即可采集浏览器侧结果。

## 部署

```sh
npx wrangler deploy
```

Cloudflare 免费版即可。Durable Object 使用 SQLite 存储，配置见 `wrangler.jsonc`。

**为什么 VM 不放服务端**：免费版 Worker 单请求 CPU 约 10 ms，而恢复 VM 加载运行时的冷启动就可能超出（spike 里首次唤醒墙钟 48 ms，见 `docs/spike-results.md`）。所以服务端只做 JSON 解析和一次遍历校验，真正的 VM 恢复与运行都在读者的浏览器里。

## 升级 psychoscript

旧快照与新 build 不兼容，所以升级必须整套重来：

1. 修改 `package.json` 里 `psychoscript` 的版本并 `npm install`。
2. `npm run gen:genesis`：重新生成 `worker/genesis.ts`、`worker/baseline.ts` 与 `worker/knownStrings.ts`（knownStrings 由同一脚本一并生成，没有单独的命令）。
3. `npm run verify`：确认 `knownStrings.ts` 与当前程序一致。
4. `npm run parity -- --browser`，用浏览器（建议 Chrome 与 Safari 各一次）采集；再 `npm run parity` 确认浏览器与 Node 的 build ID 一致。
5. 更新 `tests/fixtures/browser-build.json`（`--browser` 采集通过后会自动写入）。
6. 把 `worker/index.ts` 里的 `DO_NAME`（现为 `relay-v4`）换成新名字，因为 Durable Object 里的旧快照与新 build 不兼容；换名即从新的创世快照重新开始。
7. `npm test`、`npm run build`，再部署。

另外：`vite/patchPsychoscript.ts` 的补丁按 0.3.0 的源码写成，升级后若正则不再匹配，构建会失败，需要对照新源码调整。

## 已知局限

- **Safari 需要补丁**：Safari 的 BigInt 上限使 psychoscript 0.3.0 的 `limits.js` 在加载时抛错，本站在构建期打补丁；`*` 与 `**` 在接近 BigInt 上限时 Safari 抛宿主 RangeError，而 Chrome 抛 VM 的 RangeError（本站三个房间不会触达）。
- **浏览器缺 `setImmediate`**：psychoscript 用它让出时间片，本站用 MessageChannel 补上。
- **ReDoS 无法被 `timeoutMs` 打断**：正则回溯发生在宿主的正则引擎里，只能靠宿主从外面终止，沙箱靶场里是 3 秒后终止 Web Worker。
- **快照没有签名**：Psychoscript 只负责存储与原样恢复。要防篡改，宿主需自行加 HMAC 之类的签名（快照手术台演示了做法）。
- 接力的信任模型是对抗性校验加社区回滚，不是密码学保证；相关阈值见 `worker/relayCore.ts`。
- iOS 上沙箱 Worker 的启动耗时未做完整实测。

## 致谢与链接

- Psychoscript：<https://github.com/anomalyco/psychoscript>，官网 <https://psychoscript.com>
- James Long 的博客：<https://jamesbox.exe.xyz/vmblog/>
- OpenCode 团队开源了 Psychoscript。

## 许可

[MIT](LICENSE)。
