export type Task = {
  id: string
  title: string
  goal: string
  owner: string
  write: boolean
  deps: string[]
  gate: boolean
  check: string
  status: string
  log: string[]
  notes: string[]
  run?: string
}
export type Report = {
  task: string
  title: string
  at: number
  summary: string
  evidence: string
  risk: string
  next: string
  passed: boolean
  log: string[]
  version: number
  run?: string
}
export type Entry = {
  at: number
  id: number
  task?: string
  owner?: string
  title?: string
  kind: string
  text: string
}
export type InteractionError = {
  code: string
  message: string
  retryable: boolean
}
export type Message = {
  id: string
  role: 'user' | 'assistant' | 'system' | 'tool'
  status: 'queued' | 'streaming' | 'completed' | 'interrupting' | 'interrupted' | 'failed'
  content: string
  createdAt: number
  updatedAt: number
  requestId?: string
  replyTo?: string
  sourceUserMessageId?: string
  error?: InteractionError
}
export type Conversation = {
  id: string
  messages: Message[]
  activeTurn?: {
    id: string
    requestId: string
    userMessageId: string
    assistantMessageId: string
    status: 'queued' | 'streaming' | 'interrupting'
    startedAt?: number
  }
}
export type Project = {
  name: string
  cwd: string
  version: number
  goal: string
  events: Entry[]
  reports: Report[]
  tasks: Task[]
  draft?: Task[]
  planning: boolean
  planRequest?: string
  question?: string
  problem?: string
  hold: boolean
  approvals: { id: number; task: string; text: string }[]
  versions: { at: number; tasks: Task[] }[]
  conversation?: Conversation
}
export const status: Record<string, string> = {
  done: '已完成',
  review: '待验收',
  failed: '未通过',
  unknown: '需核对',
  stuck: '停止失败',
  running: '执行中',
  starting: '连接中',
  paused: '已暂停',
  stopping: '停止中',
  ready: '待开始',
  blocked: '等待依赖',
}
export const roles = ['研究', '设计', '开发', '验证']
export const label = (t: Task, tasks: Task[]) =>
  t.status === 'ready' && t.deps.some((d) => tasks.find((a) => a.id === d)?.status !== 'done')
    ? 'blocked'
    : t.status
export const clock = (at: number) =>
  new Date(at).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
export function example(): Project {
  const tasks: Task[] = [],
    reports: Report[] = [],
    events: Entry[] = []
  const now = Date.now()
  function add(
    title: string,
    goal: string,
    owner: string,
    deps: string[],
    state: string,
    start: number,
    end: number,
    check: string,
  ) {
    const id = 'T' + (tasks.length + 1),
      t = {
        id,
        title,
        goal,
        owner,
        deps,
        write: owner === '开发',
        status: state,
        gate: state === 'review' || state === 'blocked',
        check,
        log: [goal],
        notes: [],
      }
    tasks.push(t)
    const event = (kind: string, text: string, min: number) =>
      events.push({ at: now - min * 60000, id: events.length + 1, owner, task: id, title, kind, text })
    if (start) event('start', '开始执行「' + title + '」', start)
    if (end) {
      event('end', (state === 'review' ? '提交验收' : '完成') + '「' + title + '」', end)
      reports.unshift({
        task: id,
        at: now - end * 60000,
        title,
        summary: goal,
        evidence: check + '（示例）',
        risk: '联调前需要核对交接结果',
        next: '确认满足标准后进入下一阶段',
        log: t.log,
        version: 1,
        passed: true,
      })
    }
  }
  add('需求与目标梳理', '明确交互台首版范围', '研究', [], 'done', 53, 45, '明确执行、验收和干预三个场景')
  add('交互原型设计', '定义全景图与协作时间线', '设计', ['T1'], 'done', 45, 27, '两种视图保持相同选区')
  add('执行架构设计', '确定任务调度与事件流', '研究', ['T1'], 'done', 45, 31, '调度器可以隔离读写任务')
  add('项目画布开发', '实现节点布局与分层缩放', '开发', ['T2'], 'running', 26, 0, '三种缩放层级可用')
  add(
    '视觉方案验收',
    '检查布局、颜色与动效',
    '设计',
    ['T2'],
    'review',
    25,
    5,
    '设计规范和交互原型均已提交',
  )
  add(
    'Agent 控制验证',
    '验证中断与恢复机制',
    '验证',
    ['T3'],
    'running',
    30,
    0,
    '暂停一条路线不影响另一条',
  )
  add('集成与交付', '跑通完整项目流程', '开发', ['T4', 'T5', 'T6'], 'ready', 0, 0, '端到端执行通过')
  events.push(
    {
      at: now - 65000,
      id: 30,
      task: 'T4',
      owner: '开发',
      kind: 'work',
      title: tasks[3].title,
      text: '正在实现画布缩放',
    },
    {
      at: now - 3 * 60000,
      id: 31,
      task: 'T6',
      owner: '验证',
      kind: 'work',
      title: tasks[5].title,
      text: '开始验证局部暂停',
    },
  )
  return {
    name: 'Orbit 交互台',
    cwd: '示例项目',
    goal: '构建一个可视化的多 Agent 项目交互台',
    tasks,
    reports,
    events: events.sort((a, b) => a.at - b.at),
    version: 1,
    planning: false,
    approvals: [],
    hold: false,
    versions: [],
  }
}
