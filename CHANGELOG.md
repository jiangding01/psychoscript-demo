# 更新日志 / Changelog

## 0.3.0（2026-11-30）

升级 psychoscript 0.4.0；接力数据从头开始。 / Upgrade to psychoscript 0.4.0; the relay starts over.

### 变更 / Changed

- **升级 psychoscript 0.3.0 → 0.4.0（精确锁定）。** 快照格式号 3 → 4，build 变为 `0.4.0+9b6601c4b55a8ff8`；三个房间行为不变，Safari BigInt 补丁与 setImmediate 补丁仍需要、仍生效。 / **psychoscript 0.3.0 → 0.4.0 (exact pin).** Snapshot format 3 → 4 and a new build ID; the three rooms behave the same, and the Safari BigInt patch and setImmediate polyfill are still needed and still applied.
- **接力数据从头开始（存储实例改名为 relay-v5，旧 relay-v4 数据保留未删）。** 0.3.0 的快照无法在 0.4.0 下恢复。 / **The relay starts over from the genesis snapshot (storage instance renamed to relay-v5; relay-v4 data kept, not deleted).** 0.3.0 snapshots cannot be restored by 0.4.0.
- 快照格式号不再写死：服务端校验比较 genesis 基准里的 `format`，构建期入口块断言的签名也由它拼出；升级时重跑 `npm run gen:genesis` 即可。 / The snapshot format is no longer hard-coded: validation and the entry-chunk check derive it from the genesis baseline.
- 恢复前的特性检测按 0.4.0 重新审计，补 `DataView`、`ArrayBuffer.prototype.slice`（均为 ES2015，不会额外排除浏览器）。 / Feature detection re-audited for 0.4.0 (adds DataView and ArrayBuffer.prototype.slice).

### 安全 / Security

- **记录类型白名单（KNOWN_TYPES）**：服务端逐条检查快照记录的类型 `t`，只放行合法快照里出现过的类型；此前只靠混有全局名的已知字符串表判断，伪造的 `ArrayBuffer` / `Uint8Array` 等记录可能混过去。 / **Record-type allowlist**: each snapshot record's `t` must be a type real snapshots contain; previously a forged `ArrayBuffer` / `Uint8Array` record could slip through the known-strings table.
- **恢复失败上报带 build**：服务端只采纳与当前基准同 build 的上报，缺失或不符返回 409 且不计数，堵住换存储实例后旧页面按旧版本号上报、撞上新链同号快照而误回滚的窗口。 / **Failure reports carry the build**: reports without it or from another build get 409 and are not counted, so stale pages cannot roll back the new chain.

### 修复 / Fixed

- 一致性检查页（`npm run parity -- --browser`）的沙箱 Worker 项按正式握手先等 `ready` 再发代码，不再必然失败。 / The parity page's sandbox-Worker check now waits for `ready` before sending code, as the real page does.

## 0.2.0（2026-11-26）

手术台、靶场加引导并重排布局；接力房间与全站体验修复。 / Guided walkthroughs and new layouts for Surgery and the Sandbox range; UX fixes for the relay room and site-wide.

### 新增 / Added

- **三步说明 / Three-step guide**：手术台、靶场标题下用「场景 / 你来试 / 这说明什么」三句话讲清楚为什么关心、第一步点哪、结果说明什么；原导语并入其中。 / Scene / Your turn / What it shows, under the Surgery and Sandbox titles; the old leads were folded in.
- **手术台步骤条 / Surgery step bar**：改价 → 恢复 → 看小票 → 开签名，当前步由状态推导（`guideStep`），乱序操作也落到合理步骤；目标控件琥珀描边 + 一次脉冲（减弱动效时只描边）。 / Edit → Resume → Receipt → Sign, derived from state; the target control gets an amber outline and one pulse (outline only with reduced motion).
- **靶场结果大白话 / Plain-language sandbox results**：结论与该卡预期一致时显示该卡说明，否则退回通用解释；说明已对照实跑输出改写。 / Each card's note is shown when the verdict matches its expectation, otherwise the generic explanation.

### 变更 / Changed

- 手术台开局输入框填原值 80（原预填 1），由用户自己改成 1。 / Surgery now starts with the original total 80 in the input.
- 手术台宽屏（≥960px）：左栏代码 + 结果，右栏步骤条 + 操作区并吸顶；快照解剖默认只显示一行摘要和可编辑记录，完整结构折叠；切签名 / 幂等开关时上一轮小票灰显保留作对照。 / Surgery wide layout: code + results on the left, sticky steps + controls on the right; the anatomy is collapsed to a summary line plus the editable record.
- 靶场运行中显示计时条，在 1s（timeoutMs）与 3s（强制断电）处标刻度。 / The sandbox shows a run timer with ticks at 1 s (timeoutMs) and 3 s (force-kill).
- 靶场标题改为「AI 写的脚本，能逃出来吗？」；攻击卡只留标题 + 徽章，宽屏左侧工作区（插座 / 编辑器 / 结果）吸顶，1280×800 首屏可见全部 17 张卡。 / Sandbox retitled; compact cards; the workbench is sticky on wide screens and all 17 cards fit on a 1280×800 screen.
- 接力：平板竖屏星空降到 260 高，首屏可见「接住它」；同网段被拒后按钮改为次要样式并说明原因；手机状态卡默认收起；选词面板换行排列；「遥测」改为「服务器记录」；加载中按钮显示「读取中…」。 / Relay: shorter sky on portrait tablets; secondary button and a clear reason after a same-network rejection; collapsible status cards on phones; wrapped word picker; "Telemetry" renamed; "Loading…" while loading.
- 顶栏元信息（OpenCode · MIT · npm 版本）挪到页脚；320 宽顶栏只留站点图标，不再横向溢出。 / The OpenCode · MIT · npm line moved to the footer; no horizontal overflow at 320 px.
- **接力数据从头开始（存储实例改名为 relay-v4，旧数据保留未删）。** / **The relay starts over from the genesis snapshot (storage instance renamed to relay-v4; old data kept, not deleted).**

## 0.1.0（2026-11-26）

首个公开版本。Psychoscript 演示站：VM 全部在浏览器里运行，Cloudflare Worker + Durable Object 只存快照、做廉价校验。

The first public release. A Psychoscript demo site: the VM runs entirely in the browser; a Cloudflare Worker + Durable Object only stores snapshots and does cheap validation.

### 新增 / Added

- **三个房间 / Three rooms**
  - 接力（`#/`）：访客一棒接一棒，每次恢复上一位访客挂起的 VM、再挂起上传。 / Relay (`#/`): each visitor resumes the previously suspended VM, runs one step, suspends and uploads it.
  - 快照手术台（`#/surgery`）：查看、修改快照里的变量并恢复；演示宿主层 HMAC-SHA256 签名与幂等键。 / Snapshot surgery (`#/surgery`): inspect and edit variables in a snapshot, then resume; shows host-level HMAC-SHA256 signing and idempotency keys.
  - 沙箱靶场（`#/sandbox`）：17 张攻击卡，每次运行新建 Web Worker，3 秒硬超时后终止。 / Sandbox range (`#/sandbox`): 17 attack cards, each run in a fresh Web Worker that is terminated after a 3 s hard timeout.
- **中英双语 / Bilingual (zh / en)**：强类型字典，缺键即类型检查失败；语言来源 `?lang=` → localStorage → `navigator.language`。 / Strongly typed dictionaries (a missing key fails typecheck); language picked from `?lang=`, then localStorage, then `navigator.language`.
- **接力信任模型 / Relay trust model**
  - 创世快照（genesis）在构建期固化（`npm run gen:genesis`），服务端校验每份快照的 build、hosts、runId、源码、limits 与它完全一致，并用已知字符串白名单限制快照内容。 / The genesis snapshot is baked at build time; the server requires every snapshot's build, hosts, runId, source and limits to equal it, and restricts contents with a known-strings allowlist.
  - 严格谱系栈：只能接链头、禁止自接，栈最多保留 10 份。 / Strict lineage stack: you can only extend the head, never your own upload; the stack keeps at most 10 snapshots.
  - 失败上报：2 个不同来源网段报告链头无法恢复即回滚到父快照。 / Failure reports: two distinct source prefixes reporting an unresumable head roll it back to its parent.
  - 冷却：被回滚快照的上传者来源冷却 24 小时。 / Cooldown: the uploader of a rolled-back snapshot is cooled down for 24 hours.
  - 限流：每来源每分钟 10 次写请求。 / Rate limit: 10 write requests per source per minute.
  - 防跨站伪造：写接口要求 `x-relay` 头、匹配的 Content-Type，且 `Sec-Fetch-Site` 为 same-origin（缺该头时检查 Origin）。 / Cross-site forgery guard: write endpoints require the `x-relay` header, a matching Content-Type, and `Sec-Fetch-Site: same-origin` (falling back to an Origin check when absent).
  - IPv6 按 /56 聚合为来源前缀（限流、自接、上报去重、冷却统一按它计）。 / IPv6 addresses are aggregated to /56 prefixes (used for rate limiting, self-extend, report de-duplication and cooldown).
- **Safari BigInt 补丁 / Safari BigInt patch**：构建期对 `psychoscript/dist/runtime/limits.js` 定点替换 `fitsBigIntSize`，避免 Safari 在模块求值时因 `1n << BigInt(1 << 20)` 抛 RangeError；`npm run build` 末尾用 `scripts/assertPatched.ts` 校验产物。 / A build-time patch of `fitsBigIntSize` in psychoscript's `limits.js` avoids a RangeError at module evaluation in Safari; the build asserts the output is patched.
- **浏览器 setImmediate 补丁 / Browser setImmediate polyfill**：用 MessageChannel 补齐 `setImmediate`（主线程与沙箱 Worker 共用），否则超过一个时间片的运行会失败；另补 `Promise.withResolvers`。 / A MessageChannel-based `setImmediate` (shared by the main thread and the sandbox Worker), without which runs longer than one time slice fail; `Promise.withResolvers` is also polyfilled.
- 构建期一致性检查 `npm run parity`（Node 与浏览器 build ID 比对）与 `npm run verify`。 / Build parity check (`npm run parity`) and `npm run verify`.

### 说明 / Notes

- 删除一次性 spike 验证代码。 / Removed the one-off spike verification code.
