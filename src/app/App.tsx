import { useEffect } from 'react'
import { useTranslate } from '../i18n/index.js'
import { useSettings } from '../services/settings.js'
import { useIsMobile, useMobileViewport, usePreventPageScroll } from './viewport.js'
import {
  bindChatPersistence,
  initChat,
  retrySaveSessions,
  selectSession,
  startNormalChat,
  useChatStore,
} from '../services/chat/store.js'
import { addDraftFiles } from '../services/chat/drafts.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { SessionView } from '../components/session/SessionView.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import { SettingsDialog } from '../components/settings/SettingsDialog.js'
import { Toast } from '../components/base/Toast.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { useBlankets } from '../services/memory/blanketStore.js'
import { checkAllBlanketsForConsolidation } from '../services/memory/consolidationRunner.js'
import { Button } from '../components/base/Button.js'
import { stopReadAloud } from '../services/speech/readAloud.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { closeMobileSider } from '../components/sider/mobileSiderState.js'
import { MobileSider, Sider } from '../components/sider/Sider.js'
import { BlanketImportDialog } from '../components/blanket/BlanketImportDialog.js'
import { NewBlanketDialog } from '../components/blanket/NewBlanketDialog.js'
import { StandardRepoPanel } from '../components/standards/StandardRepoPanel.js'
import { chooseArchive, openBlanketImport, useBlanketImport } from '../services/memory/importState.js'
import { clearShareParam, takeSharedArchive } from '../services/memory/sharedImport.js'
import { BlanketSidePanel } from '../components/blanket/BlanketSidePanel.js'
import styles from './App.module.css'

export const App = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  // 移动端侧边栏以独立抽屉管理开合状态
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const saveError = useChatStore((state) => Object.values(state.sessionSaveErrors).some(Boolean))
  const importingHistory = useChatStore((state) => state.importingHistory)
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  const sessionLoadError = useChatStore((state) =>
    state.activeId === null ? false : state.sessionLoadErrors[state.activeId] === true
  )
  const frameRef = useMobileViewport(isMobile)
  const streaming = useChatStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const activeId = useChatStore((state) => state.activeId)

  usePreventPageScroll(isMobile)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(bindChatPersistence, [])

  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId])
  // 切换会话时停止朗读
  useEffect(stopReadAloud, [activeId])
  // 移动端选中会话、切换布局后收起抽屉
  useEffect(closeMobileSider, [activeId, isMobile])

  useEffect(() => {
    void initChat()
    // 首启引导不自动弹（羽翼 2026-11-24 拍板）：无 Key 访客点「随便聊聊」时才由 openWelcome 触发
  }, [])

  // 应用打开时全量查一次巩固水位（方案 §3.1）：关页即暂停、重开续跑，水位幂等不会重蒸
  useEffect(() => {
    const check = () => checkAllBlanketsForConsolidation()
    // 被子列表是异步加载的，等 loaded 再查；晚到的检查没有意义——聊完一轮还会再查
    const unsubscribe = useBlankets.subscribe((state) => {
      if (state.loaded) {
        unsubscribe()
        check()
      }
    })
    if (useBlankets.getState().loaded) {
      check()
    }
    return unsubscribe
  }, [])

  // 从通知栏/文件管理器「分享」过来的包：取出来直接进导入流程，省掉用户自己找文件。
  // 正在蒸馏时先不动（那一步关窗就是钱花了、记忆没了），文件留在缓存里下次启动再取。
  useEffect(() => {
    const state = useBlanketImport.getState()
    if (state.open && state.step === 'running') {
      return
    }
    void (async () => {
      const shared = await takeSharedArchive()
      clearShareParam()
      if (!shared) {
        return
      }
      const isZip = /\.zip$/i.test(shared.name) || /zip/i.test(shared.type)
      if (isZip) {
        openBlanketImport()
        void chooseArchive(shared)
        return
      }
      startNormalChat()
      const error = addDraftFiles(null, [shared], useSettings.getState().apiKey ?? '')
      if (error) {
        showToast(error)
      } else {
        showToast({ key: 'sharedFileAttached' })
      }
    })()
  }, [])

  return (
    <>
      <div ref={frameRef} className={styles.frame}>
        {isMobile ? <MobileSider /> : siderCollapsed ? null : <Sider />}
        <main className={styles.main}>
          {saveError ? (
            <div className={styles.saveError} role="alert">
              <span>{t('sessionSaveFailed')}</span>
              <Button
                variant="outlined"
                size="s"
                disabled={importingHistory}
                onClick={retrySaveSessions}
              >
                {t('retry')}
              </Button>
            </div>
          ) : null}
          <div className={styles.content}>
            {siderCollapsed ? <CollapsedSider /> : null}
            {!ready || (activeId !== null && !session) ? (
              <div className={styles.loadingView}>
                {isMobile ? <MobileHeader /> : null}
                <div className={styles.loadingState} role="status" aria-live="polite">
                  <span>
                    {(!ready ? initError : sessionLoadError)
                      ? t(!ready ? 'sessionListLoadFailed' : 'sessionLoadFailed')
                      : t('sessionLoading')}
                  </span>
                  {(!ready ? initError : sessionLoadError) ? (
                    <Button
                      variant="outlined"
                      size="m"
                      onClick={() => {
                        if (!ready) {
                          void initChat()
                        } else if (activeId !== null) {
                          selectSession(activeId)
                        }
                      }}
                    >
                      {t('retry')}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : session ? (
              <SessionView
                session={session}
                streaming={streaming}
                siderCollapsed={siderCollapsed}
              />
            ) : (
              <Welcome />
            )}
          </div>
        </main>
        <SearchPanel />
        <BlanketSidePanel />
      </div>
      <SettingsDialog />
      <StandardRepoPanel />
      <BlanketImportDialog />
      <NewBlanketDialog />
      <Toast />
    </>
  )
}
