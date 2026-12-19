import { spawn, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'

export class Codex extends EventEmitter {
  pending = new Map()
  seq = 0
  async connect() {
    const bin = join(process.env.APPDATA || '', 'npm/node_modules/@openai/codex/bin/codex.js')
    const args = [
      'app-server',
      '--stdio',
      '-c',
      'features.multi_agent=false',
      '-c',
      'features.hooks=false',
    ]
    const npm = existsSync(bin) && !process.env.ORBIT_CODEX
    const env = { ...process.env }
    for (const key of Object.keys(env))
      if (key.startsWith('CODEX_') && key !== 'CODEX_HOME') delete env[key]
    if (process.platform === 'win32' && !env.HTTPS_PROXY && !env.https_proxy) {
      try {
        const settings = execFileSync(
          'reg',
          ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
          { windowsHide: true, encoding: 'utf8' },
        )
        const address = settings.match(/ProxyServer\s+REG_SZ\s+((?:127\.0\.0\.1|localhost):\d+)\s/)?.[1]
        if (address && /ProxyEnable\s+REG_DWORD\s+0x1\s/.test(settings))
          env.HTTPS_PROXY = 'http://' + address
      } catch {}
    }
    args.push('-c', 'features.plugins=false', '-c', 'features.apps=false')
    args.push('-c', 'mcp_servers={}')
    const cp = (this.child = spawn(
      npm ? process.execPath : process.env.ORBIT_CODEX || 'codex',
      npm ? [bin, ...args] : args,
      { windowsHide: true, env, stdio: 'pipe' },
    ))
    let last = ''
    cp.stderr.on('data', (b) => (last = (last + b).slice(-500)))
    const fail = (err) => {
      if (this.dead) return
      this.dead = true
      for (const p of this.pending.values()) p.reject(err)
      this.pending.clear()
      this.emit('lost', err.message)
    }
    cp.on('error', fail)
    cp.stdin.on('error', fail)
    cp.on('close', (code) => fail(new Error('Codex 连接关闭 ' + code + ' ' + last)))
    createInterface({ input: cp.stdout }).on('line', (line) => {
      let m
      try {
        m = JSON.parse(line)
      } catch {
        return
      }
      if (m.method) this.emit('event', m)
      else if (this.pending.has(m.id)) {
        const p = this.pending.get(m.id)
        this.pending.delete(m.id)
        if (m.error) p.reject(new Error(m.error.message))
        else p.resolve(m.result)
      }
    })
    await this.call('initialize', {
      clientInfo: { name: 'orbit_console', title: 'Orbit', version: '0.1.0' },
    })
    this.send({ method: 'initialized' })
    const { data } = await this.call('model/list', {})
    this.model = process.env.ORBIT_MODEL || data.find((x) => x.isDefault)?.model
  }
  send(m) {
    this.child.stdin.write(JSON.stringify(m) + '\n')
  }
  call(method, params) {
    if (this.dead) return Promise.reject(new Error('Codex 已断开'))
    return new Promise((resolve, reject) => {
      const id = ++this.seq
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(method + ' 响应超时'))
      }, 60000)
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer)
          resolve(v)
        },
        reject: (e) => {
          clearTimeout(timer)
          reject(e)
        },
      })
      this.send({ id, method, params })
    })
  }
  async thread(cwd, write = false) {
    const { thread } = await this.call('thread/start', {
      cwd,
      model: this.model,
      approvalPolicy: 'on-request',
      sandbox: write ? 'workspace-write' : 'read-only',
      config: { model_reasoning_effort: 'low' },
      developerInstructions:
        '你是 Orbit 项目工作台中的执行者。只按给定任务工作，不要委派，不使用外部连接器、插件或修改项目外文件，不执行破坏性命令。中文汇报可验证结果。',
    })
    return thread.id
  }
  start(threadId, text, outputSchema) {
    return this.call('turn/start', { threadId, input: [{ type: 'text', text }], outputSchema })
  }
  interrupt(threadId, turnId) {
    return this.call('turn/interrupt', { threadId, turnId })
  }
  steer(threadId, expectedTurnId, text) {
    return this.call('turn/steer', { threadId, expectedTurnId, input: [{ type: 'text', text }] })
  }
  close() {
    this.child?.stdin.end()
  }
}
