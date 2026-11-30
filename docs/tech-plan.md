# 技术方案 v3（2026-11-26）：审查修复 + 剩余房间 + 多语言 + 上线

输入：四路代码审查 + 一轮方案对抗式审查（v1 → v2 的改动见文末）。

## 目标与验收

- 接力不会被单个来源永久搞死；坏快照的代价有上限（每位读者最多 2 次恢复尝试）。
- iPhone / Safari 能加载并接力，与桌面 Chrome 互相接得上（同一 build）。
- 三个房间 + 中英双语按设计稿上线 Cloudflare 免费版，Worker 单请求 CPU 实测 < 10 ms。
- 每个阶段：typecheck / verify / test / build 全绿，check 审查通过后进入下一阶段。

## 不做

- 服务端不执行 VM（免费版 CPU 不够，已实测）。
- 不做带密钥的管理接口；不加新依赖（Safari 补丁不用 patch-package）。
- 不做 React 组件渲染测试；界面靠浏览器实测 + 截图。
- 不做日语、韩语；不给上游提 issue（对外动作，另征求同意）。
- 不防多 IP 协同攻击（只能靠服务端执行根治，免费版做不到）；在页面与文章里如实说明。

## 已核实的前提

1. 浏览器之间 build 一致：0.3.0 时 Chromium、Safari 27.2（补丁后）均为 `0.3.0+283dbb58f6a79921`；升级 0.4.0 后 Chromium 实测 `0.4.0+9b6601c4b55a8ff8`（`tests/fixtures/browser-build.json`），Safari 待线上 iPhone 接棒验收。Node 因宿主有 `Buffer`（0.4.0 `dist/runtime/globals.js:155` 在**模块求值时**判断）多一个全局，build 为 `0.4.0+06b194194a7534a9`（0.3.0 时为 `+b06ae46f…`）。
2. 0.3.0 在 Safari 加载即抛 RangeError，来源 `dist/runtime/limits.js` 的 `1n << BigInt(1 << 20)`；0.4.0 的 `limits.js` 与 0.3.0 逐字相同，构建期补丁仍需要、仍生效。
3. 超时与限制写在快照 header：`limits` 取自快照而非 `Runtime.make`；计时为 `timeoutMs - budget.activeMs`，跨恢复累计（上游 `execute.ts:171-176, 189, 375, 437`）。

## 方案

### A. 接力信任模型

数据流：

```
构建期 genGenesis（node --import noBuffer）──► worker/genesis.ts：初始快照 + 基准{build,hosts,bytecode,sourceHash,runId,limits}
浏览器 ──GET /api/relay──► Worker ──► RelayStore DO
浏览器 ◄── {head:{v,snap}, parent:{v,snap}|null, history} ──（首屏这一次 GET 带齐，接力复用）
浏览器：恢复 head；失败 → POST /api/relay/report{v, build}，并用 parent（或 genesis）本地接一棒只展示
       build 不一致直接停（显示不兼容，不上报不上传）
浏览器 ──POST {parent:head.v, snapshot}──► Worker 校验 ──► DO：CAS（parent 必须等于链头；禁止自接）
DO：同一链头收到 2 个不同前缀的失败上报 → 出栈回到父快照
```

1. **不用快照内置超时**：genesis 以 `Runtime.make({ limits: {} })`（省略 timeoutMs；传 null 不合法）生成，快照 header 实测为 `{"timeoutMs":null,"maxOutputBytes":64000}`；客户端每次恢复用 `AbortSignal.timeout(1500)` 传给 `program.run({ signal })`，被打断时 run **reject 一个 AbortError**，客户端 catch 后归为「恢复失败」。Node 已实测：300 ms 打断死循环、期间事件循环正常让出（20 ms interval 触发 14 次）、挂起后恢复的死循环同样能打断；浏览器在 P1b 第一步复测。注意 `maxOutputBytes` 只截断程序**结束**时的结果，对永不结束的接力程序不构成防护，不作为防护措施。服务端要求 `header.limits` 与基准**完全相等**，`budget.activeMs` 不参与任何判定。实施第一步先在 Node 与浏览器实测「signal 能打断 `while(true){}` 且主线程不被冻住」；若不成立，回退为方案 (b)：客户端恢复前把 `budget.activeMs` 置 0、服务端要求 0 ≤ activeMs < 500、genesis 用 `timeoutMs: 1500`。
2. **基准构建期固化**：`scripts/noBuffer.ts`（只做 `delete globalThis.Buffer`）通过 `node --import` 预加载；`scripts/genGenesis.ts` 生成 `worker/genesis.ts` 与 `worker/knownStrings.ts`。verify 与 test 同样用 `--import` 预加载。断言 build、hosts、bytecode 三项都等于浏览器实测（由 `scripts/checkBuildParity.ts` 在浏览器里取值后写入 `tests/fixtures/browser-build.json`）。runId 固定。
3. **严格血缘栈 + 多来源回滚（v3，替代 v1 的环与 v2 的背书）**：DO 保存最近 10 份已接受快照组成的**血缘栈**（每份 `{v, parent, uploaderPrefix, at, device, colo, failReports:Set<prefix>}`），栈空时链头为内置 genesis。前缀 = IPv4 地址 / IPv6 /56（家宽常一次分到 /56 甚至 /48，按 /64 聚合可被同一用户轻易绕开）。
   - **只能接链头**：POST 的 `parent` 必须等于当前链头版本，否则 409 并返回最新链头。genesis 只在栈为空时可作 parent。
   - **禁止自接**：上传者前缀等于链头上传者前缀时 409 `self-extend`；客户端提示「你和上一棒来自同一个网络出口，等别人接一棒再来」，并允许本地接一棒（只展示不上传）。同一 NAT / CGNAT 后的读者会受影响，如实说明。
   - **恢复失败上报**：只有两类算「失败」：VM 抛出的非 SnapshotError 异常；或超时——且 `signal.reason` 是超时、恢复全程 `document.visibilityState === 'visible'`、先 1500 ms 超时后再以 5000 ms 重试一次仍超时。卸载 / 离开页面引起的 abort、网络错误、build 不一致都**不上报**。满足条件才 POST `/api/relay/report {v, build}`；服务端只采纳 build 与当前基准相同的上报，缺失或不符返回 409 `build-mismatch` 且不计数（堵住换存储实例后旧页面按旧版本号上报、恰好撞上新链同号快照的窗口）。
   - **回滚冷却**：快照因上报出栈时，其上传者前缀进入 24 小时冷却（禁止 POST 接力，且其上报不计数），单来源最多造成一次回滚；冷却表与限流表共用上限与过期清理。服务端记录上报前缀（排除该快照的上传者），**达到 2 个不同前缀**即把链头出栈，回到它的父快照（父快照原样保留，不丢数据）。
   - **回滚前的读者**：恢复失败后在本地用链头的父快照（GET 时一并返回 `parent` 快照，没有则 genesis）接一棒并展示，但不上传，文案说明「这一棒暂时坏了，正在等更多读者确认」。
   - **代价上限**：每位读者最多 2 次恢复（链头 + 父快照）；单来源攻击者每次只能在**别人**上传的链头上叠一份坏快照，2 位读者上报后自动回滚，好快照全部保留；伪造上报需要 2 个不同前缀（多来源，不在防护范围）。
   - 栈只留 10 份：连续 10 次回滚后栈空，回到 genesis，需要攻击者持续 10 轮且每轮都有诚实上传，属于多轮攻击，接受。
4. **访客字段强类型**：color / word / device 槽位必须是字符串字面量且在集合内；星星坐标为 [0,1] 有限数；前端 report 类型收窄 + ErrorBoundary。
5. **限流**：按前缀（IPv4 / IPv6 /56）每分钟 10 次 POST；不设全局上限（可被反用）。计数 Map 上限 5000，满了先清过期项，仍满则对新前缀返回 429。请求体流式读取，超 64 KB 立即 413。
6. **写接口防跨站伪造（CSRF）**：POST `/api/relay` 与 `/api/relay/report` 都过 `checkWriteRequest`（worker/api.ts），不通过返回 403：
   - 必须带自定义头 `x-relay: 1`：跨站请求带自定义头必然触发 CORS 预检，而 Worker 不响应预检，浏览器不会发出正式请求；
   - `Content-Type` 必须是接口要求的非简单类型（上传 `application/gzip`，上报 `application/json`），同样迫使预检，挡住 no-cors 的 `text/plain` 简单请求；
   - `Sec-Fetch-Site` 必须是 `same-origin`；浏览器没带该头（旧浏览器）时改为比对 `Origin` 与请求的 origin，必须相同；两者都没有一律拒绝。
   - 非浏览器客户端（curl、脚本）本就不受同源策略约束，伪造这些头没有意义，它们由前缀限流、冷却与多来源回滚规则约束。
7. **免费额度降级**：每位参与者 2 次 API 请求（首屏 GET + POST）。Worker 或 DO 返回 429/5xx 时，页面降级为只读（能看星空、能「带回家」本地跑，不能上传），文案如实说明。

### B. Safari 补丁

- `vite/patchPsychoscript.ts`：在 `load` 钩子里对 `psychoscript/dist/runtime/limits.js` 做定点替换，`fitsBigIntSize` 改为 `((v < 0n ? -v : v) >> BigInt(MAX_BIGINT_BITS)) === 0n`（与原 `v < 2^MAX && v > -2^MAX` 严格等价）。插件同时注册到 `plugins` 与 `worker.plugins`；`optimizeDeps.exclude: ['psychoscript']`，让 dev 也走插件。
- **产物断言**：`scripts/assertPatched.ts` 在 `npm run build` 末尾扫描 `dist/client/**/*.js`：出现 `1n<<BigInt(` 或缺少补丁标记即构建失败。
- 单测：边界取真实边界 `±(2^(2^20) − 1)`、`±2^(2^20)`、`±(2^(2^20) + 1)` 与小值，补丁函数与原逻辑结果一致（Node 可算）。
- 已知差异（写进文档，不阻断）：`operations.ts:222` 的 `*`、`:233` 的 `**` 在接近上限时 Safari 抛宿主 RangeError，Chrome 抛 VM 的 RangeError。接力与靶场都不触达。
- 验收：构建产物在 Safari 里加载并完成一次接力；沙箱 Worker 包在 Safari 能 ready。

### C. 接力客户端与界面修复

- `useRelay`：AbortController 贯穿请求与恢复，卸载即取消；busy 提到模块级；HTTP 非 2xx 抛 `HttpError`；只有 fetch 失败算网络错误；`exhausted` 仅在 FAILED 后成立。
- 前端审查项：跳转链接焦点（main 加 `tabIndex={-1}`）、StarPicker 改 button + `aria-pressed`、「接住它」用 `aria-disabled`、常驻 visually-hidden `role=status`、手机选择器改为 dock 上方底部面板 + `scroll-padding-bottom`、<420px 代码行只渲染 `await nextVisitor()` 并保留「停在这里」、og:image（1200×630 接力首屏截图）+ `summary_large_image`、色块 44px、HistoryList 用「你」徽章替代 inset 左装饰、路由切换聚焦 + scrollTo 移入 effect、`<p aria-label>` 改可见文字、safe-area 左右 gutter、Sky 首屏尺寸闪动、文案去掉不可验证与 AI 腔说法、写死的数字改为从数据 / package.json 读取。

### D. 沙箱靶场

- 每次运行新建 Worker：收到 `ready` 后才开始 3 秒计时；**ready 超时 10 秒**判为「沙箱加载失败」（不是断电）；结束即 terminate。
- 运行中卡片 `aria-disabled`；原型污染在主线程检查 `({}).pwned`，删掉 Worker 内的恒真检查。
- 按设计稿实现 `src/rooms/sandbox/`；单测：结果分类纯函数、ATTACKS 元数据；浏览器实测 ReDoS 断电、快速连点不串号、weather 插拔、Safari 能 ready。
- iOS 上 Worker 启动耗时未实测，上线前用 Safari 测一次并记录。

### E. 快照手术台

- 按设计稿实现 `src/rooms/surgery/`；状态机纯 reducer 单测（签名、幂等四种组合）；`findOrder` 按「恰好有 budget、total 两个键」精确匹配并单测；页面数字全部来自真实运行。

### F. 多语言（简体中文 + English）

- 零依赖强类型字典：`src/i18n/zh.ts` 为基准，`en.ts` 必须满足同一类型（缺键 typecheck 失败）；`useT()`；语言来源：`?lang=` → localStorage → `navigator.language`；导航加语言切换按钮并同步 `<html lang>`。
- 接力预设词改为语言无关 ID `w01…w12`：只增不删；未知 ID 显示「·」。快照、白名单、genesis 都只存 ID。
- 报错原文保持英文原样，旁附本地化解释。英文文案由 Opus 子代理翻译，主会话抽查术语（suspend / resume / snapshot / host function）。

### G. 上线与清理

- 删除 `spike/`、`dist-spike/`、`dist-worker/`、probe 临时文件；`scripts/checkBuildParity.ts` 保留。
- README（运行、测试、部署、升级 psychoscript 的步骤：重生成 genesis 与 knownStrings、重跑 parity）、CHANGELOG `0.1.0`。
- `wrangler deploy`；`wrangler tail` 抽样 30 次 POST 记录 cpuTime；Chrome、Safari 各接力一次；可选请用户 iPhone 接一棒。

## 阶段与并行

| 阶段 | 内容 | 执行 | 分支 |
|---|---|---|---|
| P1a | F 的基础设施（字典、切换、现有接力文案迁移）+ B 补丁与产物断言 + 路由与导航留好三个房间 | Opus | 在 UI 主线继续 |
| P1b | A + C | Opus | 自 P1a 拆出，独立开发 |
| P2 | D 沙箱靶场（文案写进字典） | Sonnet | 自 P1a 拆出，独立开发 |
| P3 | E 手术台（文案写进字典） | Sonnet | 自 P1a 拆出，独立开发 |
| P4 | 合并 → G 上线 | 主会话编排 | 发布 |

P1b / P2 / P3 都不改 `src/ui` 与 `src/i18n/index.ts`；各自只往 `zh.ts`、`en.ts` 里加**自己房间命名空间**下的键（`relay.*`、`sandbox.*`、`surgery.*`），合并冲突限于字典文件的相邻行，主会话手工合并。每个阶段合并后都可单独上线。

## 测试清单

- 接力：genesis 三项基准一致；伪造 build / hosts / runId / source / limits 被拒；color 为数字或引用被拒；parent ≠ 链头被拒；self-extend 被拒；坏链头 → 1 个前缀上报不回滚、2 个不同前缀上报回滚到父快照且父快照完好；上传者自己上报不计数；回滚后上传者前缀被冷却 24 小时；卸载引起的 abort、网络错误、build 不一致都不上报；上报不带 build 或 build 不符 409 且不计数；后台标签页超时不上报；栈空回到 genesis；build 不一致直接停；signal 打断死循环；409 / 429 / 5xx / 网络失败分类；卸载取消；限流按 IPv6 /56 聚合；写接口缺 x-relay 头、Content-Type 不符、跨站 Sec-Fetch-Site、无 Sec-Fetch-Site 时 Origin 不同源或缺失均 403。
- Safari：补丁边界单测；产物断言能拦住未打补丁的产物（构造一次失败用例）；Safari 实测接力与沙箱 ready。
- 沙箱：分类函数单测；ReDoS 断电、快速连点、ready 超时。
- 手术台：reducer 单测；篡改、签名拒绝、重放两单、幂等一单。
- 多语言：字典键完全一致（类型保证 + 单测）；切换后 `<html lang>` 正确。
- 界面：375 / 1280 截图（中英各一）；键盘全流程；reduced-motion。

## 最脆弱的假设

本方案假设「AbortSignal 能在 VM 步间打断执行，且执行期间主线程会让出」。如果不成立，一份精心构造的快照可能把读者的页面卡住。应对：A1 的实施第一步就验证；不成立则切换到方案 (b)（快照内置超时 + 服务端约束 activeMs），两种都不需要改协议以外的部分。

## 回滚

- 每阶段独立分支、独立提交；Worker 用 `wrangler rollback`。
- 线上状态只有 DO 里的三份快照，可整体丢弃（换 DO 名重新部署即回到 genesis）。

## 需要的账号与凭据

- Cloudflare：已 `wrangler login`。不新增密钥。

## v3 定稿补丁（第三轮对抗式审查）

1. 单来源可「抢先叠坏 + 回滚后再叠」把链冻在原地 → 被回滚快照的上传者前缀冷却 24 小时。
2. 卸载 abort、后台节流、低电量会误报 → 只在可见页面、两次超时（1.5 s + 5 s）后才上报；卸载、网络、build 不一致不上报。

方案审查三轮结束，进入实施。

## v2 → v3 的改动（第二轮对抗式审查）

1. 背书模型有两条单来源破坏路径（用 genesis 把 endorsed 拉回；以 endorsed 为 parent 跳过并覆盖好的 latest）→ 改为严格血缘栈：只能接链头，回滚需 2 个不同前缀上报失败，父快照保留不丢。
2. `timeoutMs: null` 不合法 → 省略；AbortSignal 打断以 reject AbortError 的形式出现（Node 实测成立）。
3. `maxOutputBytes` 对接力无效，不再当作防护。
4. 禁止自接会影响同一 NAT 出口的读者 → 客户端提示并允许本地接一棒。

## v1 → v2 的改动（来自对抗式审查）

1. 新增：快照内置超时跨恢复累计，会让链自然死亡且可被廉价攻击 → 改用客户端 AbortSignal，限制随 genesis 固定。
2. 20 份环 + 5 级回退可被单来源持续填满 → 改为 latest / endorsed / genesis 三份 + 跨来源背书 + 禁止自接。
3. 删除全局写入上限（会被反用为拒绝服务）。
4. `delete Buffer` 放在脚本顶部无效（ESM 导入提升）→ `node --import` 预加载。
5. Safari 补丁可能在 dev 与 worker 子构建里静默失效 → load 钩子 + worker.plugins + 产物断言；边界单测取真实边界。
6. 沙箱新增 ready 超时。
7. 预设词 ID 只增不删、未知 ID 兜底。
8. 阶段改为先做 P1a 共享基础，再三线并行。
9. 接力复用首屏 GET，超额度降级只读。
