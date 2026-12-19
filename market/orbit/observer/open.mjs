import { realpathSync, readFileSync, statSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { home, put } from './store.mjs'
export async function open(folder, threadId) {
  const cwd = realpathSync.native(folder)
  if (!statSync(cwd).isDirectory()) throw Error('工作区必须为目录')
  const req = { cwd, id: threadId || '', time: Date.now() }
  put('launch', req)
  const read = async () => {
    try {
      const { port, token } = JSON.parse(readFileSync(join(home, 'endpoint.json')))
      const url = 'http://127.0.0.1:' + Number(port)
      const ping = await fetch(url + '/ping', { redirect: 'error', signal: AbortSignal.timeout(1200) })
      if ((await ping.text()) === createHash('sha256').update(token).digest('hex'))
        return url + '/#' + token
    } catch {}
  }
  const url = await read()
  if (url) return url
  const child = spawn(process.execPath, [fileURLToPath(new URL('./host.mjs', import.meta.url))], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  })
  child.unref()
  for (let i = 0; i < 50; i++) {
    await wait(150)
    const link = await read()
    if (link) return link
  }
  throw Error('未能连接本机观察服务，请运行 npm run serve 排查')
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  console.log(await open(process.argv[2] || process.cwd(), process.env.CODEX_THREAD_ID))
