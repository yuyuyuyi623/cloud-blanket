import { formatDate } from '../../utils/format.js'

const pad = (value: number): string => String(value).padStart(2, '0')

/** 标准仓库状态条 / 面板用的短时间：MM-DD HH:mm（本地时区） */
export const formatStandardSyncTime = (timestamp: number): string => {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  const day = formatDate(date)?.slice(5) ?? ''
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 最近提交日期：MM-DD；解析不了返回空串 */
export const formatStandardDay = (iso: string | undefined): string => {
  if (!iso) {
    return ''
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  return formatDate(date)?.slice(5) ?? ''
}
