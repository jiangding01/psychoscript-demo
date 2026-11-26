import { useId } from 'react'
import { useT } from '../../i18n/index.ts'
import { COLORS, WORDS } from '../../vm/choices.ts'
import styles from './StarPicker.module.css'

export type StarPickerProps = {
  color: string
  word: string
  onColor: (c: string) => void
  onWord: (w: string) => void
  disabled?: boolean
}

/** 选星色 + 预设词：两组切换按钮（aria-pressed），当前选中的一项为按下状态。选项与服务端校验共用 src/vm/choices.ts；word 是 ID，显示文案取字典。 */
export const StarPicker = ({ color, word, onColor, onWord, disabled }: StarPickerProps) => {
  const id = useId()
  const t = useT()
  return (
    <div className={styles.picker}>
      <div className={styles.row} role="group" aria-labelledby={`${id}-c`}>
        <span id={`${id}-c`} className={styles.label}>
          {t.relay.picker.color}
        </span>
        <div className={styles.swatches}>
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={c === color}
              aria-label={t.relay.picker.colorNames[c] ?? c}
              disabled={disabled}
              className={styles.swatch}
              onClick={() => onColor(c)}
            >
              <span className={styles.dot} style={{ background: c }} />
            </button>
          ))}
        </div>
      </div>
      <div className={styles.row} role="group" aria-labelledby={`${id}-w`}>
        <span id={`${id}-w`} className={styles.label}>
          {t.relay.picker.word}
        </span>
        <div className={styles.words}>
          {WORDS.map((w) => (
            <button key={w} type="button" aria-pressed={w === word} disabled={disabled} className={styles.word} onClick={() => onWord(w)}>
              {t.relay.words[w]}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
