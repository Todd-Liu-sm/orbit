import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const root = 'market/orbit'
const write = (path, data) => writeFileSync(root + '/' + path, JSON.stringify(data, null, 2) + '\n')
function copy(src, dest = src) {
  mkdirSync(dirname(root + '/' + dest), { recursive: true })
  writeFileSync(root + '/' + dest, readFileSync(src))
}
if (!readFileSync('dist/index.html', 'utf8').includes('/assets/')) throw Error('请先构建网页')
mkdirSync(root + '/hooks', { recursive: true })
copy('plugin/skills/orbit/SKILL.md', 'skills/orbit/SKILL.md')
copy('plugin/.codex-plugin/plugin.json', '.codex-plugin/plugin.json')
for (const name of readdirSync('observer').filter(name => name.endsWith('.mjs')))
  copy('observer/' + name)
copy('server/codex.mjs')
copy('dist/index.html', 'web/index.html')
copy('dist/orbit.svg', 'web/orbit.svg')
// 仅清除旧构建的带哈希资源。
const assets = readdirSync('dist/assets')
for (const name of assets) copy('dist/assets/' + name, 'web/assets/' + name)
for (const name of readdirSync(root + '/web/assets')) {
  if (/^index-[\w-]+\.(js|css)$/.test(name) && !assets.includes(name))
    unlinkSync(root + '/web/assets/' + name)
}
const modules = readdirSync('node_modules/ws/lib').map(name => 'lib/' + name)
for (const file of [...modules, 'wrapper.mjs', 'LICENSE', 'package.json'])
  copy('node_modules/ws/' + file, 'vendor/ws/' + file)
const host = readFileSync('observer/host.mjs', 'utf8')
  .replace("from 'ws'", "from '../vendor/ws/wrapper.mjs'")
  .replace('../dist/', '../web/')
writeFileSync(root + '/observer/host.mjs', host)
write('.mcp.json', {
  mcpServers: { orbit: { command: 'node', args: ['${PLUGIN_ROOT}/observer/mcp.mjs'] } },
})
const hooks = Object.fromEntries(
  ['SessionStart', 'SubagentStart', 'UserPromptSubmit'].map((event) => [
    event,
    [{ hooks: [{ type: 'command', command: 'node "${PLUGIN_ROOT}/observer/hooks.mjs"', timeout: 5 }] }],
  ]),
)
write('hooks/hooks.json', { hooks })

// 随预构建网页分发生产依赖的版权声明。
const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'))
const notices = []
for (const [dir, pkg] of Object.entries(packages)) {
  if (!dir || pkg.dev || pkg.optional) continue
  const license = readdirSync(dir).find(name => /^licen[cs]e(\.(md|txt))?$/i.test(name))
  const body = license ? readFileSync(dir + '/' + license, 'utf8') : pkg.license
  notices.push(dir.slice('node_modules/'.length) + ' ' + pkg.version + '\n' + body.trim())
}
writeFileSync(root + '/THIRD_PARTY.txt', notices.join('\n\n').replace(/[ \t]+$/gm, '') + '\n')
