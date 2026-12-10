/** API 地址独立于公开访问域名；空值保留 SDK 的 AWS 默认解析。 */
export function normalizeS3Endpoint(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  let url
  try { url = new URL(text) } catch {
    throw new Error('S3 Endpoint 请填写完整的 HTTP/HTTPS 地址')
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('S3 Endpoint 请使用 HTTP/HTTPS 地址，不包含账号、查询参数或片段')
  }
  return url.href.replace(/\/+$/, '')
}
