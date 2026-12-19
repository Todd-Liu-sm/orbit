import { writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
if (!existsSync('dist/index.html')) throw Error('请先运行 npm run build')
const mcpServers = { orbit: { command: process.execPath, args: [resolve('observer/mcp.mjs')] } }
writeFileSync('plugin/.mcp.json', JSON.stringify({ mcpServers }, null, 2))
mkdirSync('plugin/hooks', { recursive: true })
const hooks = Object.fromEntries(
  ['SessionStart', 'SubagentStart', 'UserPromptSubmit'].map((event) => [
    event,
    [
      {
        hooks: [
          {
            type: 'command',
            command: 'node "' + resolve('observer/hooks.mjs').replaceAll('\\', '/') + '"',
            timeout: 5,
          },
        ],
      },
    ],
  ]),
)
writeFileSync('plugin/hooks/hooks.json', JSON.stringify({ hooks }, null, 2))
const cli = resolve(process.env.APPDATA || '.', 'npm/node_modules/@openai/codex/bin/codex.js')
function run(...args) {
  return execFileSync(
    existsSync(cli) ? process.execPath : 'codex',
    [...(existsSync(cli) ? [cli] : []), 'plugin', ...args],
    { encoding: 'utf8', windowsHide: true },
  )
}
if (!run('marketplace', 'list').includes('orbit-local'))
  console.log(run('marketplace', 'add', process.cwd()))
console.log(run('add', 'orbit@orbit-local'))
