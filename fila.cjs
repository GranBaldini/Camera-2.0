const fs = require('node:fs')
const path = require('node:path')
const { run } = require('./gravar.cjs')

function clips(folder) {
  return fs
    .readdirSync(folder, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.mp4$/.test(entry.name),
    )
    .map((entry) => entry.name)
}

async function upload(folder, destination) {
  const names = clips(folder).sort().slice(0, 4)
  if (!names.length) return
  const list = names.join('\n') + '\n'
  const options = ['--files-from-raw', '-', '--retries', '2']
  await run(
    'rclone',
    [
      'copy',
      folder,
      destination,
      '--immutable',
      '--checksum',
      '--transfers',
      '1',
      ...options,
    ],
    list,
    120000,
  )
  await run(
    'rclone',
    ['check', folder, destination, '--download', '--one-way', ...options],
    list,
    120000,
  )
  const sent = path.join(folder, '..', 'confirmados')
  fs.mkdirSync(sent, { recursive: true, mode: 0o700 })
  for (const name of names) {
    const target = path.join(sent, name)
    if (!fs.existsSync(target)) fs.renameSync(path.join(folder, name), target)
  }
  console.log('Clipes verificados:', names.length)
  return names
}
module.exports = { upload, clips }
