import { useEffect, useState } from 'react'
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
 * 被子聊天设置（2026-12-22 拍板）：思考强度滑轨 + 允许联网。
 *
 * 不思考档退役：最低是经济（low）；默认深思（high）+ 允许联网。
 * 滑轨只做 API 真有的三格，拖动时先在本地预览，松手/失焦才落库，
 * 避免拖动过程连续写 IndexedDB。旧四档由 blanketChatPrefs 迁移。
 */
const ECONOMY_LEVEL = {
  value: 'low',
  labelKey: 'blanketThinkingEco',
  shortKey: 'blanketThinkingEcoShort',
  hintKey: 'blanketThinkingEcoHint',
} as const
const THOUGHTFUL_LEVEL = {
  value: 'high',
  labelKey: 'blanketThinkingDeep',
  shortKey: 'blanketThinkingDeepShort',
  hintKey: 'blanketThinkingDeepHint',
} as const
const EXPERT_LEVEL = {
  value: 'max',
  labelKey: 'blanketThinkingExpert',
  shortKey: 'blanketThinkingExpertShort',
  hintKey: 'blanketThinkingExpertHint',
} as const
const LEVELS = [ECONOMY_LEVEL, THOUGHTFUL_LEVEL, EXPERT_LEVEL] as const

export const BlanketChatSettings = ({ blanket }: { blanket: BlanketRecord }) => {
  const t = useTranslate()
  const showThinking = useSettings((state) => state.showThinkingBlanket)
  const prefs = blanketChatPrefs(blanket)
  const foundIndex = LEVELS.findIndex((level) => level.value === prefs.thinking)
  const selectedIndex = foundIndex === -1 ? 1 : foundIndex
  const [draftIndex, setDraftIndex] = useState(selectedIndex)
  useEffect(() => {
    setDraftIndex(selectedIndex)
  }, [selectedIndex])

  // 默认回落到深思（中间档）：数据里如果出现未知强度，不让滑轨掉到 0 误导人
  const current = LEVELS[draftIndex] ?? THOUGHTFUL_LEVEL

  const commit = (index: number) => {
    const level = LEVELS[index]
    if (level && level.value !== prefs.thinking) {
      void setBlanketChatPrefs(blanket.id, { thinking: level.value })
    }
  }

  return (
    <div className={listStyles.sectionBlock}>
      <div className={listStyles.sectionTitle}>{t('blanketChatSettingsTitle')}</div>

      <div className={styles.sliderBlock}>
        <div className={styles.subTitle}>{t('blanketThinkingTitle')}</div>
        <input
          type="range"
          className={styles.slider}
          min={0}
          max={LEVELS.length - 1}
          step={1}
          value={draftIndex}
          aria-label={t('blanketThinkingTitle')}
          aria-valuetext={t(current.labelKey)}
          onChange={(event) => setDraftIndex(Number(event.currentTarget.value))}
          onPointerUp={(event) => commit(Number(event.currentTarget.value))}
          onKeyUp={(event) => commit(Number(event.currentTarget.value))}
          onBlur={(event) => commit(Number(event.currentTarget.value))}
        />
        <div className={styles.labels}>
          {LEVELS.map((level, index) => (
            <div
              key={level.value}
              className={index === draftIndex ? `${styles.label} ${styles.labelActive}` : styles.label}
            >
              <span className={styles.labelName}>{t(level.labelKey)}</span>
              <span className={styles.labelTask}>{t(level.shortKey)}</span>
            </div>
          ))}
        </div>
        <p className={styles.hint}>{t(current.hintKey)}</p>
      </div>

      <div className={panelStyles.ledgerModeRow}>
        <span className={panelStyles.ledgerModeLabel}>{t('blanketSearchTitle')}</span>
        <div className={panelStyles.styleSwitch}>
          <button
            type="button"
            aria-pressed={prefs.search}
            className={prefs.search ? panelStyles.styleOptionActive : panelStyles.styleOption}
            onClick={() => void setBlanketChatPrefs(blanket.id, { search: true })}
          >
            {t('blanketSearchOn')}
          </button>
          <button
            type="button"
            aria-pressed={!prefs.search}
            className={!prefs.search ? panelStyles.styleOptionActive : panelStyles.styleOption}
            onClick={() => void setBlanketChatPrefs(blanket.id, { search: false })}
          >
            {t('blanketSearchOff')}
          </button>
        </div>
      </div>
      <p className={styles.hint}>{t('blanketSearchHint')}</p>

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
