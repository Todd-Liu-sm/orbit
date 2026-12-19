import { Codex } from './codex.mjs'
import { active, affected, validate, diff, spec, reportSchema, planSchema, planPrompt } from './plan.mjs'
import { basename } from 'node:path'
import { randomUUID } from 'node:crypto'
export const fresh = (cwd) => ({
  cwd,
  name: basename(cwd),
  version: 0,
  seq: 0,
  goal: '',
  tasks: [],
  events: [],
  reports: [],
  approvals: [],
  versions: [],
  hold: false,
  conversation: { id: randomUUID(), messages: [] },
  interactionRequests: {},
})
const message = (e) => String(e?.message || e).slice(0, 2000)
const delay = (ms) => new Promise((r) => setTimeout(r, ms))
const task = (t) => ({ ...t, status: 'ready', notes: [], log: [] })
const interactionError = (code, text, retryable = false) => ({ code, message: text, retryable })
const actionError = (code, text, status = 400, retryable = false) =>
  Object.assign(new Error(text), { code, status, retryable })

export class Engine {
  jobs = new Map()
  constructor(s, save, notify = () => {}, factory = () => new Codex()) {
    this.s = s
    this.save = save
    this.notify = notify
    this.factory = factory
    s.conversation ||= { id: randomUUID(), messages: [] }
    s.interactionRequests ||= {}
    if (s.conversation.activeTurn) {
      const a = s.conversation.messages.find((m) => m.id === s.conversation.activeTurn.assistantMessageId)
      if (a && !['completed', 'interrupted', 'failed'].includes(a.status)) {
        a.status = 'failed'
        a.updatedAt = Date.now()
        a.error = interactionError('CODEX_DISCONNECTED', '上次会话连接已中断', true)
      }
      delete s.conversation.activeTurn
    }
    s.approvals = []
    if (s.planning) {
      s.planning = false
      s.problem = '上次规划被中断，请重试'
      this.record(s.problem, { id: '@plan', owner: '规划', title: '方案规划' }, 'end')
    }
    for (const t of s.tasks)
      if (active(t)) {
        t.status = 'unknown'
        s.hold = true
        this.record('异常退出，请核对工作区后恢复', t, 'end')
      }
  }
  record(text, t, kind = 'event') {
    const s = this.s
    s.events.push({
      id: ++s.seq,
      at: Date.now(),
      task: t?.id,
      title: t?.title,
      owner: t?.owner,
      kind,
      text,
    })
    this.save(s)
  }
  async client() {
    if (!this.connection || this.c?.dead) {
      const c = (this.c = this.factory())
      c.on('event', (m) => this.receive(m))
      c.on('lost', (reason) => {
        if (c !== this.c) return
        this.connection = null
        for (const j of [...this.jobs.values()])
          if (j.chat) this.failChat(j, reason)
          else this.fail(j, reason, true)
      })
      this.connection = c
        .connect()
        .then(() => c)
        .catch((e) => {
          this.connection = null
          c.close()
          throw e
        })
    }
    return this.connection
  }
  receive({ id, method, params: p }) {
    const j = [...this.jobs.values()].find((r) => r.thread && r.thread === p?.threadId)
    if (id != null) {
      if (
        !j ||
        j.plan ||
        !j.t.write ||
        j.stop ||
        !['item/commandExecution/requestApproval', 'item/fileChange/requestApproval'].includes(method)
      ) {
        this.c.send({ id, error: { code: -32601, message: 'Orbit 拒绝未授权的请求' } })
        return
      }
      this.s.approvals.push({
        id,
        task: j.t.id,
        text: [p.command, p.reason, p.grantRoot, p.cwd].filter(Boolean).join('\n') || '申请修改文件',
        method,
      })
      this.record('等待操作授权', j.t)
      this.notify('等待操作授权', j.t.title)
      return
    }
    if (!j) return
    if (j.chat) return this.receiveChat(j, method, p)
    const t = j.t
    if (method === 'turn/started') {
      j.turn = p.turn.id
      t.turn = j.turn
      if (!j.stop) t.status = 'running'
      this.record('开始执行', t, 'start')
    }
    if (method === 'error') {
      j.problem = p.error?.message
      this.record(j.problem || '连接异常', t)
    }
    if (method === 'item/started' && !j.plan) {
      const a = p.item
      if (a.type === 'commandExecution') this.record('执行命令 ' + a.command.slice(-130), t, 'work')
      if (a.type === 'fileChange')
        this.record('写入 ' + a.changes.map((c) => c.path).join('，'), t, 'work')
    }
    if (method === 'item/completed') {
      const a = p.item
      let line = ''
      if (a.type === 'agentMessage') {
        j.result = a.text
        if (!a.text.trim().startsWith('{')) line = a.text
      }
      if (a.type === 'commandExecution')
        line =
          '$ ' + a.command + '\n退出码 ' + a.exitCode + '\n' + (a.aggregatedOutput || '').slice(-3500)
      if (a.type === 'fileChange')
        line = a.changes
          .map((c) => c.path + '\n' + c.diff)
          .join('\n')
          .slice(0, 7000)
      if (line && !j.plan) {
        t.log.push(line)
        this.record(
          a.type === 'commandExecution' ? '命令完成 · 退出码 ' + a.exitCode : line.slice(0, 120),
          t,
          'work',
        )
      }
    }
    if (method === 'turn/completed') this.finish(j, p.turn)
  }
  receiveChat(j, method, p) {
    if (this.jobs.get('@conversation') !== j) return
    const conversation = this.s.conversation
    const assistant = conversation.messages.find((m) => m.id === j.assistantMessageId)
    if (!assistant) return
    if (method === 'turn/started') {
      j.turn = p.turn.id
      conversation.activeTurn.id = j.turn
      conversation.activeTurn.status = 'streaming'
      conversation.activeTurn.startedAt = Date.now()
      assistant.status = 'streaming'
      assistant.updatedAt = Date.now()
      this.save(this.s)
      return
    }
    if (method === 'item/agentMessage/delta') {
      const delta = typeof p.delta === 'string' ? p.delta : p.delta?.text
      if (typeof delta === 'string' && assistant.status === 'streaming') {
        assistant.content += delta
        assistant.updatedAt = Date.now()
        this.save(this.s)
      }
      return
    }
    if (method === 'item/completed' && p.item?.type === 'agentMessage') {
      const text = p.item.text || ''
      if (assistant.status === 'streaming' && text) {
        assistant.content = text.startsWith(assistant.content) ? text : assistant.content || text
        assistant.updatedAt = Date.now()
        this.save(this.s)
      }
      return
    }
    if (method === 'error') j.problem = p.error?.message || '生成失败'
    if (method !== 'turn/completed') return
    this.jobs.delete('@conversation')
    delete conversation.activeTurn
    assistant.updatedAt = Date.now()
    if (p.turn.status === 'interrupted') assistant.status = 'interrupted'
    else if (p.turn.status === 'completed') assistant.status = 'completed'
    else {
      assistant.status = 'failed'
      assistant.error = interactionError('CODEX_DISCONNECTED', p.turn.error?.message || j.problem || '生成失败', true)
    }
    this.save(this.s)
  }

  async startChat(j, text) {
    try {
      const c = await this.client()
      if (!this.chatThread) this.chatThread = await c.thread(this.s.cwd, false)
      j.thread = this.chatThread
      const result = await c.start(j.thread, text)
      if (!j.turn && result?.turn?.id) {
        j.turn = result.turn.id
        if (this.s.conversation.activeTurn) this.s.conversation.activeTurn.id = j.turn
      }
    } catch (e) {
      this.failChat(j, e)
    }
  }

  failChat(j, error) {
    if (this.jobs.get('@conversation') !== j) return
    this.jobs.delete('@conversation')
    const conversation = this.s.conversation
    delete conversation.activeTurn
    const assistant = conversation.messages.find((m) => m.id === j.assistantMessageId)
    if (assistant) {
      assistant.status = 'failed'
      assistant.updatedAt = Date.now()
      assistant.error = interactionError('CODEX_DISCONNECTED', message(error), true)
    }
    this.save(this.s)
  }

  async interruptChat(j) {
    if (!j?.turn) {
      const assistant = this.s.conversation.messages.find((m) => m.id === j?.assistantMessageId)
      if (assistant) {
        assistant.status = 'interrupted'
        assistant.updatedAt = Date.now()
      }
      this.jobs.delete('@conversation')
      delete this.s.conversation.activeTurn
      this.save(this.s)
      return
    }
    try {
      await this.c.interrupt(j.thread, j.turn)
    } catch (e) {
      const assistant = this.s.conversation.messages.find((m) => m.id === j.assistantMessageId)
      if (assistant && assistant.status === 'interrupting') {
        assistant.status = 'streaming'
        assistant.updatedAt = Date.now()
        assistant.error = interactionError('CODEX_DISCONNECTED', message(e), true)
        this.s.conversation.activeTurn.status = 'streaming'
        this.save(this.s)
      }
    }
  }
  release(j) {
    this.jobs.delete(j.t.id)
    this.s.approvals = this.s.approvals.filter((a) => a.task !== j.t.id)
    if (j.plan) this.s.planning = false
    if (j.thread && !this.c.dead)
      this.c.call('thread/unsubscribe', { threadId: j.thread }).catch(() => {})
  }
  fail(j, error, uncertain = false) {
    if (!this.jobs.has(j.t.id)) return
    this.release(j)
    const t = j.t,
      reason = message(error)
    if (j.plan) this.s.problem = reason
    else {
      t.status = uncertain ? 'unknown' : 'failed'
      if (uncertain) this.s.hold = true
      t.log.push(reason)
    }
    this.record(reason, t, 'end')
    this.notify('需要检查', t.title)
    this.tick()
  }
  finish(j, turn) {
    if (turn.status === 'interrupted') {
      this.release(j)
      j.t.status = 'paused'
      this.record('已中断，保留已有改动', j.t, 'end')
      this.tick()
      return
    }
    if (turn.status !== 'completed') return this.fail(j, turn.error || j.problem || '执行失败')
    const t = j.t,
      s = this.s
    try {
      const out = JSON.parse(j.result)
      if (j.plan) {
        if (out.question && !out.tasks.length) s.question = out.question
        else {
          s.draft = validate(out.tasks)
          s.base = s.version
          s.question = ''
        }
        this.release(j)
        this.record(s.question || '新计划待审阅', t, 'end')
      } else {
        if (typeof out.passed !== 'boolean' || !out.evidence) throw Error('未返回验收证据')
        const report = {
          ...out,
          task: t.id,
          title: t.title,
          at: Date.now(),
          version: s.version,
          run: t.run,
          log: [...t.log],
        }
        s.reports.unshift(report)
        t.status = out.passed ? (t.gate ? 'review' : 'done') : 'failed'
        this.release(j)
        this.record((out.passed ? '已交付' : '未通过') + ' · ' + out.summary, t, 'end')
        this.notify(t.gate ? '阶段待验收' : '阶段报告', t.title)
      }
      this.tick()
    } catch (e) {
      this.fail(j, e)
    }
  }
  async launch(t, prompt, plan = false) {
    const j = { t, plan }
    this.jobs.set(t.id, j)
    t.status = 'starting'
    t.run = randomUUID()
    this.record('正在连接 Codex', t)
    try {
      const c = await this.client()
      if (j.stop) return this.finish(j, { status: 'interrupted' })
      j.thread = await c.thread(this.s.cwd, !!t.write)
      t.thread = j.thread
      if (j.stop) return this.finish(j, { status: 'interrupted' })
      const result = await c.start(j.thread, prompt, plan ? planSchema : reportSchema)
      j.turn = result.turn.id
      if (j.stop && this.jobs.get(t.id) === j) await this.stop(j)
    } catch (e) {
      this.fail(j, e, message(e).includes('超时'))
    }
  }
  tick() {
    const s = this.s
    if (s.hold) return
    for (const t of s.tasks) {
      if (
        t.status !== 'ready' ||
        (t.write && s.tasks.some((a) => a.status === 'unknown' && a.write)) ||
        t.deps.some((d) => s.tasks.find((a) => a.id === d)?.status !== 'done')
      )
        continue
      if (s.tasks.some((a) => active(a) && (a.owner === t.owner || (a.write && t.write)))) continue
      const context = [...t.deps, t.id]
        .map((id) => s.reports.find((r) => r.task === id))
        .filter(Boolean)
        .map(({ summary, evidence, risk }) => ({ summary, evidence, risk }))
      this.launch(
        t,
        '你是' +
          t.owner +
          ' Agent。本轮唯一任务：' +
          t.title +
          '。\n' +
          t.goal +
          '\n本轮唯一验收条件：' +
          t.check +
          '。不得代替其他 Agent 做后续任务或按其他任务的标准评判结果。' +
          '\n' +
          (t.write
            ? '你负责实际实现，请立即动手创建或修改本任务所需的项目文件，保留既有改动。'
            : '只读工作，禁止改动文件。若任务为研究或制定标准，只需要交付分析结论，无需等待实现。') +
          '\n交接结果与之前的执行记录：' +
          JSON.stringify(context) +
          t.log.join('\n').slice(-4000) +
          '\n用户意见：' +
          t.notes.join('\n') +
          '\n按本任务自身的验收条件给出简明结论、具体可查证的证据、风险和建议。研究类在 evidence 中提供完整研究成果，其他任务的进度不影响本项通过。',
      )
    }
  }
  async control(j, note) {
    for (let i = 0; i < 7; i++) {
      if (this.jobs.get(j.t.id) !== j) return false
      try {
        if (note) await this.c.steer(j.thread, j.turn, note)
        else await this.c.interrupt(j.thread, j.turn)
        return true
      } catch (e) {
        if (!/no active turn/i.test(message(e)) || i === 6) throw e
        await delay(450)
      }
    }
  }
  async stop(j) {
    j.stop = true
    j.t.status = 'stopping'
    this.record('请求中断', j.t)
    for (const a of this.s.approvals.filter((a) => a.task === j.t.id)) this.answer(a, false)
    if (!j.turn || j.sent) return
    j.sent = true
    try {
      await this.control(j)
      await new Promise((resolve) => setTimeout(resolve, 12000).unref())
      if (this.jobs.get(j.t.id) === j) throw Error('尚未确认停止，请重试')
    } catch (e) {
      if (this.jobs.get(j.t.id) === j) {
        j.sent = false
        j.t.status = 'stuck'
        this.record('停止失败 ' + message(e), j.t)
      }
    }
  }
  answer(a, yes) {
    if (!a) throw Error('请求已过期')
    this.c.send({ id: a.id, result: { decision: yes ? 'accept' : 'decline' } })
    this.s.approvals = this.s.approvals.filter((v) => v !== a)
    this.record(
      yes ? '已批准本次操作' : '已拒绝操作',
      this.s.tasks.find((t) => t.id === a.task),
    )
  }
  async action(b) {
    const s = this.s,
      ids = b.ids || [],
      chosen = s.tasks.filter((t) => ids.includes(t.id)),
      text = b.text?.trim()
    if (['sendMessage', 'interruptTurn', 'retryMessage'].includes(b.type))
      return this.conversationAction(b)
    if (b.version !== s.version) throw Error('计划已更新，请重新预览')
    if (b.type === 'authorize')
      return this.answer(
        s.approvals.find((v) => v.id === b.id),
        b.yes === true,
      )
    if (b.type === 'cancelPlan') {
      const j = this.jobs.get('@plan')
      if (j) void this.stop(j)
      return
    }
    if (b.type === 'plan') {
      if (!text || s.planning) throw Error('请填写目标或等待规划完成')
      s.problem = ''
      s.planning = true
      if (!s.version && !s.draft) s.goal = s.question ? s.goal + '\n' + s.question + '\n' + text : text
      s.planRequest =
        s.question && s.version ? (s.planRequest || '') + '\n' + s.question + '\n' + text : text
      s.question = ''
      this.launch(
        { id: '@plan', owner: '规划', title: '方案规划' },
        planPrompt +
          '\n项目目标：' +
          s.goal +
          '\n现有任务：' +
          JSON.stringify(s.draft || s.tasks.map(spec)) +
          '\n选区：' +
          ids.join(',') +
          '\n要求：' +
          s.planRequest,
        true,
      )
      return
    }
    if (b.type === 'apply') {
      if (s.tasks.some((t) => t.status === 'unknown')) throw Error('请先核对并恢复异常中断的任务')
      if (s.planning) throw Error('请先等待规划完成')
      const next = validate(b.tasks),
        change = diff(s.tasks, next)
      if (s.tasks.some((t) => change.includes(t.id) && active(t)))
        throw Error('请先暂停受影响的任务并等待停止确认')
      s.tasks = next.map((n) => {
        const old = s.tasks.find((t) => t.id === n.id)
        if (!old) return task(n)
        if (!change.includes(n.id)) return old
        return {
          ...task(n),
          log: old.log,
          notes: old.notes,
          status: old.status === 'paused' ? 'paused' : 'ready',
        }
      })
      s.draft = null
      s.question = ''
      s.version++
      s.versions.push({ at: Date.now(), tasks: next })
      this.record('确认计划 v' + s.version + ' · ' + change.join('、'))
    } else if (b.type === 'pause') {
      if (b.all) s.hold = true
      const targets = affected(s.tasks, ids)
      for (const t of s.tasks)
        if (b.all || targets.includes(t.id)) {
          if (active(t)) void this.stop(this.jobs.get(t.id))
          else if (t.status === 'ready' && (b.all || ids.includes(t.id))) t.status = 'paused'
        }
      if (b.all && s.planning) void this.stop(this.jobs.get('@plan'))
      this.record(b.all ? '暂停整个项目' : '暂停选区 ' + ids.join('、'))
    } else if (b.type === 'resume') {
      if (b.all) s.hold = false
      for (const t of b.all ? s.tasks : chosen)
        if (t.status === 'paused' || (!b.all && ['unknown', 'failed'].includes(t.status))) {
          if (text) t.notes.push(text)
          t.status = 'ready'
          this.record('恢复任务', t)
        }
    } else if (b.type === 'approve' || b.type === 'redo') {
      for (const t of chosen)
        if (t.status === 'review') {
          if (b.type === 'redo' && !text) throw Error('请先填写修改意见')
          t.status = b.type === 'approve' ? 'done' : 'ready'
          if (text) t.notes.push(text)
          this.record(t.status === 'done' ? '人工验收通过' : '退回修改 ' + text, t)
        }
    } else if (b.type === 'note' && text && chosen.length) {
      await Promise.all(
        chosen.map(async (t) => {
          t.notes.push(text)
          const j = this.jobs.get(t.id)
          const sent =
            j?.turn && t.status === 'running' && (await this.control(j, text).catch(() => false))
          this.record((sent ? '已送达当前轮次' : '已保存，下一轮生效') + ' · ' + text, t, 'note')
        }),
      )
    } else throw Error('请选择任务并输入内容')
    this.save(s)
    this.tick()
  }

  conversationAction(b) {
    const s = this.s,
      conversation = s.conversation
    if (!b.requestId) throw actionError('INVALID_REQUEST', '缺少 requestId')
    const fingerprint = JSON.stringify({ ...b, version: undefined })
    const prior = s.interactionRequests[b.requestId]
    if (prior) {
      if (prior.fingerprint !== fingerprint)
        throw actionError('REQUEST_CONFLICT', 'requestId 已用于其他请求', 409)
      return prior.result
    }
    const remember = (result) => {
      s.interactionRequests[b.requestId] = { fingerprint, result }
      return result
    }
    if (b.type === 'sendMessage') {
      const text = b.text?.trim()
      if (!text) throw actionError('INVALID_REQUEST', '消息不能为空')
      if (conversation.activeTurn) throw actionError('TURN_ACTIVE', '请先等待当前回复完成', 409)
      const now = Date.now(),
        user = {
          id: randomUUID(), role: 'user', status: 'completed', content: text,
          createdAt: now, updatedAt: now, requestId: b.requestId,
        },
        assistant = {
          id: randomUUID(), role: 'assistant', status: 'queued', content: '',
          createdAt: now, updatedAt: now, replyTo: user.id, sourceUserMessageId: user.id,
        }
      conversation.messages.push(user, assistant)
      conversation.activeTurn = {
        id: '', requestId: b.requestId, userMessageId: user.id,
        assistantMessageId: assistant.id, status: 'queued',
      }
      const j = { chat: true, assistantMessageId: assistant.id }
      this.jobs.set('@conversation', j)
      const result = remember({ ok: true, requestId: b.requestId, version: s.version })
      this.save(s)
      void this.startChat(j, text)
      return result
    }
    if (b.type === 'interruptTurn') {
      const active = conversation.activeTurn
      if (!active || (b.turnId && active.id && b.turnId !== active.id))
        throw actionError('TURN_NOT_FOUND', '当前轮次不存在')
      const assistant = conversation.messages.find((m) => m.id === active.assistantMessageId)
      assistant.status = 'interrupting'
      assistant.updatedAt = Date.now()
      active.status = 'interrupting'
      const result = remember({ ok: true, requestId: b.requestId, version: s.version })
      this.save(s)
      void this.interruptChat(this.jobs.get('@conversation'))
      return result
    }
    const original = conversation.messages.find((m) => m.id === b.messageId && m.role === 'assistant')
    if (!original || !['failed', 'interrupted'].includes(original.status))
      throw actionError('INVALID_REQUEST', '只能重试失败或已停止的回复')
    if (conversation.activeTurn) throw actionError('TURN_ACTIVE', '请先等待当前回复完成', 409)
    const user = conversation.messages.find((m) => m.id === original.sourceUserMessageId)
    if (!user) throw actionError('INVALID_REQUEST', '找不到原始用户消息')
    const now = Date.now(),
      assistant = {
        id: randomUUID(), role: 'assistant', status: 'queued', content: '',
        createdAt: now, updatedAt: now, requestId: b.requestId, replyTo: original.id,
        sourceUserMessageId: user.id,
      }
    conversation.messages.push(assistant)
    conversation.activeTurn = {
      id: '', requestId: b.requestId, userMessageId: user.id,
      assistantMessageId: assistant.id, status: 'queued',
    }
    const j = { chat: true, assistantMessageId: assistant.id }
    this.jobs.set('@conversation', j)
    const result = remember({ ok: true, requestId: b.requestId, version: s.version })
    this.save(s)
    void this.startChat(j, user.content)
    return result
  }
}
