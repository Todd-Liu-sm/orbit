import type { Thread, Ev } from './core'
export type Point = {
  t: Thread
  x: number
  y: number
  parent?: Point
  children: Point[]
  size: number
  call?: Ev
  returned?: Ev
}
export const pitch = 250,
  level = 226
// 采用有序子树的叶节点数分配水平空间。截断范围外的父节点或循环引用不会吞掉任务。
export function arrange(threads: Thread[], folded: Set<string>) {
  const items = new Map<string, Point>()
  const start = (t: Thread) => t.events[0]?.time || 0
  for (const t of [...threads].sort((a, b) => start(a) - start(b) || a.id.localeCompare(b.id)))
    items.set(t.id, { t, x: 0, y: 0, children: [], size: 1 })
  const roots: Point[] = []
  for (const p of items.values()) {
    const parent = items.get(p.t.parent || '')
    let cur = parent
    while (cur && cur !== p) cur = cur.parent
    if (!parent || cur === p) {
      roots.push(p)
      continue
    }
    p.parent = parent
    parent.children.push(p)
    p.call = parent.t.events.find((e) => e.child === p.t.id && e.phase === 'started')
    p.returned = parent.t.events.findLast((e) => e.child === p.t.id && e.phase === 'completed')
  }
  const points: Point[] = []
  let cursor = 0,
    depth = 0
  function visit(p: Point, d: number) {
    const left = cursor
    points.push(p)
    if (p.children.length && !folded.has(p.t.id)) for (const child of p.children) visit(child, d + 1)
    else cursor++
    p.size = cursor - left
    p.x = ((left + cursor) * pitch) / 2
    p.y = 12 + d * level
    depth = Math.max(depth, d)
  }
  for (const p of roots) visit(p, 0)
  return { points, roots, width: Math.max(1, cursor) * pitch, height: depth * level + 199 }
}
export function taskName(t: Thread, call?: Ev) {
  const path = t.agentPath || call?.agentPath
  const label = path?.split('/').at(-1)?.replaceAll('_', ' ')
  const mission = t.events.findLast((e) => e.kind === 'user')?.text
  const summary =
    t.parent &&
    t.events.find((e) => e.kind === 'answer')?.text.replace(/^我(?:会|将|先|正在)?(?:只读)?/, '')
  return (
    mission ||
    summary ||
    label ||
    t.goal ||
    (t.title !== '未命名对话' ? t.title : '') ||
    t.role ||
    '委派任务'
  )
}
export function checkpoints(t: Thread) {
  const start = Math.max(
    0,
    t.events.findLastIndex((e) => e.kind === 'start'),
  )
  const result: Ev[] = []
  for (const e of t.events.slice(start)) {
    if (['user', 'decision', 'start'].includes(e.kind)) continue
    if (result.at(-1)?.kind === e.kind) result.pop()
    result.push(e)
  }
  return result.slice(-4)
}

// 将历史委派挂到实际发起它的轮次，避免把旧任务算入新需求。
export function taskThreads(source: Thread[]) {
  const output: Thread[] = []
  const parents = new Map<string, string>()
  const originals = new Map<string, Thread>()
  for (const t of source) {
    const latest = t.events.findLast((e) => e.kind === 'start')?.turn
    const past = new Set(
      t.events.filter((e) => e.phase === 'started' && e.turn && e.turn !== latest).map((e) => e.turn),
    )
    for (const turn of past) {
      const events = t.events.filter((e) => e.turn === turn)
      const id = t.id + '@' + turn
      const last = events.at(-1)
      const snapshot = {
        ...t,
        id,
        events,
        state: last?.kind === 'done' ? 'done' : last?.kind === 'paused' ? 'paused' : 'unknown',
      }
      output.push(snapshot)
      originals.set(id, t)
      for (const e of events) if (e.child && e.phase === 'started') parents.set(e.child, id)
    }
    output.push(t)
  }
  return {
    threads: output.map((t) => (parents.has(t.id) ? { ...t, parent: parents.get(t.id) } : t)),
    originals,
  }
}

// 旧轮次的分支仍在执行时，保留整条调用链。没有新委派时保留最近一组供回看。
export function hiddenTasks(all: Thread[], originals: Map<string, Thread>) {
  const byId = new Map(all.map((t) => [t.id, t]))
  const past = new Set(originals.keys())
  const latest = new Map<string, Thread>()
  for (const t of all) {
    if (t.state === 'active') {
      let ancestor: Thread | undefined = t
      const seen = new Set<string>()
      while (ancestor && !seen.has(ancestor.id)) {
        seen.add(ancestor.id)
        past.delete(ancestor.id)
        ancestor = byId.get(ancestor.parent || '')
      }
    }
    const origin = originals.get(t.id)
    if (!origin) continue
    const prev = latest.get(origin.id)
    if (!prev || (prev.events[0]?.time || 0) < (t.events[0]?.time || 0)) latest.set(origin.id, t)
  }
  for (const [id, t] of latest) if (!all.some((a) => a.parent === id)) past.delete(t.id)
  for (let n = 0; n < all.length; n++) {
    const before = past.size
    for (const t of all) if (t.parent && past.has(t.parent)) past.add(t.id)
    if (before === past.size) break
  }
  return past
}
