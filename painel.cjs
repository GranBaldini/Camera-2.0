const fs = require('node:fs'),
  path = require('node:path')
const { spawn, execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { dir } = require('./gravar.cjs')
const { pending } = require('./onedrive.cjs')
const { clips } = require('./fila.cjs')
const R = require('./rotacao.cjs')
const info = { started: Date.now(), online: null, recording: false }
let busy = false,
  work = false,
  checkAt = 0,
  misses = 0,
  notified = {}
function alertUser(id, message) {
  if (Date.now() - (notified[id] || 0) < 3600000) return
  notified[id] = Date.now()
  console.log('AVISO', message)
  if (process.platform !== 'win32') return
  const script = `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $n=New-Object System.Windows.Forms.NotifyIcon; $n.Icon=[System.Drawing.SystemIcons]::Information; $n.Visible=$true; $n.ShowBalloonTip(8500,'Câmera 2.0',$env:A28_NOTICE,[System.Windows.Forms.ToolTipIcon]::Info); Start-Sleep -Seconds 10; $n.Dispose()`
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      windowsHide: true,
      env: { ...process.env, A28_NOTICE: message },
      stdio: 'ignore',
    },
  )
  child.on('error', () => {})
  child.unref()
}
function status(delta = {}) {
  try {
    Object.assign(info, delta)
    const ai = R.read('classes.json', {}),
      book = R.read('gravacoes.json', {})
    let items = []
    for (const [folder, type] of [
      [pending, 'pendentes-onedrive'],
      [R.confirmed, 'confirmados'],
      [dir, ''],
    ]) {
      if (!fs.existsSync(folder)) continue
      for (const name of clips(folder)) {
        if (items.some((x) => x.name === name)) continue
        const file = path.join(folder, name)
        items.push({
          name,
          type,
          at: R.stamp(name),
          bytes: fs.statSync(file).size,
          labels: ai[name]?.labels ?? null,
          removed: !!book[name]?.remoteRemoved,
        })
      }
    }
    items.sort((a, b) => b.at - a.at)
    const out = { ...info, updated: Date.now(), size: R.localSize(), items }
    R.save(
      'painel.js',
      'window.cameraData=' +
        JSON.stringify(out).replaceAll('<', '\\u003c') +
        ';',
    )
  } catch {
    console.error('Falha ao atualizar painel')
  }
}
function health(online) {
  if (online) {
    if (misses >= 2) alertUser('online', 'A conexão com a câmera voltou.')
    misses = 0
    status({ online: true, lastSeen: Date.now() })
  } else {
    if (++misses === 2)
      alertUser('offline', 'Câmera sem resposta. Verifique energia e Wi-Fi.')
    status({ online: false, recording: false })
  }
}
async function classify() {
  if (busy || !fs.existsSync(path.join(__dirname, 'bin', 'yolox_tiny.onnx')))
    return
  busy = true
  try {
    const results = R.read('classes.json', {})
    for (const name of clips(R.confirmed)
      .sort()
      .reverse()
      .filter((n) => !results[n])
      .slice(0, 5)) {
      const file = path.join(R.confirmed, name)
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [path.join(__dirname, 'analisar.cjs'), file],
        { windowsHide: true, timeout: 60000 },
      )
      results[name] = JSON.parse(stdout)
      R.save('classes.json', JSON.stringify(results))
      console.log(
        'Analise local',
        name,
        results[name].labels.join(', ') || 'sem classe',
      )
    }
    status({ aiError: false })
  } catch {
    status({ aiError: true })
  } finally {
    busy = false
  }
}
async function maintenance() {
  if (work || Date.now() < checkAt) return
  work = true
  checkAt = Date.now() + 5 * 60000
  try {
    const result = await R.maintain()
    if (result.free < R.minFree)
      alertUser(
        'quota',
        'OneDrive com menos de 150 MiB livres. Confira o painel.',
      )
    if (R.localSize() >= 2e9)
      alertUser(
        'disk',
        'Limite de gravações locais atingido. Confira o painel.',
      )
    status({ free: result.free, quotaAt: Date.now(), quotaError: false })
  } catch {
    status({ quotaError: true })
    alertUser(
      'cloud',
      'Falha na consulta do OneDrive ou na rotação. Verifique o painel.',
    )
  } finally {
    work = false
  }
}
module.exports = { status, health, classify, maintenance, alertUser }
if (require.main === module) classify()
