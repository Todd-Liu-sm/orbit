import { chromium } from 'playwright'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'orbit-render-'))
process.env.CODEX_HOME = root
process.env.ORBIT_HOME = root
const cwd = process.cwd()
mkdirSync(join(root, 'sessions'))
const file = join(root, 'sessions', 'thread.jsonl')
const db = new DatabaseSync(join(root, 'state_5.sqlite'))
db.exec(
  'create table threads(id,title,cwd,model,reasoning_effort,updated_at_ms,tokens_used,agent_nickname,agent_role,rollout_path,source,archived)',
)
db.prepare('insert into threads values(?,?,?,?,?,?,?,?,?,?,?,0)').run(
  'a',
  '工作记录',
  cwd,
  'test',
  'medium',
  1,
  30,
  null,
  null,
  file,
  'cli',
)
db.close()
const text =
  '**图文报告**\n\n|检查|结果|\n|---|---|\n|预览|通过|\n\n![界面](' +
  cwd.replaceAll('\\', '/') +
  '/public/sample-preview.png)'
const { open } = await import('../observer/open.mjs')
const { documentPath, recall } = await import('../observer/store.mjs')
const path = join(root, 'sample-preview.png')
writeFileSync(
  path,
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
)
const db2 = new DatabaseSync(join(root, 'state_5.sqlite'))
db2.prepare('update threads set cwd=?').run(root)
db2.close()
writeFileSync(
  file,
  [
    {
      type: 'user_message',
      message: '目标\nComment:\n修复时间线\nComment:\n预览图片\n## My request:\n完成批注',
    },
    {
      type: 'agent_message',
      message: text.replace(cwd.replaceAll('\\', '/') + '/public', root.replaceAll('\\', '/')),
    },
    { type: 'task_complete' },
  ]
    .map(
      (payload, i) =>
        JSON.stringify({ type: 'event_msg', timestamp: new Date(100 + i).toISOString(), payload }) +
        '\n',
    )
    .join(''),
)
const url = await open(root, 'a')
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.goto(url)
  await page.locator('details summary').first().click()
  async function verify(where) {
    await where.locator('.markdown table').first().waitFor()
    await where.locator('.markdown strong').first().waitFor()
    const img = where.locator('.markdown img').first()
    await img.waitFor()
    assert.ok(
      await img.evaluate(async (el) => {
        await el.decode()
        return el.naturalWidth > 0
      }),
    )
  }
  await verify(page)
  await page.getByText('查看来源').first().click()
  const detail = page.locator('.drawer')
  await detail.locator('summary').filter({ hasText: '工作汇报' }).first().click()
  await verify(detail)
  await page.getByTitle('关闭', { exact: true }).click()
  await page.getByTitle('项目记忆').click()
  await page.getByText('压缩并保存到项目记忆').click()
  await page.getByText('已更新项目记忆文档').waitFor()
  assert.match(readFileSync(documentPath(root), 'utf8'), /修复时间线/)
  assert.match(recall(root).text, /预览图片/)
  assert.equal(recall(cwd).text, '')
  console.log('Markdown, local images, project document and shared recall OK')
} finally {
  await browser.close()
  const info = JSON.parse(readFileSync(join(root, 'endpoint.json')))
  if (info.token === url.split('#')[1]) process.kill(info.pid)
}
