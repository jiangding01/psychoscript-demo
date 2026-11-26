// 接力常量（不依赖 VM，首页主包可以直接引用；relayClient 也从这里取，保证两边一致）。

/** 409 冲突时自动换到最新快照重跑的上限。 */
export const MAX_ATTEMPTS = 3
