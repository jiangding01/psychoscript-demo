// 收集 worker/knownStrings.ts 的内容：跑一遍真实快照，收集所有「非访客数据」的字符串、对象键，以及 records 实际出现过的记录类型（t）。
// 由 scripts/genGenesis.ts 调用写文件（npm run gen:genesis）；verify 用它检查文件是否过期。
import { COLORS, DEVICES, WORDS } from '../src/vm/choices.ts'
import { createInitialSnapshot, stepRelay } from '../src/vm/relay.ts'

const visitorSet = new Set<string>([...COLORS, ...WORDS, ...DEVICES])
const strings = new Set<string>()
const keys = new Set<string>()
const types = new Set<string>()
const runIdPat = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(:\d+)?$/
const walk = (v: unknown) => {
  if (typeof v === 'string') {
    if (!visitorSet.has(v) && !runIdPat.test(v)) strings.add(v)
  } else if (Array.isArray(v)) v.forEach(walk)
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      keys.add(k)
      walk(x)
    }
}
const collect = (b: Uint8Array) => {
  const records = (JSON.parse(new TextDecoder().decode(b)) as { records: { t?: unknown }[] }).records
  for (const r of records) if (typeof r.t === 'string') types.add(r.t)
  walk(records)
}

export const collectKnown = async () => {
  let b = await createInitialSnapshot()
  collect(b)
  for (let i = 0; i < 135; i++) {
    b = (await stepRelay(b, { color: COLORS[i % COLORS.length], word: WORDS[i % WORDS.length], device: DEVICES[i % 2] })).bytes
    if (i < 4 || i % 10 === 0 || i > 118) collect(b)
  }
  return { strings: [...strings].sort(), keys: [...keys].sort(), types: [...types].sort() }
}

export const render = (k: { strings: string[]; keys: string[]; types: string[] }) =>
  `// 由 scripts/genKnown.ts 生成，勿手改。快照 records 中允许出现的「非访客」字符串、对象键与记录类型。\n` +
  `export const KNOWN_STRINGS: ReadonlySet<string> = new Set(${JSON.stringify(k.strings)})\n` +
  `export const KNOWN_KEYS: ReadonlySet<string> = new Set(${JSON.stringify(k.keys)})\n` +
  `/** 合法快照里实际出现过的记录类型（records[i].t）；KNOWN_STRINGS 混有全局名，不能用来判断类型。 */\n` +
  `export const KNOWN_TYPES: ReadonlySet<string> = new Set(${JSON.stringify(k.types)})\n`
