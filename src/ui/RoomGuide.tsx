import type { ReactNode } from 'react'
import { useT } from '../i18n/index.ts'
import styles from './RoomGuide.module.css'

export type RoomGuideProps = { scene: ReactNode; try: ReactNode; meaning: ReactNode }

/** 房间标题下的三步说明：场景 / 你来试 / 这说明什么。宽屏三列，窄屏竖排。 */
export const RoomGuide = ({ scene, try: tryIt, meaning }: RoomGuideProps) => {
  const g = useT().common.guide
  const rows = [
    { key: 'scene', label: g.scene, body: scene },
    { key: 'try', label: g.try, body: tryIt },
    { key: 'meaning', label: g.meaning, body: meaning },
  ]
  return (
    <section className={styles.guide} aria-label={g.label}>
      {rows.map((r, i) => (
        <div key={r.key} className={styles.item} data-key={r.key}>
          <span className={styles.label}>
            <span className={styles.num}>0{i + 1} · </span>
            {r.label}
          </span>
          <p className={styles.text}>{r.body}</p>
        </div>
      ))}
    </section>
  )
}
