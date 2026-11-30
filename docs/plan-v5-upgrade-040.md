# 方案 v5：psychoscript 0.3.0 → 0.4.0（站点 0.3.0）

## 背景与依据
上游 2026-11-27 发布 0.4.0。摸底实测（证据为一次性实测记录）结论：快照记录编码不变（Obj 仍 `t/f/p/x/o`、o 三元组；宿主副本仍 `t:'Object'`+`e`），只多一条 `ArrayBuffer` 全局记录、引用下标顺延 1；三个房间行为不变（16 张卡报错原文逐字相同，ReDoS 仍需外部 terminate，HMAC/幂等 7 项通过）。阻断升级的只有写死的 `SNAPSHOT_FORMAT = 3`。Safari BigInt 补丁与 setImmediate polyfill 在 0.4.0 仍需要、仍生效（limits.js 逐字相同，driver.js:60 仍只用 setImmediate）。

## 做什么
1. 依赖：`psychoscript` 精确锁定 `0.4.0`（acorn 随之 8.16.0）。本机镜像无此版本时对该次安装用 npmjs 源；lockfile 公开前仍按导出流程统一改为 npmjs。
2. 格式号不再写死：`worker/validate.ts` 的期望 format 从 genesis 快照读出（构建期常量，与 genesis 同源生成），下次升级只需重跑 gen:genesis。`scripts/verify.ts:107` 的「错误格式应被拒」用例改为「genesis.format ± 1」；`tests/surgeryFlow.test.ts:104` 改为断言等于 genesis 的 format，而非字面量。
3. 重新生成：`npm run gen:genesis`（genesis、baseline、knownStrings）。
4. 存储实例改名 `relay-v5`：0.3.0 的快照在 0.4.0 下无法恢复（format 3 ≠ 4，build 也不同），接力必须从头开始；旧实例不删除。
5. 修 `scripts/parity/page.ts:52-56` 沙箱 Worker 握手（未处理先发的 `{type:'ready'}`，既有 bug），然后用 Chromium 采集并更新 `tests/fixtures/browser-build.json`。Safari 无法自动化采集：以用户 iPhone（WebKit）线上接一棒作为 WebKit 验收，fixture 注明采集浏览器。
6. 版本号显示：页面上「npm 0.3.0」若为写死，改为构建期读取 psychoscript 实际版本；README、tech-plan、features.ts、polyfill 注释中的版本字样同步。
7. 站点版本 0.3.0，CHANGELOG 记录：升级 0.4.0、接力清零（relay-v5）、格式号改为派生、parity 握手修复。

## 对抗式审查后的修订（v5.1，以本节为准）
1. **入口块断言随格式派生**：`scripts/assertEntryChunk.ts:7` 写死了 `"format\":3,\"header"` 签名，升级后会永远通过、防线失效。改为由 BASELINE.format 拼出签名，并加测试断言该签名能在 GENESIS_JSON 中找到。
2. **兼容性特性清单重审**：对比 0.3.0 与 0.4.0 的 dist，列出恢复/运行路径新调用的宿主 API（如 ArrayBuffer 的 resizable/transfer、TextDecoder 新用法等），补进 `src/vm/features.ts` 的 REQUIRED_FEATURES；缺任一项就归为不兼容、不上报——避免旧浏览器被误判为 VM 错误并凑够 2 个上报把好链头回滚。结论与审计方法写进 README 升级步骤。
3. **format 用 baseline 字段**：`scripts/genGenesis.ts` 的 baselineOf 增加 `format`，validate 比较 `ref.format`（build 全等已是主校验，format 为冗余检查，不另造常量）。原第 2 步据此调整。
4. **记录类型白名单（既有缺口一并修）**：validate.ts:36 只靠混有全局名的 KNOWN_STRINGS 判断 `r.t`，伪造 `{t:'ArrayBuffer',…}` 之类记录可能通过。genKnown 另生成 `KNOWN_TYPES`（genesis 中实际出现的记录类型），validate 逐条检查 `r.t ∈ KNOWN_TYPES`；补反例测试（伪造 ArrayBuffer/Bytes 记录被拒）。
5. **失败上报带 build**：ReportDTO 增加 build，服务端忽略缺失或与当前 baseline 不一致的上报（堵住部署瞬间旧页面向 relay-v5 同号版本上报的小窗口）。补测试。
6. 删除原第 6 步的「若写死」：`src/vm/version.ts` 已从 BASELINE 派生，只需同步文档与注释中的版本字样。
7. README：relay-v4 → relay-v5；升级步骤补「features 审计」。
8. 证据补测：在 VM 内试 `new ArrayBuffer(2**31)` 等大分配，记录行为（为「撑爆内存」卡与文章提供依据），不新增攻击卡。
9. 正式步骤（实现后、由编排者执行）：文章按 0.4.0 改写（第 55/86/132/138/142/143 行等）；公开仓库重新导出并推送。

## 不做
不加新攻击卡（例如对象 sort 抛 TypeError）；不改 UI；不追上游 dev 分支未发布的浏览器支持（0.4.0 不含）。

## 测试与验收
- typecheck、test（连跑 2 次）、verify、build（assertPatched 必须报补丁已打上）、parity（Chromium，含沙箱 Worker 一项）。
- 新增/修改测试：format 派生（genesis.format 与 validate 期望一致；format±1 被拒）。
- 证据脚本串行重跑（避免 CPU 干扰），更新 article/evidence；ReDoS 至少 3 次取中位。
- 部署后线上：三个房间复验；接力第 1 棒（桌面）+ 第 2 棒（用户 iPhone）。

## 风险
- 线上已打开旧页面的用户：新 Worker 返回 relay-v5 的快照（build 不同），旧前端会进入不兼容态并提示刷新（既有逻辑），可接受。
- 本机镜像与 npmjs 混用导致 lockfile 源不一：只影响本地；公开导出时统一改写并验证 `npm ci`。

## 回滚
`wrangler rollback` 到 0.2.0 的 Version 4dbba836（其 DO 名为 relay-v4，数据仍在）；代码 `git revert`。
