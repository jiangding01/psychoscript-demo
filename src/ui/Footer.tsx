import { rich, useT } from '../i18n/index.ts'
import { RUNTIME_VERSION } from '../vm/version.ts'
import styles from './Footer.module.css'

/** 页脚：说明快照存放位置、许可与运行时版本。 */
export const Footer = () => {
  const t = useT()
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <span className={styles.label}>{t.common.footer.storage}</span>
        <span className={styles.label}>{rich(t.common.footer.credit, { version: RUNTIME_VERSION })}</span>
      </div>
    </footer>
  )
}
