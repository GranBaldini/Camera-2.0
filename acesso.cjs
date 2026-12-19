const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomBytes } = require('node:crypto')
const fail = () => {
  throw Error('Credenciais privadas ausentes ou inválidas.')
}

function acesso(modo) {
  if (modo === 'sem-login') return null
  if (modo !== 'digest') fail()
  try {
    const file = path.join(__dirname, 'estado', 'acesso.local.json')
    if (fs.lstatSync(path.dirname(file)).isSymbolicLink()) fail()
    const stat = fs.lstatSync(file)
    if (
      !stat.isFile() ||
      stat.size > 4096 ||
      (process.platform !== 'win32' && stat.mode & 0o077)
    )
      fail()
    const { usuario, senha } = JSON.parse(
      fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''),
    )
    if (
      typeof usuario !== 'string' ||
      !usuario ||
      /[:\x00-\x1f"\\]/.test(usuario) ||
      typeof senha !== 'string' ||
      !senha
    )
      fail()
    return { usuario, senha }
  } catch {
    fail()
  }
}

// WS-Security UsernameToken Profile 1.1, PasswordDigest.
function wsse(login) {
  if (!login) return ''
  const nonce = randomBytes(24),
    created = new Date().toISOString()
  const hash = createHash('sha1')
    .update(nonce)
    .update(created)
    .update(login.senha)
    .digest('base64')
  const user = login.usuario
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
  const ns = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-'
  return (
    '<wsse:Security s:mustUnderstand="1" xmlns:wsse="' +
    ns +
    'wssecurity-secext-1.0.xsd" xmlns:wsu="' +
    ns +
    'wssecurity-utility-1.0.xsd"><wsse:UsernameToken><wsse:Username>' +
    user +
    '</wsse:Username><wsse:Password Type="' +
    ns +
    'username-token-profile-1.0#PasswordDigest">' +
    hash +
    '</wsse:Password><wsse:Nonce EncodingType="' +
    ns +
    'soap-message-security-1.0#Base64Binary">' +
    nonce.toString('base64') +
    '</wsse:Nonce><wsu:Created>' +
    created +
    '</wsu:Created></wsse:UsernameToken></wsse:Security>'
  )
}

// Digest de RTSP. Responde apenas ao desafio da câmera cadastrada. Sem Basic.
function digest(header, login) {
  if (!login || !/^Digest /i.test(header))
    throw Error('Autenticação RTSP incompatível')
  const fields = Object.create(null)
  for (const m of header
    .slice(7)
    .matchAll(/(?:^|,\s*)(\w+)=(?:"([^"\\]*)"|([^, ]+))/g))
    fields[m[1].toLowerCase()] = m[2] ?? m[3]
  const { realm, nonce, opaque } = fields
  const algo = (fields.algorithm || 'MD5').toUpperCase()
  if (
    !realm ||
    !nonce ||
    !['MD5', 'SHA-256'].includes(algo) ||
    (fields.qop &&
      !fields.qop
        .split(',')
        .map((x) => x.trim())
        .includes('auth'))
  )
    fail()
  for (const v of [realm, nonce, opaque || '', login.usuario])
    if (/["\\\x00-\x1f]/.test(v)) fail()
  const h = (v) => createHash(algo).update(v).digest('hex')
  const ha1 = h(login.usuario + ':' + realm + ':' + login.senha)
  let count = 0
  return (method, uri) => {
    if (/["\\\s]/.test(uri)) fail()
    const nc = (++count).toString(16).padStart(8, '0'),
      cn = randomBytes(16).toString('hex')
    const middle = fields.qop ? nc + ':' + cn + ':auth:' : ''
    const value = h(ha1 + ':' + nonce + ':' + middle + h(method + ':' + uri))
    return (
      'Digest username="' +
      login.usuario +
      '", realm="' +
      realm +
      '", nonce="' +
      nonce +
      '", uri="' +
      uri +
      '", response="' +
      value +
      '", algorithm=' +
      algo +
      (fields.qop ? ', qop=auth, nc=' + nc + ', cnonce="' + cn + '"' : '') +
      (opaque ? ', opaque="' + opaque + '"' : '')
    )
  }
}
module.exports = { acesso, wsse, digest }
