import { useTranslate } from '../../i18n/index.js'
import { openBlanketImport } from '../../services/memory/importState.js'
import { IconEditOutline16, IconUploadOutline14 } from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { closeMobileSider } from '../sider/mobileSiderState.js'
import { useNewBlanketDialog } from './newBlanketDialogState.js'
import styles from './NewBlanketDialog.module.css'

/** 被子分类的「开启新对话」：导入聊天记录可用，从零开始先灰掉标待开发 */
export const NewBlanketDialog = () => {
  const open = useNewBlanketDialog((state) => state.open)
  const closeDialog = useNewBlanketDialog((state) => state.closeDialog)
  return open ? <NewBlanketDialogContent onClose={closeDialog} /> : null
}

const NewBlanketDialogContent = ({ onClose }: { onClose: () => void }) => {
  const t = useTranslate()
  return (
    <Modal title={t('newChat')} closable onClose={onClose}>
      <div className={styles.options}>
        <button
          type="button"
          className={styles.option}
          onClick={() => {
            onClose()
            openBlanketImport()
            closeMobileSider()
          }}
        >
          <span className={styles.icon}>
            <IconUploadOutline14 />
          </span>
          <span className={styles.text}>
            <span className={styles.title}>{t('entryBlanketTitle')}</span>
            <span className={styles.desc}>{t('entryBlanketDesc')}</span>
          </span>
        </button>
        <button type="button" className={styles.option} disabled aria-disabled="true">
          <span className={styles.icon}>
            <IconEditOutline16 />
          </span>
          <span className={styles.text}>
            <span className={styles.title}>
              {t('entryFromScratchTitle')}
              <span className={styles.badge}>{t('entryFromScratchWip')}</span>
            </span>
            <span className={styles.desc}>{t('entryFromScratchDesc')}</span>
          </span>
        </button>
      </div>
    </Modal>
  )
}
