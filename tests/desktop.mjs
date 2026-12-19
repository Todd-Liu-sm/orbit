import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { paths } from '../server/paths.mjs'

const folder = process.argv[2] || mkdtempSync(join(tmpdir(), 'orbit-ui-'))
console.log('workspace', folder)
const manifest = join(homedir(), '.codex/plugins/cache/orbit-local/orbit/0.1.0/.mcp.json')
const config = JSON.parse(readFileSync(manifest)).mcpServers.orbit
const input =
  [
    ['initialize', { protocolVersion: '2025-06-18' }],
    ['tools/list', {}],
    ['tools/call', { name: 'open_workspace', arguments: { cwd: folder } }],
  ]
    .map(([method, params], i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, method, params }))
    .join('\n') + '\n'
const launch = () =>
  JSON.parse(
    execFileSync(config.command, config.args, { input, encoding: 'utf8', timeout: 20000 })
      .trim()
      .split('\n')
      .at(-1),
  ).result.content[0].text
const url = launch()
assert.equal(launch(), url)
if (process.argv[2]) {
  console.log(url)
  process.exit(0)
}
mkdirSync('.orbit-test', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const ctx = await browser.newContext({ viewport: { width: 1366, height: 850 } })
let page = await ctx.newPage()
const shot = async (name) => {
  await page.waitForTimeout(500)
  await page.screenshot({ path: '.orbit-test/' + name + '.png' })
}
const click = (name) => page.getByRole('button', { name, exact: true }).first().click({ timeout: 6000 })
try {
  await page.goto(url)
  await click('创建项目')
  await page
    .locator('textarea')
    .fill(
      '为 Orbit 增加阶段报告导出功能。准确规划 3 个任务，无需提问，前两个任务并行：开发只创建 report.ts，导出 reportText(r:{title:string,summary:string,evidence:string,risk:string,next:string}):string，返回带标题和四段中文小标题的 Markdown，用 #、## 标题。研究只读独立推导输出验收标准。以上两项自动汇报，无需人工确认。最后验证只读实际用 node --experimental-strip-types 导入，用中文样例实测后人工验收。不要创建其他文件。',
    )
  await click('生成项目计划')
  await page.locator('.confirm').waitFor({ timeout: 150000 })
  await shot('draft')
  console.log('规划完成', await page.locator('.planList').innerText())
  assert.equal(await page.locator('.planList button').count(), 3)
  await click('确认并开始执行')
  await page.locator('.card.running').first().waitFor({ timeout: 60000 })
  await shot('real')
  await page.close()
  console.log('关闭页面后等待后台运行')
  await new Promise((r) => setTimeout(r, 18000))
  page = await ctx.newPage()
  await page.goto(launch())
  for (let i = 0; i < 150; i++) {
    await page.waitForTimeout(2200)
    const states = await page.locator('.card .badge').allTextContents()
    if (i % 5 === 0) console.log(states)
    if (states.includes('未通过') || states.includes('停止失败'))
      throw Error(await page.locator('.feed').innerText())
    if (states.includes('待验收')) {
      await page.locator('.bell').click()
      await page.locator('.reportLink').first().click({ timeout: 4000 })
      await shot('accept')
      console.log((await page.locator('.drawer pre').first().innerText()).slice(0, 300))
      await click('验收通过')
    }
    if (states.length === 3 && states.every((v) => v === '已完成')) break
  }
  await shot('final')
  assert.equal(await page.locator('.card.done').count(), 3)
  await click('协作时间线')
  await shot('replay')
  console.log('PASS', readFileSync(join(folder, 'report.ts'), 'utf8'))
} finally {
  await browser.close()
}
