import { DatabaseSync } from 'node:sqlite'
import { join, basename } from 'node:path'
import { homedir } from 'node:os'
import { openSync, readSync, closeSync, statSync, realpathSync } from 'node:fs'
export const root = process.env.CODEX_HOME || join(homedir(), '.codex')
export const clean = (s) =>
  String(s || '')
    .replace(/^\\\\\?\\/, '')
    .replaceAll('/', '\\')
    .replace(/\\$/, '')
    .toLowerCase()
const scrub = (s) =>
  String(s || '')
    .replace(/(?:bearer\s+|sk-|(?:password|token|secret|api_key)\s*[:=]\s*)[^\s"']+/gi, '[已隐藏]')
    .replace(/#\w{40,}/g, '#…')
    .slice(0, 2200)
function query(name, sql) {
  let db
  try {
    db = new DatabaseSync(join(root, name + '.sqlite'), { readOnly: true })
    return db.prepare(sql).all()
  } catch {
    return []
  } finally {
    db?.close()
  }
}
export function index() {
  const edges = query('state_5', 'select * from thread_spawn_edges')
  const goals = query('goals_1', 'select thread_id,objective,status from thread_goals')
  const rows = query(
    'state_5',
    'select id,title,cwd,model,reasoning_effort effort,updated_at_ms updated,tokens_used tokens,agent_nickname nick,agent_role role,rollout_path path,source from threads where archived=0 order by updated_at_ms desc',
  )
  return rows.map(({ source, ...t }) => {
    let parent = edges.find((a) => a.child_thread_id === t.id)?.parent_thread_id
    try {
      parent ||= JSON.parse(source).subagent?.thread_spawn?.parent_thread_id
    } catch {}
    const goal = goals.find((a) => a.thread_id === t.id)
    return {
      ...t,
      parent,
      title:
        scrub(t.title)
          .replace(/^\[\$[^\]]+\]\([^)]*\)\s*/, '')
          .slice(0, 95) || '未命名对话',
      cwd: t.cwd.replace(/^\\\\\?\\/, ''),
      goal: scrub(goal?.objective),
      goalState: goal?.status,
    }
  })
}
export function route() {
  const raw = query(
    '.codex-global-state',
    "select value from settings where key='desktop-last-route-v1'",
  )[0]?.value
  return raw?.match(/\/local\/([\da-f-]{36})/i)?.[1]
}
export function empty() {
  return { events: [], usage: [], limits: null, files: [], state: 'idle', warnings: 0, offset: 0 }
}
const textOf = (a) =>
  a.text ||
  a.content
    ?.map?.((c) => c.text)
    .filter(Boolean)
    .join('\n')
export function parse(s, v) {
  const p = v.payload || {},
    time = Date.parse(v.timestamp) || 0,
    k = p.type || ''
  const emit = (kind, txt, extra = {}) => {
    if (!txt) return
    s.events.push({ time, kind, text: scrub(txt), turn: p.turn_id || s.turn, ...extra })
    if (s.events.length > 2400) s.events.splice(0, 200)
  }
  if (v.type === 'turn_context') {
    s.model = p.model
    s.effort = p.effort
    return
  }
  if (v.type === 'token_usage_record') {
    s.model = p.model || s.model
    s.turnUsage = p.turn_token_usage
    if (p.thread_token_usage) {
      s.total = p.thread_token_usage
      s.last = p.usage
    }
    return
  }
  if (v.type === 'compacted' || ['context_compacted', 'context_compaction'].includes(k)) {
    const retained = p.retained_context
    if (retained) {
      const messages = retained.user_messages || []
      const kept = messages.filter((m) => m.complete && m.turn_id)
      for (const e of s.events)
        if (e.kind === 'user')
          e.retained = kept.some((m) => m.turn_id === e.turn && scrub(m.text).includes(e.text))
      s.retention = {
        messages: messages.length,
        complete: kept.length,
        answers: retained.verified_answers?.length || 0,
        incomplete: !!retained.incomplete,
      }
    }
    if (!s.events.some((e) => e.kind === 'compact' && Math.abs(time - e.time) < 2000))
      emit('compact', '上下文已压缩')
    return
  }
  if (v.type === 'retained_context' && k === 'verified_answer' && Array.isArray(p.questions)) {
    for (const q of p.questions)
      if (q.question && q.answer) emit('decision', q.question + ' → ' + q.answer)
    return
  }
  if (v.type !== 'event_msg') return
  if (k === 'task_started') {
    s.turn = p.turn_id
    s.window = p.model_context_window || s.window
    s.state = 'active'
    emit('start', '开始处理请求')
  } else if (k === 'token_count') {
    if (p.rate_limits?.primary) {
      s.limits = p.rate_limits
      s.limitTime = time
    }
    if (p.info?.total_token_usage) {
      const { total_token_usage: u, last_token_usage: l, model_context_window: w } = p.info
      s.window = w || s.window
      if (u.total_tokens !== s.usage.at(-1)?.total)
        s.usage.push({ time, total: u.total_tokens, context: l?.input_tokens, out: u.output_tokens })
      s.usage = s.usage.slice(-500)
      s.total = u
      s.last = l
    }
  } else if (k === 'task_complete' || k === 'turn_aborted') {
    s.state = k === 'task_complete' ? 'done' : 'paused'
    emit(s.state, s.state === 'done' ? '本轮完成' : '本轮中断', {
      duration: p.duration_ms,
      latency: p.time_to_first_token_ms,
    })
  } else if (k === 'error' || k === 'stream_error') {
    emit('error', p.message || '执行异常')
  } else if (k.startsWith('collab_'))
    emit('team', k + ' ' + (p.agent_nickname || p.new_thread_id || p.receiver_thread_id || ''), {
      child: p.new_thread_id || p.receiver_thread_id,
    })
  else if (k === 'item_completed') {
    const a = p.item || {},
      kind = a.type || ''
    const extra = { duration: p.completed_at_ms - p.started_at_ms, status: a.status }
    if (kind === 'UserMessage') {
      const text = textOf(a)?.trim()
      if (
        text &&
        !/^<(environment_context|codex_internal_context|skill>|permissions|user_instructions)|^# AGENTS\.md/.test(
          text,
        )
      )
        emit('user', text)
    } else if (kind === 'AgentMessage') emit('answer', textOf(a))
    else if (kind === 'Plan') emit('plan', a.text)
    else if (kind === 'CommandExecution') {
      const cmd = (
        Array.isArray(a.command)
          ? a.command.slice(/powershell|pwsh|bash|cmd\.exe/i.test(a.command[0]) ? 2 : 0).join(' ')
          : String(a.command || '')
      )
        .split(/ -Command /i)
        .at(-1)
        .replace(/^["']|["']$/g, '')
      emit(
        a.exit_code
          ? 'error'
          : /Get-Content|Select-String|\brg\b|\bcat\b/i.test(cmd)
            ? 'read'
            : /test|check|build/i.test(cmd)
              ? 'test'
              : 'tool',
        cmd,
        { ...extra, code: a.exit_code },
      )
    } else if (kind === 'FileChange') {
      const files = Array.isArray(a.changes)
        ? a.changes.map((x) => x.path)
        : Object.keys(a.changes || {})
      s.files = [...new Set([...s.files, ...files])]
      emit('write', files.map((f) => basename(f)).join(' · '), extra)
    } else if (kind === 'McpToolCall') emit('tool', a.server + ' / ' + a.tool, extra)
    else if (kind === 'ImageView') emit('read', basename(a.path || '图片'))
    else if (kind === 'ContextCompaction')
      parse(s, { timestamp: v.timestamp, type: 'event_msg', payload: { type: 'context_compacted' } })
    else if (kind === 'SubAgentActivity' && a.agent_thread_id) {
      const info =
        { started: '发起委派', completed: '执行结束', interacted: '协作消息' }[a.kind] || '协作'
      emit('team', info + ' · ' + (a.agent_path || a.agent_thread_id), {
        child: a.agent_thread_id,
        phase: a.kind,
        agentPath: a.agent_path,
      })
    } else if (kind.includes('Collab')) emit('team', a.tool || kind, extra)
    else if (a.query) emit('search', a.query)
  } else if (k === 'user_message') emit('user', p.message)
  else if (k === 'agent_message') emit('answer', p.message)
  else if (k === 'exec_command_end') emit('tool', p.command?.join?.(' '), { code: p.exit_code })
}
const cache = new Map()
export function readThread(t) {
  let s = cache.get(t.id) || empty(),
    fd
  try {
    const file = realpathSync.native(t.path)
    if (!clean(file).startsWith(clean(join(root, 'sessions')) + '\\') || !file.endsWith('.jsonl'))
      throw Error()
    const st = statSync(file)
    if (st.size < s.offset || s.path !== file || s.ino !== st.ino) s = empty()
    s.path = file
    s.ino = st.ino
    if (st.size > s.offset) {
      fd = openSync(file, 'r')
      // 只推进完整的 UTF-8 行，写到一半的记录留给下次轮询。
      const buf = Buffer.alloc(Math.min(st.size - s.offset, 32 * 1024 * 1024))
      const bytes = readSync(fd, buf, 0, buf.length, s.offset)
      const end = buf.subarray(0, bytes).lastIndexOf(10) + 1
      if (!end && bytes === 32 * 1024 * 1024) {
        s.offset += bytes
        s.warnings++
      } else {
        for (const line of buf.toString('utf8', 0, end).split('\n'))
          if (line.trim())
            try {
              const ordinal = s.lineNumber || 0
              s.lineNumber = ordinal + 1
              if (ordinal < (s.ownStart || 0)) continue
              const record = JSON.parse(line)
              // 子线程会复制上游历史，其中可能包含另一份 session_meta。
              if (ordinal === 0 && record.type === 'session_meta') {
                const meta = record.payload
                if (meta.id === t.id && meta.parent_thread_id) {
                  s.agentPath = meta.agent_path
                  if (Number.isSafeInteger(meta.subagent_history_start_ordinal))
                    s.ownStart = meta.subagent_history_start_ordinal
                }
              }
              parse(s, record)
            } catch {
              s.warnings++
            }
        s.offset += end
      }
    }
    cache.set(t.id, s)
    if (cache.size > 120) cache.delete(cache.keys().next().value)
  } catch {
    return { ...empty(), unavailable: true }
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
  const { path, ino, ...safe } = s
  return safe
}
export function follow(rows, bound, lastRoute, currentRoute, cwd) {
  const valid = (id) => rows.some((t) => t.id === id && !t.parent)
  if (lastRoute && currentRoute !== lastRoute && valid(currentRoute)) return currentRoute
  if (valid(bound) && clean(rows.find((t) => t.id === bound).cwd) === clean(cwd)) return bound
  const local = rows.filter((t) => clean(t.cwd) === clean(cwd) && !t.parent)
  if (local.length === 1) return local[0].id
  if (local.some((t) => t.id === currentRoute)) return currentRoute
  return ''
}
export function collect(rows, id, mode, cwd) {
  const chosen = rows.find((t) => t.id === id)
  const take = new Set(
    rows
      .filter(
        (t) =>
          mode === 'global' ||
          (mode === 'project' ? clean(t.cwd) === clean(chosen?.cwd || cwd) : t.id === id),
      )
      .map((t) => t.id),
  )
  for (let i = 0; i < rows.length; i++) {
    const before = take.size
    for (const t of rows) if (t.parent && take.has(t.parent)) take.add(t.id)
    if (before === take.size) break
  }
  return rows
    .filter((t) => take.has(t.id))
    .map(({ path, ...t }) => ({
      ...t,
      ...readThread({ ...t, path }),
      model: cache.get(t.id)?.model || t.model,
      effort: cache.get(t.id)?.effort || t.effort,
    }))
}
