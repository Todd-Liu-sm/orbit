import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import WebSocket from 'ws'
import { open } from '../server/open.mjs'
import { DatabaseSync } from 'node:sqlite'
import { paths } from '../server/paths.mjs'
import { fresh } from '../server/engine.mjs'

test('本机接口拒绝无授权请求，WebSocket 重连可还原 SQLite 计划且不重复派工', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-host-'))
  const data = fresh(dir)
  data.hold = true
  const db = new DatabaseSync(join(paths(dir).home, 'orbit.sqlite'))
  db.exec('CREATE TABLE project(id INTEGER PRIMARY KEY, data TEXT)')
  db.prepare('INSERT INTO project VALUES(1,?)').run(JSON.stringify(data))
  db.close()
  const url = await open(dir),
    origin = new URL(url).origin
  let key = url.split('#')[1]
  const post = (body, token = key, from = origin) =>
    fetch(origin + '/action', {
      method: 'POST',
      headers: { Origin: from, Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    })
  const connect = async () => {
    const ws = new WebSocket(origin.replace('http:', 'ws:') + '/stream', key, { origin })
    const [v] = await once(ws, 'message')
    return [ws, JSON.parse(String(v))]
  }
  try {
    const [ws, state] = await connect()
    assert.equal(state.hold, true)
    const tasks = [
      {
        id: 'a',
        title: '测试',
        goal: '核对',
        check: '输出结论',
        deps: [],
        owner: '研究',
        gate: true,
        write: false,
      },
    ]
    const cmd = { version: 0, type: 'apply', tasks }
    assert.equal((await post(cmd, 'bad')).status, 403)
    assert.equal((await post(cmd, key, 'https://example.org')).status, 403)
    const update = once(ws, 'message')
    assert.equal((await post(cmd)).status, 200)
    assert.equal(JSON.parse(String((await update)[0])).version, 1)
    ws.close()
    assert.equal((await post(cmd)).status, 400)
    await post({ type: 'exit' })
    await delay(400)
    key = (await open(dir)).split('#')[1]
    assert.notEqual(key, url.split('#')[1])
    const [second, next] = await connect()
    assert.equal(next.version, 1)
    assert.equal(next.tasks[0].status, 'ready')
    assert.equal(next.events.length, 1)
    second.close()
  } finally {
    await post({ type: 'exit' })
  }
})
