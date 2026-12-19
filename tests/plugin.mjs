import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { once } from 'node:events'
const cp = spawn('codex.exe', ['app-server', '--stdio'], {
  windowsHide: true,
  stdio: ['pipe', 'pipe', 'ignore'],
})
const pending = new Map()
const send = (method, params, id) => cp.stdin.write(JSON.stringify({ method, params, id }) + '\n')
let seq = 0
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    send(method, params, id)
  })
}
createInterface({ input: cp.stdout }).on('line', (line) => {
  const { id, error, result } = JSON.parse(line)
  if (!pending.has(id)) return
  if (error) pending.get(id).reject(Error(error.message))
  else pending.get(id).resolve(result)
  pending.delete(id)
})
const timer = setTimeout(() => {
  cp.kill()
  process.exit(2)
}, 90000)
try {
  await call('initialize', { clientInfo: { name: 'orbit_probe', version: '0.1.0' } })
  send('initialized', {})
  const { data } = await call('mcpServerStatus/list', { limit: 100 })
  const match = data.find((a) => a.name.includes('orbit') && a.tools.open_workspace)
  console.log('Orbit MCP', match?.name, match && Object.keys(match.tools))
  const skills = await call('skills/list', { cwds: [process.cwd()] })
  const skill = skills.data
    .flatMap((x) => x.skills)
    .find((a) => a.name === 'orbit' || a.name.endsWith(':orbit'))
  console.log('Orbit skill', skill?.name, skill?.path)
  assert.ok(match?.tools.query_memory && skill)
  const hooks = await call('hooks/list', { cwds: [process.cwd()] }).catch((e) => ({ error: e.message }))
  const registrations =
    hooks.data?.flatMap((x) => x.hooks).filter((x) => /orbit/i.test(JSON.stringify(x))) || []
  console.log(
    '注册事件',
    registrations.map((h) => [h.eventName, h.enabled, h.trustStatus]),
  )
  assert.ok(
    ['sessionStart', 'userPromptSubmit', 'subagentStart'].every((event) =>
      registrations.some((h) => h.eventName === event && h.enabled),
    ),
  )
  const hookInfo = JSON.stringify(hooks)
  console.log(
    'Orbit hooks discovered',
    /orbit/i.test(hookInfo),
    hooks.error || '',
    Object.keys(hooks.data?.[0] || {}),
  )
  const { thread } = await call('thread/start', {
    cwd: process.cwd(),
    ephemeral: true,
    sandbox: 'read-only',
    approvalPolicy: 'never',
  })
  const result = await call('mcpServer/tool/call', {
    threadId: thread.id,
    server: match.name,
    tool: 'query_memory',
    arguments: { cwd: process.cwd(), selected: true, budget: 0 },
  })
  assert.equal(JSON.parse(result.content[0].text).bytes, 0)
  console.log('MCP query_memory OK')
  if (process.argv.includes('--open')) {
    const threadId = process.env.CODEX_THREAD_ID
    assert.ok(threadId)
    const opened = await call('mcpServer/tool/call', {
      threadId: thread.id,
      server: match.name,
      tool: 'open_workspace',
      arguments: { cwd: process.cwd(), threadId },
    })
    const { origin, hash } = new URL(opened.content[0].text)
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
    const socket = new WebSocket(origin.replace('http:', 'ws:') + '/stream', hash.slice(1), { origin })
    try {
      const snapshot = JSON.parse(
        (await once(socket, 'message', { signal: AbortSignal.timeout(8000) }))[0],
      )
      assert.ok(snapshot.active === threadId)
      if (snapshot.mode === 'follow') assert.equal(snapshot.id, threadId)
      assert.ok((await fetch(origin)).ok)
      console.log(
        'MCP open_workspace OK',
        snapshot.mode,
        'threads',
        snapshot.threads.length,
        'matched',
        snapshot.active === threadId,
      )
    } finally {
      socket.terminate()
    }
  }
} finally {
  clearTimeout(timer)
  cp.stdin.end()
}
