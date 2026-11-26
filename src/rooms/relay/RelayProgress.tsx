import { useT } from '../../i18n/index.ts'
import type { RelayState } from './relayMachine.ts'
import { formatBaton, formatKB, formatMs } from './format.ts'
import styles from './RelayProgress.module.css'

const ORDER = ['downloading', 'resuming', 'landing', 'suspending', 'uploading', 'done'] as const

/** 一次交接的五步进度：每一步落地后显示真实数字。 */
export const RelayProgress = ({ state }: { state: RelayState }) => {
  const t = useT()
  const p = t.relay.progress
  const step = ORDER.indexOf(state.phase as (typeof ORDER)[number])
  const run = state.run
  const rows = [
    { key: 'download', label: p.download, value: run?.downGz != null ? (run.downGz ? p.downloadValue(formatKB(run.downGz), formatKB(run.downRaw)) : p.downloadEmpty) : null },
    { key: 'resume', label: p.resume, value: run?.resumeMs != null ? formatMs(run.resumeMs) : null },
    { key: 'land', label: p.land, value: run?.starId != null && step >= 3 ? `#${run.starId}` : null },
    { key: 'pack', label: p.pack, value: run?.upGz != null ? `gzip ${formatKB(run.upGz)}` : null },
    { key: 'upload', label: p.upload, value: state.result ? formatBaton(state.result.version, t) : null },
  ]
  return (
    <div className={styles.box}>
      <ol className={styles.list}>
        {rows.map((r, i) => {
          const reached = i <= step
          if (!reached) return null
          const active = i === step && state.phase !== 'done'
          return (
            <li key={r.key} className={styles.row} data-active={active || undefined}>
              <span>{r.label}</span>
              <span className={r.value ? styles.ok : styles.wait}>{r.value ? `${r.value} ✓` : '…'}</span>
            </li>
          )
        })}
      </ol>
      <div className={styles.track} aria-hidden="true">
        <div className={styles.bar} style={{ transform: `scaleX(${Math.max(0.06, (step + (state.phase === 'done' ? 0 : 0.5)) / 5)})` }} />
      </div>
      {run && run.attempt > 1 && <p className={styles.note}>{p.attempt(run.attempt)}</p>}
    </div>
  )
}
