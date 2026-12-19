// OneDrive pessoal. Autorização independente do rclone, sem segredo do aplicativo.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createHash, randomUUID } = require('node:crypto')
const { setTimeout: wait } = require('node:timers/promises')
const base = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/'
const root = 'https://graph.microsoft.com/v1.0/me/drive/special/approot'
const permission = 'Files.ReadWrite.AppFolder'
const scope = 'https://graph.microsoft.com/' + permission + ' offline_access'
const home = path.join(os.homedir(), '.camera21')
const file = path.join(home, 'onedrive.local.json')
const pattern = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.mp4$/
function fail() {
  throw Error('Pasta privada do OneDrive indisponível. Confira a autorização.')
}
function validar(data) {
  const scopes = String(data.scope || '')
    .split(/\s+/)
    .map((s) =>
      s.replace(/^https:\/\/graph\.microsoft\.com\//i, '').toLowerCase(),
    )
  if (
    !data.access_token ||
    !scopes.includes(permission.toLowerCase()) ||
    scopes.some(
      (s) => ![permission.toLowerCase(), 'offline_access'].includes(s),
    )
  )
    fail()
}
function privado(dir) {
  const st = fs.lstatSync(dir)
  if (st.isSymbolicLink() || (process.platform !== 'win32' && st.mode & 0o077))
    fail()
}
async function oauth(route, params) {
  const res = await fetch(base + route, {
    method: 'POST',
    body: new URLSearchParams(params),
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  const data = await res.json()
  if (!res.ok && !['authorization_pending', 'slow_down'].includes(data.error))
    fail()
  return data
}
let cache, pending
function guardar(client_id, data, previous) {
  validar(data)
  const refresh_token = data.refresh_token || previous
  if (!refresh_token) fail()
  fs.mkdirSync(home, { recursive: true, mode: 0o700 })
  privado(home)
  const tmp = file + '.' + randomUUID()
  fs.writeFileSync(tmp, JSON.stringify({ client_id, refresh_token }), {
    mode: 0o600,
    flag: 'wx',
  })
  fs.renameSync(tmp, file)
  cache = {
    value: data.access_token,
    until: Date.now() + (Number(data.expires_in) - 120) * 1000,
  }
  return cache.value
}
async function autorizar(client_id) {
  if (
    !process.stdout.isTTY ||
    !/^([a-f0-9]{8}-)([a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(client_id || '')
  )
    fail()
  const data = await oauth('devicecode', { client_id, scope })
  if (!data.user_code || !data.device_code) fail()
  console.log(
    'Abra https://microsoft.com/devicelogin em um navegador de confiança. Código temporário:',
    data.user_code,
  )
  const end = Date.now() + data.expires_in * 1000
  let delay = Math.max(5, data.interval || 5)
  while (Date.now() < end) {
    await wait(delay * 1000)
    const t = await oauth('token', {
      client_id,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: data.device_code,
    })
    if (t.error === 'slow_down') delay += 5
    if (t.error) continue
    guardar(client_id, t)
    return
  }
  fail()
}
async function renovar() {
  privado(home)
  privado(file)
  const { client_id, refresh_token } = JSON.parse(fs.readFileSync(file, 'utf8'))
  return guardar(
    client_id,
    await oauth('token', {
      client_id,
      refresh_token,
      grant_type: 'refresh_token',
      scope,
    }),
    refresh_token,
  )
}
async function token() {
  if (cache && cache.until > Date.now()) return cache.value
  if (!pending)
    pending = renovar().finally(() => {
      pending = null
    })
  return pending
}
function validarNome(name) {
  if (!pattern.test(name)) fail()
}
async function graph(suffix, body) {
  const headers = { Authorization: 'Bearer ' + (await token()) }
  if (body) headers['Content-Type'] = 'video/mp4'
  const result = await fetch(root + suffix, {
    headers,
    body,
    method: body ? 'PUT' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(120000),
  })
  if (result.status === 401) cache = null
  if (!result.ok) fail()
  return result.json()
}
async function conectado() {
  try {
    return !!(await graph('')).folder
  } catch {
    return false
  }
}
async function conferir(meta, hash, size) {
  const url = new URL(meta['@microsoft.graph.downloadUrl'])
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !/(?:^|\.)(?:1drv\.com|live\.com|sharepoint\.com|onedrive\.com)$/i.test(
      url.hostname,
    )
  )
    fail()
  // O link já foi autorizado pelo Graph. Nunca encaminhar o token para este host.
  const r = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(120000),
  })
  if (!r.ok || !r.body) fail()
  const digest = createHash('sha256')
  let bytes = 0
  for await (const chunk of r.body) {
    bytes += chunk.length
    if (bytes > size) fail()
    digest.update(chunk)
  }
  if (bytes !== size || digest.digest('hex') !== hash) fail()
}
async function copiar(name, bytes, api = graph) {
  validarNome(name)
  if (!bytes.length || bytes.length > 100 * 1024 ** 2) fail()
  const key = ':/' + name
  // Uma repetição só aceita um arquivo pré-existente se os bytes coincidirem.
  await api(
    key + ':/content?@microsoft.graph.conflictBehavior=fail',
    bytes,
  ).catch(() => {})
  const item = await api(key)
  if (item.name !== name || !item.file || item.size !== bytes.length) fail()
  await conferir(
    item,
    createHash('sha256').update(bytes).digest('hex'),
    bytes.length,
  )
}
async function enviar(folder, names) {
  const dest = path.join(folder, '..', 'confirmados')
  fs.mkdirSync(dest, { recursive: true, mode: 0o700 })
  const done = []
  for (const name of names) {
    validarNome(name)
    const src = path.join(folder, name),
      out = path.join(dest, name)
    const st = fs.lstatSync(src)
    if (!st.isFile() || st.size > 100 * 1024 ** 2 || fs.existsSync(out)) fail()
    try {
      await copiar(name, fs.readFileSync(src))
      fs.renameSync(src, out)
      done.push(name)
    } catch {
      if (!done.length) fail()
      break
    }
  }
  if (done.length) console.log('Clipes verificados:', done.length)
  return done
}
module.exports = { conectado, enviar, validar, copiar, conferir }
if (require.main === module)
  autorizar(process.argv[2])
    .then(async () => {
      if (!(await conectado())) fail()
      console.log('Pasta do aplicativo conectada.')
    })
    .catch(() => {
      console.error(
        'Autorização não concluída. Confira o aplicativo e as permissões.',
      )
      process.exitCode = 1
    })
