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
 * 被子聊天设置（2026-12-22 拍板，最终形态）：
 *   不思考 / 经济 / 深思（默认）/ 专家 四档滑轨 + 联网二挡滑轨。
 *
 * 滑轨只做 API 真有的 off/low/high/max 四格；每个档位下面写清工作类型与具体例子。
 * 拖动时先在本地预览，松手/失焦才落库，避免拖动过程连续写 IndexedDB。
 * 旧四档由 blanketChatPrefs 迁移。
 */
const OFF_LEVEL = {
  value: 'off',
  labelKey: 'blanketThinkingOff',
  hintKey: 'blanketThinkingOffHint',
} as const
const ECONOMY_LEVEL = {
  value: 'low',
  labelKey: 'blanketThinkingEco',
  hintKey: 'blanketThinkingEcoHint',
} as const
const THOUGHTFUL_LEVEL = {
  value: 'high',
  labelKey: 'blanketThinkingDeep',
  hintKey: 'blanketThinkingDeepHint',
} as const
const EXPERT_LEVEL = {
  value: 'max',
  labelKey: 'blanketThinkingExpert',
  hintKey: 'blanketThinkingExpertHint',
} as const
const LEVELS = [OFF_LEVEL, ECONOMY_LEVEL, THOUGHTFUL_LEVEL, EXPERT_LEVEL] as const
/** 新被子默认深思（high） */
const DEFAULT_INDEX = 2

export const BlanketChatSettings = ({ blanket }: { blanket: BlanketRecord }) => {
  const t = useTranslate()
  const showThinking = useSettings((state) => state.showThinkingBlanket)
  const prefs = blanketChatPrefs(blanket)
  const foundIndex = LEVELS.findIndex((level) => level.value === prefs.thinking)
  const selectedIndex = foundIndex === -1 ? DEFAULT_INDEX : foundIndex
  const [draftIndex, setDraftIndex] = useState(selectedIndex)
  const [searchDraft, setSearchDraft] = useState(prefs.search)
  useEffect(() => {
    setDraftIndex(selectedIndex)
  }, [selectedIndex])
  useEffect(() => {
    setSearchDraft(prefs.search)
  }, [prefs.search])

  // 默认回落到深思：数据里如果出现未知强度，不让滑轨掉到 0 误导人
  const current = LEVELS[draftIndex] ?? THOUGHTFUL_LEVEL

  const commitThinking = (index: number) => {
    const level = LEVELS[index]
    if (level && level.value !== prefs.thinking) {
      void setBlanketChatPrefs(blanket.id, { thinking: level.value })
    }
  }
  const commitSearch = (enabled: boolean) => {
    if (enabled !== prefs.search) {
      void setBlanketChatPrefs(blanket.id, { search: enabled })
    }
  }

  return (
    <div className={listStyles.sectionBlock}>
      <div className={listStyles.sectionTitle}>{t('blanketChatSettingsTitle')}</div>
      <p className={styles.hint}>{t('blanketChatScopeNote')}</p>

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
          onPointerUp={(event) => commitThinking(Number(event.currentTarget.value))}
          onKeyUp={(event) => commitThinking(Number(event.currentTarget.value))}
          onBlur={(event) => commitThinking(Number(event.currentTarget.value))}
        />
        <div className={styles.labels} aria-hidden="true">
          {LEVELS.map((level, index) => (
            <span
              key={level.value}
              className={index === draftIndex ? styles.labelActive : styles.label}
            >
              {t(level.labelKey)}
            </span>
          ))}
        </div>
        <ul className={styles.taskList}>
          {LEVELS.map((level, index) => (
            <li
              key={level.value}
              className={
                index === draftIndex ? `${styles.taskRow} ${styles.taskRowActive}` : styles.taskRow
              }
            >
              <span className={styles.taskName}>{t(level.labelKey)}</span>
              <span className={styles.taskText}>{t(level.hintKey)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className={styles.sliderBlock}>
        <div className={styles.subTitle}>{t('blanketSearchTitle')}</div>
        <input
          type="range"
          className={styles.slider}
          min={0}
          max={1}
          step={1}
          value={searchDraft ? 1 : 0}
          aria-label={t('blanketSearchTitle')}
          aria-valuetext={t(searchDraft ? 'blanketSearchOn' : 'blanketSearchOff')}
          onChange={(event) => setSearchDraft(Number(event.currentTarget.value) === 1)}
          onPointerUp={(event) => commitSearch(Number(event.currentTarget.value) === 1)}
          onKeyUp={(event) => commitSearch(Number(event.currentTarget.value) === 1)}
          onBlur={(event) => commitSearch(Number(event.currentTarget.value) === 1)}
        />
        <div className={`${styles.labels} ${styles.labelsTwo}`} aria-hidden="true">
          <span className={!searchDraft ? styles.labelActive : styles.label}>
            {t('blanketSearchOff')}
          </span>
          <span className={searchDraft ? styles.labelActive : styles.label}>
            {t('blanketSearchOn')}
          </span>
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
