const path = require('node:path')
const { run, dir } = require('./gravar.cjs')
const { clips, upload } = require('./fila.cjs')
const pending = path.join(dir, 'pendentes-onedrive')
const destination = 'camera2:Camera-A28-Clipes'
async function connected() {
  const config = await run('rclone', ['config', 'redacted', 'camera2'])
  return (
    /^type = onedrive\s*$/m.test(config) &&
    /^drive_type = personal\s*$/m.test(config) &&
    /^access_scopes = Files.ReadWrite offline_access\s*$/m.test(config)
  )
}
async function send() {
  if (!clips(pending).length) return
  if (!(await connected())) throw Error('Conta pessoal pendente')
  return await upload(pending, destination)
}
module.exports = { pending, connected, send, destination }
if (require.main === module)
  (async () => {
    if (!(await connected())) throw Error('Autorizacao pessoal pendente')
    await run('rclone', [
      'about',
      'camera2:',
      '--retries',
      '1',
      '--low-level-retries',
      '1',
    ])
    console.log('OneDrive pessoal conectado')
  })().catch(() => {
    console.error('OneDrive pessoal ainda nao validado.')
    process.exitCode = 1
  })
