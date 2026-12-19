// Câmera sintética. Nenhuma conexão à LAN ou ao OneDrive.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const net = require('node:net')
const { randomBytes, createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { leitor } = require('./rtsp.cjs')

test('captura H.264 simulada via ONVIF, Digest e RTSP intercalado', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'camera-rtsp-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const ip = '10.98.76.54',
    uri = 'rtsp://' + ip + ':554/demo'
  for (const name of ['acesso', 'camera', 'config', 'rtsp', 'gravar'])
    fs.copyFileSync(
      path.join(__dirname, name + '.cjs'),
      path.join(dir, name + '.cjs'),
    )
  const usuario = String('demo'),
    senha = randomBytes(16).toString('hex')
  fs.mkdirSync(path.join(dir, 'estado'))
  fs.writeFileSync(
    path.join(dir, 'estado', 'acesso.local.json'),
    JSON.stringify({ usuario, senha }),
    { mode: 0o600 },
  )
  fs.writeFileSync(
    path.join(dir, 'camera.local.json'),
    JSON.stringify({ ip, fps: 12, autenticacao: 'digest' }),
  )
  t.mock.method(global, 'fetch', async (target, { body, redirect }) => {
    assert.ok(target.startsWith('http://' + ip + ':8899/onvif/'))
    assert.equal(redirect, 'error')
    assert.ok(!body.includes(senha))
    const nonce = Buffer.from(
      body.match(/<wsse:Nonce [^>]*>([^<]+)/)[1],
      'base64',
    )
    const date = body.match(/<wsu:Created>([^<]+)/)[1]
    assert.ok(
      body.includes(
        createHash('sha1')
          .update(nonce)
          .update(date)
          .update(senha)
          .digest('base64'),
      ),
    )
    return new Response(
      body.includes('GetStreamUri')
        ? '<t:Uri>' + uri + '</t:Uri>'
        : '<t:SerialNumber>teste</t:SerialNumber>',
    )
  })
  const h264 = execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=blue:s=160x120:r=12',
    '-frames:v',
    '1',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-f',
    'h264',
    'pipe:1',
  ])
  const nals = h264
    .toString('latin1')
    .split(/\x00\x00\x00?\x01/)
    .filter(Boolean)
    .map((s) => Buffer.from(s, 'latin1'))
  const methods = []
  const server = net.createServer((socket) => {
    socket.on('error', () => {})
    const md5 = (s) => createHash('md5').update(s).digest('hex')
    socket.on(
      'data',
      leitor(
        () => {},
        (line, headers) => {
          const [method, target] = line.split(' ')
          methods.push(method)
          const seq = headers.find((h) => /^CSeq:/i.test(h))
          const reply = (code, extra = [], body = '') =>
            socket.write(
              [
                'RTSP/1.0 ' + code,
                seq,
                ...extra,
                'Content-Length: ' + Buffer.byteLength(body),
                '',
                body,
              ].join('\r\n'),
            )
          if (method === 'OPTIONS')
            return reply('200 OK', [
              'Public: OPTIONS, DESCRIBE, SETUP, PLAY, TEARDOWN',
            ])
          const auth = headers.find((h) =>
            h.startsWith('Authorization: Digest '),
          )
          if (!auth)
            return reply('401 Unauthorized', [
              'WWW-Authenticate: Digest realm="demo", nonce="n", algorithm=MD5',
            ])
          const expected = md5(
            md5(usuario + ':demo:' + senha) +
              ':n:' +
              md5(method + ':' + target),
          )
          assert.ok(auth.includes('response="' + expected + '"'))
          if (method === 'DESCRIBE')
            return reply(
              '200 OK',
              ['Content-Type: application/sdp', 'Content-Base: ' + uri + '/'],
              [
                'v=0',
                'o=- 0 0 IN IP4 127.0.0.1',
                's=Demo',
                'c=IN IP4 127.0.0.1',
                't=0 0',
                'a=control:*',
                'm=video 0 RTP/AVP 96',
                'a=rtpmap:96 H264/90000',
                'a=fmtp:96 packetization-mode=1',
                'a=control:trackID=0',
                '',
              ].join('\r\n'),
            )
          if (method === 'SETUP') {
            assert.equal(target, uri + '/trackID=0')
            return reply('200 OK', [
              'Transport: RTP/AVP/TCP;unicast;interleaved=0-1',
              'Session: 1234',
            ])
          }
          reply('200 OK', ['Session: 1234'])
          if (method === 'PLAY') {
            let seqnum = 1
            for (let i = 0; i < 140; i++)
              for (const nal of nals) {
                const head = Buffer.alloc(16)
                head[0] = 36
                head.writeUInt16BE(nal.length + 12, 2)
                head[4] = 128
                head[5] = 96 + (nal === nals.at(-1) ? 128 : 0)
                head.writeUInt16BE(seqnum++, 6)
                head.writeUInt32BE(7500 * i, 8)
                head.writeUInt32BE(10, 12)
                socket.write(Buffer.concat([head, nal]))
              }
          }
        },
      ),
    )
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const connect = net.createConnection
  t.mock.method(net, 'createConnection', (options) => {
    assert.equal(options.host, ip)
    assert.equal(options.port, 554)
    return connect({ host: '127.0.0.1', port: server.address().port })
  })
  await require(path.join(dir, 'camera.cjs')).camera(true)
  const video = await require(path.join(dir, 'gravar.cjs')).record(6)
  assert.ok(fs.statSync(video).size > 0)
  assert.ok(methods.includes('PLAY'))
})
