// 通过 node --import ./scripts/noBuffer.ts 预加载：让 psychoscript 在「没有 Buffer」的环境里完成模块求值，
// 使 Node 下生成的快照 build / hosts 与浏览器一致（psychoscript 在模块求值时按 typeof Buffer 决定是否提供 Buffer 全局）。
// 必须用 --import 预加载：写在脚本顶部无效，ESM 的 import 会先于脚本正文求值。
// 求值完成后把 Buffer 还回去：Node 自带的 undici（fetch / Response / Headers）在懒加载时要用全局 Buffer，
// 一直删着会让宿主侧的值转换抛 ReferenceError。psychoscript 的全局表已在求值时定型，还回去不影响 build。
const g = globalThis as { Buffer?: unknown }
const saved = g.Buffer
delete g.Buffer
await import('psychoscript')
g.Buffer = saved

export {}
