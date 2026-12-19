import test from 'node:test'
import assert from 'node:assert/strict'
import { arrange, taskThreads, hiddenTasks } from '../ui/graph.ts'
import { parse, empty } from '../observer/native.mjs'

test('跨轮次委派保留活跃孙任务及其祖先，完成后回到历史', () => {
  const source = [
    {
      id: 'main',
      events: [
        { kind: 'start', turn: 'one', time: 1 },
        { kind: 'team', turn: 'one', phase: 'started', child: 'a', time: 2 },
        { kind: 'start', turn: 'two', time: 3 },
        { kind: 'team', turn: 'two', phase: 'started', child: 'b', time: 4 },
      ],
    },
    { id: 'a', parent: 'main', events: [] },
    { id: 'b', parent: 'main', events: [] },
    { id: 'inner', parent: 'a', state: 'active', events: [] },
  ]
  const { threads, originals } = taskThreads(source)
  assert.equal(hiddenTasks(threads, originals).size, 0)
  const tree = arrange(threads, new Set())
  assert.equal(tree.points.find((p) => p.t.id === 'a').parent.t.id, 'main@one')
  assert.equal(tree.points.find((p) => p.t.id === 'b').parent.t.id, 'main')
  source[3].state = 'done'
  assert.deepEqual([...hiddenTasks(threads, originals)].sort(), ['a', 'inner', 'main@one'])
})
test('原生委派和结束事件有相同目标且各自可追溯', () => {
  const s = empty()
  for (const kind of ['started', 'completed'])
    parse(s, {
      type: 'event_msg',
      payload: {
        type: 'item_completed',
        item: { type: 'SubAgentActivity', agent_thread_id: 'child', agent_path: '/root/sub', kind },
      },
    })
  const { points } = arrange(
    [
      { id: 'root', ...s },
      { id: 'child', parent: 'root', events: [] },
    ],
    new Set(),
  )
  assert.equal(points[1].call.agentPath, '/root/sub')
  assert.equal(points[1].returned.child, 'child')
})
