import { chromium } from 'playwright'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import assert from 'node:assert/strict'
process.env.ORBIT_HOME = mkdtempSync(join(tmpdir(), 'orbit-v2-'))
const { open } = await import('../observer/open.mjs')
const url = await open(process.cwd(), process.env.CODEX_THREAD_ID)
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1100, height: 850 } })
page.setDefaultTimeout(5500)
const errors = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
const click = async (name) =>
  page.getByRole('button', { name, exact: true }).first().click({ timeout: 3500 })
mkdirSync('.orbit-test', { recursive: true })
const shot = async (name) => {
  await page.waitForTimeout(450)
  await page.screenshot({ path: '.orbit-test/v2-' + name + '.png' })
}
try {
  await page.goto(url)
  await page.locator('.task-actor').first().waitFor({ timeout: 8000 })
  await shot('home')
  const report = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: /阶段报告/ }) })
    .first()
  if (await report.locator('summary').count()) {
    await report.locator('summary').first().click()
    const download = page.waitForEvent('download')
    await click('导出 Markdown')
    assert.match((await download).suggestedFilename(), /\.md$/)
    await report.locator('summary').first().click()
    await page.evaluate(() => scrollTo(0, 0))
  }
  for (const label of ['时间线', '数据面板', '上下文透视', '全景图']) {
    await click(label)
    await shot(label)
    if (label === '时间线') {
      const count = await page
        .locator('.lane i')
        .evaluateAll((nodes) => new Set(nodes.map((n) => n.style.background)).size)
      if ((await page.locator('.lane i').count()) > 10) assert.ok(count >= 2)
    }
  }
  await page.setViewportSize({ width: 320, height: 524 })
  await shot('side')
  for (const label of ['设置', '布局', '角色与扩展', '项目记忆', '观察范围']) {
    if (label === '观察范围') await page.locator('.scope').click()
    else await click(label)
    await shot(label)
    if (label === '角色与扩展') await click('机器人')
    if (label === '项目记忆') {
      await click('压缩并保存到项目记忆')
      await page.getByText('已更新项目记忆文档').waitFor()
      await page.getByText('手动编辑与恢复设置').click()
      await page.locator('textarea').first().fill('测试记忆，仅在隔离目录')
      await click('加入记忆库')
      await page.locator('.note').first().waitFor({ timeout: 3000 })
    }
    await click('关闭')
  }
  await click('布局')
  const height = page.getByLabel('状态概览高度')
  await height.press('ArrowRight')
  await page.getByPlaceholder('布局名称').fill('紧凑型')
  await click('保存当前布局')
  await click('恢复默认')
  await click('紧凑型')
  await click('关闭')
  await page
    .locator('.modules > div')
    .first()
    .evaluate((el) => {
      if (el.style.maxHeight !== '100px') throw Error('高度未保存')
    })
  await click('角色与扩展')
  for (const kind of ['view', 'theme', 'widget', 'analysis', 'role', 'adapter']) {
    await page.locator('input[accept=".json"]').setInputFiles('sdk/examples/' + kind + '.orbit.json')
    await click('确认安装或替换')
  }
  await click('应用到所选角色')
  await click('使用主题')
  await click('关闭')
  await click('协作星图')
  await page
    .frameLocator('iframe[title="协作星图"]')
    .getByText(/主 Agent/)
    .waitFor()
  await page
    .frameLocator('iframe[title="验证记录"]')
    .getByText(/近期验证/)
    .waitFor()
  await click('设置')
  await page.locator('.drawer select').first().selectOption('pack:异常计数')
  await page
    .locator('.drawer pre')
    .getByText(/近期异常/)
    .waitFor()
  await click('关闭')
  await click('全景图')
  await page.locator('.task-actor').getByText('青柠').first().waitFor()
  await click('角色与扩展')
  await click('打开适配器')
  await page.getByPlaceholder('粘贴第三方记录').fill('完成项目验收\n核对需求\n验证界面')
  await page
    .locator('.drawer pre')
    .getByText(/验证界面/)
    .waitFor()
  await click('载入观察面板')
  await page.locator('.task-link').nth(1).waitFor()
  assert.equal(await page.locator('.task-actor').count(), 3)
  await shot('adapter')
  await click('扩展导入数据 · 返回 Codex 实时记录')
  await click('全屏')
  await page.waitForTimeout(300)
  assert.ok(await page.evaluate(() => !!document.fullscreenElement))
  await click('布局')
  assert.equal(await page.getByLabel('状态概览高度').inputValue(), '0')
  await click('关闭')
  await page.setViewportSize({ width: 1440, height: 960 })
  await shot('fullscreen')
  await page.reload()
  await page.locator('.task-actor').getByText('青柠').first().waitFor()
  console.log('侧栏、全屏独立布局及六种扩展验证通过')
  assert.equal(errors.length, 0)
  console.log('UI OK')
} finally {
  await browser.close()
  const info = JSON.parse(
    (await import('node:fs')).readFileSync(join(process.env.ORBIT_HOME, 'endpoint.json')),
  )
  if (info.token === url.split('#')[1]) process.kill(info.pid)
}
