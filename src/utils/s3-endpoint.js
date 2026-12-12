import { t } from '../i18n'

/** API 地址独立于公开访问域名；空值保留 SDK 的 AWS 默认解析。 */
export function normalizeS3Endpoint(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  let url
  try { url = new URL(text) } catch {
    throw new Error(t('config.needsUrl'))
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error(t('config.invalidUrl'))
  }
  return url.href.replace(/\/+$/, '')
}
