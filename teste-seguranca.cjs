const { test } = require('node:test')
const assert = require('node:assert/strict')
const { acesso, digest } = require('./acesso.cjs')
const { privado } = require('./config.cjs')
const { leitor, resposta, validarURI } = require('./rtsp.cjs')
const pasta = require('./pasta.cjs')
const scanner = require('./seguranca.cjs')
const host = '10.98.76.54'
const name = '2020-01-02T00-00-00-000Z.mp4'
test('não aceita Basic nem URI de outro destino', () => {
  const login = { usuario: String('demo'), senha: String('teste') }
  assert.equal(acesso('sem-login'), null)
  assert.throws(() => acesso('inválido'))
  assert.throws(() => digest('Basic realm="demo"', login))
  assert.throws(() =>
    digest('Digest realm="demo", nonce="abc", qop="auth-int"', login),
  )
  const sign = digest(
    'Digest realm="demo", nonce="abc", qop="auth", algorithm=SHA-256',
    login,
  )
  assert.match(sign('DESCRIBE', '/demo'), /qop=auth, nc=00000001/)
  assert.ok(!sign('PLAY', '/demo').includes(login.senha))
  assert.ok(privado(host))
  for (const value of [
    'rtsp://example.org:554/x',
    'rtsp://' + host + ':554@other/x',
    'rtsp://' + host + ':554/x\nfile',
    'rtsp://' + host + ':554/x#y',
  ])
    assert.throws(() => validarURI(value, host))
})
test('bloqueia redirecionamentos RTSP e respostas fragmentadas fora do protocolo', () => {
  for (const msg of [
    'RTSP/1.0 302 Found\r\n',
    'RTSP/1.0 200 OK\r\nLocation: rtsp://example.org/\r\n',
    'REDIRECT * RTSP/1.0\r\n',
    'RTSP/1.0 200 OK\r\nContent-Length: 1\r\nContent-Length: 3\r\n',
  ]) {
    const parse = leitor(() => {}, resposta)
    parse(Buffer.from(msg.slice(0, 5)))
    assert.throws(() => parse(Buffer.from(msg.slice(5) + '\r\n')))
  }
})
test('OneDrive aceita apenas a pasta do aplicativo', () => {
  const ok = {
    scope: 'Files.ReadWrite.AppFolder offline_access',
    access_token: String('simulado'),
  }
  pasta.validar(ok)
  for (const scope of [
    '',
    'Files.ReadWrite',
    ok.scope + ' Files.Read.All',
    ok.scope + ' Files.ReadWrite.All',
  ])
    assert.throws(() => pasta.validar({ ...ok, scope }))
})
test('cópia no Graph exige mesmo conteúdo e não envia autorização ao link de download', async (t) => {
  const data = Buffer.from('simulação')
  let remote = data
  const api = async (key, bytes) => {
    assert.ok(key.startsWith(':/' + name))
    if (bytes) {
      assert.ok(key.endsWith('conflictBehavior=fail'))
      throw Error('arquivo já existe')
    }
    return {
      size: data.length,
      name,
      file: {},
      '@microsoft.graph.downloadUrl': 'https://demo.1drv.com/video',
    }
  }
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url.hostname, 'demo.1drv.com')
    assert.equal(options.headers, undefined)
    assert.equal(options.redirect, 'error')
    return new Response(remote)
  })
  await pasta.copiar(name, data, api)
  remote = Buffer.alloc(data.length)
  await assert.rejects(pasta.copiar(name, data, api))
  await assert.rejects(pasta.copiar('../' + name, data, api))
  await assert.rejects(
    pasta.conferir(
      { '@microsoft.graph.downloadUrl': 'https://example.org' },
      '',
      0,
    ),
  )
})
test('bloqueia arquivos privados, dados pessoais e configuração real mesmo após git add -f', () => {
  for (const file of [
    'estado/painel.js',
    'camera.local.json',
    'clipes/video.mp4',
    '.env',
    'rclone.conf',
    'acesso.local.json',
  ])
    assert.throws(() => scanner.conferir(file, ''))
  for (const txt of [
    'nome' + '@' + 'example.org',
    ['10', '55', '66', '77'].join('.'),
    ['senha', ' = ', '"valor"'].join(''),
    'gh' + 'p_' + 'x'.repeat(25),
    ['123', '456', '789', '10'].join(''),
  ])
    assert.throws(() => scanner.conferir('README.md', txt))
  assert.throws(() =>
    scanner.conferir('camera.exemplo.json', '{"ip":"localhost"}'),
  )
  scanner.conferir('README.md', 'Texto público')
})
