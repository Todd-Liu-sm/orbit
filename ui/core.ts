export type Ev = {
  kind: string
  time: number
  text: string
  turn?: string
  duration?: number
  latency?: number
  status?: string
  retained?: boolean
  child?: string
  phase?: string
  agentPath?: string
}
export type Thread = {
  id: string
  retention?: { messages: number; complete: number; answers: number; incomplete: boolean }
  turnUsage?: any
  parent?: string
  agentPath?: string
  nick?: string
  role?: string
  title: string
  cwd: string
  model?: string
  effort?: string
  goal?: string
  goalState?: string
  state: string
  events: Ev[]
  usage: any[]
  files: string[]
  limitTime: number
  limits: any
  last: any
  total: any
  window: number
  tokens: number
  unavailable?: boolean
  warnings: number
}
export type Data = {
  threads: Thread[]
  rows: Thread[]
  id: string
  cwd: string
  active: string
  mode: string
  prefs: any
  notes: any[]
  recalls: any[]
  history: any[]
  topic: string
  selected: string[]
  hasKey: boolean
}
export const views = ['全景图', '时间线', '数据面板', '上下文透视']
export const skins = ['动物', '机器人', '小精灵', '像素']
export const colors = ['#e88846', '#56ae92', '#8a86dc', '#e6ad31', '#72a7d8', '#e67983']
export const titles: Record<string, string> = {
  decision: '已确认选择',
  start: '开始',
  user: '用户需求',
  answer: '工作汇报',
  read: '阅读',
  write: '写文件',
  tool: '工具调用',
  test: '验证',
  error: '异常',
  team: '协作',
  search: '搜索',
  plan: '计划',
  compact: '压缩',
  done: '完成',
  paused: '中断',
  active: '处理中',
  idle: '待机',
  unknown: '状态待核实',
}
export const clock = (ms: number) =>
  ms ? new Date(ms).toLocaleTimeString('zh-CN', { hour12: false }) : '—'
export const count = (n: number) =>
  Number.isFinite(n)
    ? Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
    : '—'
export const short = (s: string, n = 60) => (s?.length > n ? s.slice(0, n) + '…' : s)
export function state(t: Thread, now: number) {
  const e = t.events.at(-1)
  if (!e || t.unavailable) return 'idle'
  if (t.state === 'active') {
    const age = now - e.time
    if (age > 600000) return 'unknown'
    return age < 18000 && ['write', 'test', 'read', 'search', 'tool', 'error', 'team'].includes(e.kind)
      ? e.kind
      : 'active'
  }
  return t.state
}
export function rules(t: Thread, notes: any[]) {
  const events = t.events,
    alerts: any[] = []
  const last = events.findLast((e) => e.kind === 'compact')
  const after = last ? events.filter((e) => e.time > last.time) : events
  if (last) {
    alerts.push({
      title: '检测到上下文压缩',
      text: '检查关键约束是否仍然有效。记录中未再次提及，不代表模型已遗忘。',
      source: last,
    })
    for (const n of notes.filter((n) => n.pin || n.tag === '约束'))
      if (!after.some((e) => e.text.includes(n.text)))
        alerts.push({ title: '压缩后尚未重申', text: n.text, source: last })
  }
  const candidates = events.filter(
    (e) =>
      e.kind === 'decision' ||
      (e.kind === 'user' &&
        /无需|不要|不得|不能|仅允许|禁止|必须|采用|确定|希望|只允许|只展示|都在原生/.test(e.text)),
  )
  if (last)
    for (const n of candidates
      .filter(
        (e) =>
          e.time < last.time &&
          !e.retained &&
          /无需|不得|不要|必须|禁止|只能|只允许|都在原生/.test(e.text),
      )
      .slice(-3)) {
      if (!after.some((e) => e.text.includes(n.text)))
        alerts.push({ title: '压缩前的要求待核对', text: n.text, source: n })
    }
  for (const n of [...notes, ...candidates]) {
    const forbidden = String(n.text).match(/(?:禁止|不要|不得|不能|无需)([^，。！\n、]{2,24})/)?.[1]
    if (!forbidden) continue
    const evidence = events.findLast(
      (e) =>
        e.time > n.time &&
        ['answer', 'write', 'plan', 'tool'].includes(e.kind) &&
        e.text.includes(forbidden) &&
        !/(禁止|不再|不要|无需|不能|不会|不得)/.test(e.text),
    )
    if (evidence) alerts.push({ title: '可能偏离约束', text: n.text, source: evidence })
  }
  return {
    alerts,
    candidates,
    goal: t.goal || events.findLast((e) => e.kind === 'user')?.text || t.title,
    summary: events.findLast((e) => e.kind === 'answer')?.text,
    question: events.findLast((e) => e.kind === 'answer' && /[?？]\s*$/.test(e.text)),
  }
}
export function metrics(t: Thread, p: any) {
  const u = t.total,
    context = t.last?.input_tokens
  const validPrices = [p.inputPrice, p.outputPrice, p.cachePrice].every(
    (x) => x != null && x !== '' && Number.isFinite(+x) && +x >= 0,
  )
  const cost =
    u && validPrices && [u.input_tokens, u.cached_input_tokens, u.output_tokens].every(Number.isFinite)
      ? ((u.input_tokens - u.cached_input_tokens) * Number(p.inputPrice) +
          u.cached_input_tokens * Number(p.cachePrice) +
          u.output_tokens * Number(p.outputPrice)) /
        1e6
      : null
  const compact = t.events.findLast((e) => e.kind === 'compact')
  const recent = t.usage.filter((a) => a.time > (compact?.time || 0)).slice(-10),
    start = recent[0],
    end = recent.at(-1)
  const growth =
    recent.length >= 3 && end.time > start.time
      ? (end.context - start.context) / (end.time - start.time)
      : 0
  const eta = growth > 0 && t.window > context ? (t.window - context) / growth : 0
  const changes = recent
    .slice(1)
    .map((e, i) => (e.context - recent[i].context) / (e.time - recent[i].time))
    .filter((n) => Number.isFinite(n) && n > 0)
  const range =
    eta && changes.length > 1
      ? [
          Math.floor((t.window - context) / Math.max(...changes) / 60000),
          Math.ceil((t.window - context) / Math.min(...changes) / 60000),
        ]
      : null
  return { cost, context, eta, range }
}
export function adapterRows(rows: unknown): Thread[] {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) throw Error('适配器需返回 1—100 条线程')
  return rows.map((r, i) => {
    if (!r || !Array.isArray(r.events) || !r.events.length) throw Error('缺少事件')
    const events = r.events.slice(-500).map((e: any) => {
      if (!e || !Object.hasOwn(titles, e.kind) || !Number.isFinite(e.time) || typeof e.text !== 'string')
        throw Error('事件无效')
      return { kind: e.kind, time: e.time, text: e.text.slice(0, 2000) }
    })
    return {
      id: 'import-' + i,
      parent:
        Number.isInteger(r.parent) && r.parent >= 0 && r.parent < i ? 'import-' + r.parent : undefined,
      title: String(r.title || '导入对话'),
      cwd: '外部适配器',
      state: ['active', 'done', 'paused', 'idle'].includes(r.state) ? r.state : 'idle',
      events,
      files: [],
      usage: [],
      limitTime: 0,
      limits: null,
      last: null,
      total: null,
      window: 0,
      tokens: NaN,
      warnings: 0,
      model: String(r.model || '未提供'),
    } as Thread
  })
}
export const packet = (threads: Thread[]) =>
  threads.map((t) => ({
    id: t.id,
    parent: t.parent,
    state: t.state,
    events: t.events.slice(-60).map(({ kind, time, duration }) => ({ kind, time, duration })),
    usage: t.total,
  }))
