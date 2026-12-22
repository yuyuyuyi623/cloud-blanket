import { useTranslate } from '../../i18n/index.js'
import { setBlanketChatPrefs } from '../../services/memory/blanketStore.js'
import {
  blanketChatPrefs,
  setShowThinkingBlanket,
  useSettings,
} from '../../services/settings.js'
import type { BlanketRecord } from '../../services/memory/blanket.js'
import listStyles from './BlanketList.module.css'
import panelStyles from './BlanketSidePanel.module.css'
import styles from './BlanketChatSettings.module.css'

/**
 * 被子聊天设置（2026-12-22 最终口径）：
 *   不思考 / low / high / max 四档按钮 + 联网关/开两按钮。
 *
 * 按钮样式沿用右侧那组；每个档位下面写清适合的活和日常例子。
 * 底部小字是作者个人实测，不是官方结论。旧四档由 blanketChatPrefs 迁移。
 */
const OFF_LEVEL = {
  value: 'off',
  labelKey: 'blanketThinkingOff',
  hintKey: 'blanketThinkingOffHint',
} as const
const LOW_LEVEL = {
  value: 'low',
  labelKey: 'blanketThinkingEco',
  hintKey: 'blanketThinkingEcoHint',
} as const
const HIGH_LEVEL = {
  value: 'high',
  labelKey: 'blanketThinkingDeep',
  hintKey: 'blanketThinkingDeepHint',
} as const
const MAX_LEVEL = {
  value: 'max',
  labelKey: 'blanketThinkingExpert',
  hintKey: 'blanketThinkingExpertHint',
} as const
const LEVELS = [OFF_LEVEL, LOW_LEVEL, HIGH_LEVEL, MAX_LEVEL] as const
/** 新被子默认 high（第三档） */
const DEFAULT_INDEX = 2

export const BlanketChatSettings = ({ blanket }: { blanket: BlanketRecord }) => {
  const t = useTranslate()
  const showThinking = useSettings((state) => state.showThinkingBlanket)
  const prefs = blanketChatPrefs(blanket)
  const foundIndex = LEVELS.findIndex((level) => level.value === prefs.thinking)
  const current = LEVELS[foundIndex === -1 ? DEFAULT_INDEX : foundIndex]

  const chooseThinking = (value: (typeof LEVELS)[number]['value']) => {
    if (value !== prefs.thinking) {
      void setBlanketChatPrefs(blanket.id, { thinking: value })
    }
  }
  const chooseSearch = (enabled: boolean) => {
    if (enabled !== prefs.search) {
      void setBlanketChatPrefs(blanket.id, { search: enabled })
    }
  }

  return (
    <div className={listStyles.sectionBlock}>
      <div className={listStyles.sectionTitle}>{t('blanketChatSettingsTitle')}</div>
      <p className={styles.hint}>{t('blanketChatScopeNote')}</p>

      <div className={styles.levelBlock}>
        <div className={styles.subTitle}>{t('blanketThinkingTitle')}</div>
        <div
          role="radiogroup"
          aria-label={t('blanketThinkingTitle')}
          className={`${panelStyles.styleSwitch} ${styles.switchFull}`}
        >
          {LEVELS.map((level) => {
            const active = current.value === level.value
            return (
              <button
                key={level.value}
                type="button"
                role="radio"
                aria-checked={active}
                className={`${active ? panelStyles.styleOptionActive : panelStyles.styleOption} ${styles.switchOption}`}
                onClick={() => chooseThinking(level.value)}
              >
                {t(level.labelKey)}
              </button>
            )
          })}
        </div>
        <ul className={styles.taskList}>
          {LEVELS.map((level) => {
            const active = current.value === level.value
            return (
              <li
                key={level.value}
                className={
                  active ? `${styles.taskRow} ${styles.taskRowActive}` : styles.taskRow
                }
              >
                <span className={styles.taskName}>{t(level.labelKey)}</span>
                <span className={styles.taskText}>{t(level.hintKey)}</span>
              </li>
            )
          })}
        </ul>
        <p className={styles.footnote}>{t('thinkingLevelFootnote')}</p>
      </div>

      <div className={styles.searchBlock}>
        <div className={panelStyles.ledgerModeRow}>
          <span className={panelStyles.ledgerModeLabel}>{t('blanketSearchTitle')}</span>
          <div className={panelStyles.styleSwitch}>
            <button
              type="button"
              aria-pressed={!prefs.search}
              className={!prefs.search ? panelStyles.styleOptionActive : panelStyles.styleOption}
              onClick={() => chooseSearch(false)}
            >
              {t('blanketSearchOff')}
            </button>
            <button
              type="button"
              aria-pressed={prefs.search}
              className={prefs.search ? panelStyles.styleOptionActive : panelStyles.styleOption}
              onClick={() => chooseSearch(true)}
            >
              {t('blanketSearchOn')}
            </button>
          </div>
        </div>
        <p className={styles.hint}>{t('blanketSearchHint')}</p>
      </div>

      <div className={panelStyles.ledgerModeRow}>
        <span className={panelStyles.ledgerModeLabel}>{t('showThinkingLabel')}</span>
        <div className={panelStyles.styleSwitch}>
          <button
            type="button"
            aria-pressed={showThinking}
            className={showThinking ? panelStyles.styleOptionActive : panelStyles.styleOption}
            onClick={() => setShowThinkingBlanket(true)}
          >
            {t('showThinkingOn')}
          </button>
          <button
            type="button"
            aria-pressed={!showThinking}
            className={!showThinking ? panelStyles.styleOptionActive : panelStyles.styleOption}
            onClick={() => setShowThinkingBlanket(false)}
          >
            {t('showThinkingOff')}
          </button>
        </div>
      </div>
      <p className={styles.hint}>{t('showThinkingNote')}</p>
    </div>
  )
}
