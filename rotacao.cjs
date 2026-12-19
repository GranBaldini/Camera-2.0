const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { run, dir } = require('./gravar.cjs')
const { clips } = require('./fila.cjs')
const { connected, destination } = require('./onedrive.cjs')
const home = path.join(__dirname, 'estado'),
  confirmed = path.join(dir, 'confirmados')
const minFree = 150 * 1024 ** 2,
  week = 7 * 86400000
const pattern = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.mp4$/
function stamp(n) {
  return Date.parse(
    n.slice(0, 13) +
      ':' +
      n.slice(14, 16) +
      ':' +
      n.slice(17, 19) +
      '.' +
      n.slice(20, 24),
  )
}
function save(file, value) {
  fs.mkdirSync(home, { recursive: true, mode: 0o700 })
  const dest = path.join(home, file)
  fs.writeFileSync(dest + '.tmp', value, { mode: 0o600 })
  fs.renameSync(dest + '.tmp', dest)
}
function read(file, init) {
  const f = path.join(home, file)
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : init
}
function hash(file) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.size > 100 * 1024 ** 2)
    throw Error('Arquivo inesperado')
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}
function remember(file) {
  const name = path.basename(file)
  if (!pattern.test(name) || !Number.isFinite(stamp(name)))
    throw Error('Nome de clipe invalido')
  const book = read('gravacoes.json', {})
  if (!book[name])
    book[name] = {
      hash: hash(file),
      bytes: fs.statSync(file).size,
      created: Date.now(),
    }
  save('gravacoes.json', JSON.stringify(book))
}
function markSent(names) {
  const book = read('gravacoes.json', {})
  for (const n of names)
    if (
      book[n] &&
      !book[n].verified &&
      hash(path.join(confirmed, n)) === book[n].hash
    )
      book[n].verified = Date.now()
  save('gravacoes.json', JSON.stringify(book))
}
function eligible(book, now = Date.now()) {
  return Object.keys(book)
    .filter((n) => {
      const r = book[n]
      return (
        pattern.test(n) &&
        stamp(n) < now - week &&
        r.created > 0 &&
        r.created < now - week &&
        r.verified > 0 &&
        r.verified < now - week &&
        /^[a-f0-9]{64}$/.test(r.hash) &&
        !r.remoteRemoved
      )
    })
    .sort()
}
function choose(book, free, local, now = Date.now(), policy = {}) {
  const names = eligible(book, now)
  if (
    policy.rotacaoOneDrive === true &&
    Number.isSafeInteger(free) &&
    free >= 0 &&
    free < minFree &&
    names.length
  )
    return { name: names[0], kind: 'cloud' }
  if (policy.rotacaoLocal === true && local >= 2e9) {
    const name = names.find((n) => !book[n].localRemoved)
    if (name) return { name, kind: 'local' }
  }
  return null
}
function localSize() {
  return fs
    .readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith('.mp4'))
    .reduce((n, f) => {
      try {
        return n + fs.statSync(path.join(dir, f)).size
      } catch {
        return n
      }
    }, 0)
}
async function quota() {
  if (!(await connected())) throw Error('Conexao pessoal indisponivel')
  const q = JSON.parse(
    await run('rclone', ['about', 'camera2:', '--json', '--retries', '1']),
  )
  if (!Number.isSafeInteger(q.free) || q.free < 0)
    throw Error('Espaco desconhecido')
  return q.free
}
async function sameRemote(name, sha) {
  const output = await run(
    'rclone',
    [
      'hashsum',
      'SHA-256',
      destination + '/' + name,
      '--download',
      '--retries',
      '1',
    ],
    null,
    90000,
  )
  return output.trim().split(/\s+/)[0].toLowerCase() === sha
}
async function maintain() {
  if (require('./onedrive.cjs').restrito()) {
    if (!(await connected())) throw Error('Pasta indisponível')
    return { free: undefined }
  }
  const free = await quota(),
    size = localSize()
  const book = read('gravacoes.json', {}),
    action = choose(
      book,
      free,
      size,
      Date.now(),
      require('./config.cjs').config(),
    )
  if (!action) return { free }
  const { name, kind } = action,
    entry = book[name],
    file = path.join(confirmed, name)
  if (!(await sameRemote(name, entry.hash)))
    throw Error('Copia divergente. Rotacao suspensa.')
  if (kind === 'cloud') {
    const recent = Object.values(book)
      .filter((x) => x.remoteRemoved > Date.now() - 86400000)
      .sort((a, b) => b.remoteRemoved - a.remoteRemoved)[0]
    if (recent && free <= recent.beforeRemoval) return { free, waiting: true }
    if ((await quota()) >= minFree) return { free }
    await run('rclone', [
      'deletefile',
      destination + '/' + name,
      '--onedrive-hard-delete=false',
      '--retries',
      '1',
    ])
  } else {
    if (hash(file) !== entry.hash) throw Error('Original divergente')
    fs.unlinkSync(file)
  }
  const updated = read('gravacoes.json', {})
  if (kind === 'cloud') updated[name].beforeRemoval = free
  updated[name][kind === 'cloud' ? 'remoteRemoved' : 'localRemoved'] =
    Date.now()
  save('gravacoes.json', JSON.stringify(updated))
  console.log('Rotacao', kind, name)
  return { free: await quota(), rotated: kind }
}
module.exports = {
  home,
  confirmed,
  save,
  read,
  remember,
  markSent,
  choose,
  stamp,
  hash,
  pattern,
  localSize,
  maintain,
  quota,
  sameRemote,
  minFree,
}
