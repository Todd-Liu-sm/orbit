import { Engine, fresh } from '../server/engine.mjs'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
const cwd = mkdtempSync(join(tmpdir(), 'orbit-live-'))
console.log(cwd)
const s = fresh(cwd)
let seq = 0
const e = new Engine(s, () => {
  if (s.seq > seq) {
    seq = s.seq
    console.log(s.events.at(-1).task, s.events.at(-1).text.slice(0, 250))
  }
  writeFileSync(cwd + '.json', JSON.stringify(s))
})
async function until(fn) {
  for (let i = 0; i < 360; i++) {
    if (fn()) return
    if (s.problem || s.tasks.some((t) => ['unknown', 'failed'].includes(t.status)))
      throw Error(s.problem || JSON.stringify(s.reports[0]) || s.events.at(-1).text)
    await wait(500)
  }
  throw Error('等待超时')
}
const doIt = (type, b = {}) => e.action({ ...b, type, version: s.version })
try {
  await doIt('plan', {
    text: '为 Orbit 时间线实现耗时格式化函数。只规划三个任务。前两项并行：开发在当前目录唯一创建 elapsed.ts，导出 formatElapsed(ms:number):string，输入毫秒，向下取整，不足一分钟显示如 9秒，超过一分钟显示如 1分05秒，负数按零。研究只读推导测试边界，禁止等开发。最后验证 Agent 只读用 node --experimental-strip-types 实际导入测试，等待人工验收。无需其他文件，不需要提问。',
  })
  await until(() => !s.planning)
  console.log(s.draft)
  assert.ok(s.draft)
  await doIt('apply', { tasks: s.draft })
  const reader = s.tasks.find((t) => !t.deps.length && !t.write)
  const writer = s.tasks.find((t) => t.write)
  assert.ok(reader && writer)
  await until(() => reader.status === 'running' && writer.status === 'running')
  await wait(1300)
  await doIt('note', { ids: [writer.id], text: '请确保 65000 毫秒显示为 1分05秒。' })
  await doIt('pause', { ids: [reader.id] })
  await until(() => reader.status === 'paused')
  const newTasks = s.tasks.map((t) =>
    t === reader ? { ...t, owner: '设计', goal: t.goal + '。只需要报告预期值。' } : t,
  )
  await doIt('apply', { tasks: newTasks })
  await doIt('resume', { ids: [reader.id] })
  await until(() =>
    s.tasks.every(
      (t) =>
        ['done', 'review'].includes(t.status) ||
        t.deps.some((d) => s.tasks.find((a) => a.id === d).status === 'review'),
    ),
  )
  for (let i = 0; i < 4; i++) {
    await doIt('approve', { ids: s.tasks.filter((t) => t.status === 'review').map((t) => t.id) })
    if (s.tasks.every((t) => t.status === 'done')) break
    await until(() => s.tasks.some((t) => t.status === 'review'))
  }
  assert.ok(s.tasks.every((t) => t.status === 'done'))
  console.log('PASS', s.reports.length, readFileSync(join(cwd, 'elapsed.ts'), 'utf8'))
} finally {
  e.c?.close()
  setTimeout(() => process.exit(process.exitCode || 0), 3000).unref()
}
