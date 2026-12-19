import clsx from 'clsx'
import { useState } from 'react'
import type { TranslationMessage } from '../../i18n/index.js'
import { useTranslate } from '../../i18n/index.js'
import {
  fetchStandards,
  normalizeRepoConfig,
  type StandardFile,
  type StandardRepoConfig,
} from '../../services/standards/github.js'
import { describeStandardsError } from '../../services/standards/errors.js'
import { formatStandardDay, formatStandardSyncTime } from '../../services/standards/format.js'
import {
  disconnectStandards,
  loadRepoConfig,
  loadStandardsToken,
  saveRepoConfig,
  saveStandardsToken,
  useStandards,
} from '../../services/standards/store.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { useStandardsPanel } from './standardsPanelState.js'
import styles from './StandardRepoPanel.module.css'

type Notice = { message: TranslationMessage; error: boolean }

/** 标准仓库面板：挂在掌灯人模块里，不放全局设置。只在打开时挂载内容，表单初值从本机存储读。 */
export const StandardRepoPanel = () => {
  const open = useStandardsPanel((state) => state.open)
  return open ? <StandardRepoPanelContent /> : null
}

const StandardRepoPanelContent = () => {
  const t = useTranslate()
  const cache = useStandards((state) => state.cache)
  const setCache = useStandards((state) => state.setCache)
  const closePanel = useStandardsPanel((state) => state.closePanel)
  const [initial] = useState(() => ({ ...loadRepoConfig(), token: loadStandardsToken() }))
  const [repo, setRepo] = useState(initial.repo)
  const [folder, setFolder] = useState(initial.folder)
  const [branch, setBranch] = useState(initial.branch)
  const [token, setToken] = useState(initial.token)
  const [busy, setBusy] = useState<'test' | 'sync' | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [preview, setPreview] = useState<{
    files: StandardFile[]
    latestCommitAt?: string
  } | null>(null)

  const formConfig = (): StandardRepoConfig => ({ repo, folder, branch })
  const shownFiles = preview?.files ?? cache?.files ?? []

  const testConnection = async () => {
    setBusy('test')
    setNotice(null)
    setPreview(null)
    try {
      const result = await fetchStandards(formConfig(), token)
      setPreview(result)
      const date = formatStandardDay(result.latestCommitAt)
      setNotice({
        message: date
          ? {
              key: 'standardsTestSuccess',
              params: { count: result.files.length, date },
            }
          : {
              key: 'standardsTestSuccessNoDate',
              params: { count: result.files.length },
            },
        error: false,
      })
    } catch (error) {
      setNotice({ message: describeStandardsError(error), error: true })
    } finally {
      setBusy(null)
    }
  }

  const runSync = async (config: StandardRepoConfig, useToken: string) => {
    setBusy('sync')
    setNotice(null)
    setPreview(null)
    try {
      const result = await fetchStandards(config, useToken)
      const syncedAt = Date.now()
      const stored = normalizeRepoConfig(config) ?? config
      setCache({
        ...stored,
        files: result.files,
        syncedAt,
        ...(result.latestCommitAt ? { latestCommitAt: result.latestCommitAt } : {}),
      })
      setNotice({
        message: {
          key: 'standardsSynced',
          params: {
            count: result.files.length,
            time: formatStandardSyncTime(syncedAt),
          },
        },
        error: false,
      })
    } catch (error) {
      const reason = describeStandardsError(error)
      const old = useStandards.getState().cache
      setNotice({
        message: old
          ? {
              key: 'standardsSyncFailedWithCache',
              params: {
                reason: t(reason.key, reason.params),
                time: formatStandardSyncTime(old.syncedAt),
              },
            }
          : {
              key: 'standardsSyncFailed',
              params: { reason: t(reason.key, reason.params) },
            },
        error: true,
      })
    } finally {
      setBusy(null)
    }
  }

  const saveAndSync = async () => {
    const config = formConfig()
    saveRepoConfig(config)
    saveStandardsToken(token)
    await runSync(config, token)
  }

  const syncNow = async () => {
    await runSync(loadRepoConfig(), loadStandardsToken())
  }

  const handleDisconnect = () => {
    disconnectStandards()
    setToken('')
    setPreview(null)
    setNotice({ message: { key: 'standardsDisconnected' }, error: false })
  }

  return (
    <Modal
      title={t('standardsPanelTitle')}
      closable
      onClose={closePanel}
      className={styles.panel}
      mainClassName={styles.main}
    >
      <div className={styles.status}>
        {cache
          ? t('standardsStatusConnected', {
              time: formatStandardSyncTime(cache.syncedAt),
            })
          : t('standardsStatusUnconnected')}
      </div>
      <div className={styles.form}>
        <label className={styles.field}>
          <span className={styles.label}>{t('standardsRepoLabel')}</span>
          <input
            className={styles.input}
            value={repo}
            onChange={(event) => setRepo(event.target.value)}
            placeholder={t('standardsRepoPlaceholder')}
            spellCheck={false}
            autoComplete="off"
            disabled={busy !== null}
          />
        </label>
        <div className={styles.row}>
          <label className={styles.field}>
            <span className={styles.label}>{t('standardsFolderLabel')}</span>
            <input
              className={styles.input}
              value={folder}
              onChange={(event) => setFolder(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              disabled={busy !== null}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>{t('standardsBranchLabel')}</span>
            <input
              className={styles.input}
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              disabled={busy !== null}
            />
          </label>
        </div>
        <label className={styles.field}>
          <span className={styles.label}>{t('standardsTokenLabel')}</span>
          <input
            className={styles.input}
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={t('standardsTokenPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            disabled={busy !== null}
          />
        </label>
        <div className={styles.hint}>
          <span>{t('standardsTokenHint')}</span>
          <a
            href="https://github.com/settings/personal-access-tokens/new"
            target="_blank"
            rel="noreferrer"
          >
            {t('standardsTokenLink')}
          </a>
        </div>
      </div>
      <div className={styles.actions}>
        <Button
          variant="outlined"
          size="m"
          disabled={busy !== null}
          onClick={() => void testConnection()}
        >
          {busy === 'test' ? t('standardsTesting') : t('standardsTestConnection')}
        </Button>
        <Button size="m" disabled={busy !== null} onClick={() => void saveAndSync()}>
          {t('standardsSaveAndSync')}
        </Button>
      </div>
      {notice ? (
        <div
          className={clsx(styles.notice, notice.error && styles.noticeError)}
          role="status"
        >
          {t(notice.message.key, notice.message.params)}
        </div>
      ) : null}
      {shownFiles.length > 0 ? (
        <div className={styles.files}>
          <div className={styles.filesTitle}>{t('standardsFilesTitle')}</div>
          <ul className={styles.fileList}>
            {shownFiles.map((file) => (
              <li key={file.name} className={styles.fileItem}>
                <span className={styles.fileName}>{file.name}</span>
                <span className={styles.fileChars}>
                  {t('standardsFileChars', { count: file.text.length })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className={styles.footer}>
        <Button
          variant="outlined"
          size="s"
          disabled={busy !== null}
          onClick={() => void syncNow()}
        >
          {t('standardsSyncNow')}
        </Button>
        <Button
          variant="dangerOutlined"
          size="s"
          disabled={busy !== null}
          onClick={handleDisconnect}
        >
          {t('standardsDisconnect')}
        </Button>
      </div>
    </Modal>
  )
}
