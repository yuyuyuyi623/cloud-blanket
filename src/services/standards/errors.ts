import type { TranslationMessage } from '../../i18n/index.js'
import {
  MAX_STANDARD_CHARS,
  MAX_STANDARD_FILES,
  StandardsError,
} from './github.js'

/** 把标准仓库的异常翻成白话文案键（不带钥匙、不带原始响应） */
export const describeStandardsError = (error: unknown): TranslationMessage => {
  if (!(error instanceof StandardsError)) {
    return { key: 'standardsErrorUnknown' }
  }
  switch (error.kind) {
    case 'missingToken':
      return { key: 'standardsErrorMissingToken' }
    case 'invalidRepo':
      return { key: 'standardsErrorInvalidRepo' }
    case 'unauthorized':
      return { key: 'standardsErrorUnauthorized' }
    case 'forbidden':
      return { key: 'standardsErrorForbidden' }
    case 'notFound':
      return { key: 'standardsErrorNotFound' }
    case 'network':
      return { key: 'standardsErrorNetwork' }
    case 'tooManyFiles':
      return {
        key: 'standardsErrorTooManyFiles',
        params: { count: error.count ?? 0, limit: MAX_STANDARD_FILES },
      }
    case 'tooLong':
      return {
        key: 'standardsErrorTooLong',
        params: { chars: error.chars ?? 0, limit: MAX_STANDARD_CHARS },
      }
    case 'empty':
      return { key: 'standardsErrorEmpty' }
    default:
      return { key: 'standardsErrorUnknown' }
  }
}
