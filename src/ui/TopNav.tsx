import { DICTS, setLang, useLang, useT } from '../i18n/index.ts'
import { ROOMS } from './routes.ts'
import type { RoomId } from './routes.ts'
import styles from './TopNav.module.css'

export type TopNavProps = {
  /** 当前所在房间，用于 aria-current 与高亮。 */
  current: RoomId
}

/** 顶部导航：站点名 + 三个房间 + 语言切换。手机上只显示另外两个房间的短名。 */
export const TopNav = ({ current }: TopNavProps) => {
  const t = useT()
  const lang = useLang()
  const next = lang === 'zh' ? 'en' : 'zh'
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <a className={styles.brand} href="#/" aria-label={t.nav.brandLabel}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <circle cx="9" cy="9" r="3" fill="var(--amber)" />
            <circle cx="9" cy="9" r="7.5" fill="none" stroke="rgba(242,184,75,0.4)" strokeWidth="1" />
          </svg>
          <span className={styles.brandText}>{t.common.siteName}</span>
        </a>
        <div className={styles.right}>
          <nav aria-label={t.nav.roomsLabel} className={styles.nav}>
            {ROOMS.map((r) => (
              <a
                key={r.id}
                href={r.href}
                className={styles.link}
                data-current={r.id === current || undefined}
                aria-current={r.id === current ? 'page' : undefined}
              >
                <span className={styles.full}>{t.nav.rooms[r.id].name}</span>
                <span className={styles.short} aria-hidden="true">
                  {t.nav.rooms[r.id].short}
                </span>
              </a>
            ))}
          </nav>
          <button type="button" className={styles.lang} onClick={() => setLang(next)} aria-label={t.common.langSwitch.label} lang={DICTS[next].common.meta.htmlLang}>
            {t.common.langSwitch.text}
          </button>
        </div>
      </div>
    </header>
  )
}
