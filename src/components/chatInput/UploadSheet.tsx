import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import {
  IconCameraOutline20,
  IconGalleryOutline20,
  IconPaperclipOutline16,
} from '../base/icons.js'
import styles from './UploadSheet.module.css'

export type UploadChoice = 'camera' | 'gallery' | 'file'

/** 底部上传方式面板：拍照 / 相册 / 文件，跟官方 App 的三入口对齐 */
export const UploadSheet = ({
  onPick,
  onClose,
}: {
  onPick: (choice: UploadChoice) => void
  onClose: () => void
}) => {
  const t = useTranslate()

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <>
      <div className={styles.backdrop} onClick={onClose} />
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={t('uploadSheetLabel')}
      >
        <div className={styles.options}>
          <button type="button" className={styles.option} onClick={() => onPick('camera')}>
            <span className={styles.icon}>
              <IconCameraOutline20 />
            </span>
            <span className={styles.label}>{t('uploadCamera')}</span>
          </button>
          <button type="button" className={styles.option} onClick={() => onPick('gallery')}>
            <span className={styles.icon}>
              <IconGalleryOutline20 />
            </span>
            <span className={styles.label}>{t('uploadGallery')}</span>
          </button>
          <button type="button" className={styles.option} onClick={() => onPick('file')}>
            <span className={styles.icon}>
              <IconPaperclipOutline16 />
            </span>
            <span className={styles.label}>{t('uploadFileOption')}</span>
          </button>
        </div>
        <p className={styles.hint}>{t('uploadWeChatHint')}</p>
      </div>
    </>,
    document.body
  )
}
