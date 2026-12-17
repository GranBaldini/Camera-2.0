const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { execFile } = require('node:child_process')
const exec = require('node:util').promisify(execFile)
const model = path.join(__dirname, 'bin', 'yolox_tiny.onnx')
const ffmpeg = 'ffmpeg'
const side = 416,
  area = side * side
const vehicle = [1, 2, 3, 5, 7]
function scores(data) {
  let person = 0,
    transport = 0
  for (let i = 0; i < data.length; i += 85) {
    const confidence = data[i + 4]
    if (confidence < 0.3) continue
    person = Math.max(person, confidence * data[i + 5])
    for (const label of vehicle)
      transport = Math.max(transport, confidence * data[i + 5 + label])
  }
  return [person, transport]
}
async function analyze(file) {
  const ort = require('onnxruntime-node')
  if (
    crypto.createHash('sha256').update(fs.readFileSync(model)).digest('hex') !==
    '427cc366d34e27ff7a03e2899b5e3671425c262ea2291f88bb942bc1cc70b0f7'
  )
    throw Error('Modelo invalido')
  const session = await ort.InferenceSession.create(model, {
    executionProviders: ['cpu'],
    intraOpNumThreads: 2,
    interOpNumThreads: 1,
  })
  const maxima = [0, 0],
    hits = [0, 0]
  let count = 0
  try {
    // The camera delivers two 16:9 views stacked vertically.
    const { stdout } = await exec(
      ffmpeg,
      [
        '-nostdin',
        '-v',
        'error',
        '-threads',
        '2',
        '-i',
        file,
        '-an',
        '-vf',
        'fps=1/2,scale=416:468',
        '-frames:v',
        '12',
        '-pix_fmt',
        'bgr24',
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      {
        encoding: 'buffer',
        windowsHide: true,
        timeout: 45000,
        maxBuffer: 10 * 1024 * 1024,
      },
    )
    const view = 416 * 234
    for (let i = 0; i + view * 3 <= stdout.length; i += view * 3) {
      const input = new Float32Array(area * 3).fill(114)
      for (let j = 0; j < view; j++) {
        input[j] = stdout[i + j * 3]
        input[area + j] = stdout[i + j * 3 + 1]
        input[2 * area + j] = stdout[i + j * 3 + 2]
      }
      const out = await session.run({
        images: new ort.Tensor('float32', input, [1, 3, side, side]),
      })
      scores(out.output.data).forEach((v, k) => {
        maxima[k] = Math.max(maxima[k], v)
        if (v >= 0.42) hits[k]++
      })
      count++
    }
  } finally {
    await session.release()
  }
  if (!count) throw Error('Sem amostras')
  const labels = ['Pessoa', 'Veículo'].filter(
    (_, k) => hits[k] >= 2 || maxima[k] >= 0.68,
  )
  return { labels, count, peak: maxima.map((s) => Math.round(s * 100)) }
}
module.exports = { scores, analyze }
if (require.main === module)
  analyze(process.argv[2])
    .then((x) => console.log(JSON.stringify(x)))
    .catch((e) => {
      console.error('Falha na análise local.')
      process.exitCode = 1
    })
