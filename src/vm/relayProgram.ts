// 漂流瓶程序：一直停在 await nextVisitor() 上，每来一位访客就加一颗星（最多保留 120 颗）。
// 注意：此处的源码字符串会被原样写进快照 header，服务端用它做全等校验，改动即视为新版本（需重新生成 genesis）。

/** 星空最多保留的星星数（程序里的上限，页面文案也从这里读）。 */
export const MAX_STARS = 120

/** 固定的 runId：genesis 快照的 header.runId，服务端要求每份快照都等于它。 */
export const RELAY_RUN_ID = '7f3c2a10-5b4e-4d6a-9c1f-2e8b0d4a6c35'

export const RELAY_CODE = `
const sky = []
const edges = []
let wakes = 0
const hash = (n) => {
  let x = (n * 2654435761) % 4294967296
  x = ((x ^ (x >>> 15)) >>> 0) * 2246822519 % 4294967296
  return x / 4294967296
}
while (true) {
  const v = await nextVisitor({ wakes, stars: sky, edges })
  wakes += 1
  const star = { id: wakes, x: hash(wakes * 7 + 1), y: hash(wakes * 13 + 5), color: v.color, word: v.word, device: v.device }
  let best = null
  let bestD = Infinity
  for (const s of sky) {
    const d = (s.x - star.x) ** 2 + (s.y - star.y) ** 2
    if (d < bestD) { bestD = d; best = s }
  }
  sky.push(star)
  if (best) edges.push([best.id, star.id])
  while (sky.length > ${MAX_STARS}) {
    const gone = sky.shift()
    for (let i = edges.length - 1; i >= 0; i--) {
      if (edges[i][0] === gone.id || edges[i][1] === gone.id) edges.splice(i, 1)
    }
  }
  report({ wakes, stars: sky, edges })
}
`
