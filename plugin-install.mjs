import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import './plugin-pack.mjs'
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
