import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { clean } from './native.mjs'
export const home = process.env.ORBIT_HOME || join(homedir(), '.orbit-console', 'v2')
mkdirSync(home, { recursive: true, mode: 0o700 })
const db = new DatabaseSync(join(home, 'observer.sqlite'))
db.exec(
  'PRAGMA busy_timeout=2000;CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT); CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY,scope TEXT, data TEXT)',
)
export const get = (key, fallback) =>
  JSON.parse(db.prepare('select v from kv where k=?').get(key)?.v || 'null') ?? fallback
export const put = (key, val) =>
  db.prepare('insert or replace into kv values(?,?)').run(key, JSON.stringify(val))
export const log = (scope, data) =>
  db
    .prepare('insert into log(scope,data) values(?,?)')
    .run(scope, JSON.stringify({ ...data, time: Date.now() }))
export const logs = (scope, n = 60) =>
  db
    .prepare('select data from log where scope=? order by id desc limit ?')
    .all(scope, n)
    .map((x) => JSON.parse(x.data))
export function documentPath(cwd) {
  return join(home, 'projects', createHash('sha256').update(clean(cwd)).digest('hex'), 'MEMORY.md')
}
export function memory(cwd) {
  return get('notes:' + clean(cwd), [])
}
export function edit(cwd, { id, text, tag, source, pin, remove }) {
  const k = clean(cwd),
    notes = memory(cwd),
    old = notes.find((x) => x.id === id)
  if (id && !old) throw Error('记忆不存在')
  if (!remove && !text?.trim()) throw Error('记忆为空')
  const note = {
    id: id || randomUUID(),
    text: text?.trim().slice(0, 8000),
    tag,
    source: old?.source || source,
    pin: !!pin,
    time: Date.now(),
  }
  const next = remove ? notes.filter((x) => x !== old) : [note, ...notes.filter((x) => x !== old)]
  const target = documentPath(cwd)
  mkdirSync(join(target, '..'), { recursive: true })
  const body = next
    .map(
      (n) =>
        '## ' +
        n.tag +
        ' · ' +
        new Date(n.time).toLocaleString() +
        '\n\n' +
        n.text +
        '\n\n' +
        (n.source || ''),
    )
    .join('\n\n')
  writeFileSync(target + '.tmp', '# 项目记忆\n\n' + body + '\n')
  renameSync(target + '.tmp', target)
  put('notes:' + k, next)
  if (remove)
    put(
      'selected:' + k,
      get('selected:' + k, []).filter((x) => x !== id),
    )
  log('history:' + k, { kind: remove ? '删除' : old ? '修改' : '创建', note: remove ? old : note, old })
}
export function recall(cwd, { query = '', ids, budget, trigger = 'MCP' } = {}) {
  const prefs = get('prefs', {})
  const limit = Math.min(
    12000,
    Math.max(0, Math.floor(Math.min(Number(budget ?? 12000), Number(prefs.budget ?? 1200)))),
  )
  const parts = query.toLowerCase().match(/[\w-]+|[\u4e00-\u9fff]/g) || []
  const rank = (n) =>
    Number(n.pin) * 1000 +
    (n.tag === '对话摘要' ? 100 : 0) +
    new Set(parts.filter((k) => n.text.toLowerCase().includes(k))).size
  const notes = memory(cwd)
    .filter((n) => (ids ? ids.includes(n.id) : !query || rank(n) > 0))
    .sort((a, b) => rank(b) - rank(a))
  const used = [],
    lines = ['Orbit 项目记忆，仅供参考。若与当前用户要求冲突，以当前要求为准。']
  for (const n of notes) {
    const line = '[' + n.tag + '] ' + n.text
    // UTF-8 字节数作为保守预算，避免依赖特定模型的分词器。
    if (Buffer.byteLength([...lines, line].join('\n')) <= limit) {
      lines.push(line)
      used.push(n.id)
    }
  }
  const text = used.length ? lines.join('\n') : ''
  log('recall:' + clean(cwd), { trigger, used, bytes: Buffer.byteLength(text), limit })
  return { text, used, limit, bytes: Buffer.byteLength(text) }
}
