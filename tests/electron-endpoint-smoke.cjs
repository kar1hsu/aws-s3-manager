const { app, protocol } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { createHash, randomUUID } = require('node:crypto')

// The controller starts two fresh Electron processes against the real bundle.
// Only the explicitly supplied test env file is read; real app configuration is
// never touched. Raw child logs are discarded so signed URLs cannot leak.
const bundle = path.resolve(process.env.AWS_S3_SMOKE_DIST || 'dist_electron/bundled')
const phase = process.env.S3_ENDPOINT_TEST_PHASE || ''
const output = phase ? process.env.S3_ENDPOINT_TEST_ROOT : fs.mkdtempSync(path.join(os.tmpdir(), 's3-endpoint-'))
const configFile = path.join(output, '.s3-manager-config.json')
const reportFile = path.join(output, `result-${phase || 'controller'}.json`)
const bytes = Buffer.concat([Buffer.from('S3 Endpoint desktop acceptance\n中文内容\n', 'utf8'), Buffer.from([0, 1, 2, 127, 255])])
const checksum = value => createHash('sha256').update(value).digest('hex')
const ensure = (condition, message) => { if (!condition) throw new Error(message) }
const writePrivate = (filename, data) => fs.writeFileSync(filename, data, { mode: 0o600 })
const live = !!process.env.AWS_S3_TEST_ENV
let step = 'startup'
let finished = false
let requestCount = 0
let blockedCount = 0
let consoleErrors = 0
let signedHead = false
let signedList = false
let signedUpload = false
let signedDownload = false
let signedTemporaryLink = false

function testConfig() {
  if (!live) return { endpoint: 'https://endpoint.example.test/gateway', region: 'us-east-1', bucketName: 'app-storage', accessKeyId: 'endpoint-fixture-key', secretAccessKey: 'endpoint-fixture-secret' }
  const values = {}
  for (const line of fs.readFileSync(process.env.AWS_S3_TEST_ENV, 'utf8').split(/\r?\n/)) {
    const match = line.trim().match(/^(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/)
    if (!match) continue
    let value = match[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    values[match[1]] = value
  }
  const config = {
    endpoint: values.AWS_ENDPOINT_URL_S3,
    region: values.AWS_DEFAULT_REGION,
    bucketName: values.S3_BUCKET,
    accessKeyId: values.AWS_ACCESS_KEY_ID,
    secretAccessKey: values.AWS_SECRET_ACCESS_KEY
  }
  ensure(Object.values(config).every(Boolean), 'test environment is incomplete')
  // Live mode is deliberately scoped to the endpoint/bucket authorized for this task.
  ensure(config.endpoint.replace(/\/+$/, '') === 'https://s3.ravioncore.dev' && ['app-storage', 'private-assets', 'public-assets'].includes(config.bucketName) && config.region === 'us-east-1', 'unexpected live test target')
  return config
}

const config = testConfig()
const endpoint = new URL(config.endpoint)
const objectKey = phase ? process.env.S3_ENDPOINT_TEST_KEY : `s3-manager-acceptance/${Date.now()}-${randomUUID()}/content #1.txt`
const objectPath = endpoint.pathname.replace(/\/$/, '') + '/' + config.bucketName + '/' + objectKey.split('/').map(encodeURIComponent).join('/')
const bucketPath = endpoint.pathname.replace(/\/$/, '') + '/' + config.bucketName
os.homedir = () => output
app.setPath('userData', path.join(output, phase || 'controller', 'user-data'))
// The two child processes share only this test's browser storage, as on a normal relaunch.
app.setPath('sessionData', path.join(output, phase ? 'desktop' : 'controller', 'session-data'))

function finish(error) {
  if (finished) return
  finished = true
  clearTimeout(timeout)
  const reason = error && ['missing form input', 'region mismatch', 'connection test disabled', 'connection test failed', 'credential accessibility labels missing', 'unexpected application errors', 'unexpected external request', 'UI timeout'].find(value => error.message === value)
  writePrivate(reportFile, JSON.stringify({ ok: !error, step, reason, requests: requestCount, blocked: blockedCount, consoleErrors }))
  // Error text may originate from SDK/server responses: never print it.
  app.exit(error ? 1 : 0)
}
const timeout = setTimeout(() => finish(new Error('timeout')), phase ? 90000 : 210000)

function runChild(nextPhase) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [__filename], {
      env: { ...process.env, S3_ENDPOINT_TEST_PHASE: nextPhase, S3_ENDPOINT_TEST_ROOT: output, S3_ENDPOINT_TEST_KEY: objectKey, AWS_S3_SMOKE_DIST: bundle },
      stdio: 'ignore'
    })
    child.once('error', reject)
    child.once('exit', code => {
      const reportPath = path.join(output, `result-${nextPhase}.json`)
      const result = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, 'utf8')) : { ok: false, step: 'launch' }
      if (code || !result.ok) reject(new Error(`${nextPhase}: ${result.step}${result.reason ? ' (' + result.reason + ')' : ''}`))
      else resolve(result)
    })
  })
}

if (!phase) {
  const initial = {
    version: 2, activeProfileId: 'draft', profiles: [
      { id: 'legacy-aws', name: 'Legacy AWS fixture', region: 'us-east-1', bucketName: 'legacy-fixture', accessKeyId: 'legacy-fixture-key', secretAccessKey: 'legacy-fixture-secret', cdnBaseUrls: [] },
      { id: 'draft', name: 'Endpoint acceptance', region: 'us-east-1', bucketName: '', accessKeyId: '', secretAccessKey: '', cdnBaseUrls: [] }
    ]
  }
  writePrivate(configFile, JSON.stringify(initial))
  app.whenReady().then(async () => {
    try {
      step = 'first process'
      const first = await runChild('save')
      const persisted = JSON.parse(fs.readFileSync(configFile, 'utf8'))
      const saved = persisted.profiles.find(profile => profile.id === 'draft')
      ensure(saved.endpoint === config.endpoint && saved.accessKeyId === config.accessKeyId && saved.secretAccessKey === config.secretAccessKey, 'persistence mismatch')
      ensure((fs.statSync(configFile).mode & 0o777) === 0o600, 'configuration file permissions')
      step = 'fresh process restart'
      const restarted = await runChild('restart')
      console.log(JSON.stringify({ ok: true, mode: live ? 'live-silo' : 'isolated-fixture', bucket: config.bucketName, bundle, output, objectKey, sha256: checksum(bytes), first, restarted,
        checks: 'settings input, HeadBucket, persistence, list/upload/download bytes, temporary link expiry and fetched bytes, ordinary URL behavior, language and saved profile order across a fresh Electron restart, legacy AWS fixture, masked credential inputs and accessibility tree, isolated reveal and auto-hide' }))
      finish()
    } catch (error) {
      // runChild errors contain only one of the fixed step labels below.
      console.error(JSON.stringify({ ok: false, mode: live ? 'live-silo' : 'isolated-fixture', step, detail: /^save: |^restart: /.test(error.message) ? error.message : 'verification failed', output }))
      finish(error)
    }
  })
} else {
  // Suppress arbitrary main-process errors as well as renderer/browser log text.
  console.error = () => { consoleErrors++ }
  app.once('browser-window-created', (_, win) => {
    win.hide()
    if (!live) {
      protocol.handle('https', async request => {
        const url = new URL(request.url)
        requestCount++
        if (url.origin !== endpoint.origin) return new Response('Blocked', { status: 403 })
        const authorized = /^AWS4-HMAC-SHA256 /.test(request.headers.get('authorization') || '')
        if (request.method === 'HEAD' && url.pathname.replace(/\/$/, '') === bucketPath) {
          signedHead = authorized
          return new Response(null, { status: authorized ? 200 : 403 })
        }
        if (request.method === 'GET' && url.pathname.replace(/\/$/, '') === bucketPath && url.searchParams.get('list-type') === '2') {
          signedList = authorized
          const hasObject = fs.existsSync(path.join(output, 'uploaded.bin'))
          const content = hasObject ? `<Contents><Key>${objectKey}</Key><Size>${bytes.length}</Size><LastModified>2026-12-10T00:00:00Z</LastModified></Contents>` : ''
          return new Response(`<ListBucketResult><IsTruncated>false</IsTruncated>${content}</ListBucketResult>`, { headers: { 'Content-Type': 'application/xml' } })
        }
        if (request.method === 'PUT' && url.pathname === objectPath) {
          signedUpload = authorized
          writePrivate(path.join(output, 'uploaded.bin'), Buffer.from(await request.arrayBuffer()))
          return new Response(null, { status: authorized ? 200 : 403, headers: { ETag: '"fixture"' } })
        }
        if (request.method === 'GET' && url.pathname === objectPath) {
          const signed = !!url.searchParams.get('X-Amz-Signature')
          const expiry = url.searchParams.get('X-Amz-Expires')
          if (!signed || !['300', '3600'].includes(expiry)) return new Response('Forbidden', { status: 403 })
          signedDownload ||= expiry === '300'
          signedTemporaryLink ||= expiry === '3600'
          return new Response(fs.readFileSync(path.join(output, 'uploaded.bin')), { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="endpoint-test.txt"' } })
        }
        return new Response('Unexpected request', { status: 400 })
      })
    }
    win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, done) => {
      const url = new URL(details.url)
      const allowed = url.origin === endpoint.origin && ['GET', 'HEAD', 'PUT'].includes(details.method) &&
        (url.pathname === bucketPath || url.pathname === bucketPath + '/' || url.pathname === objectPath)
      if (!allowed) blockedCount++
      if (live && allowed) requestCount++
      done({ cancel: !allowed })
    })
    win.webContents.on('console-message', ({ level }) => { if (level === 'error') consoleErrors++ })
    const evaluate = (fn, args) => win.webContents.executeJavaScript(`(${fn.toString()})(${JSON.stringify(args)})`)
    win.webContents.once('did-finish-load', async () => {
      try {
        step = 'load application and restore language'
        await evaluate(async restart => {
          const waitFor = async condition => {
            for (let i = 0; i < 300; i++) {
              if (condition()) return
              await new Promise(resolve => setTimeout(resolve, 50))
            }
            throw new Error('UI timeout')
          }
          await waitFor(() => document.querySelector('#app')._vnode?.component?.proxy?.$store?.getters.configLoaded)
          const rootInstance = document.querySelector('#app')._vnode.component
          const root = rootInstance.proxy
          const find = name => {
            const walk = node => {
              if (!node || typeof node !== 'object') return
              if (node.component) {
                if (node.component.type.name === name) return node.component.proxy
                const result = walk(node.component.subTree)
                if (result) return result
              }
              if (Array.isArray(node.children)) return node.children.map(walk).find(Boolean)
            }
            return walk(rootInstance.subTree)
          }
          // Keep fixture selectors deterministic on hosts with an English system locale.
          const chooseLanguage = async value => {
            document.querySelector('.language-picker .el-select__wrapper').click()
            const option = () => document.querySelector('.language-menu [data-locale="' + value + '"]')
            await waitFor(() => option()?.offsetParent)
            option().click()
            await waitFor(() => !option().offsetParent && document.documentElement.lang === value)
          }
          const current = document.querySelector('.language-picker .el-select__placeholder').textContent.trim()
          if (restart && (current !== 'English' || document.documentElement.lang !== 'en-US')) throw new Error('Language not restored')
          await chooseLanguage('zh-CN')
          window.endpointTest = { root, find, waitFor, chooseLanguage, ensure: (condition, message) => { if (!condition) throw new Error(message) } }
          await root.$router.push('/config')
          await waitFor(() => find('ConfigPage'))
        }, phase === 'restart')
        if (phase === 'save') {
          step = 'fill and test connection'
          await evaluate(async data => {
            const { find, waitFor, ensure } = window.endpointTest
            const field = label => [...document.querySelectorAll('.connection-form .el-form-item')].find(node => node.querySelector('label')?.textContent.trim() === label)?.querySelector('input')
            const set = async (label, value) => {
              const input = field(label)
              ensure(!!input, 'missing form input')
              input.value = value
              input.dispatchEvent(new Event('input', { bubbles: true }))
              await find('ConfigPage').$nextTick()
            }
            await set('Bucket 名称', data.bucketName)
            await set('Access Key ID', data.accessKeyId)
            await set('Secret Access Key', data.secretAccessKey)
            await set('S3 Endpoint（可选）', ' ' + data.endpoint + '/ ')
            await set('访问域名（可选）', 'https://public.example.test')
            ensure(find('ConfigPage').form.region === data.region, 'region mismatch')
            const button = [...document.querySelectorAll('.editor-actions button')].find(node => node.textContent.includes('测试连接'))
            ensure(!button.disabled, 'connection test disabled')
            button.click()
            await waitFor(() => !find('ConfigPage').testing && find('ConfigPage').testResult)
            ensure(find('ConfigPage').testResult.success, 'connection test failed')
            await window.endpointTest.chooseLanguage('en-US')
            await waitFor(() => document.querySelector('.save-state').textContent.includes('Connected.'))
            ensure(find('ConfigPage').form.bucketName === data.bucketName && find('ConfigPage').canTestForm, 'input lost during locale switch')
            await window.endpointTest.chooseLanguage('zh-CN')
            await waitFor(() => document.querySelector('.save-state').textContent.includes('连接成功'))
          }, config)
          step = 'save configuration and list'
          await evaluate(async () => {
            const { find, waitFor, ensure } = window.endpointTest
            document.querySelector('.editor-actions .el-button--primary').click()
            await waitFor(() => find('FileList') && !find('FileList').loading)
            ensure(!document.querySelector('.el-message--error'), 'save or listing failed')
          })
          step = 'upload unique object'
          await evaluate(async data => {
            const { root, find, waitFor, ensure } = window.endpointTest
            const parts = data.key.split('/')
            const filename = parts.pop()
            await root.$router.push({ path: '/upload', query: { path: parts.join('/') } })
            await waitFor(() => find('UploadFile'))
            const raw = new File([Uint8Array.from(data.bytes)], filename, { type: 'application/octet-stream' })
            const upload = find('UploadFile')
            upload.handleFileChange({ uid: 'endpoint-fixture', name: raw.name, size: raw.size, raw })
            await upload.handleUpload()
            ensure(upload.uploadStatus === 'success' && upload.uploadProgress === 100, 'upload failed')
            ensure(upload.completedFiles[0].publicUrl.startsWith('https://public.example.test/'), 'public URL was conflated with endpoint')
            await root.$router.push({ path: '/files', query: { path: parts.join('/') } })
            await waitFor(() => find('FileList') && !find('FileList').loading && find('FileList').allRows.some(item => item.Key === data.key))
          }, { key: objectKey, bytes: [...bytes] })
        } else {
          step = 'verify configuration after restart'
          await evaluate(async data => {
            const { root, find, ensure, waitFor } = window.endpointTest
            ensure(root.$store.getters.profiles.map(p => p.id).join(',') === 'draft,legacy-aws', 'connection order lost on restart')
            const profile = root.$store.getters.activeProfile
            ensure(profile.id === 'draft' && profile.endpoint === data.endpoint && profile.bucketName === data.bucketName, 'restored configuration mismatch')
            ensure(find('ConfigPage').canTestForm && !find('ConfigPage').isDirty, 'saved credentials unavailable')
            await find('ConfigPage').testConnection()
            ensure(find('ConfigPage').testResult.success, 'restored connection failed')
            await root.$router.push({ path: '/files', query: { path: data.key.split('/').slice(0, -1).join('/') } })
            await waitFor(() => find('FileList') && !find('FileList').loading && find('FileList').allRows.some(item => item.Key === data.key))
          }, { endpoint: config.endpoint, bucketName: config.bucketName, key: objectKey })
        }
        step = 'download and compare bytes'
        const downloaded = path.join(output, `${phase}-download.bin`)
        const downloadFinished = new Promise((resolve, reject) => {
          win.webContents.session.once('will-download', (_event, item) => {
            item.setSavePath(downloaded)
            item.once('done', (_event, state) => state === 'completed' ? resolve() : reject(new Error('download failed')))
          })
        })
        await evaluate(async key => {
          const { find, ensure } = window.endpointTest
          const row = find('FileList').allRows.find(item => item.Key === key)
          ensure(!!row, 'uploaded object not listed')
          await find('FileList').handleDownload(row)
        }, objectKey)
        await downloadFinished
        ensure(checksum(fs.readFileSync(downloaded)) === checksum(bytes), 'download bytes differ')
        step = 'copy temporary link and fetch bytes'
        const sharedUrl = await evaluate(async data => {
          const { find, ensure } = window.endpointTest
          let copied = ''
          Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { copied = value } } })
          const vm = find('FileList')
          vm.openTemporaryLink(vm.allRows.find(row => row.Key === data.key))
          vm.temporaryLinkExpiresIn = 3600
          await vm.copyTemporaryLink()
          ensure(!vm.temporaryLinkVisible && !!copied, 'temporary link copy failed')
          const url = new URL(copied)
          ensure(url.origin === new URL(data.endpoint).origin && url.searchParams.get('X-Amz-Expires') === '3600' && url.searchParams.has('X-Amz-Signature'), 'temporary link parameters differ')
          const response = await fetch(copied)
          ensure(response.ok, 'temporary link fetch failed')
          const received = [...new Uint8Array(await response.arrayBuffer())]
          ensure(JSON.stringify(received) === JSON.stringify(data.bytes), 'temporary link bytes differ')
          await vm.copyLink(vm.allRows.find(row => row.Key === data.key))
          ensure(copied.startsWith('https://public.example.test/') && !new URL(copied).search, 'ordinary link changed')
          return url.href
        }, { key: objectKey, endpoint: config.endpoint, bytes: [...bytes] })
        if (live && ['private-assets', 'public-assets'].includes(config.bucketName)) {
          step = 'ordinary URL access matches bucket visibility'
          const unsigned = new URL(sharedUrl)
          unsigned.search = ''
          const response = await fetch(unsigned)
          if (config.bucketName === 'private-assets') {
            ensure([401, 403, 404].includes(response.status), 'private object allowed unsigned access')
            await response.body?.cancel()
          } else {
            ensure(response.ok && checksum(Buffer.from(await response.arrayBuffer())) === checksum(bytes), 'public object ordinary URL failed')
          }
        }
        step = 'saved credential DOM and accessibility'
        await evaluate(async () => {
          const { root, find, waitFor, ensure } = window.endpointTest
          await root.$router.push('/config')
          await waitFor(() => find('ConfigPage'))
          const inputs = [...document.querySelectorAll('.connection-form input[type="password"]')]
          ensure(inputs.length === 2 && inputs.every(input => input.value === ''), 'saved credentials populated in DOM')
          ensure(find('ConfigPage').form.accessKeyId === '' && find('ConfigPage').form.secretAccessKey === '', 'saved credentials populated in editable model')
          inputs[1].focus()
        })
        if (!live) {
          step = 'reveal and re-mask saved test credentials'
          await evaluate(async () => {
            const { root, find, ensure, waitFor } = window.endpointTest
            const settings = find('ConfigPage')
            const profile = root.$store.getters.activeProfile
            const fields = [...document.querySelectorAll('.credential-input input')]
            const toggles = [...document.querySelectorAll('.credential-toggle')]
            const masked = input => input.type === 'password' && input.value === '' && !input.readOnly
            ensure(fields.length === 2 && fields.every(masked) && fields[0].placeholder === fields[1].placeholder, 'expected empty masked fields')
            ensure(toggles.length === 2 && toggles.every(button => !button.disabled && button.getAttribute('aria-label').startsWith('显示 ')), 'missing reveal controls')
            toggles[0].click()
            await waitFor(() => fields[0].type === 'text' && fields[0].value === profile.accessKeyId)
            ensure(fields[0].readOnly && masked(fields[1]) && !settings.isDirty, 'saved ID reveal changed the form or revealed both fields')
            toggles[0].click()
            await waitFor(() => fields.every(masked))
            toggles[1].click()
            await waitFor(() => fields[1].type === 'text' && fields[1].value === profile.secretAccessKey)
            ensure(fields[1].readOnly && masked(fields[0]) && !settings.form.secretAccessKey, 'saved secret copied to form')
            window.dispatchEvent(new Event('blur'))
            await waitFor(() => fields.every(masked))
            const replace = async value => {
              fields[1].value = value
              fields[1].dispatchEvent(new Event('input', { bubbles: true }))
              await root.$nextTick()
            }
            await replace('synthetic-replacement')
            ensure(fields[1].type === 'password' && settings.isDirty, 'replacement not masked by default')
            toggles[1].click()
            await waitFor(() => fields[1].type === 'text')
            ensure(!fields[1].readOnly && fields[1].value === 'synthetic-replacement', 'reveal did not prefer replacement')
            toggles[1].click()
            await waitFor(() => fields[1].type === 'password')
            ensure(fields[1].value === 'synthetic-replacement', 'hiding discarded replacement')
            toggles[1].click()
            await waitFor(() => fields[1].type === 'text')
            await replace('')
            await waitFor(() => fields.every(masked))
            ensure(!settings.isDirty && settings.credentials.secretAccessKey === profile.secretAccessKey, 'clearing the replacement changed saved credentials')
          })
        }
        step = 'masked credential accessibility'
        win.webContents.debugger.attach('1.3')
        const tree = await win.webContents.debugger.sendCommand('Accessibility.getFullAXTree')
        const text = JSON.stringify(tree)
        ensure(!text.includes(config.accessKeyId) && !text.includes(config.secretAccessKey), 'saved credentials exposed in accessibility tree')
        ensure(tree.nodes.some(node => node.name?.value === 'Access Key ID') && tree.nodes.some(node => node.name?.value === 'Secret Access Key'), 'credential accessibility labels missing')
        win.webContents.debugger.detach()
        if (phase === 'save') {
          step = 'move connection up and persist the order'
          await evaluate(async () => {
            const { root, find, waitFor } = window.endpointTest
            document.querySelector('.sort-profiles').click()
            await waitFor(() => document.querySelectorAll('.profile-order-dialog .move-up').length === 2)
            document.querySelectorAll('.profile-order-dialog .move-up')[1].click()
            await root.$nextTick()
            document.querySelector('.profile-order-dialog .el-button--primary').click()
            await waitFor(() => !find('ConfigPage').orderVisible && root.$store.getters.profiles[0].id === 'draft')
          })
        }
        if (phase === 'restart') {
          step = 'legacy AWS connection regression'
          await evaluate(async data => {
            const { root, find, waitFor, ensure } = window.endpointTest
            if (data.checkReveal) {
              document.querySelector('.credential-toggle').click()
              await waitFor(() => document.querySelector('.credential-input input').type === 'text')
            }
            await find('ConfigPage').onSwitchProfile('legacy-aws')
            ensure([...document.querySelectorAll('.credential-input input')].every(input => input.type === 'password' && !input.value), 'profile switch kept credentials visible')
            ensure(root.$store.getters.activeProfile.endpoint === '' && find('ConfigPage').form.endpoint === '', 'AWS inherited custom endpoint')
            const hosts = []
            const attach = client => {
              client.config.maxAttempts = async () => 1
              client.config.requestHandler = {
                async handle(request) {
                  hosts.push(request.hostname)
                  ensure(request.hostname === 's3.us-east-1.amazonaws.com' && request.path.startsWith('/legacy-fixture'), 'wrong AWS request target')
                  const body = request.method === 'GET' ? '<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>legacy.txt</Key><Size>1</Size></Contents></ListBucketResult>' : ''
                  return { response: { statusCode: 200, headers: {}, body: new TextEncoder().encode(body) } }
                }, destroy() {}
              }
              return client
            }
            const settings = find('ConfigPage')
            const build = settings.buildS3.bind(settings)
            settings.buildS3 = () => attach(build())
            await settings.testConnection()
            ensure(settings.testResult.success, 'legacy AWS check failed')
            attach(root.$store.state.s3Instance)
            await root.$router.push('/files')
            await waitFor(() => find('FileList') && !find('FileList').loading && find('FileList').allRows.some(row => row.Key === 'legacy.txt'))
            ensure(hosts.length >= 2, 'legacy AWS requests missing')
            await root.$router.push('/config')
            await waitFor(() => find('ConfigPage'))
            const inputs = [...document.querySelectorAll('.connection-form input[type="password"]')]
            ensure(inputs.length === 2 && inputs.every(input => input.value === ''), 'switch leaked saved credentials')
            await find('ConfigPage').onSwitchProfile('draft')
          }, { checkReveal: !live })
        }
        if (phase === 'save') {
          step = 'persist English for next process'
          await evaluate(() => window.endpointTest.chooseLanguage('en-US'))
          win.webContents.session.flushStorageData()
        }
        step = 'final checks'
        ensure(blockedCount === 0, 'unexpected external request')
        ensure(consoleErrors === 0, 'unexpected application errors')
        if (!live) {
          ensure(signedHead && signedList && signedDownload && signedTemporaryLink, 'signed requests missing')
          if (phase === 'save') ensure(signedUpload && checksum(fs.readFileSync(path.join(output, 'uploaded.bin'))) === checksum(bytes), 'upload bytes or signature differ')
        }
        step = 'complete'
        finish()
      } catch (error) { finish(error) }
    })
  })
  require(path.join(bundle, 'background.js'))
}
