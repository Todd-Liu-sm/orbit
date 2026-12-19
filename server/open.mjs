import { paths } from './paths.mjs'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { resolve } from 'node:path'
export async function open(folder) {
  const { cwd, endpoint, port } = paths(folder)
  const origin = 'http://127.0.0.1:' + port
  async function check() {
    try {
      const { url } = JSON.parse(readFileSync(endpoint, 'utf8'))
      if (!url.startsWith(origin + '/#')) return
      const ping = await fetch(origin + '/ping', { signal: AbortSignal.timeout(900), redirect: 'error' })
      if (
        (await ping.text()) ===
        'orbit:' + createHash('sha256').update(url.split('#')[1]).digest('hex')
      )
        return url
    } catch {}
  }
  const old = await check()
  if (old) return old
  const cp = spawn(process.execPath, [fileURLToPath(new URL('./host.mjs', import.meta.url)), cwd], {
    cwd,
    windowsHide: true,
    detached: true,
    stdio: 'ignore',
  })
  cp.unref()
  for (let n = 0; n < 60; n++) {
    await delay(125)
    const url = await check()
    if (url) return url
  }
  throw Error('启动失败，请用 npm run serve 检查端口 ' + port)
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const url = await open(process.argv[2] || process.cwd())
  console.log(url)
  if (process.platform === 'win32' && !process.env.ORBIT_SILENT)
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
      windowsHide: true,
      stdio: 'ignore',
    }).unref()
}
