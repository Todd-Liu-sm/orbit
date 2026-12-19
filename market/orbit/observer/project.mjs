import { realpathSync, readFileSync, statSync } from 'node:fs'
import { resolve, extname } from 'node:path'
import { clean } from './native.mjs'
import { memory, edit } from './store.mjs'

export function previewImage(t, src) {
  if (!t || typeof src !== 'string') throw Error('图片来源无效')
  const decode = (s) => {
    try {
      return decodeURIComponent(s)
    } catch {
      return s
    }
  }
  const path = decode(src)
  if (
    /^[\\/]{2}|^https?:/i.test(path) ||
    !t.events.some(
      (e) =>
        ['user', 'plan', 'answer'].includes(e.kind) &&
        Array.from(e.text.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)).some((m) => decode(m[1]) === path),
    )
  )
    throw Error('图片未被引用')
  const root = realpathSync.native(t.cwd)
  const file = resolve(root, path)
  const inside = (f) => clean(f).startsWith(clean(root) + '\\')
  const mime = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp', '.gif': 'gif' }[
    extname(file).toLowerCase()
  ]
  if (!mime || !inside(file) || !inside(realpathSync.native(file)) || statSync(file).size > 8000000)
    throw Error('仅预览项目内 8 MB 以内的图片')
  return { image: 'data:image/' + mime + ';base64,' + readFileSync(file).toString('base64') }
}
export function summarize(t) {
  const items = (k) => t.events.filter((e) => e.kind === k).map((e) => e.text)
  const trim = (s, n) =>
    s
      ?.replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
      .replace(/[*#\x60]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n)
  const comments = Array.from((items('user').at(-1) || '').matchAll(/^Comment:\s*([^\n]+)/gm), (m) =>
    m[1].trim(),
  )
  const requests = items('user')
    .map((s) => s.split('## My request:').at(-1).split('The next image')[0].trim())
    .filter(Boolean)
  const decisions = [
    ...new Set([
      ...items('decision').map((s) => s.split(' → ').at(-1)),
      ...requests.filter((s) => /必须|不要|采用|希望|禁止|只展示|允许/.test(s)),
    ]),
  ]
  const clip = (s, n) =>
    s && s.length > n ? s.slice(0, Math.floor(n / 2)) + '…' + s.slice(-Math.floor(n / 2)) : s
  const lines = [
    ['目标', clip(trim(requests[0] || t.goal || t.title, 2200), 45)],
    ['最近要求', clip(trim(requests.at(-1), 2200), 83)],
    ...comments.map((s, i) => ['批注' + (i + 1), clip(s, 66)]),
    [
      '进展',
      clip(trim(items('answer').at(-1) || items('plan').at(-1), 2200), comments.length ? 48 : 90),
    ],
    ...decisions
      .slice(-6)
      .reverse()
      .map((s) => ['约定', trim(s, 2200)]),
  ]
  let text = ''
  for (const [label, value] of lines) {
    if (!value || text.includes(value)) continue
    const next = (text + '\n' + label + ' · ' + value).trim()
    if (Buffer.byteLength(next) <= 975) text = next
  }
  return text
}
export function remember(t, cwd) {
  if (!t || t.parent || clean(t.cwd) !== clean(cwd) || !t.events.length)
    throw Error('请先选择本项目的原生对话')
  const source = '对话摘要 · ' + t.id
  const old = memory(cwd).find((n) => n.source === source)
  edit(cwd, { id: old?.id, source, text: summarize(t), pin: true, tag: '对话摘要' })
}
