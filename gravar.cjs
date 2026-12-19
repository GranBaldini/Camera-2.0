const { spawn } = require('node:child_process')
const fs = require('node:fs'),
  path = require('node:path')
const { ponte } = require('./rtsp.cjs')
const { acesso } = require('./acesso.cjs')
const { camera, uri } = require('./camera.cjs')
const dir = path.join(__dirname, 'clipes')
const { config } = require('./config.cjs')
function run(name, args, input, timeout = 45000) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env }
    if (name !== 'rclone')
      for (const key of Object.keys(env))
        if (/^(?:FFREPORT|AV_LOG_FORCE_COLOR|.*_proxy|RCLONE_.*)$/i.test(key))
          delete env[key]
    const p = spawn(name, args, { windowsHide: true, timeout, env })
    let out = ''
    p.stdout.on('data', (b) => (out += b))
    p.stderr.resume()
    p.stdin.on('error', () => {})
    p.stdin.end(input)
    p.on('error', () => reject(Error(name + ' indisponivel')))
    p.on('close', (code) =>
      code === 0
        ? resolve(out)
        : reject(Error(name + ' falhou ou excedeu o tempo limite')),
    )
  })
}
async function record(seconds = 20) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const { fps, ip, modo } = config()
  const url = await uri()
  const relay = await ponte(url, ip, acesso(modo))
  const base = path.join(dir, new Date().toISOString().replace(/[:.]/g, '-'))
  const tmp = base + '.part.mp4',
    file = base + '.mp4'
  const list =
    "ffconcat version 1.0\nfile '" +
    relay.local +
    "'\noption rtsp_transport tcp\noption timeout 9000000\n"
  try {
    await run(
      'ffmpeg',
      [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-xerror',
        '-n',
        '-protocol_whitelist',
        'pipe,rtsp,tcp,rtp',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        'pipe:0',
        '-map',
        '0:v:0',
        '-an',
        '-t',
        String(seconds),
        '-c:v',
        'copy',
        '-bsf:v',
        `setts=pts=N/(${fps}*TB):dts=N/(${fps}*TB):duration=1/(${fps}*TB)`,
        '-movflags',
        '+faststart',
        tmp,
      ],
      list,
    )
    await validar(tmp, seconds)
    fs.renameSync(tmp, file)
    return file
  } finally {
    relay.fechar()
    fs.rmSync(tmp, { force: true })
  }
}
async function validar(tmp, seconds) {
  const info = JSON.parse(
    await run('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,width,height,duration,nb_frames',
      '-of',
      'json',
      tmp,
    ]),
  ).streams[0]
  if (!info || !(+info.duration >= seconds - 1) || !(+info.nb_frames > 1))
    throw Error('Clipe incompleto')
  await run('ffmpeg', ['-v', 'error', '-xerror', '-i', tmp, '-f', 'null', '-'])
  console.log('Vídeo validado:', info.codec_name, info.duration, 's')
}
module.exports = { record, run, dir, validar }
if (require.main === module)
  camera()
    .then(() => record(6))
    .catch((e) => {
      console.error(e.message)
      process.exitCode = 1
    })
