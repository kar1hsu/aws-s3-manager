const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('@babel/core')
const { HeadBucketCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3')

function loadSource(relative) {
  const filename = path.resolve(__dirname, '..', relative)
  const mod = new Module(filename, module)
  mod.filename = filename
  mod.paths = Module._nodeModulePaths(path.dirname(filename))
  const originalRequire = mod.require.bind(mod)
  mod.require = request => {
    if (request.startsWith('.') && !path.extname(request)) {
      return loadSource(path.resolve(path.dirname(filename), request + '.js'))
    }
    return originalRequire(request)
  }
  mod._compile(transformSync(fs.readFileSync(filename, 'utf8'), {
    filename, babelrc: false, configFile: false,
    plugins: ['@babel/plugin-transform-modules-commonjs']
  }).code, filename)
  return mod.exports
}

const { createS3Client, uploadObject, getSignedObjectUrl } = loadSource('src/utils/s3-client.js')
const { resolveS3UploadBody, resolveS3ContentType } = loadSource('src/utils/upload-body.js')
const config = { accessKeyId: 'test-access-key', secretAccessKey: 'test-secret-key', region: 'us-east-1' }

// This request handler receives real serialized/signed SDK requests, but never
// opens a socket. Only synthetic credentials and objects are used.
function fixtureClient(respond, overrides = {}) {
  const client = createS3Client({ ...config, ...overrides })
  const requests = []
  client.config.maxAttempts = async () => 1
  client.config.requestHandler = {
    async handle(request) {
      requests.push(request)
      const result = await respond(request)
      return { response: { statusCode: 200, headers: {}, body: Buffer.from(''), ...result } }
    },
    destroy() {}
  }
  return { client, requests }
}

test('custom endpoint is used for signed bucket checks, listing, upload and download with path style', async () => {
  const { client, requests } = fixtureClient(request => ({
    headers: { etag: '"test-only"' },
    body: Buffer.from(request.method === 'GET' ? '<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>' : '')
  }), { endpoint: ' https://s3.ravioncore.dev/gateway/ ' })
  try {
    await client.send(new HeadBucketCommand({ Bucket: 'app-storage' }))
    await client.send(new ListObjectsV2Command({ Bucket: 'app-storage' }))
    await uploadObject(client, { Bucket: 'app-storage', Key: 'test/a #1.txt', Body: new Uint8Array([1, 2, 3]) })
    assert.ok(requests.every(request => request.hostname === 's3.ravioncore.dev' && request.path.startsWith('/gateway/app-storage')))
    assert.deepEqual(requests.map(request => request.method), ['HEAD', 'GET', 'PUT'])
    assert.ok(requests.every(request => /\/us-east-1\/s3\/aws4_request/.test(request.headers.authorization)))
    const signed = new URL(await getSignedObjectUrl(client, { Bucket: 'app-storage', Key: 'test/a #1.txt' }))
    assert.equal(signed.hostname, 's3.ravioncore.dev')
    assert.equal(signed.pathname, '/gateway/app-storage/test/a%20%231.txt')
  } finally { client.destroy() }
})

test('missing or blank endpoint preserves the default AWS host and isolates connections', async () => {
  for (const endpoint of [undefined, '', '   ']) {
    const client = createS3Client({ ...config, endpoint })
    try {
      const signed = new URL(await getSignedObjectUrl(client, { Bucket: 'legacy-bucket', Key: 'file.txt' }))
      assert.equal(signed.hostname, 's3.us-east-1.amazonaws.com')
      assert.equal(signed.pathname, '/legacy-bucket/file.txt')
    } finally { client.destroy() }
  }
})

test('File/Blob upload body needs neither File.path nor renderer Node globals', async () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../src/utils/upload-body.js'), 'utf8')
  const vm = require('node:vm')
  const context = vm.createContext({ Uint8Array, ArrayBuffer, Error, exports: {} })
  // Resolve the language module at bundle time. The upload itself runs without Node globals.
  const locale = loadSource('src/i18n.js')
  context.require = id => { assert.equal(id, '../i18n'); return locale }
  vm.runInContext(transformSync(source, {
    babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']
  }).code, context)
  delete context.require
  assert.equal(vm.runInContext('typeof Buffer + ":" + typeof require + ":" + typeof process', context), 'undefined:undefined:undefined')
  const bytes = new Uint8Array([137, 80, 78, 71])
  const body = await context.exports.resolveS3UploadBody({ arrayBuffer: async () => bytes.buffer })
  assert.ok(body instanceof Uint8Array)
  assert.deepEqual([...body], [...bytes])
  await assert.rejects(context.exports.resolveS3UploadBody({ path: '/not-a-real-file.png' }), /重新选择/)
})

test('real SDK v3 upload sends inferred image Content-Type and exact bytes', async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  const raw = { type: 'application/octet-stream', arrayBuffer: async () => bytes.buffer }
  const { client, requests } = fixtureClient(() => ({ headers: { etag: '"fixture-etag"' } }))
  const progress = []
  try {
    await uploadObject(client, {
      Bucket: 'test-bucket', Key: 'image/coin #1.png', Body: await resolveS3UploadBody(raw),
      ContentType: resolveS3ContentType(raw, 'coin #1.png')
    }, event => progress.push(event))
    assert.equal(requests.length, 1)
    assert.equal(requests[0].method, 'PUT')
    assert.equal(requests[0].headers['content-type'], 'image/png')
    assert.equal(requests[0].path, '/test-bucket/image/coin%20%231.png')
    assert.deepEqual(new Uint8Array(requests[0].body), bytes)
    assert.match(requests[0].headers.authorization, /AWS4-HMAC-SHA256/)
    assert.equal(progress.at(-1).loaded, bytes.length)
  } finally { client.destroy() }
})

test('real multipart failure aborts incomplete parts and a new upload retries successfully', async () => {
  let attempt = 0
  const { client, requests } = fixtureClient(request => {
    if (request.method === 'POST' && Object.hasOwn(request.query, 'uploads')) {
      attempt++
      return { body: Buffer.from(`<InitiateMultipartUploadResult><Bucket>test-bucket</Bucket><Key>large.png</Key><UploadId>upload-${attempt}</UploadId></InitiateMultipartUploadResult>`) }
    }
    if (request.method === 'PUT' && request.query.partNumber) {
      if (attempt === 1 && request.query.partNumber === '2') {
        return { statusCode: 500, body: Buffer.from('<Error><Code>InternalError</Code><Message>simulated part failure</Message></Error>') }
      }
      return { headers: { etag: `"part-${request.query.partNumber}"` } }
    }
    if (request.method === 'DELETE') return { statusCode: 204 }
    if (request.method === 'POST' && request.query.uploadId) {
      return { body: Buffer.from('<CompleteMultipartUploadResult><Bucket>test-bucket</Bucket><Key>large.png</Key><ETag>"complete"</ETag></CompleteMultipartUploadResult>') }
    }
    throw new Error('Unexpected multipart request: ' + request.method + ' ' + JSON.stringify(request.query))
  })
  const params = { Bucket: 'test-bucket', Key: 'large.png', Body: new Uint8Array(6 * 1024 * 1024), ContentType: 'image/png' }
  try {
    await assert.rejects(uploadObject(client, params), /simulated part failure/)
    assert.equal(requests.filter(request => request.method === 'DELETE' && request.query.uploadId === 'upload-1').length, 1)
    assert.equal(requests.filter(request => request.method === 'POST' && request.query.uploadId === 'upload-1').length, 0)
    const result = await uploadObject(client, params)
    assert.equal(result.ETag, '"complete"')
    assert.equal(attempt, 2)
    assert.equal(requests.filter(request => request.method === 'PUT' && request.query.uploadId === 'upload-2').length, 2)
    assert.ok(requests.filter(request => Object.hasOwn(request.query, 'uploads')).every(request => request.headers['content-type'] === 'image/png'))
  } finally { client.destroy() }
})

test('presigned preview and download preserve special keys, MIME, disposition and expiry without networking', async () => {
  const { client, requests } = fixtureClient(() => { throw new Error('Signing must not make a request') })
  try {
    for (const disposition of ['inline', "attachment; filename*=UTF-8''coin%20%231.png"]) {
      const url = new URL(await getSignedObjectUrl(client, {
        Bucket: 'test-bucket', Key: '图片/coin #1.png',
        ResponseContentType: 'image/png', ResponseContentDisposition: disposition
      }))
      assert.equal(decodeURIComponent(url.pathname), '/test-bucket/图片/coin #1.png')
      assert.equal(url.searchParams.get('response-content-type'), 'image/png')
      assert.equal(url.searchParams.get('response-content-disposition'), disposition)
      assert.equal(url.searchParams.get('X-Amz-Expires'), '300')
      assert.ok(url.searchParams.get('X-Amz-Signature'))
    }
    assert.equal(requests.length, 0)
  } finally { client.destroy() }
})


test('temporary share links sign every supported expiry for AWS and custom endpoints, independently of CDN', async () => {
  for (const endpoint of ['', 'https://s3.example.test/gateway']) {
    const { client, requests } = fixtureClient(() => { throw new Error('Signing must not make a request') }, {
      endpoint, baseUrls: ['https://cdn.example.test']
    })
    try {
      for (const expiresIn of [300, 900, 3600, 86400, 604800]) {
        const url = new URL(await getSignedObjectUrl(client, {
          Bucket: 'private-assets', Key: '图片/photo #1.webp',
          ResponseContentType: 'image/webp', ResponseContentDisposition: 'inline'
        }, expiresIn))
        assert.equal(url.hostname, endpoint ? 's3.example.test' : 's3.us-east-1.amazonaws.com')
        assert.equal(decodeURIComponent(url.pathname), `${endpoint ? '/gateway' : ''}/private-assets/图片/photo #1.webp`)
        assert.equal(url.searchParams.get('X-Amz-Expires'), String(expiresIn))
        assert.equal(url.searchParams.get('response-content-type'), 'image/webp')
        assert.equal(url.searchParams.get('response-content-disposition'), 'inline')
        assert.ok(url.searchParams.has('X-Amz-Signature'))
      }
      assert.equal(requests.length, 0)
    } finally { client.destroy() }
  }
})
