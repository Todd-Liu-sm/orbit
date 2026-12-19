import { Codex } from '../server/codex.mjs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const c = new Codex(),
  cwd = mkdtempSync(join(tmpdir(), 'orbit-probe-'))
const timer = setTimeout(() => process.exit(2), 100000)
try {
  await c.connect()
  const a = await c.thread(cwd),
    b = await c.thread(cwd, true)
  console.log('threads', a, b)
  let n = 0
  const done = new Promise((resolve) =>
    c.on('event', (m) => {
      const p = m.params
      if (!m.method.includes('delta')) console.log(m.method, p?.turn?.id || '')
      if (m.id != null) c.send({ id: m.id, result: { decision: 'decline' } })
      if (m.method === 'item/completed')
        console.log(
          p.item.type,
          p.item.text?.slice(0, 180),
          p.item.exitCode,
          p.item.aggregatedOutput?.slice(0, 300),
        )
      if (m.method === 'error') console.log('error', p.error)
      if (m.method === 'turn/completed') {
        console.log(p.turn.status)
        if (++n === 2) resolve()
      }
    }),
  )
  const { turn } = await c.start(a, '请只读列出本目录文件后汇报。')
  await c.start(b, '在当前空目录创建文件 ok.txt，内容为 ORBIT，然后读取并报告验证结果。')
  await new Promise((r) => setTimeout(r, 1500))
  await c.steer(a, turn.id, '只需回答文件数量。').catch(console.warn)
  console.log('steered')
  await c.interrupt(a, turn.id)
  await done
  console.log(cwd)
} finally {
  clearTimeout(timer)
  c.close()
}
