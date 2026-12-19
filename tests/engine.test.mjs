import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { EventEmitter } from 'node:events'
import { Engine, fresh } from '../server/engine.mjs'
import { validate, diff } from '../server/plan.mjs'
import { formatElapsed } from '../src/elapsed.ts'
import { reportText } from '../src/report.ts'

const job = (id, owner, write = false, deps = [], gate = false) => ({
  id,
  owner,
  write,
  deps,
  gate,
  title: id,
  goal: '完成 ' + id,
  check: '核对 ' + id,
})
const A = job('a', '开发', true, [], true),
  B = job('b', '研究'),
  C = job('c', '验证', false, ['a']),
  D = job('d', '设计', true)
function rig() {
  const c = new EventEmitter()
  let i = 0
  c.connect = async () => {}
  c.thread = async () => 'thread' + ++i
  c.start = async (threadId) => {
    const turn = { id: 'turn' + threadId }
    c.emit('event', { method: 'turn/started', params: { threadId, turn } })
    return { turn }
  }
  c.call = async () => {}
  c.steer = async () => {}
  c.interrupt = async () => {}
  c.send = (m) => (c.reply = m)
  const s = fresh('D:/Orbit')
  const e = new Engine(
    s,
    () => {},
    () => {},
    () => c,
  )
  const send = async (type, data = {}) => {
    await e.action({ type, version: s.version, ...data })
    await flush()
  }
  const get = (id) => s.tasks.find((t) => t.id === id)
  const finish = async (id, status = 'completed', passed = true) => {
    const threadId = get(id).thread
    const item = {
      type: 'agentMessage',
      text: JSON.stringify({
        passed,
        evidence: '可验证的结果',
        summary: '报告',
        risk: '无',
        next: '继续',
      }),
    }
    c.emit('event', { method: 'item/completed', params: { threadId, item } })
    c.emit('event', { method: 'turn/completed', params: { threadId, turn: { status } } })
    await flush()
  }
  return { s, e, c, send, get, finish }
}
test('拒绝成环、缺失依赖或任务编号重复，计算受影响的下游', () => {
  assert.throws(() => validate([{ ...A, deps: ['c'] }, C]))
  assert.throws(() => validate([C]))
  assert.throws(() => validate([A, A]))
  assert.deepEqual(diff([A, B, C], [{ ...A, goal: '改' }, B, C]), ['a', 'c'])
  assert.deepEqual(diff([], [A, B]), ['a', 'b'])
})
test('对话流按序更新，停止和重试不复制用户消息', async () => {
  const { s, e, c, send } = rig()
  await send('sendMessage', { requestId: 'send-1', text: '第一问' })
  await flush()
  const first = s.conversation.messages[1]
  c.emit('event', {
    method: 'item/agentMessage/delta',
    params: { threadId: 'thread1', delta: '你' },
  })
  c.emit('event', {
    method: 'item/agentMessage/delta',
    params: { threadId: 'thread1', delta: '好' },
  })
  assert.equal(first.content, '你好')
  assert.equal(first.status, 'streaming')
  await send('interruptTurn', { requestId: 'stop-1', turnId: s.conversation.activeTurn.id })
  c.emit('event', {
    method: 'turn/completed',
    params: { threadId: 'thread1', turn: { status: 'interrupted' } },
  })
  assert.equal(first.status, 'interrupted')
  await send('retryMessage', { requestId: 'retry-1', messageId: first.id })
  await flush()
  assert.equal(s.conversation.messages.filter((m) => m.role === 'user').length, 1)
  assert.equal(s.conversation.messages.length, 3)
  assert.equal(s.conversation.messages[2].replyTo, first.id)
  const before = s.conversation.messages.length
  await send('retryMessage', { requestId: 'retry-1', messageId: first.id })
  assert.equal(s.conversation.messages.length, before)
  c.emit('event', {
    method: 'turn/completed',
    params: { threadId: 'thread1', turn: { status: 'failed', error: { message: '模拟失败' } } },
  })
  assert.equal(s.conversation.messages[2].status, 'failed')
  assert.equal(s.conversation.messages[2].error.message, '模拟失败')
  await send('sendMessage', { requestId: 'send-2', text: '第二问' })
  await flush()
  assert.equal(s.conversation.messages.filter((m) => m.role === 'user').length, 2)
})
test('写入互斥，读写并行，人工节点仅阻塞关联路线', async () => {
  const { send, get, finish, s } = rig()
  await send('apply', { tasks: [A, B, C, D] })
  assert.deepEqual(
    s.tasks.map((a) => a.status),
    ['running', 'running', 'ready', 'ready'],
  )
  await finish('a')
  assert.equal(get('a').status, 'review')
  assert.equal(get('d').status, 'running')
  assert.equal(get('c').status, 'ready')
  await send('approve', { ids: ['a'] })
  assert.equal(get('c').status, 'running')
  await finish('b', 'completed', false)
  assert.equal(get('b').status, 'failed')
  await send('resume', { ids: ['b'] })
  assert.equal(get('b').status, 'running')
})
test('中断确认前不改派，不把追加意见当作已经生效', async () => {
  const { send, get, finish, s } = rig()
  await send('apply', { tasks: [A, B, C] })
  const ids = ['a']
  await send('note', { ids, text: '请留意颜色' })
  assert.match(s.events.at(-1).text, /已送达/)
  await send('pause', { ids })
  assert.equal(get('a').status, 'stopping')
  assert.equal(get('b').status, 'running')
  const tasks = [{ ...A, owner: '设计' }, B, C]
  await assert.rejects(() => send('apply', { tasks }), /暂停/)
  await finish('a', 'interrupted')
  await send('apply', { tasks })
  assert.equal(get('a').status, 'paused')
  assert.equal(get('a').owner, '设计')
  assert.equal(get('a').notes[0], '请留意颜色')
  await send('resume', { ids })
  assert.equal(get('a').status, 'running')
  await assert.rejects(() => send('apply', { version: 1, tasks }), /更新/)
})
test('审批一次有效，只读 Agent 不获得越权操作，验收可退回', async () => {
  const { c, send, get, finish, s } = rig()
  await send('apply', { tasks: [A, B] })
  const ask = (id, key) =>
    c.emit('event', {
      id,
      method: 'item/commandExecution/requestApproval',
      params: { threadId: get(key).thread, command: 'example' },
    })
  ask(1, 'b')
  assert.ok(c.reply.error)
  ask(2, 'a')
  assert.equal(s.approvals.length, 1)
  await send('authorize', { id: 2, yes: true })
  assert.equal(c.reply.result.decision, 'accept')
  await assert.rejects(() => send('authorize', { id: 2, yes: true }))
  await finish('a')
  await send('redo', { ids: ['a'], text: '重做颜色' })
  assert.equal(get('a').status, 'running')
  assert.equal(get('a').notes[0], '重做颜色')
})
test('全局暂停及异常恢复期间不偷偷重跑写任务', async () => {
  const { send, get, finish, s } = rig()
  await send('apply', { tasks: [A, B, D] })
  await send('pause', { all: true })
  await finish('a', 'interrupted')
  await finish('b', 'interrupted')
  assert.ok(s.tasks.every((t) => t.status === 'paused'))
  await send('resume', { all: true })
  const resumed = new Engine(structuredClone(s), () => {})
  assert.equal(resumed.s.hold, true)
  assert.equal(resumed.s.tasks[0].status, 'unknown')
  assert.equal(resumed.s.tasks[2].status, 'ready')
})
test('时间线和导出报告使用真实开发任务交付的函数', () => {
  assert.deepEqual([-1, 999, 1000, 59999, 60000, 65000].map(formatElapsed), [
    '0秒',
    '0秒',
    '1秒',
    '59秒',
    '1分00秒',
    '1分05秒',
  ])
  const md = reportText({ title: '标题', summary: '结论', risk: '风险', next: '继续', evidence: '通过' })
  assert.ok(md.includes('## 证据\n通过') && md.startsWith('# 标题'))
})
