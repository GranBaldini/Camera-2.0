const fs = require('node:fs')
const path = require('node:path')
const { isIPv4 } = require('node:net')
const { createHash } = require('node:crypto')

function privado(ip) {
  if (typeof ip !== 'string' || !isIPv4(ip)) return false
  const [a, b] = ip.split('.').map(Number)
  return (
    a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  )
}

function config() {
  let data
  try {
    data = JSON.parse(
      fs
        .readFileSync(path.join(__dirname, 'camera.local.json'), 'utf8')
        .replace(/^\uFEFF/, ''),
    )
  } catch {
    throw Error(
      'Crie camera.local.json a partir de camera.exemplo.json e confira o JSON.',
    )
  }
  if (!privado(data?.ip)) throw Error('Informe o IPv4 privado da câmera.')
  if (!Number.isInteger(data.fps) || data.fps < 1 || data.fps > 60)
    throw Error('FPS inválido.')
  const modo = data.autenticacao === undefined ? 'sem-login' : data.autenticacao
  const drive = data.oneDrive === undefined ? 'rclone' : data.oneDrive
  if (
    !['sem-login', 'digest'].includes(modo) ||
    !['pasta', 'rclone'].includes(drive)
  )
    throw Error('Confira autenticacao e oneDrive.')
  return {
    modo,
    drive,
    ip: data.ip,
    fps: data.fps,
    rotacaoLocal: data.rotacaoLocal === true,
    rotacaoOneDrive: data.rotacaoOneDrive === true,
  }
}

// Cadastro explícito na primeira conexão. Evita gravar outra câmera após mudança de IP.
function conferir(xml, cadastrar = false) {
  const serial = xml.match(/:SerialNumber>([^<]+)/)?.[1]?.trim()
  if (!serial) throw Error('ONVIF não retornou número de série.')
  const hash = createHash('sha256').update(serial).digest('hex')
  const pasta = path.join(__dirname, 'estado')
  const arquivo = path.join(pasta, 'identidade')
  if (cadastrar) {
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 })
    fs.writeFileSync(arquivo, hash, { flag: 'wx', mode: 0o600 })
    return
  }
  if (!fs.existsSync(arquivo))
    throw Error('Execute node camera.cjs cadastrar na rede confiável.')
  if (fs.readFileSync(arquivo, 'utf8') !== hash)
    throw Error('Identidade divergente. Confira o cadastro.')
}
module.exports = { privado, config, conferir }
