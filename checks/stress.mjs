import { chromium } from 'playwright'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'orbit-stress-'))
process.env.CODEX_HOME = root
process.env.ORBIT_HOME = root
mkdirSync(join(root, 'sessions'))
mkdirSync('.orbit-test', { recursive: true })
const db = new DatabaseSync(join(root, 'state_5.sqlite'))
db.exec(
  'create table threads(id,title,cwd,model,reasoning_effort,updated_at_ms,tokens_used,agent_nickname,agent_role,rollout_path,source,archived);create table thread_spawn_edges(parent_thread_id,child_thread_id)',
)
const row = db.prepare('insert into threads values(?,?,?,?,?,?,?,?,?,?,?,0)')
const edge = db.prepare('insert into thread_spawn_edges values(?,?)')
const now = Date.now()
for (let i = 0; i < 100; i++) {
  const file = join(root, 'sessions', i + '.jsonl')
  row.run(String(i), '压力测试 ' + i, root, 'test', 'medium', i, 30, '模拟 ' + i, 'worker', file, 'cli')
  if (i) edge.run(String(Math.floor((i - 1) / 3)), String(i))
  const records = Array.from({ length: 500 }, (_, j) => {
    const payload =
      j === 0
        ? { type: 'task_started', turn_id: 'turn' }
        : j === 1
          ? { type: 'user_message', message: '模拟任务 ' + i }
          : j === 499 && i % 2
            ? { type: 'task_complete' }
            : j % 2
              ? { type: 'agent_message', message: '汇报 ' + j }
              : { type: 'item_completed', item: { type: 'CommandExecution', command: 'npm test' } }
    return JSON.stringify({
      type: 'event_msg',
      timestamp: new Date(now - (j < 200 ? 5000000 : 0)).toISOString(),
      payload,
    })
  })
  writeFileSync(file, records.join('\n') + '\n')
}
db.close()
const { open } = await import('../observer/open.mjs')
const url = await open(root, '0')
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1289, height: 850 } })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const start = Date.now()
  await page.goto(url)
  await page.locator('.task-station').nth(99).waitFor()
  console.log('100 个任务挂载耗时 ms', Date.now() - start)
  assert.equal(await page.locator('.task-link').count(), 99)
  const boxes = await page
    .locator('.task-station')
    .evaluateAll((els) => els.map((el) => [el.offsetLeft, el.offsetTop]))
  for (const [i, [x, y]] of boxes.entries())
    assert.ok(boxes.slice(i + 1).every(([a, b]) => Math.abs(x - a) >= 216 || Math.abs(y - b) >= 166))
  await click('收起分支')
  assert.equal(await page.locator('.task-station').count(), 1)
  await page.getByLabel('定位任务').selectOption('99')
  await page.locator('.targeted').waitFor()
  await page.waitForTimeout(800)
  assert.ok(
    await page.locator('.targeted').evaluate((el) => {
      const r = el.getBoundingClientRect(),
        s = el.closest('.netarea').getBoundingClientRect()
      return r.left >= s.left && r.right <= s.right && r.top >= s.top && r.bottom <= s.bottom
    }),
  )
  await page.locator('.network').screenshot({ path: '.orbit-test/stress.png' })
  await click('回放步骤')
  await page.getByText('暂停回放').waitFor()
  await click('暂停回放')
  await click('时间线')
  await page.getByText(/50000 个事件/).waitFor()
  assert.equal(await page.locator('.lane').count(), 12)
  await click('真实时间')
  await page.locator('.timebucket[title*="200 条"]').first().click()
  await page.getByText(/1 条泳道 · 200 个事件/).waitFor()
  await click('更早的记录')
  await click('退出放大')
  await click('下一组')
  await click('紧凑时间')
  assert.deepEqual(errors, [])
  console.log('99 条连线、无节点重叠、折叠、定位、回放、5 万事件、单线程同毫秒分页通过')
} finally {
  await browser.close()
  const info = JSON.parse(readFileSync(join(root, 'endpoint.json')))
  if (info.token === url.split('#')[1]) process.kill(info.pid)
}
