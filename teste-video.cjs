// Integração local. Nenhuma conta ou câmera é usada.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const { run, validar } = require('./gravar.cjs')
const { upload, clips } = require('./fila.cjs')

async function teste() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'camera2-video-'))
  process.env.RCLONE_CONFIG = path.join(tmp, 'vazio.conf')
  fs.writeFileSync(process.env.RCLONE_CONFIG, '')
  try {
    const origem = path.join(tmp, 'pendentes'),
      destino = path.join(tmp, 'destino')
    fs.mkdirSync(origem)
    const name = '2020-01-02T00-00-00-000Z.mp4',
      file = path.join(origem, name)
    await run('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=160x120:rate=12',
      '-t',
      '6',
      '-c:v',
      'mpeg4',
      file,
    ])
    await validar(file, 6)
    await assert.rejects(validar(file, 20), /incompleto/)
    fs.mkdirSync(destino)
    const alvo = path.join(destino, name)
    fs.writeFileSync(alvo, 'conflito')
    await assert.rejects(upload(origem, destino))
    assert.deepEqual(clips(origem), [name])
    assert.equal(fs.readFileSync(alvo, 'utf8'), 'conflito')
    fs.unlinkSync(alvo)
    await upload(origem, destino)
    assert.deepEqual(clips(origem), [])
    assert.deepEqual(
      fs.readFileSync(alvo),
      fs.readFileSync(path.join(tmp, 'confirmados', name)),
    )
    console.log('OK. Conflito preservado e cópia local verificada.')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
teste().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
