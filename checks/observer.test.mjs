import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { WebSocket } from 'ws'
import { rules, adapterRows, packet, metrics, state } from '../ui/core.ts'
const root = mkdtempSync(join(tmpdir(), 'orbit-fixture-'))
process.env.ORBIT_HOME = join(root, 'orbit')
process.env.CODEX_HOME = root
const { empty, parse, index, collect, follow, clean, readThread } =
  await import('../observer/native.mjs')
const { put, memory, recall, edit, get, logs } = await import('../observer/store.mjs')
const { analyse } = await import('../observer/providers.mjs')
const { open } = await import('../observer/open.mjs')
const cwd = process.cwd(),
  other = root
const msg = (type, p = {}, ms = 10000) => ({
  type: 'event_msg',
  timestamp: new Date(ms).toISOString(),
  payload: { type, ...p },
})
const line = (obj) => JSON.stringify(obj) + '\n'
const data = join(root, 'sessions')
mkdirSync(data)
const path = (id) => join(data, id + '.jsonl')
const db = new DatabaseSync(join(root, 'state_5.sqlite'))
db.exec(
  'create table threads(id,title,cwd,model,reasoning_effort,updated_at_ms,tokens_used,agent_nickname,agent_role,rollout_path,source,archived);create table thread_spawn_edges(parent_thread_id,child_thread_id);',
)
for (const id of ['root', 'other', 'second', 'sub', 'nested']) {
  db.prepare('insert into threads values(?,?,?,?,?,?,?,?,?,?,?,0)').run(
    id,
    id,
    id === 'other' ? other : cwd,
    'fake',
    'medium',
    1,
    30,
    id,
    'worker',
    path(id),
    'cli',
  )
  writeFileSync(path(id), line(msg('task_started', { turn_id: id })))
}
db.exec("insert into thread_spawn_edges values('root','sub'),('sub','nested')")
db.close()
test('会话绑定只跟随可信信号，递归关联子线程，隔离项目', () => {
  const rows = index()
  assert.equal(follow(rows, '', null, null, cwd), '')
  assert.equal(follow(rows, 'other', null, null, cwd), '')
  assert.equal(follow(rows, 'root', null, 'second', cwd), 'root')
  assert.equal(follow(rows, 'root', 'root', 'second', cwd), 'second')
  assert.deepEqual(
    collect(rows, 'root', 'thread', cwd)
      .map((a) => a.id)
      .sort(),
    ['nested', 'root', 'sub'],
  )
  assert.equal(collect(rows, 'root', 'project', cwd).length, 4)
  assert.equal(collect(rows, 'root', 'global', cwd).length, 5)
})
test('分段写入、多字节字符、损坏行和越界文件', () => {
  const t = index().find((t) => t.id === 'second')
  const b = Buffer.from(line(msg('agent_message', { message: '写入中文' })))
  appendFileSync(t.path, b.subarray(0, -6))
  assert.equal(readThread(t).events.length, 1)
  appendFileSync(t.path, b.subarray(-6))
  appendFileSync(t.path, 'broken\n')
  assert.equal(readThread(t).events.at(-1).text, '写入中文')
  assert.equal(readThread(t).events.length, 2)
  assert.equal(readThread(t).warnings, 1)
  const outside = join(root, 'outside.jsonl')
  writeFileSync(outside, '{}')
  assert.ok(readThread({ ...t, path: outside }).unavailable)
})
test('原生问答可追溯到决策候选，仅接收已经确认的回答', () => {
  const t = empty()
  const questions = [{ question: '选择展示方式', answer: '侧栏' }]
  parse(t, { type: 'retained_context', payload: { type: 'draft', questions } })
  assert.equal(t.events.length, 0)
  parse(t, { type: 'retained_context', payload: { type: 'verified_answer', questions } })
  assert.equal(rules(t, []).candidates[0].text, '选择展示方式 → 侧栏')
})
test('隐藏推理及密钥、压缩双记录去重，核对保留记录与约束偏移', () => {
  const t = empty()
  parse(t, msg('task_started', { turn_id: 'a' }))
  parse(t, msg('user_message', { message: '禁止自动发信' }))
  parse(t, msg('item_completed', { item: { type: 'Reasoning', text: 'private' } }))
  parse(
    t,
    msg('item_completed', {
      item: {
        type: 'CommandExecution',
        command: ['pwsh.exe', '-Command', 'Get-Content token=secret123'],
      },
    }),
  )
  parse(t, {
    type: 'compacted',
    timestamp: new Date(20000).toISOString(),
    payload: {
      retained_context: { user_messages: [{ turn_id: 'a', complete: true, text: '禁止自动发信' }] },
    },
  })
  parse(t, msg('item_completed', { item: { type: 'ContextCompaction' } }, 20020))
  parse(t, msg('agent_message', { message: '准备自动发信' }, 25000))
  assert.doesNotMatch(JSON.stringify(t), /private|secret123/)
  assert.equal(t.events.filter((e) => e.kind === 'compact').length, 1)
  assert.deepEqual(
    rules(t, [{ pin: true, text: '离线运行' }]).alerts.map((a) => a.title),
    ['检测到上下文压缩', '压缩后尚未重申', '可能偏离约束'],
  )
  assert.equal(state(t, 650001), 'unknown')
  parse(t, msg('turn_aborted'))
  assert.equal(t.state, 'paused')
})
test('只在有效样本上估算与预测，压缩后重新采样', () => {
  const t = empty()
  const usage = { input_tokens: 50, cached_input_tokens: 30, output_tokens: 10, total_tokens: 60 }
  parse(t, { type: 'token_usage_record', payload: { thread_token_usage: usage } })
  for (let i = 0; i < 3; i++)
    parse(
      t,
      msg(
        'token_count',
        {
          info: {
            total_token_usage: { ...usage, total_tokens: 60 + i },
            last_token_usage: { input_tokens: 10 + i * 2 },
            model_context_window: 100,
          },
          rate_limits: { primary: { used_percent: 37 } },
        },
        10000 + i * 1000,
      ),
    )
  assert.equal(t.usage.length, 3)
  assert.equal(t.limits.primary.used_percent, 37)
  assert.equal(metrics(t, {}).cost, null)
  const m = metrics(t, { inputPrice: 2, cachePrice: 0, outputPrice: 5 })
  assert.equal(m.cost, 90 / 1e6)
  assert.equal(m.eta, 43000)
  parse(t, msg('context_compacted', {}, 15000))
  assert.equal(metrics(t, {}).eta, 0)
})
test('只向扩展提供事件元数据，导入拒绝畸形记录', () => {
  const a = adapterRows([{ title: '私有标题', events: [{ kind: 'user', time: 1, text: '私有要求' }] }])
  assert.doesNotMatch(JSON.stringify(packet(a)), /私有/)
  assert.throws(() => adapterRows([{ events: [{ kind: 'bad' }] }]))
})
const run = (script, input) =>
  execFileSync(process.execPath, ['observer/' + script + '.mjs'], {
    input,
    windowsHide: true,
    encoding: 'utf8',
    env: { ...process.env, NODE_NO_WARNINGS: '1' },
  })
test('工作区记忆、手动 MCP、恢复预算与压缩钩子', () => {
  edit(cwd, { text: '本地优先', tag: '约束', pin: true })
  const id = memory(cwd)[0].id
  edit(cwd, { text: '蓝色界面', tag: '目标' })
  const id2 = memory(cwd)[0].id
  assert.equal(memory(other).length, 0)
  assert.equal(recall(cwd, { budget: 8 }).text, '')
  assert.deepEqual(recall(cwd, { query: '无关' }).used, [id])
  const hook = line({ cwd, session_id: 'root', hook_event_name: 'SessionStart', source: 'compact' })
  assert.equal(run('hooks', hook), '')
  put('prefs', { auto: true, budget: 320 })
  assert.equal(recall(cwd, { budget: 9000 }).limit, 320)
  assert.match(JSON.parse(run('hooks', hook)).hookSpecificOutput.additionalContext, /本地优先/)
  put('selected:' + clean(cwd), [id2])
  const result = run(
    'mcp',
    line({ id: 1, method: 'tools/list' }) +
      line({
        id: 2,
        method: 'tools/call',
        params: { name: 'query_memory', arguments: { cwd, selected: true } },
      }),
  )
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x).result)
  assert.deepEqual(
    result[0].tools.map((x) => x.name),
    ['open_workspace', 'query_memory'],
  )
  assert.deepEqual(JSON.parse(result[1].content[0].text).used, [id2])
  edit(cwd, { id: id2, text: '蓝色', tag: '目标' })
  edit(cwd, { id: id2, remove: true })
  assert.deepEqual(get('selected:' + clean(cwd)), [])
  assert.equal(logs('history:' + clean(cwd))[0].note.text, '蓝色')
})
test('本地分析只向用户配置的本机地址发送预览', async () => {
  const server = createServer(async (req, res) => {
    let s = ''
    for await (const b of req) s += b
    assert.match(JSON.parse(s).messages[0].content, /本机测试/)
    res.end(JSON.stringify({ message: { content: '已核对' } }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const config = {
      engine: 'local',
      endpoint: 'http://127.0.0.1:' + server.address().port,
      model: 'stub',
    }
    assert.equal(await analyse(config, '', '本机测试', cwd), '已核对')
    await assert.rejects(analyse({ ...config, endpoint: 'https://example.com' }, '', '', cwd), /回环/)
  } finally {
    server.close()
  }
})
test('本机服务复用、授权、无派工操作，WebSocket 增量与锁定', { timeout: 15000 }, async () => {
  const { log } = await import('../observer/store.mjs')
  log('agents', { id: 'root', child: 'nested', name: 'SubagentStart' })
  const url = await open(cwd, 'root'),
    { origin, hash } = new URL(url)
  const info = JSON.parse(readFileSync(join(process.env.ORBIT_HOME, 'endpoint.json')))
  const ws = new WebSocket(origin.replace('http:', 'ws:') + '/stream', hash.slice(1), { origin })
  const next = async () =>
    JSON.parse((await once(ws, 'message', { signal: AbortSignal.timeout(5500) }))[0])
  const post = (type, data, auth = hash.slice(1)) =>
    fetch(origin + '/settings', {
      method: 'POST',
      headers: { origin, Authorization: 'Bearer ' + auth },
      body: JSON.stringify({ type, data, cwd }),
    })
  try {
    const first = await next()
    assert.equal(first.id, 'root')
    assert.equal(first.threads.length, 3)
    assert.equal(first.threads.find((t) => t.id === 'nested').parent, 'sub')
    assert.equal((await post('prefs', {}, 'wrong')).status, 403)
    assert.equal((await post('execute', {})).status, 400)
    assert.equal((await fetch(origin + '/api/execute')).status, 404)
    const pending = next()
    appendFileSync(path('sub'), line(msg('task_complete')))
    assert.equal((await pending).threads.find((a) => a.id === 'sub').state, 'done')
    const locked = next()
    await post('prefs', { mode: 'thread', lock: 'second' })
    assert.equal((await locked).id, 'second')
    const changed = next()
    assert.equal(await open(cwd, 'root'), url)
    put('focus', { time: Date.now() + 50, id: 'other' })
    const s = await changed
    assert.equal(s.id, 'second')
    assert.equal(s.active, 'other')
  } finally {
    ws.terminate()
    if (info.token === hash.slice(1)) process.kill(info.pid)
  }
})
