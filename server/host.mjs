import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, extname } from 'node:path'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { WebSocketServer } from 'ws'
import { paths } from './paths.mjs'
import { Engine, fresh } from './engine.mjs'
const { cwd, home, endpoint, port } = paths(process.argv[2] || process.cwd())
const host = '127.0.0.1:' + port,
  origin = 'http://' + host
const token = randomBytes(28).toString('hex')
const url = origin + '/#' + token
const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 })
let engine
const notify = (title, body) => {
  if (process.platform !== 'win32' || process.env.ORBIT_SILENT) return
  const script =
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Windows.Forms; $n=New-Object System.Windows.Forms.NotifyIcon; $n.Icon=[Drawing.SystemIcons]::Information; $n.Visible=$true; $n.ShowBalloonTip(8000,$env:ORBIT_TITLE,$env:ORBIT_BODY,[Windows.Forms.ToolTipIcon]::Info); Start-Sleep -Seconds 10; $n.Dispose()"
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    stdio: 'ignore',
    env: { ...process.env, ORBIT_TITLE: 'Orbit · ' + title, ORBIT_BODY: body.slice(0, 140) },
  })
    .on('error', console.warn)
    .unref()
}
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://" +
      host +
      "; frame-ancestors 'self'",
  )
  if (req.headers.host !== host) return res.writeHead(403).end()
  if (req.url === '/action') {
    if (
      req.method !== 'POST' ||
      req.headers.origin !== origin ||
      req.headers.authorization !== 'Bearer ' + token
    )
      return res.writeHead(403).end()
    try {
      let data = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        data += chunk
        if (data.length > 256000) throw Error('内容过长')
      }
      const body = JSON.parse(data)
      if (body.type === 'exit') {
        if (engine.jobs.size) throw Error('请先暂停执行中的任务，并等待中断确认')
        engine.s.hold = engine.s.tasks.some((t) => t.status === 'ready') || engine.s.hold
        engine.save(engine.s)
        engine.c?.close()
        res.end('ok', () => process.exit(0))
        return
      }
      const result = await engine.action(body)
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify(result || { ok: true, requestId: body.requestId, version: engine.s.version }))
    } catch (e) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.writeHead(e.status || 400).end(JSON.stringify({
        ok: false,
        requestId: e.requestId,
        error: { code: e.code || 'INVALID_REQUEST', message: e.message, retryable: !!e.retryable },
        version: engine.s.version,
      }))
    }
    return
  }
  if (req.url === '/ping') return res.end('orbit:' + createHashOfToken())
  try {
    const file = req.url === '/' ? 'index.html' : req.url.slice(1)
    if (!/^(index\.html|assets\/[\w.-]+|orbit\.svg)$/.test(file)) throw Error()
    const data = readFileSync(new URL('../dist/' + file, import.meta.url))
    res.setHeader(
      'Content-Type',
      { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html' }[
        extname(file)
      ] + '; charset=utf-8',
    )
    res.end(data)
  } catch {
    res.writeHead(404).end()
  }
})
function createHashOfToken() {
  return createHash('sha256').update(token).digest('hex')
}
server.on('upgrade', (req, socket, head) => {
  if (
    req.headers.host !== host ||
    req.headers.origin !== origin ||
    req.url !== '/stream' ||
    req.headers['sec-websocket-protocol'] !== token
  )
    return socket.destroy()
  sockets.handleUpgrade(req, socket, head, (ws) => {
    ws.on('error', () => ws.terminate())
    ws.send(JSON.stringify(engine.s))
  })
})
server.listen(port, '127.0.0.1', () => {
  const db = new DatabaseSync(join(home, 'orbit.sqlite'))
  db.exec('CREATE TABLE IF NOT EXISTS project(id INTEGER PRIMARY KEY, data TEXT)')
  const insert = db.prepare('INSERT OR REPLACE INTO project VALUES(1,?)')
  const state =
    JSON.parse(db.prepare('SELECT data FROM project WHERE id=1').get()?.data || 'null') || fresh(cwd)
  const save = (s) => {
    const data = JSON.stringify(s)
    insert.run(data)
    for (const ws of sockets.clients) if (ws.readyState === 1) ws.send(data)
  }
  engine = new Engine(state, save, notify)
  save(state)
  writeFileSync(endpoint, JSON.stringify({ url, pid: process.pid }), { mode: 0o600 })
  console.log(url)
  engine.tick()
  // 页面关闭时保留运行中的任务。空闲进程释放 Codex 连接，下次派工重新建立。
  let idle = 0
  setInterval(() => {
    if (engine.jobs.size) {
      idle = 0
      return
    }
    idle++
    if (idle >= 3 && engine.c && !engine.c.dead) engine.c.close()
    if (idle >= 60 && !sockets.clients.size) process.exit(0)
  }, 60000).unref()
})
