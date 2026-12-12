const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('@babel/core')
const { parse } = require('@vue/compiler-sfc')

// Only replace network-oriented SDK boundaries; the actual application wrappers,
// commands and Vue components still run. s3-sdk.test.cjs covers the real SDK.
const workflowStubs = {
  '@aws-sdk/lib-storage': {
    Upload: class {
      constructor({ client, params, leavePartsOnError }) {
        assert.equal(leavePartsOnError, false, 'failed multipart uploads must be cleaned up')
        this.client = client
        this.params = params
      }
      on(event, callback) { assert.equal(event, 'httpUploadProgress'); this.progress = callback; return this }
      done() { return this.client.uploadObject(this.params, this.progress) }
    }
  },
  '@aws-sdk/s3-request-presigner': {
    getSignedUrl: (client, command, options) => client.signObject(command, options)
  }
}

// Load the actual Vue 3 component scripts and ES modules without a browser or AWS credentials.
const root = path.resolve(__dirname, '..')
const cache = new Map()
function load(relative, stubs = workflowStubs, moduleCache = cache) {
  let filename = path.resolve(root, relative)
  if (!path.extname(filename)) filename += '.js'
  if (moduleCache.has(filename)) return moduleCache.get(filename)
  const source = fs.readFileSync(filename, 'utf8')
  const code = filename.endsWith('.vue') ? parse(source).descriptor.script.content : source
  const mod = new Module(filename, module)
  mod.filename = filename
  mod.paths = Module._nodeModulePaths(path.dirname(filename))
  mod.require = request => {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request]
    if (request.startsWith('element-plus/es/locale/')) return require(request.replace('/es/', '/lib/'))
    if (request.startsWith('@/')) return load('src/' + request.slice(2), stubs, moduleCache)
    if (request.startsWith('.') && ['', '.js', '.vue'].includes(path.extname(request))) {
      return load(path.resolve(path.dirname(filename), request), stubs, moduleCache)
    }
    return Module.prototype.require.call(mod, request)
  }
  mod._compile(transformSync(code, {
    filename, babelrc: false, configFile: false,
    plugins: ['@babel/plugin-transform-modules-commonjs']
  }).code, filename)
  moduleCache.set(filename, mod.exports)
  return mod.exports
}

const helpers = load('src/utils/s3-helpers.js')
const { resolveS3ContentType } = load('src/utils/upload-body.js')
const Upload = load('src/views/UploadFile.vue').default
const Files = load('src/views/FileList.vue').default
const Config = load('src/views/Config.vue').default
const App = load('src/App.vue').default
test('locale selection respects manual overrides and detects Chinese system variants', () => {
  const { resolveLocale } = load('src/i18n.js')
  for (const language of ['zh', 'zh-CN', 'zh-Hant-TW', 'zh_HK']) assert.equal(resolveLocale('system', language), 'zh-CN')
  for (const language of ['en-US', 'en-GB', 'de-DE', 'ja-JP']) assert.equal(resolveLocale('system', language), 'en-US')
  assert.equal(resolveLocale('en-US', 'zh-CN'), 'en-US')
  assert.equal(resolveLocale('zh-CN', 'en-US'), 'zh-CN')
  assert.equal(resolveLocale('invalid', 'zh-CN'), 'zh-CN')
})

test('both language packs expose the same keys and interpolation variables', () => {
  const zh = require('../src/locales/zh-CN.json')
  const en = require('../src/locales/en-US.json')
  const schema = messages => Object.fromEntries(Object.entries(messages).map(([key, value]) => {
    if (typeof value === 'object') return [key, schema(value)]
    assert.ok(value.trim())
    return [key, [...new Set(value.match(/\{\w+\}/g))].sort()]
  }))
  assert.deepEqual(schema(zh), schema(en))
})

const migration = load('src/store/config-migrate.js')
const { normalizeS3Endpoint } = load('src/utils/s3-endpoint.js')

test('endpoint migration and persistence keep AWS defaults and public URLs independent', () => {
  for (const raw of [
    { accessKeyId: 'test', secretAccessKey: 'test', url: 'https://legacy-cdn.example.com' },
    { profiles: [{ id: 'old', region: 'eu-west-1', cdnBaseUrls: ['https://legacy-cdn.example.com'] }] }
  ]) {
    const migrated = migration.migrateFromDisk(raw)
    assert.equal(migrated.profiles[0].endpoint, '')
    assert.deepEqual(migrated.profiles[0].cdnBaseUrls, ['https://legacy-cdn.example.com'])
    assert.deepEqual(migration.migrateFromDisk(migration.buildPersistPayload(migrated.profiles, migrated.activeProfileId)), migrated)
  }
  const original = { ...migration.emptyProfile(), endpoint: 'https://s3.ravioncore.dev', cdnBaseUrls: ['https://public.example.com'] }
  const restored = migration.migrateFromDisk(migration.buildPersistPayload([original], original.id))
  assert.deepEqual(restored.profiles[0], original)
  assert.equal(migration.flatActiveProfile(restored.profiles[0]).endpoint, original.endpoint)
  assert.equal(migration.flatActiveProfile(null).endpoint, '')
  assert.equal(helpers.buildObjectUrl(migration.flatActiveProfile(original), 'a.txt'), 'https://public.example.com/a.txt')
})

test('endpoint validation accepts complete URLs and ports but rejects ambiguous or credential-bearing URLs', () => {
  assert.equal(normalizeS3Endpoint('  https://s3.ravioncore.dev/ '), 'https://s3.ravioncore.dev')
  assert.equal(normalizeS3Endpoint('http://127.0.0.1:9000/api/'), 'http://127.0.0.1:9000/api')
  assert.equal(normalizeS3Endpoint(' '), '')
  for (const value of ['s3.ravioncore.dev', 'file:///tmp/test', 'https://user:synthetic-secret@example.com', 'https://s3.example.com?key=synthetic-secret', 'https://s3.example.com/#fragment']) {
    assert.throws(() => normalizeS3Endpoint(value), error => /S3 Endpoint/.test(error.message) && !error.message.includes('synthetic-secret'))
  }
})

function context(component, s3) {
  const messages = []
  const getters = {
    activeProfile: null,
    awsConfig: { bucketName: 'test-bucket', region: 'us-east-1', baseUrls: ['https://cdn.example.com'] },
    s3Instance: s3,
    currentDirectory: 'image/game'
  }
  const state = { busyOperation: false, hasPendingUploads: false, switchingProfile: false }
  const vm = {
    ...component.data(),
    $store: { getters, state, commit(type, value) {
      if (type === 'rememberDirectory') getters.currentDirectory = value
      if (type === 'setBusyOperation') state.busyOperation = value
      if (type === 'setPendingUploads') state.hasPendingUploads = value
    } },
    $refs: {}, $route: { query: { path: 'image/game' } },
    $router: { push: route => { vm.lastRoute = route; return Promise.resolve() } },
    $nextTick: callback => callback(),
    $message: Object.fromEntries(['error', 'warning', 'info', 'success'].map(key => [key, message => messages.push(message)])),
    $confirm: async () => {}, messages
  }
  for (const [name, fn] of Object.entries(component.methods)) vm[name] = fn.bind(vm)
  for (const [name, getter] of Object.entries(component.computed || {})) Object.defineProperty(vm, name, { get: () => getter.call(vm) })
  return vm
}

function profileSwitcher() {
  const vm = context(App)
  Object.assign(vm.$store.getters, { activeProfileId: 'original', isConfigured: true, currentDirectory: 'original/folder' })
  vm.$route.path = '/files'
  vm.$router.replace = async route => { vm.lastRoute = route }
  return vm
}

function file(name, uid) {
  return { name, uid, size: 10, raw: { type: '', arrayBuffer: async () => new ArrayBuffer(10) } }
}

function uploader(onUpload) {
  const calls = []
  return {
    calls,
    async uploadObject(params, progress) {
      calls.push(params)
      progress({ loaded: 5, total: 10 })
      if (onUpload) await onUpload(params)
      return {}
    }
  }
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

function storeWithPersistence(save) {
  const store = load('src/store/index.js', {
    ...workflowStubs,
    '@/utils/app-config-storage': { saveAppConfig: save, readAppConfig: async () => null }
  }, new Map()).default
  store.commit('setProfilesState', {
    profiles: ['original', 'target'].map(id => ({
      id, name: id, region: 'us-east-1', bucketName: `${id}-bucket`,
      accessKeyId: '', secretAccessKey: '', cdnBaseUrls: []
    })),
    activeProfileId: 'original'
  })
  return store
}

test('links encode special characters without breaking directories; no-extension names remain binary', () => {
  assert.equal(helpers.buildObjectUrl({ baseUrls: ['cdn.example.com/assets/'] }, '图片/a #?%.png'),
    'https://cdn.example.com/assets/%E5%9B%BE%E7%89%87/a%20%23%3F%25.png')
  assert.equal(helpers.buildObjectUrl({ bucketName: 'test', region: 'cn-north-1' }, 'a.png'),
    'https://test.s3.cn-north-1.amazonaws.com.cn/a.png')
  assert.equal(resolveS3ContentType({ type: 'application/octet-stream' }, 'photo.WEBP'), 'image/webp')
  assert.equal(resolveS3ContentType({ type: 'image/jpeg' }, 'wrong.png'), 'image/jpeg')
  assert.equal(resolveS3ContentType(null, 'png'), 'application/octet-stream')
  assert.equal(resolveS3ContentType(null, 'file.constructor'), 'application/octet-stream')
  assert.throws(() => helpers.normalizeBaseUrl('https://cdn.example.com?token=invalid'))
})

test('removed uploads are excluded; retry only sends failed files and keeps successful URLs', async () => {
  let fail = true
  const s3 = uploader(params => { if (params.Key.endsWith('retry.png') && fail) throw new Error('simulated failure') })
  const vm = context(Upload, s3)
  vm.syncPathFromRoute()
  vm.handleFileChange(file('ok.png', 1))
  vm.handleFileChange(file('retry.png', 2))
  vm.handleFileChange(file('removed.png', 3))
  vm.removeFile(vm.fileList[2])
  vm.handleFileChange(file('ok.png', 4))
  assert.equal(vm.fileList.length, 2)
  await vm.handleUpload()
  assert.deepEqual(s3.calls.map(call => call.Key), ['image/game/ok.png', 'image/game/retry.png'])
  assert.equal(vm.completedFiles.length, 1)
  assert.equal(vm.pendingFiles.length, 1)
  assert.equal(vm.uploadStatus, 'exception')
  assert.equal(s3.calls[0].ContentType, 'image/png')
  fail = false
  await vm.handleUpload()
  assert.deepEqual(s3.calls.map(call => call.Key), ['image/game/ok.png', 'image/game/retry.png', 'image/game/retry.png'])
  assert.equal(vm.completedFiles.length, 2)
  assert.equal(vm.completedFiles[0].publicUrl, 'https://cdn.example.com/image/game/ok.png')
  assert.equal(vm.uploadProgress, 100)
  assert.equal(vm.$store.state.busyOperation, false)
  vm.goToFiles()
  assert.equal(vm.lastRoute.query.path, 'image/game')
})

test('upload snapshots its client, bucket and directory; re-entry and removal are blocked', async () => {
  let vm
  const s3 = uploader(async () => {
    vm.$store.getters.awsConfig = { bucketName: 'other-bucket', region: 'us-west-2' }
    vm.$store.getters.s3Instance = uploader(() => { throw new Error('wrong client') })
    vm.setDirectory('wrong-directory')
    vm.removeFile(vm.fileList[1])
    await vm.handleUpload()
    let allowed = true
    await vm.confirmLeave(result => { allowed = result })
    assert.equal(allowed, false)
  })
  vm = context(Upload, s3)
  vm.syncPathFromRoute()
  vm.handleFileChange(file('one.png', 1))
  vm.handleFileChange(file('two.png', 2))
  await vm.handleUpload()
  assert.equal(s3.calls.length, 2)
  assert.ok(s3.calls.every(call => call.Bucket === 'test-bucket' && call.Key.startsWith('image/game/')))
})

test('stop finishes the active upload and leaves remaining files pending', async () => {
  let vm
  const s3 = uploader(() => { vm.stopRequested = true })
  vm = context(Upload, s3)
  vm.syncPathFromRoute()
  vm.handleFileChange(file('one.png', 1))
  vm.handleFileChange(file('two.png', 2))
  await vm.handleUpload()
  assert.equal(s3.calls.length, 1)
  assert.equal(vm.completedFiles.length, 1)
  assert.equal(vm.pendingFiles.length, 1)
  assert.equal(vm.uploadStatus, 'warning')
})

test('a late directory response cannot overwrite the latest list or its loading state', async () => {
  const responses = []
  const vm = context(Files, { send: command => {
    assert.equal(command.constructor.name, 'ListObjectsV2Command')
    return new Promise(resolve => responses.push(resolve))
  } })
  const old = vm.refreshList()
  vm.currentPath = ['new']
  const recent = vm.refreshList()
  responses[1]({ Contents: [{ Key: 'new/current.png' }] })
  await recent
  responses[0]({ Contents: [{ Key: 'old/stale.png' }] })
  await old
  assert.deepEqual(vm.allRows.map(row => row.Key), ['new/current.png'])
  assert.equal(vm.loading, false)
})

test('a late upload directory response is discarded after switching configuration', async () => {
  const response = deferred()
  let requests = 0
  const vm = context(Upload, { send: command => {
    requests++
    assert.equal(command.constructor.name, 'ListObjectsV2Command')
    return response.promise
  } })
  let nodes
  const loading = vm.loadTreeNode({ level: 0 }, value => { nodes = value })
  vm.$store.getters.s3Instance = { send: async () => { throw new Error('wrong client') } }
  vm.$store.getters.awsConfig = { bucketName: 'other-bucket' }
  response.resolve({ CommonPrefixes: [{ Prefix: 'stale/' }], IsTruncated: true, NextContinuationToken: 'old-token' })
  await loading
  assert.deepEqual(nodes, [])
  assert.equal(requests, 1, 'old profile directory pagination must stop')
  assert.deepEqual(vm.messages, [])
})

test('local filtering matches filename fragments; leaving global search retains the folder', () => {
  const vm = context(Files)
  vm.allRows = [{ Key: 'image/game/BlueCoin.PNG' }, { Key: 'image/game/red.png' }]
  vm.searchInput = 'coin'
  assert.deepEqual(vm.displayRows.map(row => row.Key), ['image/game/BlueCoin.PNG'])
  vm.currentPath = ['image', 'game']
  vm.refreshList = () => {}
  vm.searchScope = 'global'
  vm.searchInput = 'docs/'
  vm.applySearch()
  vm.clearSearch()
  assert.deepEqual(vm.currentPath, ['image', 'game'])
})

test('preview uses inline image MIME even for old object metadata; stale preview is discarded', async () => {
  let params
  let resolve
  const vm = context(Files, { signObject: (command, options) => {
    assert.equal(command.constructor.name, 'GetObjectCommand')
    assert.equal(options.expiresIn, 300)
    params = command.input
    return new Promise(done => { resolve = done })
  } })
  const pending = vm.previewFile({ Key: 'image/game/photo.webp' })
  assert.equal(params.ResponseContentType, 'image/webp')
  assert.equal(params.ResponseContentDisposition, 'inline')
  vm.resetPreview()
  resolve('https://example.com/temporary')
  await pending
  assert.equal(vm.previewUrl, '')
})

function mockClipboard(t, writeText) {
  for (const [name, value] of Object.entries({
    navigator: { clipboard: { writeText } },
    window: { isSecureContext: true },
    document: {
      createElement: () => ({ style: {}, select() {} }),
      body: { appendChild() {}, removeChild() {} },
      execCommand: () => false
    }
  })) {
    const previous = Object.getOwnPropertyDescriptor(global, name)
    Object.defineProperty(global, name, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(global, name, previous)
      else delete global[name]
    })
  }
}

test('temporary links pass selected expiry and full key to signing; ordinary and batch links stay unsigned', async t => {
  const copied = []
  mockClipboard(t, async value => copied.push(value))
  const signed = []
  const vm = context(Files, { signObject: async (command, options) => {
    signed.push({ ...command.input, ...options })
    return `https://s3.example.test/signed?expires=${options.expiresIn}`
  } })
  const file = { Key: '图片/photo #1.webp' }
  for (const seconds of [300, 900, 3600, 86400, 604800]) {
    vm.openTemporaryLink(file)
    assert.equal(vm.temporaryLinkExpiresIn, 900)
    vm.temporaryLinkExpiresIn = seconds
    await vm.copyTemporaryLink()
    assert.equal(copied.at(-1), `https://s3.example.test/signed?expires=${seconds}`)
    assert.deepEqual(signed.at(-1), {
      Bucket: 'test-bucket', Key: file.Key, ResponseContentType: 'image/webp',
      ResponseContentDisposition: 'inline', expiresIn: seconds
    })
    assert.equal(vm.temporaryLinkVisible, false)
    assert.equal(vm.copyingTemporaryLink, false)
  }
  await vm.copyLink(file)
  assert.equal(copied.at(-1), helpers.buildObjectUrl(vm.awsConfig, file.Key))
  vm.selectedRows = [file, { Key: 'folder/' }, { Key: 'notes.txt' }]
  await vm.copySelectedLinks()
  assert.equal(copied.at(-1), [file.Key, 'notes.txt'].map(key => helpers.buildObjectUrl(vm.awsConfig, key)).join('\n'))
  assert.equal(signed.length, 5)
})

test('closing, switching profiles or leaving discards pending temporary links; repeated clicks sign once', async t => {
  const copied = []
  mockClipboard(t, async value => copied.push(value))
  for (const cancel of ['close', 'switch', 'leave', 'reopen']) {
    const signing = deferred()
    let calls = 0
    const vm = context(Files, { signObject: () => { calls++; return signing.promise } })
    vm.openTemporaryLink({ Key: 'original.txt' })
    const pending = vm.copyTemporaryLink()
    await vm.copyTemporaryLink()
    assert.equal(calls, 1)
    if (cancel === 'close') {
      vm.temporaryLinkVisible = false
      Files.watch.temporaryLinkVisible.call(vm, false)
    } else if (cancel === 'switch') {
      vm.$store.getters.s3Instance = {}
      vm.refreshList = () => {}
      Files.watch.s3Instance.call(vm)
      assert.equal(vm.temporaryLinkVisible, false)
    } else if (cancel === 'leave') Files.beforeUnmount.call(vm)
    else vm.openTemporaryLink({ Key: 'different.txt' })
    signing.resolve('https://s3.example.test/stale')
    await pending
    assert.equal(vm.copyingTemporaryLink, false)
    assert.deepEqual(vm.messages, [])
  }
  assert.deepEqual(copied, [])
})

test('temporary link failures retain the dialog for retry and do not disclose signing errors', async t => {
  let clipboardFails = false
  const copied = []
  mockClipboard(t, async value => {
    if (clipboardFails) throw new Error('clipboard denied')
    copied.push(value)
  })
  let signingFails = true
  let calls = 0
  const vm = context(Files, { signObject: async () => {
    calls++
    if (signingFails) throw new Error('sensitive-test-signature')
    return 'https://s3.example.test/signed'
  } })
  vm.openTemporaryLink({ Key: 'folder/' })
  assert.equal(vm.temporaryLinkVisible, false)
  vm.openTemporaryLink({ Key: 'file.txt' })
  vm.temporaryLinkExpiresIn = 0
  await vm.copyTemporaryLink()
  assert.equal(calls, 0)
  vm.temporaryLinkExpiresIn = 604801
  await vm.copyTemporaryLink()
  assert.equal(calls, 0)
  vm.temporaryLinkExpiresIn = 900
  await vm.copyTemporaryLink()
  assert.equal(vm.temporaryLinkVisible, true)
  assert.equal(vm.copyingTemporaryLink, false)
  assert.ok(vm.messages.every(message => !message.includes('sensitive-test-signature')))
  signingFails = false
  clipboardFails = true
  await vm.copyTemporaryLink()
  assert.equal(vm.temporaryLinkVisible, true)
  assert.equal(vm.copyingTemporaryLink, false)
  assert.deepEqual(copied, [])
  clipboardFails = false
  await vm.copyTemporaryLink()
  assert.equal(vm.temporaryLinkVisible, false)
  assert.equal(copied.length, 1)
})

test('download signs an attachment with an encoded filename rather than using the inline preview URL', async () => {
  const previousDocument = global.document
  let commandInput
  let clicked = false
  const link = { click: () => { clicked = true } }
  global.document = { createElement: () => link, body: { appendChild() {}, removeChild() {} } }
  try {
    const vm = context(Files, { signObject: async (command, options) => {
      commandInput = command.input
      assert.equal(options.expiresIn, 300)
      return 'https://example.com/signed-download'
    } })
    await vm.handleDownload({ Key: 'image/coin #1.png' })
    assert.equal(commandInput.ResponseContentType, 'image/png')
    assert.equal(commandInput.ResponseContentDisposition, "attachment; filename*=UTF-8''coin%20%231.png")
    assert.equal(link.href, 'https://example.com/signed-download')
    assert.equal(link.download, 'coin #1.png')
    assert.equal(clicked, true)
    assert.deepEqual(vm.messages, [])
  } finally {
    if (previousDocument === undefined) delete global.document
    else global.document = previousDocument
  }
})

test('S3 partial delete failures are surfaced instead of reporting success', async () => {
  const s3 = { send: async command => {
    assert.equal(command.constructor.name, 'DeleteObjectsCommand')
    return { Errors: [{ Key: 'locked.png', Code: 'AccessDenied' }] }
  } }
  await assert.rejects(() => helpers.deleteObjectKeys(s3, 'bucket', ['locked.png']), /AccessDenied/)
})

test('connection check uses HeadBucketCommand, recognizes v3 status metadata, and releases its client', async () => {
  for (const status of [200, 403, 404]) {
    const vm = context(Config)
    Object.assign(vm.form, { accessKeyId: 'fixture', secretAccessKey: 'fixture', region: 'us-east-1', bucketName: ' test-bucket ' })
    let destroyed = false
    vm.buildS3 = () => ({
      send: async command => {
        assert.equal(command.constructor.name, 'HeadBucketCommand')
        assert.equal(command.input.Bucket, 'test-bucket')
        if (status !== 200) throw Object.assign(new Error('service error'), { $metadata: { httpStatusCode: status } })
      },
      destroy: () => { destroyed = true }
    })
    await vm.testConnection()
    assert.equal(vm.testResult.success, status === 200)
    if (status !== 200) assert.ok(vm.testResult.message.includes(String(status)))
    assert.equal(destroyed, true)
    assert.equal(vm.testing, false)
  }
})

test('canceling unsaved-settings prompt prevents discarding edits', async () => {
  const vm = context(Config)
  vm.savedSnapshot = JSON.stringify(vm.form)
  vm.form.bucketName = 'changed'
  vm.$confirm = async () => { throw 'cancel' }
  assert.equal(vm.isDirty, true)
  assert.equal(await vm.confirmDiscard(), false)
})

test('quick profile switch waits for activation and restores the destination profile directory', async () => {
  const vm = profileSwitcher()
  const calls = []
  let activate
  vm.$store.dispatch = (action, id) => {
    calls.push([action, id])
    return new Promise(resolve => {
      activate = () => {
        Object.assign(vm.$store.getters, { activeProfileId: id, currentDirectory: 'target/assets' })
        resolve()
      }
    })
  }

  const switching = vm.switchProfile('target')
  assert.equal(vm.switchingProfile, true)
  assert.equal(vm.lastRoute, undefined, 'navigation must wait for the selected profile to load')
  await vm.switchProfile('another-profile')
  assert.deepEqual(calls, [['switchProfile', 'target']], 'a second click must not race the active switch')
  activate()
  await switching
  assert.deepEqual(vm.lastRoute, { path: '/files', query: { path: 'target/assets' } })
  assert.equal(vm.switchingProfile, false)
})

test('quick switching to an incomplete profile opens settings without the previous folder', async () => {
  const vm = profileSwitcher()
  vm.$route.path = '/upload'
  vm.$store.dispatch = async (action, id) => {
    assert.equal(action, 'switchProfile')
    assert.equal(id, 'incomplete')
    Object.assign(vm.$store.getters, { activeProfileId: id, isConfigured: false })
  }
  await vm.switchProfile('incomplete')
  assert.deepEqual(vm.lastRoute, { path: '/config', query: {} })
  assert.equal(vm.switchingProfile, false)
})

for (const settingsPath of ['/config', '/config/']) {
test(`quick switching from ${settingsPath} honors cancel and delegates confirmed edits to its existing guard`, async () => {
  const vm = profileSwitcher()
  const settings = context(Config)
  settings.$store = vm.$store
  vm.$store.getters.activeProfile = { id: 'original', name: 'Original connection', bucketName: 'original-bucket' }
  settings.syncFromStore()
  settings.form.name = 'Unsaved connection name'
  vm.$route.path = settingsPath
  vm.$refs.view = settings
  let confirmations = 0
  let dispatches = 0
  settings.$confirm = async () => { confirmations++; throw 'cancel' }
  vm.$store.dispatch = async (action, id) => {
    dispatches++
    assert.equal(action, 'switchProfile')
    vm.$store.getters.activeProfileId = id
    vm.$store.getters.activeProfile = { id, name: 'Target connection', bucketName: 'target-bucket' }
  }

  await vm.switchProfile('target')
  assert.equal(confirmations, 1)
  assert.equal(dispatches, 0, 'cancel must not activate the target profile')
  assert.equal(settings.form.name, 'Unsaved connection name')
  assert.equal(settings.selectedProfileId, 'original')
  assert.equal(settings.isDirty, true)
  assert.equal(vm.switchingProfile, false)
  assert.equal(vm.lastRoute, undefined)

  settings.$confirm = async () => { confirmations++ }
  await vm.switchProfile('target')
  assert.equal(confirmations, 2)
  assert.equal(dispatches, 1, 'settings alone should dispatch the confirmed switch')
  assert.equal(settings.form.name, 'Target connection')
  assert.equal(settings.isDirty, false)
  assert.equal(settings.switching, false)
  assert.equal(vm.switchingProfile, false)
  assert.equal(vm.lastRoute, undefined, 'switching from settings must keep the settings page open')
})
}

test('reordering persists only the order, retains the active client and folder, and retries failed writes', async () => {
  const pending = deferred()
  const writes = []
  const store = storeWithPersistence(payload => {
    writes.push(payload)
    return writes.length === 1 ? pending.promise : Promise.resolve(true)
  })
  store.commit('rememberDirectory', 'original/photos')
  store.state.s3Instance = uploader()
  const client = store.getters.s3Instance
  const original = migration.buildPersistPayload(store.state.profiles, 'original')
  const ids = ['target', 'original']
  const failed = assert.rejects(store.dispatch('reorderProfiles', ids), /simulated disk failure/)
  assert.equal(store.state.switchingProfile, true)
  await assert.rejects(store.dispatch('switchProfile', 'target'), /请先完成当前操作/)
  await assert.rejects(store.dispatch('addProfile'), /请等待当前配置保存完成/)
  assert.equal(writes.length, 1)
  assert.equal(store.state.profiles[0].id, 'original')
  pending.reject(new Error('simulated disk failure'))
  await failed
  assert.equal(store.state.switchingProfile, false)
  assert.equal(store.state.profiles[0].id, 'original')
  await store.dispatch('reorderProfiles', ids)
  assert.deepEqual(writes[1], { ...original, profiles: [...original.profiles].reverse() })
  assert.deepEqual(migration.migrateFromDisk(writes[1]).profiles.map(p => p.id), ids)
  assert.deepEqual(store.state.profiles.map(p => p.id), ids)
  assert.equal(store.getters.activeProfileId, 'original')
  assert.equal(store.getters.s3Instance, client)
  assert.equal(store.getters.currentDirectory, 'original/photos')
})

test('reordering rejects incomplete, duplicate or stale IDs and skips unchanged order without writing', async () => {
  let writes = 0
  const store = storeWithPersistence(async () => { writes++ })
  for (const ids of [null, ['original'], ['original', 'original'], ['unknown', 'original']]) {
    await assert.rejects(store.dispatch('reorderProfiles', ids), /连接列表已更改/)
  }
  await store.dispatch('reorderProfiles', ['original', 'target'])
  assert.equal(writes, 0)
  assert.deepEqual(store.state.profiles.map(p => p.id), ['original', 'target'])
})

test('profile persistence locks upload actions until the selected profile is written', async () => {
  const write = deferred()
  const writes = []
  const store = storeWithPersistence(payload => { writes.push(payload); return write.promise })
  const s3 = uploader()
  store.state.s3Instance = s3
  const vm = context(Upload)
  vm.$store = store
  vm.setDirectory('image/game')
  vm.handleFileChange(file('queued.png', 1))

  const switching = store.dispatch('switchProfile', 'target')
  assert.equal(store.state.switchingProfile, true)
  assert.equal(store.state.activeProfileId, 'original', 'the old client remains active until persistence succeeds')
  assert.equal(vm.uploading, false)
  assert.equal(vm.interactionLocked, true, 'profile persistence alone must lock upload interactions')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].activeProfileId, 'target')

  vm.handleFileChange(file('blocked.png', 2))
  vm.removeFile(vm.fileList[0])
  await vm.handleUpload()
  vm.directoryInput = 'different/path'
  vm.applyDirectory()
  vm.navigateToRoot()
  vm.navigateToIndex(0)
  vm.openDirectoryDialog()
  vm.handleDirectorySelect({ path: 'different/path' })
  vm.confirmDirectory()
  vm.goToFiles()

  assert.deepEqual(vm.fileList.map(item => item.name), ['queued.png'])
  assert.equal(vm.fileList[0].phase, 'pending')
  assert.equal(s3.calls.length, 0, 'the old client must not upload during a profile change')
  assert.deepEqual(vm.currentPath, ['image', 'game'])
  assert.equal(store.getters.currentDirectory, 'image/game')
  assert.equal(vm.directoryDialogVisible, false)
  assert.equal(vm.selectedDirectory, null)
  assert.equal(vm.lastRoute, undefined)
  assert.equal(store.state.busyOperation, false)
  await assert.rejects(store.dispatch('switchProfile', 'original'), /请先完成当前操作/)
  assert.equal(writes.length, 1, 'a concurrent profile switch must not start another write')

  write.resolve(true)
  await switching
  assert.equal(store.state.activeProfileId, 'target')
  assert.equal(store.state.switchingProfile, false)
  assert.equal(vm.interactionLocked, false)
  vm.handleFileChange(file('allowed.png', 3))
  vm.applyDirectory()
  assert.deepEqual(vm.fileList.map(item => item.name), ['queued.png', 'allowed.png'])
  assert.deepEqual(vm.currentPath, ['different', 'path'])
})

test('a failed profile write preserves the original profile and releases the store lock for retry', async () => {
  const write = deferred()
  let attempts = 0
  const store = storeWithPersistence(() => ++attempts === 1 ? write.promise : Promise.resolve(true))
  store.commit('rememberDirectory', 'original/folder')

  const switching = store.dispatch('switchProfile', 'target')
  assert.equal(store.state.switchingProfile, true)
  assert.equal(store.state.activeProfileId, 'original')
  const failed = assert.rejects(switching, /simulated disk failure/)
  write.reject(new Error('simulated disk failure'))
  await failed

  assert.equal(store.state.switchingProfile, false)
  assert.equal(store.state.activeProfileId, 'original')
  assert.equal(store.getters.currentDirectory, 'original/folder')
  await store.dispatch('switchProfile', 'target')
  assert.equal(attempts, 2)
  assert.equal(store.state.activeProfileId, 'target')
  assert.equal(store.state.switchingProfile, false)
})

test('quick profile switching is ignored during operations, pending uploads, another switch, or for the active profile', async () => {
  for (const guard of ['busyOperation', 'hasPendingUploads', 'switchingProfile', 'activeProfile']) {
    const vm = profileSwitcher()
    let dispatches = 0
    vm.$store.dispatch = async () => { dispatches++ }
    if (guard === 'switchingProfile') vm.switchingProfile = true
    else if (guard !== 'activeProfile') vm.$store.state[guard] = true
    await vm.switchProfile(guard === 'activeProfile' ? 'original' : 'target')
    assert.equal(dispatches, 0, guard)
    assert.equal(vm.lastRoute, undefined, guard)
    assert.equal(vm.switchingProfile, guard === 'switchingProfile', guard)
  }
})

test('configuration bridge sends plain snapshots and never falls back after a disk write failure', async () => {
  const previousWindow = global.window
  const previousStorage = global.localStorage
  const payload = require('vue').reactive({ profiles: [{ id: 'test', name: 'Changed' }], activeProfileId: 'test' })
  let received
  global.window = { electron: { config: {
    readConfig: async () => ({ profiles: [{ id: 'persisted' }] }),
    saveConfig: async data => { received = data; return false }
  } } }
  global.localStorage = { setItem: () => { throw new Error('must not fall back to localStorage') } }
  try {
    const storage = load('src/utils/app-config-storage.js', {}, new Map())
    assert.deepEqual(await storage.readAppConfig(), { profiles: [{ id: 'persisted' }] })
    await assert.rejects(storage.saveAppConfig(payload), /写入配置文件失败/)
    assert.equal(require('vue').isProxy(received), false)
    assert.equal(require('vue').isProxy(received.profiles), false)
    assert.deepEqual(received, { profiles: [{ id: 'test', name: 'Changed' }], activeProfileId: 'test' })
    global.window.electron.config.saveConfig = async () => true
    assert.equal(await storage.saveAppConfig(payload), true)
  } finally {
    if (previousWindow === undefined) delete global.window
    else global.window = previousWindow
    if (previousStorage === undefined) delete global.localStorage
    else global.localStorage = previousStorage
  }
})

test('missing Electron preload is reported instead of silently reading a different configuration store', async () => {
  const previousWindow = global.window
  global.window = { location: { protocol: 'app:' }, navigator: { userAgent: 'Electron/45' } }
  try {
    const storage = load('src/utils/app-config-storage.js', {}, new Map())
    await assert.rejects(storage.readAppConfig(), /配置接口未加载/)
    await assert.rejects(storage.saveAppConfig({ profiles: [] }), /配置接口未加载/)
  } finally {
    if (previousWindow === undefined) delete global.window
    else global.window = previousWindow
  }
})

test('a failed quick profile switch reports its error and releases the lock for retry', async () => {
  const vm = profileSwitcher()
  vm.$store.dispatch = async () => { throw new Error('Configuration could not be saved') }
  await vm.switchProfile('target')
  assert.deepEqual(vm.messages, ['Configuration could not be saved'])
  assert.equal(vm.switchingProfile, false)
  assert.equal(vm.lastRoute, undefined)

  vm.$store.dispatch = async () => {
    vm.$store.getters.activeProfileId = 'target'
    vm.$store.getters.currentDirectory = 'recovered/folder'
  }
  await vm.switchProfile('target')
  assert.deepEqual(vm.lastRoute, { path: '/files', query: { path: 'recovered/folder' } })
  assert.equal(vm.switchingProfile, false)
})


test('saved credentials stay out of the form while testing and saving use the same endpoint and credentials', async () => {
  const writes = []
  const store = storeWithPersistence(async payload => { writes.push(payload); return true })
  const saved = { id: 'original', name: 'Saved', accessKeyId: 'saved-test-key', secretAccessKey: 'saved-test-secret', region: 'us-east-1', bucketName: 'app-storage', endpoint: 'https://s3.ravioncore.dev', cdnBaseUrls: ['https://cdn.example.com'] }
  store.commit('setProfilesState', { profiles: [saved, { ...saved, id: 'aws', endpoint: '' }], activeProfileId: 'original' })
  const vm = context(Config)
  vm.$store = store
  vm.syncFromStore()
  assert.equal(vm.form.accessKeyId, '')
  assert.equal(vm.form.secretAccessKey, '')
  assert.equal(vm.canTestForm, true)
  assert.equal(vm.isDirty, false)
  vm.form.endpoint = ' https://s3.ravioncore.dev/ '
  const client = vm.buildS3()
  try {
    assert.equal((await client.config.endpoint()).hostname, 's3.ravioncore.dev')
    const credentials = await client.config.credentials()
    assert.equal(credentials.accessKeyId, saved.accessKeyId)
    assert.equal(credentials.secretAccessKey, saved.secretAccessKey)
  } finally { client.destroy() }
  await vm.saveConfig()
  assert.equal(writes.length, 1)
  assert.equal(writes[0].profiles[0].endpoint, 'https://s3.ravioncore.dev')
  assert.deepEqual(writes[0].profiles[0].cdnBaseUrls, ['https://cdn.example.com'])
  assert.equal(writes[0].profiles[0].secretAccessKey, saved.secretAccessKey)
  assert.equal((await store.state.s3Instance.config.endpoint()).hostname, 's3.ravioncore.dev')
  assert.equal(vm.form.secretAccessKey, '')
  assert.equal(vm.isDirty, false)
  vm.form.secretAccessKey = 'replacement-test-secret'
  await vm.saveConfig()
  assert.equal(writes[1].profiles[0].accessKeyId, saved.accessKeyId)
  assert.equal(writes[1].profiles[0].secretAccessKey, 'replacement-test-secret')
  assert.equal(vm.form.secretAccessKey, '')
  await store.dispatch('switchProfile', 'aws')
  vm.syncFromStore()
  assert.equal(store.getters.awsConfig.endpoint, '')
  assert.equal(store.state.s3Instance.config.isCustomEndpoint, false)
  assert.equal(vm.form.accessKeyId, '')
  assert.equal(vm.form.secretAccessKey, '')
})

test('invalid endpoint cannot be tested or saved and public links use the selected endpoint only without a CDN', async () => {
  const vm = context(Config)
  Object.assign(vm.form, { accessKeyId: 'test-key', secretAccessKey: 'test-secret', bucketName: 'app-storage', endpoint: 's3.ravioncore.dev' })
  let writes = 0
  vm.$store.dispatch = async () => { writes++ }
  await vm.testConnection()
  assert.equal(vm.testResult.success, false)
  assert.match(vm.testResult.message, /S3 Endpoint/)
  await vm.saveConfig()
  assert.equal(writes, 0)
  assert.equal(helpers.buildObjectUrl({ bucketName: 'app-storage', endpoint: 'https://s3.ravioncore.dev/' }, 'a #1.txt'), 'https://s3.ravioncore.dev/app-storage/a%20%231.txt')
  assert.equal(helpers.buildObjectUrl({ bucketName: 'app-storage', endpoint: 'https://s3.ravioncore.dev', cdnBaseUrls: ['https://cdn.example.com'] }, 'a.txt'), 'https://cdn.example.com/a.txt')
})
