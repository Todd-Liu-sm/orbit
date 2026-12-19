import { readFileSync, writeFileSync } from 'node:fs'
import { extname, basename } from 'node:path'
// 仅打包源文本，不在本机执行第三方脚本。
const [kind, name, script, ...files] = process.argv.slice(2)
if (!kind || !name || !script || !['角色', '视图', '组件', '适配器', '分析'].includes(kind))
  throw Error('示例 node sdk/pack.mjs 组件 计数器 counter.js')
const image = (path) => {
  const type = {
    '.png': 'png',
    '.webp': 'webp',
    '.gif': 'gif',
    '.jpg': 'jpeg',
    '.jpeg': 'jpeg',
    '.svg': 'svg+xml',
  }[extname(path).toLowerCase()]
  if (!type) throw Error('图片类型不支持')
  return 'data:image/' + type + ';base64,' + readFileSync(path).toString('base64')
}
const pack = { version: 1, kind, name }
if (kind === '角色') {
  const look = { type: 0, variant: 0, name, image: image(script), actions: {} }
  for (const file of files) look.actions[basename(file, extname(file))] = image(file)
  pack.look = look
} else pack.code = readFileSync(script, 'utf8')
const raw = JSON.stringify(pack, null, 2)
if (Buffer.byteLength(raw) > 1100000) throw Error('请缩小到 1.1 MB 以内')
const target = name.replace(/[^\w\u4e00-\u9fff-]/g, '_') + '.orbit.json'
writeFileSync(target, raw, { flag: 'wx' })
console.log(target)
