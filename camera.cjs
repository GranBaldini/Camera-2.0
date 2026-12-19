const { acesso, wsse } = require('./acesso.cjs')
const { validarURI } = require('./rtsp.cjs')
const { privado: local, config, conferir } = require('./config.cjs')
const root = (ip) => 'http://' + ip + ':8899/onvif/'
const events = 'http://www.onvif.org/ver10/events/wsdl'
async function soap(url, ns, action, body, host = config().ip) {
  if (
    !local(host) ||
    !url.startsWith('http://' + host + ':8899/') ||
    !/^\/(onvif\/(device|media|events)_service|event_service\/\d+)$/.test(
      new URL(url).pathname,
    )
  )
    throw Error('Destino fora da camera')
  const xml = `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://www.w3.org/2005/08/addressing" xmlns:m="${ns}" xmlns:t="http://www.onvif.org/ver10/schema" xmlns:w="http://docs.oasis-open.org/wsn/b-2"><s:Header>${wsse(acesso(config().modo))}<a:Action>${action}</a:Action><a:To>${url.replaceAll('&', '&amp;')}</a:To><a:MessageID>urn:uuid:${crypto.randomUUID()}</a:MessageID></s:Header><s:Body>${body}</s:Body></s:Envelope>`
  const r = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: {
      'Content-Type':
        'application/soap+xml; charset=utf-8; action="' + action + '"',
      Connection: 'close',
    },
    body: xml,
  })
  const d = await r.text()
  if (!r.ok || d.includes(':Fault>'))
    throw Error(
      'Falha ONVIF (HTTP ' +
        r.status +
        '). Confira o acesso NVR/PC e a compatibilidade.',
    )
  return d
}
async function camera(cadastrar = false) {
  const host = config().ip
  const ns = 'http://www.onvif.org/ver10/device/wsdl'
  const d = await soap(
    'http://' + host + ':8899/onvif/device_service',
    ns,
    ns + '/GetDeviceInformation',
    '<m:GetDeviceInformation/>',
    host,
  )
  conferir(d, cadastrar)
  return host
}
async function uri() {
  const ip = await camera()
  const profile = '000'
  const ns = 'http://www.onvif.org/ver10/media/wsdl'
  const d = await soap(
    root(ip) + 'media_service',
    ns,
    ns + '/GetStreamUri',
    `<m:GetStreamUri><m:StreamSetup><t:Stream>RTP-Unicast</t:Stream><t:Transport><t:Protocol>RTSP</t:Protocol></t:Transport></m:StreamSetup><m:ProfileToken>${profile}</m:ProfileToken></m:GetStreamUri>`,
  )
  const u = d.match(/:Uri>([^<]+)/)?.[1].replaceAll('&amp;', '&')
  return validarURI(u, ip)
}
// Após trocar de IP por DHCP a A28 pode anunciar o endereço antigo na assinatura.
// Reaproveitar somente o caminho numérico e fixar a conexão na câmera verificada.
function eventEndpoint(address, host) {
  const match = /^http:\/\/([\d.]+):8899(\/event_service\/\d+)$/.exec(address)
  if (!match || !local(match[1]) || !local(host))
    throw Error('Destino fora da camera')
  return 'http://' + host + ':8899' + match[2]
}
async function monitor(
  seconds,
  onEvent,
  stop = () => false,
  heartbeat = () => {},
) {
  const host = await camera()
  const d = await soap(
    root(host) + 'events_service',
    events,
    events + '/EventPortType/CreatePullPointSubscriptionRequest',
    '<m:CreatePullPointSubscription><m:InitialTerminationTime>PT60S</m:InitialTerminationTime></m:CreatePullPointSubscription>',
  )
  const address = d.match(/:Address>([^<]+)/)?.[1].trim()
  if (!address) throw Error('Sem endereco para eventos')
  const url = eventEndpoint(address, host)
  console.log(new Date().toISOString(), 'Assinatura ONVIF criada')
  let nextBeat = 0
  const end = Date.now() + seconds * 1000
  try {
    do {
      const data = await soap(
        url,
        events,
        events + '/PullPointSubscription/PullMessagesRequest',
        '<m:PullMessages><m:Timeout>PT4S</m:Timeout><m:MessageLimit>10</m:MessageLimit></m:PullMessages>',
      )
      if (Date.now() >= nextBeat) {
        heartbeat()
        nextBeat = Date.now() + 15000
      }
      for (const n of data.split(/<\w+:NotificationMessage[ >]/).slice(1)) {
        const topic = n.match(/:Topic[^>]*>([^<]+)/)?.[1] || ''
        if (/Motion/i.test(topic)) onEvent(n)
      }
      await new Promise((r) => setTimeout(r, 400))
    } while (!stop() && Date.now() < end)
  } finally {
    await soap(
      url,
      events,
      'http://docs.oasis-open.org/wsn/bw-2/SubscriptionManager/UnsubscribeRequest',
      '<w:Unsubscribe/>',
    ).catch(() => {})
  }
}
module.exports = { camera, uri, monitor, eventEndpoint }
if (require.main === module)
  (async () => {
    if (process.argv[2] === 'cadastrar') {
      await camera(true)
      console.log(
        'Cadastro local criado. Execute node camera.cjs para verificar.',
      )
      return
    }
    await uri()
    console.log(
      'Identidade e URI verificadas. Faça um movimento diante da câmera.',
    )
    let seen = false
    await monitor(15, () => {
      seen = true
    })
    console.log(
      seen
        ? 'Evento Motion recebido.'
        : 'Assinatura concluída sem evento Motion.',
    )
  })().catch((e) => {
    console.error(
      e.code === 'EEXIST'
        ? 'Já existe um cadastro. Confira estado/identidade.'
        : e.message,
    )
    process.exitCode = 1
  })
