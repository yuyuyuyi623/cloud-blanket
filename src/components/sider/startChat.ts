import type { ChatMode } from '../../services/chat/chatMode.js'
import { startNormalChat, startTeacherChat } from '../../services/chat/store.js'
import { openNewBlanketDialog } from '../blanket/newBlanketDialogState.js'

/** 在当前选中的分类里新建对话；被子先弹「导入 / 从零开始」选项 */
export const startChatForMode = (mode: ChatMode): void => {
  if (mode === 'blanket') {
    openNewBlanketDialog()
    return
  }
  if (mode === 'teacher') {
    startTeacherChat()
    return
  }
  startNormalChat()
}
