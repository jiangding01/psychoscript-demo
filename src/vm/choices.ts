// 访客可选项：同时被前端选择器与服务端校验使用。
export const COLORS = ['#f5a623', '#ff6b6b', '#4ecdc4', '#6c8cff', '#c792ea', '#7bd88f', '#ffd166', '#f4f1ea'] as const
// 预设词只存语言无关的 ID，显示文案在字典 relay.words.<ID>。
// 只增不删、不改含义：旧快照里的 ID 必须一直能通过服务端白名单；新增词往后编号（w13…），并同步重新生成 knownStrings。
export const WORDS = ['w01', 'w02', 'w03', 'w04', 'w05', 'w06', 'w07', 'w08', 'w09', 'w10', 'w11', 'w12'] as const
export const DEVICES = ['mobile', 'desktop'] as const

export type WordId = (typeof WORDS)[number]
export type ColorId = (typeof COLORS)[number]
export type Device = (typeof DEVICES)[number]
