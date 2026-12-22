import { create } from 'zustand'
import { getAbortReason, throwIfAborted } from '../../utils/abort.js'
import { createId } from '../../utils/id.js'
import { ApiError } from '../api/client.js'
// 聊天请求走 OpenAI 兼容端点（缓存收益所在），实现与 Files API（仍在 anthropic 兼容端点）分开
import { streamChatCompletion as streamMessage } from '../api/chatCompletions.js'
import type { ChatModel, CreateMessageRequest } from '../api/types.js'
import { extractFileIds, getFileErrorCode, isRetryableApiError } from '../api/errors.js'
import { recordError } from '../diagnostics/errorLog.js'
import {
  cancelUpload,
  checkImageFileIds,
  describeUploadError,
  uploadAttachment,
  useUploads,
} from '../attachments.js'
import {
  useSettings,
  blanketReplyParams,
  gearReplyParams,
  normalReplyParams,
  type ReplyParams,
} from '../settings.js'
import { maybeAutoConsolidate } from '../memory/consolidationRunner.js'
import { recordMessageUsage } from '../usage/ledger.js'
import { buildStableSegment, pickSeedTurns, seedInjectionCount } from '../../../engine/context.js'
import {
  blanketOfSession,
  refreshBlankets,
  useBlankets,
} from '../memory/blanketStore.js'
import { getBlanketMemory, syncChatSession } from '../memory/load.js'
import { buildNormalSystemPrompt, buildTeacherSystemPrompt } from '../standards/prompts.js'
import { useStandards } from '../standards/store.js'
import { appendBranch, getVisibleMessages, normalizeSession, selectVersion } from './branches.js'
import * as db from './db.js'
import {
  clearAllDrafts,
  clearDraft,
  clearSentDraft,
  getDraft,
  prepareDraftMessage,
} from './drafts.js'
import { createLatestReminder } from './latestReminder.js'
import {
  applyEvent,
  canContinueReply,
  estimateTokens,
  getContextRounds,
  getReplyText,
  settleReply,
  toRequestMessages,
  trimServerToolCalls,
} from './reply.js'
import { acceptAutoTitle, beginAutoTitle, cancelAutoTitle } from './titleGate.js'
import {
  toSessionSummary,
  type AssistantMessage,
  type FileAttachment,
  type Message,
  type ReplyBlock,
  type Session,
  type SessionSummary,
  type UserMessage,
} from './types.js'

/** deepseek-flash 同时支持深度思考与图片输入 */
const MODEL: ChatModel = 'deepseek-flash'
/** 保留最近打开的详情；当前会话、生成中及尚未成功保存的会话不淘汰。 */
const SESSION_CACHE_LIMIT = 5
/** 安全审核固定开启，所有请求都走扩展模式 */
const SAFETY_CHECK = { level: 'high' } as const
/** 服务端判定 file_id 失效后，重新补传并重发的最多次数（不含首次请求） */
const FILE_RETRY_LIMIT = 2
/** 退避基数，第 n 次重试等待 2^n 倍；连续失败达到上限就放弃，把原始报错展示出来 */
const FILE_RETRY_BASE_DELAY = 1000

/** 阅读链接始终开启，智能搜索开关控制是否另行声明搜索工具（含边想边搜）。 */
const serverTools = (search: boolean): CreateMessageRequest['tools'] => {
  const tools: CreateMessageRequest['tools'] = [
    { type: 'deepseek_read_url', name: 'deepseek_read_url' },
  ]
  if (search) {
    tools.push({ type: 'deepseek_web_search', name: 'deepseek_web_search' })
  }
  return tools
}

/** 允许自动补标题的请求；手动重命名后取消本轮标题写入，包含主动清空标题的情况。 */
const titleRequests = new Set<AbortController>()

type ChatState = {
  ready: boolean
  initError: boolean
  /** 历史导入或全部删除期间锁定交互，提交成功前仍展示原有记录。 */
  importingHistory: boolean
  /** 仅列表元数据，按 updatedAt 降序；流式消息更新不会改变此数组。 */
  sessions: SessionSummary[]
  /** 普通回收站：软删的会话，30 天后启动时自动彻底删除。 */
  trashedSessions: SessionSummary[]
  sessionCache: Record<string, Session>
  sessionLoadErrors: Record<string, boolean>
  sessionSaveErrors: Record<string, boolean>
  /** null 表示新对话（欢迎页） */
  activeId: string | null
  /**
   * 被子模式入口的待绑定被子 id：从被子点"开始聊天"而还没有对话框时先记下被子，
   * 第一句话创建的会话再绑回去。用户中途点开别的会话视为放弃（selectSession 里解除）。
   *
   * 放进 state 而不是模块变量：欢迎页要据此显示"正在和「XX」聊天"——
   * 没有这行字，还没聊过的被子点进去跟原来的欢迎页长得一模一样，用户会以为点了没反应。
   */
  pendingBlanketId: string | null
  /**
   * 掌灯人入口的待入标记：从"掌灯人"按钮开新对话、还没发第一句话时先记下，
   * 第一句话创建的会话带上 mode:'teacher'。普通/被子入口会把它清掉。
   */
  pendingTeacher: boolean
  /** 正在生成回复的会话 */
  streaming: Record<string, AbortController>
}

export const useChatStore = create<ChatState>(() => ({
  ready: false,
  initError: false,
  importingHistory: false,
  sessions: [],
  trashedSessions: [],
  sessionCache: {},
  sessionLoadErrors: {},
  sessionSaveErrors: {},
  activeId: null,
  pendingBlanketId: null,
  pendingTeacher: false,
  streaming: {},
}))

const { getState: get, setState: set } = useChatStore

const sortSessions = (sessions: SessionSummary[]) =>
  [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)

/** 普通回收站保留天数（与被子回收站同款口径），到期启动时自动彻底删除 */
export const SESSION_TRASH_DAYS = 30

const SESSION_TRASH_MS = SESSION_TRASH_DAYS * 24 * 60 * 60 * 1000

const isTrashed = (session: SessionSummary) => session.trashedAt !== undefined

const getSession = (id: string) => {
  const cache = get().sessionCache
  return Object.hasOwn(cache, id) ? cache[id] : undefined
}

const getStreamController = (id: string) => {
  const streams = get().streaming
  return Object.hasOwn(streams, id) ? streams[id] : undefined
}

const sameSummary = (a: SessionSummary, b: SessionSummary) =>
  a.title === b.title && a.createdAt === b.createdAt && a.updatedAt === b.updatedAt

const sessionAccess = new Map<string, number>()
const unsavedSessions = new Set<string>()
/** 保存失败时保留原件，重试成功后才释放。 */
const pendingFiles = new Map<string, db.StoredFile[]>()
const deletingSessions = new Set<string>()
const deletionTasks = new Set<Promise<boolean>>()
const streamFlushes = new Map<string, () => void>()
let accessSequence = 0
let historyEpoch = 0
let initTask: Promise<void> | undefined
const sessionLoads = new Map<string, { promise: Promise<void> }>()

const touchSession = (id: string) => sessionAccess.set(id, ++accessSequence)

const trimSessionCache = () => {
  const state = get()
  const ids = Object.keys(state.sessionCache)
  if (ids.length <= SESSION_CACHE_LIMIT) {
    return
  }
  const removable = ids
    .filter(
      (id) =>
        id !== state.activeId &&
        !Object.hasOwn(state.streaming, id) &&
        !unsavedSessions.has(id) &&
        !deletingSessions.has(id)
    )
    .sort((a, b) => (sessionAccess.get(a) ?? 0) - (sessionAccess.get(b) ?? 0))
  const evicted = new Set(removable.slice(0, ids.length - SESSION_CACHE_LIMIT))
  for (const id of evicted) {
    sessionAccess.delete(id)
  }
  if (evicted.size > 0) {
    set({
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([id]) => !evicted.has(id))
      ),
    })
  }
}

const updateSession = (id: string, update: (session: Session) => Session) =>
  set((state) => {
    const previous = Object.hasOwn(state.sessionCache, id) ? state.sessionCache[id] : undefined
    if (!previous) {
      return state
    }
    const session = update(previous)
    if (session === previous) {
      return state
    }
    return {
      sessionCache: { ...state.sessionCache, [id]: session },
      sessions: sameSummary(previous, session)
        ? state.sessions
        : sortSessions(
            state.sessions.map((summary) =>
              summary.id === id ? toSessionSummary(session) : summary
            )
          ),
    }
  })

const updateReply = (sessionId: string, reply: AssistantMessage) =>
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.id === reply.id
        ? { ...reply, parentId: message.parentId, selectedChildId: message.selectedChildId }
        : message
    ),
  }))

const persist = (sessionId: string) => {
  const session = getSession(sessionId)
  if (session) {
    unsavedSessions.add(sessionId)
    if (deletingSessions.has(sessionId)) {
      return
    }
    const epoch = historyEpoch
    const files = pendingFiles.get(sessionId)
    void db
      .saveSession(session, files)
      .then(() => {
        if (epoch !== historyEpoch || !getSession(sessionId)) {
          return
        }
        if (pendingFiles.get(sessionId) === files) {
          pendingFiles.delete(sessionId)
        }
        if (getSession(sessionId) === session) {
          unsavedSessions.delete(sessionId)
          set((state) => ({
            sessionSaveErrors: Object.fromEntries(
              Object.entries(state.sessionSaveErrors).filter(([id]) => id !== sessionId)
            ),
          }))
          trimSessionCache()
        }
      })
      .catch((error: unknown) => {
        db.reportStorageError('save session')(error)
        if (epoch === historyEpoch && getSession(sessionId)) {
          set((state) => ({
            sessionSaveErrors: { ...state.sessionSaveErrors, [sessionId]: true },
          }))
        }
      })
  }
}

export const retrySaveSessions = () => {
  if (!get().importingHistory) {
    unsavedSessions.forEach(persist)
  }
}

/** 离开前先合并尚未绘制的增量；隐藏期间浏览器可能暂停动画帧。 */
export const bindChatPersistence = () => {
  const save = () => {
    if (get().importingHistory) {
      return
    }
    for (const [id, flush] of streamFlushes) {
      flush()
      persist(id)
    }
    for (const id of unsavedSessions) {
      if (!streamFlushes.has(id)) {
        persist(id)
      }
    }
  }
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      save()
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', save)
  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', save)
  }
}

/**
 * 创建回复骨架：这里先按全局档位填初值；真正的请求参数在 streamReply 里落定
 * （被子会话按被子档位覆盖，深挖/续写/重试沿用原快照）。
 */
const createReply = (): AssistantMessage => {
  const params = normalReplyParams(useSettings.getState().thinkingEffort)
  return {
    id: createId(),
    role: 'assistant',
    createdAt: Date.now(),
    model: MODEL,
    thinking: params.thinking,
    search: params.search,
    ...(params.effort ? { thinkingEffort: params.effort } : {}),
    prefix: true,
    status: 'pending',
    blocks: [],
  }
}

/** 从回复快照还原请求参数（续写/重试沿用原配置；旧记录缺省按官方默认 high） */
const replyParamsOf = (reply: AssistantMessage): ReplyParams => ({
  thinking: reply.thinking ?? false,
  ...(reply.thinking ? { effort: reply.thinkingEffort ?? 'high' } : {}),
  search: reply.search ?? true,
})

/** 仍在生成中的回复（页面关闭或导出时未结束）按「已停止」处理 */
const settleInterrupted = (session: Session): Session => {
  if (
    !session.messages.some(
      (m) => m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
    )
  ) {
    return session
  }
  return {
    ...session,
    messages: session.messages.map((m) =>
      m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
        ? settleReply(m, 'stopped', session.updatedAt)
        : m
    ),
  }
}

export const initChat = (): Promise<void> => {
  if (get().ready) {
    return Promise.resolve()
  }
  if (initTask) {
    return initTask
  }
  const epoch = historyEpoch
  set({ initError: false })
  initTask = (async () => {
    try {
      const all = await db.loadSessionSummaries()
      if (epoch === historyEpoch) {
        // 到期的回收站会话就地彻底删除（原件一起清），不用等用户再点一次
        const expired = all.filter(
          (session) => session.trashedAt !== undefined && Date.now() - session.trashedAt >= SESSION_TRASH_MS
        )
        for (const session of expired) {
          await db.deleteSession(session.id).catch(db.reportStorageError('purge expired session'))
        }
        const rest = expired.length ? all.filter((session) => !expired.includes(session)) : all
        set({
          ready: true,
          sessions: sortSessions(rest.filter((session) => !isTrashed(session))),
          trashedSessions: sortSessions(rest.filter(isTrashed)),
        })
      }
    } catch (error) {
      if (epoch === historyEpoch) {
        set({ initError: true })
        db.reportStorageError('read local sessions')(error)
      }
    } finally {
      if (epoch === historyEpoch) {
        initTask = undefined
      }
    }
  })()
  return initTask
}

/** 同一会话合并并发读取；切换只改变 activeId，旧请求不会把界面切回去。 */
const ensureSessionLoaded = (id: string): Promise<void> => {
  if (getSession(id)) {
    return Promise.resolve()
  }
  const pending = sessionLoads.get(id)
  if (pending) {
    return pending.promise
  }
  const epoch = historyEpoch
  set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: false } }))
  const load = { promise: Promise.resolve() }
  sessionLoads.set(id, load)
  load.promise = (async () => {
    try {
      const stored = await db.loadSession(id)
      if (epoch !== historyEpoch || sessionLoads.get(id) !== load) {
        return
      }
      const summary = get().sessions.find((session) => session.id === id)
      if (!summary) {
        return
      }
      if (!stored) {
        throw new Error(`Session ${id} is missing from local storage`)
      }
      const settled = settleInterrupted(normalizeSession(stored))
      // 读取期间可能已在列表重命名，保留最新元数据，不能让旧读取覆盖它。
      const session = sameSummary(settled, summary) ? settled : { ...settled, ...summary }
      touchSession(id)
      set((state) => ({ sessionCache: { ...state.sessionCache, [id]: session } }))
      if (session !== stored) {
        persist(id)
      }
      trimSessionCache()
    } catch (error) {
      if (epoch === historyEpoch && sessionLoads.get(id) === load) {
        set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: true } }))
        db.reportStorageError('read session')(error)
      }
    } finally {
      if (sessionLoads.get(id) === load) {
        sessionLoads.delete(id)
      }
    }
  })()
  return load.promise
}

/** 等所有回复的收尾（落盘）完成 */
const waitForIdle = (sessionId?: string) =>
  new Promise<void>((resolve) => {
    const isIdle = (state: ChatState) =>
      sessionId === undefined
        ? Object.keys(state.streaming).length === 0
        : !Object.hasOwn(state.streaming, sessionId)
    if (isIdle(get())) {
      resolve()
      return
    }
    const unsubscribe = useChatStore.subscribe((state) => {
      if (isIdle(state)) {
        unsubscribe()
        resolve()
      }
    })
  })

/**
 * 替换历史对话：先写入暂存，成功后原子替换旧记录；写入为空即删除全部会话与附件。
 * 期间停止生成并禁止修改会话；失败时清除暂存，保留原有记录。
 */
export const replaceHistory = async (write: () => Promise<void>): Promise<number> => {
  if (get().importingHistory) {
    throw new Error('History replacement is already in progress')
  }
  set({ importingHistory: true })
  try {
    for (const controller of Object.values(get().streaming)) {
      controller.abort()
    }
    // 已开始的单条删除先同步到内存，避免本次替换失败后列表残留已被删除的记录。
    await Promise.all(deletionTasks)
    historyEpoch += 1
    initTask = undefined
    sessionLoads.clear()
    await waitForIdle()
    await db.clearStaging()
    let summaries: SessionSummary[]
    try {
      await write()
      summaries = await db.commitStaging()
    } catch (error) {
      await db.clearStaging().catch(db.reportStorageError('clear unfinished history replacement'))
      throw error
    }
    sessionAccess.clear()
    unsavedSessions.clear()
    pendingFiles.clear()
    clearAllDrafts()
    set({
      ready: true,
      initError: false,
      sessions: sortSessions(summaries),
      // 历史替换是整体换血：回收站也跟着清空（旧原件已在替换事务中丢弃）
      trashedSessions: [],
      sessionCache: {},
      sessionLoadErrors: {},
      sessionSaveErrors: {},
      activeId: null,
    })
    return summaries.length
  } finally {
    set({ importingHistory: false })
    retrySaveSessions()
    const { activeId, ready } = get()
    // 替换失败时恢复被取消的详情读取，原有记录继续可用。
    if (activeId !== null) {
      void ensureSessionLoaded(activeId)
    } else if (!ready) {
      void initChat()
    }
  }
}

/**
 * 把刚创建的会话绑回被子：标题直接用被子名（自动起名就不抢了），
 * 会话 id 写进被子记录——之后这个会话里的每一轮都走被子模式（稳定段 + 动态段检索）。 */
const bindBlanketChat = async (sessionId: string): Promise<void> => {
  const blanketId = get().pendingBlanketId
  set({ pendingBlanketId: null })
  if (!blanketId || sessionId === null) {
    return
  }
  const record = useBlankets.getState().list.find((item) => item.id === blanketId)
  if (!record) {
    return
  }
  /** 绑定后的完整记录 */
  const bound = { ...record, chatSessionId: sessionId }
  // 先同步改内存列表再落库：streamReply 紧跟着就跑，等IndexedDB写完+列表刷新回来它就查不到
  // 被子了，第一轮会悄悄退回普通模式（实测踩过：第一句没有记忆，第二句才有）。
  useBlankets.setState((state) => ({
    list: state.list.map((item) => (item.id === blanketId ? bound : item)),
  }))
  updateSession(sessionId, (session) =>
    session.title ? session : { ...session, title: record.name }
  )
  persist(sessionId)
  await db.saveBlanket(bound)
  await refreshBlankets()
}

/** 从被子入口进入聊天：先记下被子，再开一个新对话框等第一句话 */
export const armBlanketChat = (blanketId: string): void => {
  set({ pendingBlanketId: blanketId, pendingTeacher: false })
}

/** 离开被子入口（点"新对话"、点别的会话）：下一句话不再绑到被子上 */
export const disarmBlanketChat = (): void => {
  if (get().pendingBlanketId !== null) {
    set({ pendingBlanketId: null })
  }
}

/** 从"普通"按钮新建对话：清掉待入的被子/掌灯人标记 */
export const startNormalChat = (): void => {
  if (!get().importingHistory) {
    set({ pendingBlanketId: null, pendingTeacher: false })
    newChat()
  }
}

/** 从"掌灯人"按钮新建对话：第一句话创建的会话会带上 mode:'teacher' */
export const startTeacherChat = (): void => {
  if (!get().importingHistory) {
    set({ pendingBlanketId: null, pendingTeacher: true })
    newChat()
  }
}

export const newChat = () => {
  if (!get().importingHistory) {
    // 点"新对话"就是放弃被子入口；从被子进来时是先 arm 再 newChat，所以这里不清
    set({ activeId: null })
    trimSessionCache()
  }
}

export const selectSession = (id: string) => {
  if (!get().importingHistory && get().sessions.some((session) => session.id === id)) {
    // 点开别的会话说明放弃了"从被子开始聊"的入口，别把下一句话误绑到被子上
    touchSession(id)
    set({ activeId: id, pendingBlanketId: null, pendingTeacher: false })
    void ensureSessionLoaded(id)
    trimSessionCache()
  }
}

export const renameSession = (id: string, title: string) => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return
  }
  const controller = getStreamController(id)
  if (controller) {
    cancelAutoTitle(controller, titleRequests)
  }
  if (getSession(id)) {
    updateSession(id, (session) => ({ ...session, title }))
    persist(id)
  } else {
    set((state) => ({
      sessions: state.sessions.map((session) =>
        session.id === id ? { ...session, title } : session
      ),
    }))
    void db.renameSession(id, title).catch(db.reportStorageError('rename session'))
  }
}

/**
 * 删除会话；本地原件仅在没有其他会话引用时清理。远端文件不删：导入、编辑、重新生成都会复用同一个附件，
 * 同一服务端文件可能被多个会话引用，不维护引用计数。
 */
export const removeSession = (id: string): Promise<boolean> => {
  const task = removeSessionData(id).finally(() => deletionTasks.delete(task))
  deletionTasks.add(task)
  return task
}

/**
 * 删进普通回收站（软删）：原件不动，30 天内可恢复，到期启动时自动彻底删除。
 * 删被子联动也走这里（blanketStore 动态 import，避免循环引用）。
 */
export const trashSession = (id: string): Promise<boolean> => {
  const task = trashSessionData(id).finally(() => deletionTasks.delete(task))
  deletionTasks.add(task)
  return task
}

const trashSessionData = async (id: string): Promise<boolean> => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return false
  }
  const epoch = historyEpoch
  deletingSessions.add(id)
  try {
    getStreamController(id)?.abort()
    // 等本会话的流收尾，避免删除之后又被收尾保存写回来。
    await waitForIdle(id)
    if (epoch !== historyEpoch) {
      return false
    }
    const now = Date.now()
    await db.setSessionTrashed(id, now)
    if (epoch !== historyEpoch) {
      return true
    }
    const known = get().sessions.find((session) => session.id === id)
    const trashed: SessionSummary = known
      ? { ...known, trashedAt: now }
      : { id, title: '', createdAt: now, updatedAt: now, trashedAt: now }
    sessionAccess.delete(id)
    unsavedSessions.delete(id)
    pendingFiles.delete(id)
    clearDraft(id)
    set((state) => ({
      sessions: state.sessions.filter((session) => session.id !== id),
      trashedSessions: sortSessions([
        ...state.trashedSessions.filter((session) => session.id !== id),
        trashed,
      ]),
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([key]) => key !== id)
      ),
      sessionLoadErrors: Object.fromEntries(
        Object.entries(state.sessionLoadErrors).filter(([key]) => key !== id)
      ),
      sessionSaveErrors: Object.fromEntries(
        Object.entries(state.sessionSaveErrors).filter(([key]) => key !== id)
      ),
      activeId: state.activeId === id ? null : state.activeId,
    }))
    return true
  } finally {
    deletingSessions.delete(id)
    // 删除失败时保留会话；软删本身不需要额外落盘。
  }
}

/** 从普通回收站捞回来：清 trashedAt，会话回到原列表。 */
export const restoreSession = async (id: string): Promise<void> => {
  const summary = get().trashedSessions.find((session) => session.id === id)
  if (!summary) {
    return
  }
  await db.setSessionTrashed(id, undefined)
  const restored: SessionSummary = {
    id: summary.id,
    title: summary.title,
    createdAt: summary.createdAt,
    updatedAt: summary.updatedAt,
    ...(summary.mode !== undefined ? { mode: summary.mode } : {}),
  }
  set((state) => ({
    trashedSessions: state.trashedSessions.filter((session) => session.id !== id),
    sessions: sortSessions([restored, ...state.sessions]),
  }))
}

const removeSessionData = async (id: string): Promise<boolean> => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return false
  }
  const epoch = historyEpoch
  deletingSessions.add(id)
  try {
    getStreamController(id)?.abort()
    // 等本会话的流收尾，避免删除之后又被收尾保存写回来。
    await waitForIdle(id)
    if (epoch !== historyEpoch) {
      return false
    }
    await db.deleteSession(id)
    if (epoch !== historyEpoch) {
      return true
    }
    sessionLoads.delete(id)
    sessionAccess.delete(id)
    unsavedSessions.delete(id)
    pendingFiles.delete(id)
    clearDraft(id)
    set((state) => ({
      sessions: state.sessions.filter((session) => session.id !== id),
      trashedSessions: state.trashedSessions.filter((session) => session.id !== id),
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([key]) => key !== id)
      ),
      sessionLoadErrors: Object.fromEntries(
        Object.entries(state.sessionLoadErrors).filter(([key]) => key !== id)
      ),
      sessionSaveErrors: Object.fromEntries(
        Object.entries(state.sessionSaveErrors).filter(([key]) => key !== id)
      ),
      activeId: state.activeId === id ? null : state.activeId,
    }))
    return true
  } catch (error) {
    db.reportStorageError('delete session')(error)
    return false
  } finally {
    deletingSessions.delete(id)
    // 删除失败时保留会话，并保存停止生成后的最新状态。
    if (getSession(id)) {
      if (get().importingHistory) {
        unsavedSessions.add(id)
      } else {
        persist(id)
      }
    }
  }
}

export const stopReply = (sessionId: string) => getStreamController(sessionId)?.abort()

/**
 * 提交指定会话的最新草稿；null 表示新建会话。
 * 同步接收成功才清空草稿，附件原件由会话接管；保存失败仍通过保存入口重试。
 */
export const sendMessage = (targetSessionId: string | null) => {
  if (get().importingHistory || !get().ready) {
    return false
  }
  const prepared = prepareDraftMessage(getDraft(targetSessionId), useUploads.getState().tasks)
  if (!prepared) {
    return false
  }
  const { text, files } = prepared
  const now = Date.now()
  let sessionId = targetSessionId
  if (
    sessionId !== null &&
    (deletingSessions.has(sessionId) || getStreamController(sessionId) || !getSession(sessionId))
  ) {
    return false
  }
  if (sessionId === null) {
    const mode = get().pendingTeacher ? 'teacher' : undefined
    const session: Session = {
      id: createId(),
      title: '',
      createdAt: now,
      updatedAt: now,
      messages: [],
      rootMessageId: null,
      ...(mode !== undefined ? { mode } : {}),
    }
    sessionId = session.id
    touchSession(session.id)
    set((state) => ({
      sessions: [toSessionSummary(session), ...state.sessions],
      sessionCache: { ...state.sessionCache, [session.id]: session },
      activeId: session.id,
      pendingTeacher: false,
    }))
    // 从被子入口发的第一句话：把新会话绑回被子（同步段先设标题，标题请求就不会抢）
    void bindBlanketChat(sessionId)
  }
  const current = getSession(sessionId)
  if (!current) {
    return false
  }
  const history = getVisibleMessages(current)
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    files: files.map(({ id, serverId, name, size, isImage, mimeType }) => ({
      id,
      serverId,
      // 草稿附件已上传成功，每张图片都在上传前检查过长边，超限的已缩小。
      imageSizeChecked: isImage,
      name,
      size,
      isImage,
      mimeType,
    })),
    createdAt: now,
  }
  const reply = createReply()
  updateSession(sessionId, (session) => ({
    ...appendBranch(session, history.at(-1)?.id ?? null, [question, reply]),
    updatedAt: now,
  }))
  if (files.length > 0) {
    pendingFiles.set(sessionId, [
      ...(pendingFiles.get(sessionId) ?? []),
      ...files.map(({ id, blob }) => ({ id, blob })),
    ])
  }
  persist(sessionId)
  clearSentDraft(targetSessionId)
  void streamReply(sessionId, reply, { history, question })
  return true
}

/** 重新生成当前路径上的回答：在原问题下新增版本，不覆盖旧回答和后续对话。 */
export const regenerateReply = (sessionId: string, messageId?: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index =
    messageId === undefined ? path.length - 1 : path.findIndex((m) => m.id === messageId)
  const question = path[index - 1]
  if (question?.role !== 'user' || path[index]?.role !== 'assistant') {
    return
  }
  const history = path.slice(0, index - 1)
  const reply = createReply()
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, question.id, [reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  void streamReply(sessionId, reply, { history, question })
}

/**
 * 再深入查一下（档位重做方案 2026-11-27 §五）：同一个问题挂一个专家档（max+联网）的版本。
 * 经济档先按最省的方式答，搜索 ≥2 次或用户追问质疑时才给入口——升级路径从事前设置变成事后一键。
 * 不覆盖原回答（走 appendBranch 分支），成本明明白白：一次约 2~3 分。
 */
export const deepDiveReply = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((m) => m.id === messageId)
  const question = path[index - 1]
  if (question?.role !== 'user' || path[index]?.role !== 'assistant') {
    return
  }
  const history = path.slice(0, index - 1)
  const reply = { ...createReply(), thinking: true, thinkingEffort: 'max' as const, search: true }
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, question.id, [reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  // 显式传专家档参数，防止 streamReply 按全局/被子档位覆盖
  void streamReply(sessionId, reply, {
    history,
    question,
    params: gearReplyParams('expert'),
  })
}

/** 编辑提问后新增同父版本，保留原文件；旧问题的所有回答与后续对话仍可切回。 */
export const editMessage = (sessionId: string, messageId: string, content: string): boolean => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return false
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const previous = path[index]
  const text = content.trim()
  if (previous?.role !== 'user' || (!text && previous.files.length === 0)) {
    return false
  }
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    files: previous.files,
    createdAt: Date.now(),
  }
  const reply = createReply()
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, path[index - 1]?.id ?? null, [question, reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  void streamReply(sessionId, reply, { history: path.slice(0, index), question })
  return true
}

export const selectMessageVersion = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  if (getStreamController(sessionId)) {
    return
  }
  updateSession(sessionId, (session) => selectVersion(session, messageId))
  persist(sessionId)
}

/** 继续最后一条未完成的回答：保留原消息与开关，仅将新流的内容追加到原块之后。 */
export const continueReply = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const question = path.at(-2)
  const previous = path.at(-1)
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    previous.id !== messageId ||
    !canContinueReply(previous)
  ) {
    return
  }
  const { thinkingEffort, teacherThinkingEffort } = useSettings.getState()
  const fallbackEffort = session.mode === 'teacher' ? teacherThinkingEffort : thinkingEffort
  const reply: AssistantMessage = {
    ...previous,
    // 未记录请求配置的回复，续写时使用默认模型和当前档位。
    model: previous.model ?? MODEL,
    thinking: previous.thinking ?? fallbackEffort !== 'off',
    thinkingEffort: previous.thinkingEffort,
    search: previous.search ?? true,
    status: 'pending',
    stopReason: undefined,
    stopDetails: undefined,
    error: undefined,
  }
  updateReply(sessionId, reply)
  updateSession(sessionId, (s) => ({ ...s, updatedAt: Date.now() }))
  persist(sessionId)
  void streamReply(sessionId, reply, {
    history: path.slice(0, -2),
    question,
    prefix: previous,
    params: replyParamsOf(reply),
  })
}

/** 附件补传失败后重试：保留原回答位置，重新补传并请求 */
export const retryUpload = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const question = path[index - 1]
  const previous = path[index]
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    previous.error?.kind !== 'upload'
  ) {
    return
  }
  const reply: AssistantMessage = { ...previous, status: 'pending', error: undefined }
  updateReply(sessionId, reply)
  persist(sessionId)
  void streamReply(sessionId, reply, {
    history: path.slice(0, index - 1),
    question,
    params: replyParamsOf(reply),
  })
}

type Request = {
  history: Message[]
  question: UserMessage
  prefix?: AssistantMessage
  /** 显式请求参数（深挖/续写/重试沿用原快照）；缺省时 streamReply 按被子档位或全局档位推导 */
  params?: ReplyParams
}

/**
 * 将 serverId 写回所有引用同一附件的消息。传入 null 会清除超限旧图的 ID，触发补传。
 * 尺寸标记随有效 ID 保存，因为本地保留的是原图，刷新后可以直接复用已检查的上传副本。
 */
const saveServerIds = (sessionId: string, serverIds: ReadonlyMap<string, string | null>) => {
  if (serverIds.size === 0) {
    return
  }
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.role === 'user' && message.files.some((file) => serverIds.has(file.id))
        ? {
            ...message,
            files: message.files.map((file) => {
              const serverId = serverIds.get(file.id)
              return serverId === undefined
                ? file
                : { ...file, serverId, imageSizeChecked: file.isImage && serverId !== null }
            }),
          }
        : message
    ),
  }))
  persist(sessionId)
}

/**
 * 附件的服务端 id：已有直接用；正在上传的等待同一任务；否则读取本地原件补传。
 * 本地也没有原件（导入的文档附件只有元数据）时返回 null，该附件只展示、不进入请求。
 */
const ensureServerId = async (apiKey: string, file: FileAttachment): Promise<string | null> => {
  if (file.serverId) {
    return file.serverId
  }
  const task = useUploads.getState().tasks[file.id]
  if (task?.status === 'done') {
    return task.serverId
  }
  const blob = await db.loadFile(file.id)
  if (!blob) {
    return null
  }
  return uploadAttachment(apiKey, file.id, blob, file.name, file.isImage)
}

/** 用会话里的最新消息替换请求快照：重传前会重置附件的 serverId，快照必须跟着更新 */
const refreshRequest = (sessionId: string, request: Request): Request => {
  const session = getSession(sessionId)
  if (!session) {
    return request
  }
  const byId = new Map(session.messages.map((message) => [message.id, message]))
  const pick = <T extends Message>(message: T): T =>
    (byId.get(message.id) as T | undefined) ?? message
  return {
    history: request.history.map(pick),
    question: pick(request.question),
    prefix: request.prefix,
  }
}

/**
 * 发送前补齐附件的 serverId。
 * - 本轮提问的附件并行补齐，任一失败则整体失败，已成功的照常写回，重试时复用成功结果；
 * - 历史轮次（仅进入上下文的）中没有 serverId 的附件，多为导入的图片：从最新的消息往前逐张补传，
 *   失败静默跳过，该附件不进入本次请求，下次发送时再试。
 */
const prepareFiles = async (sessionId: string, request: Request, signal: AbortSignal) => {
  const epoch = historyEpoch
  // 服务端判定 file_id 失效时会清掉会话里的 serverId，先用最新消息替换请求快照，
  // 否则快照里仍是旧 id，补传会直接复用它。
  request = refreshRequest(sessionId, request)
  const apiKey = useSettings.getState().apiKey ?? ''
  const serverIds = new Map<string, string>()
  // 停止生成立即生效；上传本身不取消（输入框与其他消息可能共用同一任务），完成后照常写回 serverId
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(getAbortReason(signal)), { once: true })
  })
  // 旧图片超限时先清除 ID，交给下方已有的附件补传流程。
  const files = [
    ...request.question.files,
    ...getContextRounds(request.history).flatMap(([user]) => user.files),
  ]
  const checked = await Promise.race([checkImageFileIds(files, signal), aborted])
  if (checked.size > 0) {
    saveServerIds(sessionId, checked)
    request = refreshRequest(sessionId, request)
  }
  const uploads = Promise.allSettled(
    request.question.files.map(async (file) => {
      const serverId = await ensureServerId(apiKey, file)
      if (serverId && serverId !== file.serverId) {
        serverIds.set(file.id, serverId)
      }
    })
  )
  void uploads.then(() => {
    if (epoch === historyEpoch) {
      saveServerIds(sessionId, serverIds)
    }
  })
  const results = await Promise.race([uploads, aborted])
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) {
    throw failed.reason
  }

  const pending = new Map<string, FileAttachment>()
  for (const [user] of getContextRounds(request.history).reverse()) {
    for (const file of user.files) {
      if (!file.serverId && !serverIds.has(file.id) && !pending.has(file.id)) {
        pending.set(file.id, file)
      }
    }
  }
  for (const file of pending.values()) {
    throwIfAborted(signal)
    try {
      const serverId = await Promise.race([ensureServerId(apiKey, file), aborted])
      if (serverId) {
        serverIds.set(file.id, serverId)
        saveServerIds(sessionId, new Map([[file.id, serverId]]))
      }
    } catch {
      throwIfAborted(signal)
    }
  }

  // 用补齐后的会话重新取历史与提问，保证请求里都是 serverId
  const session = getSession(sessionId)
  const resolve = <T extends Message>(message: T): T =>
    (session?.messages.find((m) => m.id === message.id) as T | undefined) ?? message
  return {
    history: request.history.map(resolve),
    question: resolve(request.question),
    prefix: request.prefix,
  }
}

/** 本次请求实际会用到的服务端 file_id */
const collectServerFileIds = (request: Request): Set<string> => {
  const ids = new Set<string>()
  const add = (files: FileAttachment[]) => {
    for (const file of files) {
      if (file.serverId) {
        ids.add(file.serverId)
      }
    }
  }
  add(request.question.files)
  for (const [user] of getContextRounds(request.history)) {
    add(user.files)
  }
  return ids
}

/**
 * 服务端判定 file_id 失效时，清掉对应附件的 serverId 并丢弃旧的上传任务，
 * 下一次补齐会重新读取本地原件上传。报错里点名了 file_id 就只重置这些，
 * 没点名（如 invalid file_id）则重置本次请求用到的全部附件。
 */
const reuploadInvalidatedFiles = (sessionId: string, request: Request, error: unknown): boolean => {
  if (!(error instanceof ApiError) || !getFileErrorCode(error)) {
    return false
  }
  const mentioned = extractFileIds(error.message)
  // 重试时原始快照里还是上一轮已被清掉的 serverId，先换成会话里的最新消息
  const targets =
    mentioned.length > 0
      ? new Set(mentioned)
      : collectServerFileIds(refreshRequest(sessionId, request))
  const session = getSession(sessionId)
  if (targets.size === 0 || !session) {
    return false
  }
  const localIds: string[] = []
  const messages = session.messages.map((message) => {
    if (message.role !== 'user') {
      return message
    }
    let changed = false
    const files = message.files.map((file) => {
      if (!file.serverId || !targets.has(file.serverId)) {
        return file
      }
      localIds.push(file.id)
      changed = true
      return { ...file, serverId: null }
    })
    return changed ? { ...message, files } : message
  })
  if (localIds.length === 0) {
    return false
  }
  updateSession(sessionId, (current) => ({ ...current, messages }))
  // 上传任务里可能还留着同一个失效的 serverId，清掉后 ensureServerId 才会重新上传
  localIds.forEach(cancelUpload)
  persist(sessionId)
  return true
}

/** 重传前的退避等待；停止生成时立即返回，由调用方按已停止收尾 */
const waitForRetry = (attempt: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    function onAbort() {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(
      () => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      },
      FILE_RETRY_BASE_DELAY * 2 ** attempt
    )
    signal.addEventListener('abort', onAbort, { once: true })
  })

/**
 * 请求并消费流：先补齐附件的 serverId，再发请求；流式增量按动画帧刷新内存，完成、失败或停止后落盘。
 * 补传失败时回复记为 upload 错误，可重试。
 * 服务端判定 file_id 失效时重新补传后重发，退避重试且次数有上限，超过则按原始报错收尾。
 */
/**
 * 记一笔回复账（账本方案 §3.2）。usage 三向映射：
 *   MessageUsage.cache_read_input_tokens → 命中输入；input_tokens（已扣命中）→ 未命中；output_tokens → 输出。
 * 拿不到 usage（含全零）就如实不记，不编数据；recordMessageUsage 内部静默失败，绝不影响聊天。
 */
const recordReplyUsage = (
  mode: 'normal' | 'blanket',
  reply: AssistantMessage,
  requestTs: number
) => {
  // 兜底文本 = 全部正文块字数（不含思考块）：usage 缺失时按 1 字 1 token 保守记输出，
  // 宁可贵点也不能让账本低于真账单（用户会以为我们抽成，2026-11-25 拍板）
  const fallbackText = reply.blocks
    .filter((block): block is Extract<ReplyBlock, { type: 'text' }> => block.type === 'text')
    .map((block) => block.text)
    .join('')
  void recordMessageUsage(
    mode,
    reply.usage
      ? {
          hit: reply.usage.cache_read_input_tokens ?? 0,
          miss: reply.usage.input_tokens,
          completion: reply.usage.output_tokens,
        }
      : undefined,
    requestTs,
    Date.now(),
    fallbackText,
    // 归因字段（2026-11-26 经济方案 §3.4）：官方响应自带 server_tool_use，零成本落库
    {
      searches: reply.usage?.server_tool_use?.web_search_requests ?? 0,
      thinking: reply.thinking === true,
    }
  )
}

const streamReply = async (sessionId: string, initial: AssistantMessage, request: Request) => {
  const controller = new AbortController()
  beginAutoTitle(getSession(sessionId)?.title, controller, titleRequests)
  set((state) => ({ streaming: { ...state.streaming, [sessionId]: controller } }))
  // 被子模式：会话绑在某床被子上 → 稳定段换成蒸出来的记忆包，动态段每轮按提问现算。
  // 装配失败（被子被删、原料损坏）就退回普通模式，聊天不该因为记忆层挂掉而发不出去。
  const blanket = blanketOfSession(sessionId)
  const blanketMemory = blanket ? await getBlanketMemory(blanket.id) : undefined
  const teacher = getSession(sessionId)?.mode === 'teacher'
  // 请求参数落定：显式传入（深挖/续写/重试）> 被子档位 > 全局档位。
  // 快照写回回复本体，UI 展示与账本归因读的都是它。
  const params =
    request.params ??
    (blanket
      ? blanketReplyParams(blanket)
      : normalReplyParams(
          teacher
            ? useSettings.getState().teacherThinkingEffort
            : useSettings.getState().thinkingEffort
        ))
  let reply: AssistantMessage = {
    ...initial,
    thinking: params.thinking,
    search: params.search,
    thinkingEffort: params.effort,
  }
  updateReply(sessionId, reply)
  let frame = 0
  /** 本轮请求发出时刻，峰谷判据（账本方案 §3.2） */
  let requestTs = Date.now()
  const flush = () => {
    cancelAnimationFrame(frame)
    frame = 0
    updateReply(sessionId, reply)
  }
  streamFlushes.set(sessionId, flush)

  try {
    for (let attempt = 0; ; attempt += 1) {
      /** 附件补齐前出错属于上传失败，请求还没有发出 */
      let preparing = true
      let receivedContent = false
      try {
        const prepared = await prepareFiles(sessionId, request, controller.signal)
        preparing = false
        // 附件就绪后获取本轮信息；续写沿用原回答快照，重新生成的快照独立保存。
        const latestReminder = prepared.prefix
          ? prepared.prefix.latestReminder
          : createLatestReminder(useSettings.getState())
        reply = { ...reply, latestReminder }
        updateReply(sessionId, reply)
        persist(sessionId)
        requestTs = Date.now()
        // 稳定段与动态段先把预算占住（A4）：历史只剩多少用多少，稳定段/动态段一分不让。
        const stable = blanketMemory
          ? buildStableSegment(blanketMemory.record.pack)
          : teacher
            ? buildTeacherSystemPrompt(
                useStandards.getState().cache?.files ?? null,
                prepared.question.content
              )
            : buildNormalSystemPrompt()
        // 续接历史（v1.0.2 层二）：seed 占用"历史位置"，随真实对话单调退场，到 0 就完全消失。
        const realRounds = getContextRounds(prepared.history)
        const realMessages = realRounds.reduce(
          (sum, [user, reply]) => sum + (user.content ? 1 : 0) + (getReplyText(reply) ? 1 : 0),
          0
        )
        const seedTurns = blanketMemory
          ? pickSeedTurns(
              blanketMemory.record.pack.seedTurns ?? [],
              seedInjectionCount(
                realMessages,
                blanketMemory.record.pack.seedTurns?.length ?? 0
              )
            )
          : []
        // 被子模式：动态段按本轮提问现算（engine 口径：永远是最后一条 system）
        const dynamic = blanketMemory
          ? blanketMemory.memory.retrieve(prepared.question.content, { seedBridged: seedTurns.length > 0 })
              .dynamic
          : ''
        const messages = toRequestMessages(
          prepared.history,
          prepared.question,
          prepared.prefix,
          latestReminder,
          // 普通模式走官方原样（不裁）；被子模式才有稳定段与动态段，也才需要预算
          blanketMemory
            ? { reservedTokens: estimateTokens(stable) + estimateTokens(dynamic) }
            : undefined,
          seedTurns
        )
        const events = streamMessage(
          useSettings.getState().apiKey ?? '',
          {
            model: initial.model ?? MODEL,
            system: stable,
            ...(dynamic ? { systemSuffix: dynamic } : {}),
            messages,
            thinking: { type: params.thinking ? 'enabled' : 'disabled' },
            ...(params.thinking && params.effort
              ? { reasoning_effort: params.effort }
              : {}),
            safety_check: SAFETY_CHECK,
            tools: serverTools(params.search),
            ...(titleRequests.has(controller) ? { title: { enabled: true } } : {}),
          },
          controller.signal
        )
        const blockIndexes = new Map<number, number>()
        for await (const event of events) {
          receivedContent ||= event.type === 'content_block_start'
          if (
            event.type === 'message_delta' &&
            (event.delta.stop_reason === 'end_turn' || event.delta.stop_reason === 'max_tokens') &&
            !controller.signal.aborted &&
            !get().importingHistory
          ) {
            const title = acceptAutoTitle(controller, titleRequests, event.delta.title)
            if (title) {
              updateSession(sessionId, (session) =>
                session.title ? session : { ...session, title }
              )
            }
          }
          reply = applyEvent(reply, event, Date.now(), blockIndexes)
          if (document.visibilityState === 'hidden') {
            flush()
          } else {
            frame ||= requestAnimationFrame(flush)
          }
        }
        reply = settleReply(reply, 'done', Date.now())
        recordReplyUsage(blanketMemory ? 'blanket' : 'normal', reply, requestTs)
        if (blanketMemory) {
          maybeAutoConsolidate(blanketMemory.record.id) // 聊完查水位，达标就空闲时后台巩固
        }
        break
      } catch (error) {
        if (controller.signal.aborted) {
          reply = settleReply(reply, 'stopped', Date.now())
          recordReplyUsage(blanketMemory ? 'blanket' : 'normal', reply, requestTs)
          break
        }
        if (preparing) {
          recordError('对话', error)
          reply = settleReply(reply, 'error', Date.now(), {
            kind: 'upload',
            message: '',
            localMessage: describeUploadError(error),
            retryable: isRetryableApiError(error),
          })
          break
        }
        // 附件失效：重新补传后重发。收到过内容块（含丢弃的客户端工具）后不自动重发。
        if (
          attempt < FILE_RETRY_LIMIT &&
          !receivedContent &&
          reuploadInvalidatedFiles(sessionId, request, error)
        ) {
          await waitForRetry(attempt, controller.signal)
          if (controller.signal.aborted) {
            reply = settleReply(reply, 'stopped', Date.now())
            break
          }
          continue
        }
        if (error instanceof ApiError && error.kind === 'interrupted' && reply.stopReason) {
          // 已收到 message_delta 的结束原因，只是缺了结尾的 message_stop
          reply = settleReply(reply, 'done', Date.now())
          recordReplyUsage(blanketMemory ? 'blanket' : 'normal', reply, requestTs)
          if (blanketMemory) {
            maybeAutoConsolidate(blanketMemory.record.id)
          }
        } else if (error instanceof ApiError) {
          recordError('对话', error)
          reply = settleReply(reply, 'error', Date.now(), {
            kind: error.kind,
            message: error.message,
            status: error.status,
            localMessage: error.localMessage,
          })
        } else {
          recordError('对话', error)
          reply = settleReply(reply, 'error', Date.now(), {
            kind: 'protocol',
            message: error instanceof Error ? error.message : String(error),
          })
        }
        break
      }
    }
  } finally {
    cancelAutoTitle(controller, titleRequests)
    streamFlushes.delete(sessionId)
    cancelAnimationFrame(frame)
    // 落档裁剪（2026-11-26 经济方案）：所有结束路径共用这一个落档口，
    // 快照瘦身只发生在收尾这一次——流式中的 flush 不裁，请求回放的自然是瘦身版
    if (reply.serverToolCalls?.length) {
      reply = { ...reply, serverToolCalls: trimServerToolCalls(reply.serverToolCalls) }
    }
    updateReply(sessionId, reply)
    set((state) => ({
      streaming: Object.fromEntries(
        Object.entries(state.streaming).filter(([id]) => id !== sessionId)
      ),
    }))
    persist(sessionId)
  }
  // 聊完把这一轮同步进被子索引：聊出来的新内容几分钟后就要能被“你还记得刚内…”检索到
  if (blanket && blanketMemory) {
    const session = getSession(sessionId)
    if (session) {
      void syncChatSession(blanket.id, session)
    }
  }
}
