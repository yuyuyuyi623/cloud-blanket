/**
 * 自动起标题的一次性闸门：会话还没有标题时才允许带 title 请求；
 * 拿到标题或手动改名后关闸，之后不再发标题请求。
 */

export const beginAutoTitle = (
  title: string | undefined,
  controller: AbortController,
  pending: Set<AbortController>
): boolean => {
  if (title) {
    return false
  }
  pending.add(controller)
  return true
}

/** 消费服务端返回的标题：只有本 controller 还在待写入集合里、且标题非空时才生效并关闸。 */
export const acceptAutoTitle = (
  controller: AbortController,
  pending: Set<AbortController>,
  rawTitle: string | undefined
): string | null => {
  if (!pending.has(controller)) {
    return null
  }
  const title = rawTitle?.trim()
  if (!title) {
    return null
  }
  pending.delete(controller)
  return title
}

/** 手动改名或请求收尾时撤掉待写入资格 */
export const cancelAutoTitle = (
  controller: AbortController,
  pending: Set<AbortController>
): void => {
  pending.delete(controller)
}
