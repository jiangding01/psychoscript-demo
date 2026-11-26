# 可行性验证结果（2026-11-26）

环境：macOS，Node 24.22.2，psychoscript 0.3.0（锁定精确版本），wrangler 4.168.0（本地 workerd）。
脚本：spike 代码为一次性验证，已在 0.1.0 删除，本文只保留结论与数据。

## 1. 漂流瓶程序（Node）
程序停在 `await nextVisitor()`；每步 = 恢复 → 交付访客 → 跑到下一次 `nextVisitor` → 挂起 → toBytes。

| 步数 | 快照原始 | gzip | 星星 |
|---|---|---|---|
| 初始 | 7,072 B | – | 0 |
| 10 | 11,655 B | 2,695 B | 10 |
| 100 | 45,541 B | 6,587 B | 100 |
| 120（达到上限） | 52,823 B | 7,425 B | 120 |
| 300 | 41,855 B | 6,776 B | 120 |

保留最近 120 颗星后，快照稳定在约 42–53 KB，gzip 约 7 KB。
恢复 + 跑一步（暖启动，50 次）：p50 0.77 ms，p90 1.21 ms；首次冷启动约 12 ms。

## 2. 浏览器（Chrome，内置预览）
Vite 打包：JS 541 KB，gzip 163 KB；无 node: 依赖，直接可跑。
连续 150 步：p50 0.70 ms，p90 1.00 ms，首步 2.9 ms，快照 44,259 B。

## 3. Cloudflare Worker（wrangler dev 本地 workerd）
- 包体 967.76 KiB / gzip 220.20 KiB（免费版上限 3 MB，够用）。
- 架构：边缘 Worker 执行恢复，Durable Object（SQLite）只存快照 + 版本号做 CAS。
- 串行 5 次唤醒：首次墙钟 48 ms（含冷编译），之后 1–2 ms。
- 并发 10 个请求：8 个成功、2 个重试 5 次后 503；wakes 计数无丢失（CAS 生效）。
- 未验证：线上真实 CPU 时间（需 `wrangler login` 后部署，用 `wrangler tail` 看 cpuTime）。

## 4. 两个坑（均复现）
- 重放：同一份快照恢复两次 → 下了 2 单（order id 1、2）。
- 篡改：快照是明文 JSON，含程序源码；把寄存器数组里的 total 80 改成 1、budget 改成 999999 → 程序以 total=1 下单。
  盲目全局替换数字会命中记录引用，报 `SnapshotError: record 99999 does not exist`，需定位到具体寄存器。

## 5. 线上 CPU 时间（2026-11-26，workers.dev，wrangler tail）
12 次 /wake（请求经代理落在 LAX）：cpuTime（ms）264（冷）、63、51、97、109、15、6、6、8、7、11、109。
- 新 isolate 冷启动（含编译程序 + prelude）50–264 ms；热请求 6–15 ms。
- 免费版 10 ms CPU 上限不够用（本次未被掐断，但不可依赖）；需 Workers 付费版，或改由浏览器执行。
