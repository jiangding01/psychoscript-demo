import { useEffect, useState } from 'react'
import { useT } from '../../i18n/index.ts'
import type { Handoff } from '../../vm/relayClient.ts'
import { deviceLabel, formatCount, formatKB, relativeTime } from './format.ts'
import styles from './HistoryList.module.css'

export type HistoryListProps = {
  history: Handoff[]
  /** 读者自己交的那一棒，高亮。 */
  mine: number | null
  limit?: number
}

/** 最近交接记录（服务端记录的棒次、机房、设备、快照大小、时间）。自己那一棒用「你」徽章标出，被回滚的标「已回滚」。 */
export const HistoryList = ({ history, mine, limit = 8 }: HistoryListProps) => {
  const t = useT()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => setNow(Date.now()), [history])

  const rows = history.slice(-limit).reverse()
  if (rows.length === 0) return <p className={styles.empty}>{t.relay.history.empty}</p>
  return (
    <ol className={styles.list}>
      {rows.map((h) => (
        <li key={h.n} className={styles.row} data-mine={h.n === mine || undefined} data-rolled-back={h.rolledBack || undefined}>
          <span className={styles.n}>#{formatCount(h.n)}</span>
          <span className={styles.where}>
            <span className={styles.colo}>{h.colo}</span> · {deviceLabel(h.device, t)}
            {h.n === mine && <span className={styles.me}>{t.relay.history.me}</span>}
            {h.rolledBack && <span className={styles.rolledBack}>{t.relay.history.rolledBack}</span>}
          </span>
          <span className={styles.size}>
            {formatKB(h.bytes)} <span className={styles.dim}>/ gzip {formatKB(h.gzBytes)}</span>
          </span>
          <time className={styles.time} dateTime={new Date(h.at).toISOString()} title={new Date(h.at).toLocaleString(t.common.meta.htmlLang)}>
            {relativeTime(h.at, now, t)}
          </time>
        </li>
      ))}
    </ol>
  )
}
