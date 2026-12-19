// Verifica os objetos reais do Git. Não imprime o conteúdo detectado.
const arquivos = new Set([
  '.gitignore',
  'ANDROID.md',
  'Painel.html',
  'README.md',
  'SEGURANCA.md',
  'VPN.md',
  'acesso.cjs',
  'analisar.cjs',
  'camera.cjs',
  'camera.exemplo.json',
  'camera2.service',
  'config.cjs',
  'fila.cjs',
  'gravar.cjs',
  'movimento.cjs',
  'onedrive.cjs',
  'package.json',
  'painel.cjs',
  'pasta.cjs',
  'rotacao.cjs',
  'rtsp.cjs',
  'seguranca.cjs',
  'teste-rtsp.cjs',
  'teste-seguranca.cjs',
  'teste-video.cjs',
  'testes.cjs',
])
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const git = (...args) =>
  execFileSync('git', args, {
    cwd: __dirname,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
const demo = new Set([
  '10.98.76.54',
  '10.98.76.55',
  '172.31.2.3',
  '192.168.55.77',
  '172.32.1.2',
  '203.0.113.4',
  '10.1.2.300',
  '10.2.3.4',
  '127.0.0.1',
])
const bloqueios = [
  /-----BEGIN (?:\w+ )*PRIVATE KEY-----/,
  /\b(?:gh[pousr]_|github_pat_|AKIA|sk-)[a-zA-Z0-9_-]{15,}/,
  /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i,
  /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/,
  /(?:[a-z]:[\\/]users[\\/]|\/(?:Users|home)\/)[^/\\\s]+/i,
  /(?:rtsp|https?):\/\/[^\s/'"]+:[^\s/'"]+@/i,
  /(?:password|senha|access_token|refresh_token|client_secret|privatekey|api_key|token|secret|chave|passwd|serialnumber|usuario|login|pwd|auth_token)["']?\s*[:=]\s*["'][^"'\r\n]{1,}["']/i,
  /(?:password|senha|access_token|refresh_token|client_secret|privatekey|api_key|token|passwd|pwd)\s*=\s*[a-z0-9_+/-]{15,}={0,2}\s*$/im,
  /Bearer\s+[a-z0-9_./+-]{12,}/i,
  /(?:[a-z0-9_-]{20,}\.){2}[a-z0-9_-]{10,}/i,
  /[0-9a-f]{2}(?::[0-9a-f]{2}){5}/i,
]
function recusar() {
  throw Error('Revisão de privacidade necessária')
}
function conferir(nome, txt) {
  if (
    !arquivos.has(nome) ||
    txt.length > 256 * 1024 ||
    txt.includes('\0') ||
    txt.includes('\uFFFD')
  )
    recusar()
  if (bloqueios.some((re) => re.test(txt))) recusar()
  for (const ip of txt.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || []) {
    if (
      !demo.has(ip) ||
      (![
        'testes.cjs',
        'seguranca.cjs',
        'teste-rtsp.cjs',
        'teste-seguranca.cjs',
      ].includes(nome) &&
        ip !== '127.0.0.1')
    )
      recusar()
  }
  if (nome === 'camera.exemplo.json') {
    const o = JSON.parse(txt)
    if (
      o.ip !== 'PREENCHA_COM_O_IPV4_PRIVADO' ||
      Object.keys(o).some(
        (k) =>
          ![
            'ip',
            'fps',
            'autenticacao',
            'oneDrive',
            'rotacaoLocal',
            'rotacaoOneDrive',
          ].includes(k),
      )
    )
      recusar()
  }
}
function arvore(ref) {
  const records = git('ls-tree', '-rz', ref).split('\0').filter(Boolean)
  for (const record of records) {
    const m = /^100644 blob ([0-9a-f]+)\t([^\n]+)$/.exec(record)
    if (!m || !arquivos.has(m[2]) || +git('cat-file', '-s', m[1]) > 256 * 1024)
      recusar()
    try {
      conferir(m[2], git('cat-file', 'blob', m[1]))
    } catch {
      console.error('Confira', m[2])
      recusar()
    }
  }
  return records.length
}
function instalar() {
  const dir = git('rev-parse', '--git-path', 'hooks').trim()
  const hooks = path.resolve(__dirname, dir)
  if (hooks !== path.join(__dirname, '.git', 'hooks'))
    throw Error('Hooks personalizados')
  fs.mkdirSync(hooks, { recursive: true })
  for (const [nome, modo] of [
    ['pre-commit', 'indice'],
    ['pre-push', 'envio'],
  ]) {
    const file = path.join(hooks, nome)
    const script = '#!/bin/sh\nexec node seguranca.cjs ' + modo + '\n'
    if (fs.existsSync(file)) {
      if (fs.readFileSync(file, 'utf8') !== script) recusar()
    } else fs.writeFileSync(file, script, { flag: 'wx', mode: 0o755 })
  }
  console.log('Verificações de commit e push instaladas neste clone.')
}
function executar(modo) {
  if (modo === 'instalar') return instalar()
  if (modo === 'indice') {
    console.log(
      'Arquivos revisados no índice:',
      arvore(git('write-tree').trim()),
    )
    return
  }
  if (modo !== 'envio') recusar()
  const vistos = new Set()
  for (const line of fs
    .readFileSync(0, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)) {
    const [local, sha, remote] = line.split(' ')
    if (/^0+$/.test(sha)) continue
    if (
      !remote.startsWith('refs/heads/') ||
      !local ||
      !/^[0-9a-f]{40,64}$/.test(sha)
    )
      recusar()
    for (const commit of git('rev-list', sha).trim().split('\n')) {
      if (vistos.has(commit)) continue
      vistos.add(commit)
      const [autor, editor, ...mensagem] = git(
        'show',
        '-s',
        '--format=%ae%n%ce%n%B',
        commit,
      ).split('\n')
      if (
        [autor, editor].some(
          (email) =>
            !/@(?:users\.noreply\.github\.com|github\.com)$/.test(email),
        )
      )
        recusar()
      conferir('README.md', mensagem.join('\n'))
      arvore(commit)
    }
  }
  console.log('Histórico revisado:', vistos.size)
}
module.exports = { conferir, arvore }
if (require.main === module)
  try {
    executar(process.argv[2])
  } catch {
    console.error(
      'Operação bloqueada. Confira os arquivos permitidos, dados sensíveis, hooks e o e-mail noreply do GitHub.',
    )
    process.exitCode = 1
  }
