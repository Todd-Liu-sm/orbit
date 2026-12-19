import { createHash } from 'node:crypto'
import { realpathSync, statSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
export function paths(folder) {
  const cwd = realpathSync(folder)
  if (!statSync(cwd).isDirectory()) throw Error('工作区不是目录')
  const key = createHash('sha256')
    .update(process.platform === 'win32' ? cwd.toLowerCase() : cwd)
    .digest('hex')
  const home = join(process.env.ORBIT_HOME || join(homedir(), '.orbit-console'), key)
  mkdirSync(home, { recursive: true, mode: 0o700 })
  return {
    cwd,
    home,
    endpoint: join(home, 'session.json'),
    port: 18000 + (parseInt(key.slice(0, 4), 16) % 23000),
  }
}
