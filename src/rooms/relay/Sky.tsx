import { useMemo } from 'react'
import type { Report, Star } from '../../vm/relay.ts'
import type { Handoff } from '../../vm/relayClient.ts'
import { useT } from '../../i18n/index.ts'
import type { Dict } from '../../i18n/index.ts'
import { deviceLabel, wordLabel } from './format.ts'
import styles from './Sky.module.css'

export type SkyProps = {
  report: Report | null
  history: Handoff[]
  /** 正在落下的星（播放下落 + 连线生长动画）。 */
  fallingId: number | null
  /** 视图尺寸：手机用更方的画幅。 */
  width: number
  height: number
  /** 首屏还在读快照。 */
  loading?: boolean
  /** 加载失败等提示，显示在画面中央。 */
  notice?: string
}

const PAD = 28
const FALL = 56

const hash = (n: number) => {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

const describe = (t: Dict, report: Report | null, loading?: boolean) => {
  if (loading) return t.relay.sky.describeLoading
  if (!report || report.stars.length === 0) return t.relay.sky.describeEmpty
  const newest = report.stars.at(-1)!
  return t.relay.sky.describe(report.stars.length, report.edges.length, newest.id, wordLabel(newest.word, t), deviceLabel(newest.device, t))
}

/** 星空：直接画程序变量 sky / edges，不是图片。 */
export const Sky = ({ report, history, fallingId, width, height, loading, notice }: SkyProps) => {
  const t = useT()
  const pos = (s: Star) => ({ x: PAD + s.x * (width - PAD * 2), y: PAD + 14 + s.y * (height - PAD * 2 - 14) })

  const dust = useMemo(
    () => Array.from({ length: Math.round((width * height) / 9000) }, (_, i) => ({ x: hash(i * 3 + 1) * width, y: hash(i * 5 + 2) * height, r: 0.5 + hash(i * 7 + 3) * 0.5 })),
    [width, height],
  )

  const stars = report?.stars ?? []
  const byId = new Map(stars.map((s) => [s.id, s]))
  const newest = stars.at(-1) ?? null
  const colo = newest ? history.find((h) => h.n === newest.id)?.colo : undefined

  const label = (() => {
    if (!newest) return null
    const p = pos(newest)
    const right = p.x > width / 2
    const below = p.y < height - 48
    return { x: p.x + (right ? -12 : 12), y: p.y + (below ? 30 : -22), anchor: right ? ('end' as const) : ('start' as const) }
  })()

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      // 显式宽高比：首屏在 SVG 布局完成前不会先按默认 150px 高度占位再跳到真实高度。
      style={{ aspectRatio: `${width} / ${height}` }}
      role="img" aria-label={describe(t, report, loading)} className={styles.sky} data-loading={loading || undefined}>
      <g fill="rgba(240,238,230,0.28)">
        {dust.map((d, i) => (
          <circle key={i} cx={d.x.toFixed(1)} cy={d.y.toFixed(1)} r={d.r.toFixed(2)} />
        ))}
      </g>
      <g stroke="rgba(240,238,230,0.16)" strokeWidth="1">
        {report?.edges.map(([a, b]) => {
          const sa = byId.get(a)
          const sb = byId.get(b)
          if (!sa || !sb || b === newest?.id) return null
          const pa = pos(sa)
          const pb = pos(sb)
          return <line key={`${a}-${b}`} x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y} />
        })}
      </g>
      {newest &&
        report?.edges
          .filter(([, b]) => b === newest.id)
          .map(([a]) => {
            const sa = byId.get(a)
            if (!sa) return null
            const pa = pos(sa)
            const pb = pos(newest)
            const len = Math.hypot(pb.x - pa.x, pb.y - pa.y)
            return (
              <line
                key={`new-${a}-${newest.id}-${fallingId ?? 0}`}
                className={fallingId === newest.id ? styles.grow : undefined}
                x1={pa.x}
                y1={pa.y}
                x2={pb.x}
                y2={pb.y}
                stroke={newest.color}
                strokeOpacity="0.7"
                strokeWidth="1.2"
                strokeDasharray={len.toFixed(1)}
                style={{ ['--len' as string]: len.toFixed(1) }}
              />
            )
          })}
      <g>
        {stars.map((s) => {
          if (s === newest) return null
          const p = pos(s)
          return <circle key={s.id} cx={p.x} cy={p.y} r={(1.7 + hash(s.id) * 1.2).toFixed(2)} fill={s.color} />
        })}
      </g>
      {newest && (
        <g key={`newest-${newest.id}-${fallingId ?? 0}`} className={fallingId === newest.id ? styles.landing : undefined}>
          {fallingId === newest.id && (
            <line
              className={styles.trail}
              x1={pos(newest).x}
              y1={pos(newest).y - FALL - 30}
              x2={pos(newest).x}
              y2={pos(newest).y - 6}
              stroke={newest.color}
              strokeWidth="2"
              strokeLinecap="round"
            />
          )}
          <g className={fallingId === newest.id ? styles.fall : undefined}>
            <circle cx={pos(newest).x} cy={pos(newest).y} r="13" fill="none" stroke={newest.color} strokeOpacity="0.4" />
            <circle cx={pos(newest).x} cy={pos(newest).y} r="4" fill={newest.color} />
          </g>
          {label && (
            <text className={fallingId === newest.id ? styles.labelIn : undefined} x={label.x} y={label.y} textAnchor={label.anchor} fontFamily="JetBrains Mono, ui-monospace, monospace" fontSize="12" fill="rgba(240,238,230,0.78)">
              #{newest.id} · {wordLabel(newest.word, t)}
              {colo ? ` · ${colo}` : ''}
            </text>
          )}
        </g>
      )}
      {(loading || notice || (!loading && stars.length === 0)) && (
        <text x={width / 2} y={height / 2} textAnchor="middle" fontSize="13" fill="rgba(240,238,230,0.6)" className={loading ? styles.pulse : undefined}>
          {notice ?? (loading ? t.relay.sky.loading : t.relay.sky.empty)}
        </text>
      )}
    </svg>
  )
}
