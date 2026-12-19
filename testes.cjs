const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { privado } = require('./config.cjs')
const { eventEndpoint } = require('./camera.cjs')
const { active } = require('./movimento.cjs')
const { choose, minFree } = require('./rotacao.cjs')
const { clips } = require('./fila.cjs')
const host = '10.98.76.54'
const nome = '2020-01-02T00-00-00-000Z.mp4'
function pasta(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'camera2-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  return tmp
}

test('somente IPv4 privado e caminho de evento numérico', () => {
  for (const ip of [host, '172.31.2.3', '192.168.55.77'])
    assert.equal(privado(ip), true)
  for (const ip of [
    'localhost',
    'example.org',
    '172.32.1.2',
    '203.0.113.4',
    '10.1.2.300',
    '::1',
    '10.2.3.4:80',
  ])
    assert.equal(privado(ip), false)
  const prefix = 'http://' + host + ':8899/'
  assert.equal(
    eventEndpoint('http://10.98.76.55:8899/event_service/5', host),
    prefix + 'event_service/5',
  )
  for (const value of [
    prefix + 'event_service/5?x',
    prefix + 'event_service/../',
    'http://example.org:8899/event_service/1',
  ])
    assert.throws(() => eventEndpoint(value, host))
})

test('cadastro isolado, queda de conexão, nova assinatura e bloqueio de troca de câmera', async (t) => {
  const tmp = pasta(t)
  for (const f of ['camera.cjs', 'config.cjs', 'acesso.cjs', 'rtsp.cjs'])
    fs.copyFileSync(path.join(__dirname, f), path.join(tmp, f))
  fs.writeFileSync(
    path.join(tmp, 'camera.local.json'),
    JSON.stringify({ ip: host, fps: 12 }),
  )
  const cam = require(path.join(tmp, 'camera.cjs'))
  const prefix = 'http://' + host + ':8899/'
  let serial = 'teste-a',
    offline = false,
    streamHost = host
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.ok(url.startsWith(prefix))
    assert.equal(options.redirect, 'error')
    if (offline) throw Error('rede indisponível')
    const body = options.body
    if (body.includes('GetDeviceInformation'))
      return new Response('<t:SerialNumber>' + serial + '</t:SerialNumber>')
    if (body.includes('GetStreamUri'))
      return new Response('<m:Uri>rtsp://' + streamHost + ':554/demo</m:Uri>')
    if (body.includes('CreatePullPointSubscription'))
      return new Response(
        '<a:Address>' + prefix + 'event_service/2</a:Address>',
      )
    if (body.includes('PullMessages'))
      return new Response(
        '<w:NotificationMessage><w:Topic>Motion</w:Topic><t:SimpleItem Name="State" Value="true"/></w:NotificationMessage>',
      )
    return new Response('')
  })
  await assert.rejects(cam.camera(), /cadastrar/)
  await cam.camera(true)
  await assert.rejects(cam.camera(true), { code: 'EEXIST' })
  await cam.uri()
  streamHost = 'example.org'
  await assert.rejects(cam.uri(), /URI/)
  offline = true
  await assert.rejects(
    cam.monitor(1, () => {}),
    /rede/,
  )
  offline = false
  let motion = false
  await cam.monitor(0, (e) => {
    motion = active(e)
  })
  assert.equal(motion, true)
  assert.equal(active('<t:SimpleItem Name="State" Value="false"/>'), false)
  serial = 'teste-b'
  await assert.rejects(cam.camera(), /divergente/)
})
test('a fila ignora gravações incompletas e arquivos estranhos', (t) => {
  const tmp = pasta(t)
  for (const n of [
    nome,
    nome + '.part.mp4',
    'foto.jpg',
    'notas.txt',
    'video.mp4',
  ])
    fs.writeFileSync(path.join(tmp, n), 'teste')
  assert.deepEqual(clips(tmp), [nome])
})
test('rotação exige autorização, verificação e sete dias completos', () => {
  const now = Date.UTC(2020, 0, 20)
  const entry = {
    hash: 'a'.repeat(64),
    created: Date.UTC(2020, 0, 2),
    verified: Date.UTC(2020, 0, 3),
  }
  const book = { [nome]: entry }
  const cloud = { rotacaoOneDrive: true }
  assert.equal(choose(book, 0, 3e9, now), null)
  assert.equal(choose(book, minFree, 1, now, cloud), null)
  assert.equal(choose(book, 0, 1, now, cloud).kind, 'cloud')
  assert.equal(choose(book, 0, 3e9, now, { rotacaoLocal: true }).kind, 'local')
  for (const stamp of [undefined, now - 7 * 86400000, now]) {
    entry.verified = stamp
    assert.equal(choose(book, 0, 1, now, cloud), null)
  }
})
