// 在任意引擎里生成接力程序的初始快照，取出与「跨引擎能否接力」相关的基准值。
// Node（经 noBuffer 预加载）与各浏览器的结果必须完全一致，否则彼此的快照接不上。
import { globalNames } from 'psychoscript'
import { createInitialSnapshot } from '../../src/vm/relay.ts'

export type BuildProbe = { build: string; hosts: string; bytecode: string; sourceHash: string; limits: string; globalNames: number }

export const probeBuild = async (): Promise<BuildProbe> => {
  const snap = JSON.parse(new TextDecoder().decode(await createInitialSnapshot())) as {
    header: { build: string; hosts: string; limits: unknown; sources: { hash: string; bytecode: string }[] }
  }
  const h = snap.header
  return {
    build: h.build,
    hosts: h.hosts,
    bytecode: h.sources[0]!.bytecode,
    sourceHash: h.sources[0]!.hash,
    limits: JSON.stringify(h.limits),
    globalNames: [...globalNames].length,
  }
}
