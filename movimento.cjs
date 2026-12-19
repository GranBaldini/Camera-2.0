const panel = require('./painel.cjs')
const rotation = require('./rotacao.cjs')
const { monitor } = require('./camera.cjs')
const { record, dir } = require('./gravar.cjs')
const { pending, send, connected } = require('./onedrive.cjs')
const fs = require('node:fs'),
  path = require('node:path')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const cloud = process.argv.includes('--onedrive')
const once = process.argv.includes('--teste')
const stopFile = path.join(__dirname, 'parar.sinal')
const lock = path.join(__dirname, 'monitor.pid')
let task,
  upload,
  until = 0,
  stopping = false
function active(n) {
  return /SimpleItem\b[^>]*\bName="(?:State|IsMotion)"[^>]*\bValue="(?:true|1)"/i.test(
    n,
  )
}
function sync() {
  if (!cloud || upload) return
  upload = send()
    .then((names) => {
      if (names?.length) {
        rotation.markSent(names)
        panel.status({ syncError: false, lastUpload: Date.now() })
        void panel.classify()
      }
    })
    .catch(() => {
      console.error('Fila preservada. Nova tentativa em ate um minuto.')
      panel.status({ syncError: true })
      panel.alertUser(
        'send',
        'Envio pendente no OneDrive. Os vídeos continuam locais.',
      )
    })
    .finally(() => {
      upload = null
    })
}
async function clip() {
  const disk = fs.statfsSync(dir)
  const size = rotation.localSize()
  if (size >= 2e9 || disk.bavail * disk.bsize < 1e9)
    throw Error('Limite de espaco local atingido')
  panel.status({ recording: true })
  let file
  try {
    file = await record(20)
  } finally {
    panel.status({ recording: false })
  }
  panel.status({ recordError: false })
  if (cloud) {
    try {
      rotation.remember(file)
    } catch {
      console.error('Clipe preservado fora da rotacao')
    }
    fs.renameSync(file, path.join(pending, path.basename(file)))
    panel.status({ recordError: false })
    sync()
  }
}
function event(n) {
  if (!active(n) || stopping) return
  if (!task) panel.status({ lastMotion: Date.now() })
  until = Date.now() + 18000
  if (!task)
    task = (async () => {
      console.log('Movimento recebido', new Date().toISOString())
      do {
        await clip()
      } while (!once && !stopping && Date.now() < until)
    })()
      .catch((e) => {
        console.error(e.message)
        panel.status({ recordError: true })
        panel.alertUser(
          'record',
          'Falha ao gravar. Confira o espaço local e a câmera.',
        )
      })
      .finally(() => {
        task = null
      })
}
function acquire() {
  if (fs.existsSync(lock)) {
    const pid = Number(fs.readFileSync(lock, 'utf8'))
    if (!Number.isSafeInteger(pid) || pid < 1) throw Error('PID invalido')
    const boot = Date.now() - require('node:os').uptime() * 1000
    if (fs.statSync(lock).mtimeMs >= boot - 60000) {
      try {
        process.kill(pid, 0)
        throw Error('Monitor ja iniciado.')
      } catch (e) {
        if (e.code !== 'ESRCH') throw e
      }
    }
    fs.unlinkSync(lock)
  }
  fs.writeFileSync(lock, String(process.pid), { flag: 'wx' })
  process.on('exit', () => {
    if (
      fs.existsSync(lock) &&
      fs.readFileSync(lock, 'utf8') === String(process.pid)
    )
      fs.unlinkSync(lock)
  })
  if (fs.existsSync(stopFile)) fs.unlinkSync(stopFile)
}
async function main() {
  if (process.argv.slice(2).some((a) => !['--onedrive', '--teste'].includes(a)))
    throw Error('Modo desconhecido')
  require('./acesso.cjs').acesso(require('./config.cjs').config().modo)
  acquire()
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  panel.status({
    cloud,
    restrito: cloud && require('./onedrive.cjs').restrito(),
  })
  if (cloud) {
    if (once) throw Error('Teste apenas local')
    fs.mkdirSync(pending, { recursive: true, mode: 0o700 })
    console.log(
      (await connected().catch(() => false))
        ? 'OneDrive pessoal configurado'
        : 'Aguardando login. Gravacao local com fila.',
    )
    sync()
    void panel.maintenance()
    void panel.classify()
    setInterval(() => {
      sync()
      void panel.maintenance()
      void panel.classify()
    }, 60000).unref()
  }
  process.on('SIGTERM', () => {
    stopping = true
  })
  process.on('SIGINT', () => {
    stopping = true
  })
  setInterval(() => {
    if (fs.existsSync(stopFile)) stopping = true
  }, 1000).unref()
  do {
    try {
      await monitor(
        42,
        event,
        () => stopping,
        () => panel.health(true),
      )
    } catch (e) {
      panel.health(null)
      console.error(
        'Falha no monitor. Verifique acesso, rede e identidade da câmera.',
      )
      if (once) throw e
      await wait(10000)
    }
  } while (!once && !stopping)
  await task
  await upload
  panel.status({ stopped: true })
  console.log('Monitor encerrado')
}
module.exports = { active }
if (require.main === module)
  main().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
