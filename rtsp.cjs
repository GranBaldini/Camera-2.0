// Ponte temporária restrita ao loopback. O FFmpeg recebe só um caminho aleatório.
// O único socket de saída desta ponte é conectado ao IPv4 privado já conferido.
const net = require('node:net')
const { randomBytes } = require('node:crypto')
const { privado } = require('./config.cjs')
const { digest } = require('./acesso.cjs')
function recusar() {
  throw Error('Mensagem RTSP recusada.')
}
function validarURI(url, ip) {
  if (
    !privado(ip) ||
    typeof url !== 'string' ||
    !url.startsWith('rtsp://' + ip + ':554/') ||
    /[\s'"\\#\x00-\x1f\x7f]/.test(url)
  )
    throw Error('URI inválida')
  return url
}

// RTSP com RTP/RTCP intercalados em TCP. Um frame pode chegar em vários pacotes.
function leitor(frame, message) {
  let pending = Buffer.alloc(0)
  return (chunk) => {
    pending = Buffer.concat([pending, chunk])
    while (pending.length) {
      if (pending[0] === 36) {
        if (pending.length < 4) return
        const end = 4 + pending.readUInt16BE(2)
        if (pending.length < end) return
        frame(pending.subarray(0, end))
        pending = pending.subarray(end)
        continue
      }
      const boundary = pending.indexOf('\r\n\r\n')
      if (boundary > 16384 || (boundary < 0 && pending.length > 16384))
        recusar()
      if (boundary < 0) return
      const [line, ...headers] = pending
        .subarray(0, boundary)
        .toString('latin1')
        .split('\r\n')
      if (
        [line, ...headers].some((x) => /[\r\n\0]/.test(x)) ||
        headers.some((x) => !/^[-\w]+:/.test(x))
      )
        recusar()
      const lengths = headers.filter((x) => /^Content-Length:/i.test(x))
      if (lengths.length > 1) recusar()
      const size = Number(lengths[0]?.split(':')[1] || 0)
      if (!Number.isSafeInteger(size) || size < 0 || size > 256 * 1024)
        recusar()
      const end = boundary + 4 + size
      if (pending.length < end) return
      const body = pending.subarray(boundary + 4, end).toString('latin1')
      pending = pending.subarray(end)
      message(line, headers, body)
    }
  }
}
function resposta(line, headers, body) {
  if (
    !/^RTSP\/1\.0 [1245]\d\d(?: |$)/.test(line) ||
    headers.some((h) => /^(?:Location|Content-Location|Refresh):/i.test(h))
  )
    recusar()
  if (/[\x00]/.test(body)) recusar()
}
function pacote(line, headers, body) {
  const h = headers.filter((x) => !/^Content-Length:/i.test(x))
  if (body) h.push('Content-Length: ' + Buffer.byteLength(body, 'latin1'))
  return Buffer.from([line, ...h, '', body].join('\r\n'), 'latin1')
}
async function ponte(url, ip, login) {
  validarURI(url, ip)
  const key = randomBytes(24).toString('hex')
  let local, client, remote
  const fechar = () => {
    client?.destroy()
    remote?.destroy()
    if (server.listening) server.close()
  }
  const safe = (fn) => (data) => {
    try {
      fn(data)
    } catch {
      fechar()
    }
  }
  const server = net.createServer((socket) => {
    if (client) return socket.destroy()
    client = socket
    let current,
      auth,
      base = url,
      ok = false
    const send = () => {
      const { method, target, headers, body } = current
      const h = headers.filter((x) => !/^Authorization:/i.test(x))
      if (auth) h.push('Authorization: ' + auth(method, target))
      remote.write(pacote(method + ' ' + target + ' RTSP/1.0', h, body))
    }
    function reply(line, headers, body) {
      resposta(line, headers, body)
      if (!current) recusar()
      if (line.startsWith('RTSP/1.0 401')) {
        if (auth || !login) recusar()
        const challenge = headers.find((x) =>
          /^WWW-Authenticate:\s*Digest /i.test(x),
        )
        if (!challenge) recusar()
        auth = digest(challenge.slice(challenge.indexOf(':') + 1).trim(), login)
        return send()
      }
      if (current.method === 'DESCRIBE' && line.startsWith('RTSP/1.0 200')) {
        if (login && !auth) recusar()
        const value = headers.find((h) => /^Content-Base:/i.test(h))
        if (value)
          base = validarURI(value.slice(value.indexOf(':') + 1).trim(), ip)
        headers = headers.filter((h) => !/^Content-Base:/i.test(h))
        headers.push('Content-Base: ' + local + '/')
        body = body
          .split(/\r?\n/)
          .map((l) => {
            if (!/^a=control:/i.test(l)) {
              if (/^[ \t]+a=control:/i.test(l) || /\r/.test(l)) recusar()
              return l
            }
            let ref = l.slice(10)
            if (ref.startsWith(base))
              ref = ref.slice(base.length).replace(/^\//, '')
            if (!ref) return 'a=control:*'
            if (!/^[a-zA-Z0-9*_.?&=+%-]+$/.test(ref) || ref.includes('..'))
              recusar()
            return 'a=control:' + ref
          })
          .join('\r\n')
        ok = true
      } else if (body) recusar()
      current = null
      client.write(pacote(line, headers, body))
    }
    function request(line, headers, body) {
      const [method, path, version] = line.split(' ')
      if (
        current ||
        version !== 'RTSP/1.0' ||
        ![
          'OPTIONS',
          'DESCRIBE',
          'SETUP',
          'PLAY',
          'TEARDOWN',
          'GET_PARAMETER',
        ].includes(method)
      )
        recusar()
      if (
        !(path === local || path.startsWith(local + '/')) ||
        !/^\/?[a-zA-Z0-9_.?&=+%-]*$/.test(path.slice(local.length)) ||
        path.includes('..')
      )
        recusar()
      if (!ok && !['OPTIONS', 'DESCRIBE'].includes(method)) recusar()
      if (
        method === 'SETUP' &&
        !headers.some((h) => /^Transport:\s*RTP\/AVP\/TCP;/i.test(h))
      )
        recusar()
      const suffix = path.slice(local.length)
      const target = ok
        ? suffix
          ? base.replace(/\/$/, '') + suffix
          : base
        : url
      current = { method, target, headers, body }
      if (!remote) {
        remote = net.createConnection({ host: ip, port: 554, family: 4 })
        remote.on('error', fechar).on('close', fechar).setTimeout(15000, fechar)
        remote.on(
          'data',
          safe(
            leitor((b) => {
              if (!ok) recusar()
              if (!client.write(b)) {
                remote.pause()
                client.once('drain', () => remote.resume())
              }
            }, reply),
          ),
        )
      }
      send()
    }
    client.on('error', fechar).on('close', fechar).setTimeout(15000, fechar)
    client.on(
      'data',
      safe(
        leitor((b) => {
          if (!ok) recusar()
          remote.write(b)
        }, request),
      ),
    )
  })
  await new Promise((resolve, reject) => {
    server.once('error', () => reject(Error('Ponte local indisponível')))
    server.listen(0, '127.0.0.1', resolve)
  })
  local = 'rtsp://127.0.0.1:' + server.address().port + '/' + key
  return { local, fechar }
}
module.exports = { validarURI, ponte, leitor, resposta }
