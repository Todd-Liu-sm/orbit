import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, extname } from 'node:path'
import { WebSocketServer } from '../vendor/ws/wrapper.mjs'
import { index, collect, route, clean, follow } from './native.mjs'
import { remember, previewImage } from './project.mjs'
import { get, put, logs, edit, home, memory, documentPath } from './store.mjs'
import { analyse } from './providers.mjs'
const token =
    process.env.ORBIT_RESUME_PID &&
    JSON.parse(readFileSync(join(home, 'endpoint.json'))).pid === Number(process.env.ORBIT_RESUME_PID)
      ? JSON.parse(readFileSync(join(home, 'endpoint.json'))).token
      : randomBytes(28).toString('hex'),
  sockets = new WebSocketServer({ noServer: true, maxPayload: 512 })
let secret = '',
  origin,
  active = '',
  lastRoute = route(),
  stamp = 0,
  lastPayload = '',
  workspace = '',
  idle = 0
function snapshot() {
  const rows = index(),
    launch = get('launch', { cwd: process.cwd(), time: 1 }),
    hint = get('focus', {}),
    current = route()
  const row = (id) => rows.find((t) => t.id === id)
  if (launch.time > stamp) {
    workspace = launch.cwd
    stamp = launch.time
    active = follow(rows, launch.id, null, current, workspace)
    lastRoute = current || lastRoute
  }
  if (hint.time > stamp && row(hint.id) && !row(hint.id).parent) {
    stamp = hint.time
    active = hint.id
  }
  if (current && current !== lastRoute && row(current) && !row(current).parent) active = current
  lastRoute = current || lastRoute
  const prefs = get('prefs', {}),
    mode = prefs.mode || 'follow'
  const id = mode === 'follow' || mode === 'global' ? active : prefs.lock
  const cwd =
    mode === 'project' ? prefs.projectCwd || row(id)?.cwd || workspace : row(id)?.cwd || workspace
  const notes = memory(cwd),
    key = clean(cwd)
  const threads = collect(rows, mode === 'project' ? '' : id, mode, cwd)
  const pulses = logs('agents', 200)
  for (const t of [...threads]) {
    for (const e of logs('compact:' + t.id))
      if (!t.events.some((x) => x.kind === 'compact' && Math.abs(e.time - x.time) < 5000))
        t.events = [...t.events, { kind: 'compact', time: e.time, text: '压缩后恢复点' }].sort(
          (a, b) => a.time - b.time,
        )
    for (const p of pulses.filter((p) => p.id === t.id && p.child)) {
      const child = threads.find((x) => x.id === p.child)
      if (child) {
        // 钩子的 session_id 可能是根会话，不能覆盖原生直接父线程。
        child.parent ||= t.id
        continue
      }
      const real = rows.find((x) => x.id === p.child)
      if (real) {
        const [sub] = collect(rows, real.id, 'thread', cwd)
        threads.push({ ...sub, parent: sub.parent || t.id })
        continue
      }
      threads.push({
        id: p.child,
        parent: t.id,
        nick: p.role,
        title: p.role || '子 Agent',
        cwd: t.cwd,
        state: p.name === 'SubagentStart' ? 'unknown' : 'done',
        events: pulses
          .filter((x) => x.child === p.child)
          .reverse()
          .map((x) => ({
            time: x.time,
            kind: x.name === 'SubagentStart' ? 'start' : 'done',
            text: x.name,
          })),
        usage: [],
        files: [],
      })
    }
  }
  return {
    threads,
    rows: rows.map(({ id, title, cwd, parent, updated }) => ({ id, title, cwd, parent, updated })),
    id,
    cwd,
    mode,
    active,
    prefs,
    notes,
    documentPath: documentPath(cwd),
    topic: get('topic:' + key, ''),
    selected: get('selected:' + key, []),
    history: logs('history:' + key),
    recalls: logs('recall:' + key),
    hasKey: !!secret,
  }
}
function poll() {
  if (!sockets.clients.size) {
    if (++idle > 2400) process.exit(0)
    return
  }
  idle = 0
  try {
    const data = JSON.stringify(snapshot())
    for (const ws of sockets.clients)
      if (ws.readyState === 1 && !ws.bufferedAmount && (!ws.ready || lastPayload !== data)) {
        ws.send(data)
        ws.ready = true
      } else if (ws.bufferedAmount) ws.ready = false
    lastPayload = data
  } catch (e) {
    console.warn(e.message)
  }
}
async function update(body) {
  const { type, cwd, data } = body
  if (type === 'prefs') {
    const prefs = get('prefs', {})
    if (
      (data.endpoint !== undefined && data.endpoint !== prefs.endpoint) ||
      (data.engine !== undefined && data.engine !== prefs.engine)
    )
      secret = ''
    put('prefs', { ...prefs, ...data })
  } else if (type === 'key') secret = String(data)
  else {
    const current = snapshot()
    if (type === 'image')
      return previewImage(
        current.threads.find((t) => t.id === data.id),
        data.src,
      )
    if (current.cwd !== cwd) throw Error('观察对象已变化，请重新确认')
    if (type === 'summary')
      remember(
        current.threads.find((t) => t.id === data.id),
        cwd,
      )
    else if (type === 'memory') edit(cwd, data)
    else if (type === 'selected') put('selected:' + clean(cwd), data)
    else if (type === 'topic') put('topic:' + clean(cwd), data)
    else if (type === 'analyse') return { text: await analyse(current.prefs, secret, data, cwd) }
    else throw Error('仅支持观察设置与记忆维护')
  }
  poll()
  return { ok: true }
}
const server = createServer(async (req, res) => {
  if ('http://' + req.headers.host !== origin) return res.writeHead(403).end()
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self';img-src 'self' data: blob:;script-src 'self' 'unsafe-inline';style-src 'self' 'unsafe-inline';frame-src 'self' blob:;connect-src 'self' " +
      origin.replace('http:', 'ws:') +
      ";frame-ancestors 'self'",
  )
  if (req.url === '/ping') return res.end(createHash('sha256').update(token).digest('hex'))
  if (req.url === '/settings') {
    if (
      req.method !== 'POST' ||
      req.headers.origin !== origin ||
      req.headers.authorization !== 'Bearer ' + token
    )
      return res.writeHead(403).end()
    res.setHeader('Content-Type', 'application/json')
    try {
      req.setEncoding('utf8')
      let raw = ''
      for await (const b of req) {
        raw += b
        if (raw.length > 4000000) throw Error('扩展包过大')
      }
      res.end(JSON.stringify(await update(JSON.parse(raw))))
    } catch (e) {
      res.writeHead(400).end(JSON.stringify({ error: e.message }))
    }
    return
  }
  try {
    const file = req.url === '/' ? 'index.html' : req.url.slice(1)
    if (!/^(index\.html|assets\/[\w.-]+|orbit\.svg)$/.test(file)) throw Error()
    const data = readFileSync(new URL('../web/' + file, import.meta.url))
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
server.on('upgrade', (req, socket, head) => {
  if (
    'http://' + req.headers.host !== origin ||
    req.headers.origin !== origin ||
    req.url !== '/stream' ||
    req.headers['sec-websocket-protocol'] !== token
  )
    return socket.destroy()
  sockets.handleUpgrade(req, socket, head, (ws) => {
    ws.on('error', () => ws.terminate())
    poll()
  })
})
server.listen(Number(process.env.ORBIT_PORT || 0), '127.0.0.1', () => {
  const { port } = server.address()
  origin = 'http://127.0.0.1:' + port
  writeFileSync(join(home, 'endpoint.json'), JSON.stringify({ port, token, pid: process.pid }), {
    mode: 0o600,
  })
  console.log(origin + '/#' + token)
  setInterval(poll, 1500)
})
