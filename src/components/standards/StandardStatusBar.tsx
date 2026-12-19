import { useTranslate } from '../../i18n/index.js'
import { formatStandardSyncTime } from '../../services/standards/format.js'
import { useStandards } from '../../services/standards/store.js'
import { useStandardsPanel } from './standardsPanelState.js'
import styles from './StandardStatusBar.module.css'

/** 掌灯人对话输入框上方的状态条：显示标准篇数与同步时间，点开同一个标准仓库面板 */
export const StandardStatusBar = () => {
  const t = useTranslate()
  const cache = useStandards((state) => state.cache)
  const openPanel = useStandardsPanel((state) => state.openPanel)
  return (
    <button
      type="button"
      className={styles.bar}
      title={t('standardsStatusBarOpen')}
      onClick={openPanel}
    >
      {cache
        ? t('standardsStatusBarConnected', {
            count: cache.files.length,
            time: formatStandardSyncTime(cache.syncedAt),
          })
        : t('standardsStatusBarUnconnected')}
    </button>
  )
}
