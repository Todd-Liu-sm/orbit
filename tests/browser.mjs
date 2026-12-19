import { chromium } from 'playwright'
import { open } from '../server/open.mjs'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
mkdirSync('.orbit-test', { recursive: true })
const url = await open(mkdtempSync(join(tmpdir(), 'orbit-browser-')))
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.error(e))
  page.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) console.log(m.text().slice(0, 200))
  })
  const click = (name) =>
    page.getByRole('button', { name, exact: true }).first().click({ timeout: 3500 })
  const shot = async (name) => {
    await page.waitForTimeout(670)
    await page.screenshot({ path: '.orbit-test/' + name + '.png' })
  }
  await page.goto(url)
  await page.waitForTimeout(1000)
  await shot('home')
  assert.equal(await page.locator('.card').count(), 7)
  const source = page.locator('.react-flow__node[data-id="T3"] .source')
  const target = page.locator('.react-flow__node[data-id="T4"] .target')
  await source.dragTo(target, { steps: 20 })
  await page.locator('.planList').waitFor({ timeout: 4000 })
  await shot('drag')
  await click('关闭')
  await page.locator('.card').first().click()
  await click('折叠')
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.card').count(), 1)
  await page.locator('.tools').getByText('展开 6').click()
  await page.locator('.card').nth(3).click()
  await shot('select')
  await page.getByRole('button', { name: '项目全景' }).click()
  await page.locator('.card').nth(3).dblclick()
  await click('关闭')
  await page.locator('.folder').click()
  await shot('workspace')
  await click('关闭')
  await click('协作时间线')
  await shot('time')
  await click('项目全景')
  await page.setViewportSize({ width: 790, height: 800 })
  await shot('small')
  for (const el of await page.locator('.card').all()) {
    const box = await el.boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 790)
  }
  await page.locator('.bell').click()
  await page.locator('.reportLink').first().click()
  const download = page.waitForEvent('download', { timeout: 4000 })
  await click('导出报告')
  assert.match(readFileSync(await (await download).path(), 'utf8'), /## 证据/)
  await click('关闭')
  await page.setViewportSize({ width: 320, height: 524 })
  await shot('iab')
  for (const el of await page.locator('.card').all()) {
    const box = await el.boundingBox(),
      stage = await page.locator('.react-flow').boundingBox()
    assert.ok(
      box.y >= stage.y - 1 && box.y + box.height <= stage.y + stage.height + 1,
      '节点超出内置浏览器画布 ' + JSON.stringify({ box, stage }),
    )
  }
  await click('创建项目')
  await shot('new')
} finally {
  await browser.close()
  const r = await fetch(new URL('/action', url), {
    method: 'POST',
    headers: { Origin: new URL(url).origin, Authorization: 'Bearer ' + url.split('#')[1] },
    body: JSON.stringify({ type: 'exit' }),
  })
  assert.ok(r.ok)
}
