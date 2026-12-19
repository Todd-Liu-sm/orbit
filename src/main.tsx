import { reportText } from './report'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { type Viewport } from '@xyflow/react'
import {
  Network,
  Folder,
  ChartNoAxesGantt,
  FileText,
  Bell,
  ArrowUp,
  ArrowRight,
  ChevronRight,
  Check,
  Pause,
  Play,
  Plus,
  X,
  SlidersHorizontal,
  PanelLeft,
  Sparkles,
  Square,
  History,
  LoaderCircle,
  Focus,
  Undo2,
  Maximize2,
  GitBranch,
  Download,
  ClipboardCheck,
  RotateCcw,
} from 'lucide-react'
import { type Project, type Task, type Report, roles, clock, example, label, status } from './model'
import { Graph, Timeline, Avatar, Badge } from './views'
import { active, diff, spec, validate } from '../server/plan.mjs'
import '@xyflow/react/dist/style.css'
import './style.css'

const token = location.hash.slice(1) || sessionStorage.getItem('orbit') || ''
if (token) {
  sessionStorage.setItem('orbit', token)
  history.replaceState(null, '', '/')
}
const demo = example()
function useProject() {
  const [value, set] = useState<Project>(),
    [online, connect] = useState(false)
  useEffect(() => {
    let disposed = false,
      timer: number,
      ws: WebSocket
    function start() {
      if (!token) return
      ws = new WebSocket('ws://' + location.host + '/stream', token)
      ws.onmessage = (e) => {
        set(JSON.parse(e.data))
        connect(true)
      }
      ws.onclose = () => {
        connect(false)
        if (!disposed) timer = window.setTimeout(start, 2500)
      }
    }
    start()
    return () => {
      disposed = true
      clearTimeout(timer)
      ws?.close()
    }
  }, [])
  return { value, online }
}
function App() {
  const { value, online } = useProject()
  const [tab, view] = useState('map'),
    [panel, show] = useState(''),
    [ids, select] = useState<string[]>([])
  const [focus, locate] = useState(''),
    [collapsed, fold] = useState(innerWidth <= 940),
    [text, write] = useState(''),
    [error, alert] = useState('')
  const editVersion = useRef(0)
  const [edit, preview] = useState<Task[]>(),
    [editId, choose] = useState(''),
    [report, read] = useState<Report>()
  const [mode, switchMode] = useState('note'),
    [busy, wait] = useState(false)
  const conversationRef = useRef<HTMLDivElement>(null)
  const vp = useRef<Viewport | undefined>(undefined)
  useEffect(() => {
    const narrow = matchMedia('(max-width:940px)')
    const resize = () => fold(narrow.matches)
    narrow.addEventListener('change', resize)
    return () => narrow.removeEventListener('change', resize)
  }, [])
  const [sample, setSample] = useState(false)
  const isDemo =
    sample ||
    (!value?.version &&
      !value?.draft &&
      !value?.planning &&
      !value?.goal &&
      !value?.conversation?.messages.length)
  const s = isDemo ? demo : value!
  const startEdit = (tasks: Task[], id = '') => {
    editVersion.current = s.version
    preview(tasks.map((t) => ({ ...spec(t) }) as Task))
    choose(id || tasks[0]?.id)
    show('edit')
  }
  useEffect(() => {
    if (value?.draft) {
      setSample(false)
      startEdit(value.draft)
    }
  }, [JSON.stringify(value?.draft)])
  useEffect(() => {
    if (error) {
      const h = setTimeout(() => alert(''), 5500)
      return () => clearTimeout(h)
    }
  }, [error])
  useEffect(() => {
    vp.current = undefined
    select([])
    locate('')
  }, [isDemo, s.version])
  useEffect(() => {
    const box = conversationRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [value?.conversation?.messages.at(-1)?.updatedAt])
  if (!value)
    return (
      <div className="loading">
        <img src="/orbit.svg" />
        <b>Orbit</b>
        {token ? '正在连接本地工作台…' : '请从 Codex 或 npm start 打开本机专属链接'}
      </div>
    )
  const toast = (e: unknown) => alert(e instanceof Error ? e.message : String(e))
  async function action(type: string, data: Record<string, unknown> = {}) {
    if (isDemo && !['plan', 'exit', 'sendMessage'].includes(type)) {
      alert('示例仅供探索。点击「创建项目」即可在工作区执行。')
      return false
    }
    if (!online || busy) return false
    wait(true)
    try {
      const res = await fetch('/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ type, version: value!.version, ids, ...data }),
      })
      if (!res.ok) {
        const raw = await res.text()
        try {
          throw Error(JSON.parse(raw).error?.message || raw)
        } catch (e) {
          if (e instanceof SyntaxError) throw Error(raw)
          throw e
        }
      }
      return true
    } catch (e) {
      toast(e)
      return false
    } finally {
      wait(false)
    }
  }
  const draftOnly = !s.version && !!s.draft?.length
  const tasks = s.tasks,
    selected = tasks.filter((t) => ids.includes(t.id)),
    t = selected[0]
  const approved = tasks.filter((a) => a.status === 'done').length
  const pending = tasks.filter((a) => ['review', 'unknown', 'failed', 'stuck'].includes(a.status))
  const working = tasks.filter(active)
  const count = pending.length + s.approvals.length
  const open = (id: string) => {
    if (!tasks.some((a) => a.id === id)) return
    select([id])
    show('task')
  }
  const jump = (id: string) => {
    select([id])
    view('map')
    locate(id + ':' + Date.now())
    show('')
  }
  const newProject = () => {
    write('')
    show('new')
  }
  const toggle = (p: string) => show(panel === p ? '' : p)
  const plans = edit || [],
    current = plans.find((a) => a.id === editId)
  const patch = (p: Partial<Task>) => preview(plans.map((a) => (a === current ? { ...a, ...p } : a)))
  const impacted = diff(tasks, plans)
  const stopList = working.filter((a) => impacted.includes(a.id))
  const multi = selected.length > 0
  const send = async () => {
    if (!text.trim()) return
    if (isDemo && value!.version) {
      alert('请先返回你的项目')
      return
    }
    const type = multi && !isDemo ? mode : 'sendMessage'
    const data = type === 'sendMessage' ? { text, requestId: crypto.randomUUID() } : { text, ids }
    if (await action(type, data)) {
      write('')
      show('')
    }
  }
  function link(from: string, to: string, old?: string) {
    try {
      const next = (draftOnly ? s.draft! : tasks).map((a) => {
        const deps = a.deps.filter((d) => d + '~' + a.id !== old)
        if (a.id === to) deps.push(from)
        return { ...a, deps }
      })
      validate(next)
      startEdit(next, to)
    } catch (e) {
      toast(e)
    }
  }
  const chooseIds = (a: string[]) => {
    select(a)
    if (panel === 'task' && a.length !== 1) show('')
  }
  const reportView = (r: Report) => {
    read(r)
    select([r.task])
    show('report')
  }
  const controls = (list: Task[]) => {
    const subset = list.map((a) => a.id)
    return (
      <>
        {list.some((a) => active(a) || a.status === 'ready') && (
          <button onClick={() => action('pause', { ids: subset })}>
            <Pause />
            暂停选区
          </button>
        )}
        {list.some((a) => ['paused', 'failed', 'unknown'].includes(a.status)) && (
          <button
            disabled={s.hold}
            onClick={() => {
              if (
                list.some((a) => a.status === 'unknown') &&
                !confirm('已核实上次执行的工作区改动并确认旧进程已退出？')
              )
                return
              action('resume', { ids: subset, text }).then((ok) => ok && write(''))
            }}
          >
            <Play />
            恢复 / 重试
          </button>
        )}
        <button onClick={() => startEdit(tasks, subset[0])}>
          <SlidersHorizontal />
          调整分工
        </button>
      </>
    )
  }
  const props = { s, ids, select: chooseIds, open }
  const draftGraph = {
    ...s,
    tasks: (s.draft || []).map((a) => ({ ...a, status: 'ready', notes: [], log: [] })),
  }
  const conversation = s.conversation
  const activeTurn = conversation?.activeTurn
  const conversationView = !!conversation?.messages.length && (
    <div className="conversation" aria-live="polite" ref={conversationRef}>
      {conversation.messages.map((message) => (
        <div key={message.id} className={'message ' + message.role}>
          <div className="messageBody">
            {message.content || (message.status === 'queued' ? '等待回复…' : '正在生成…')}
          </div>
          {message.role === 'assistant' && ['failed', 'interrupted'].includes(message.status) && (
            <div className="messageActions">
              <small>{message.error?.message || (message.status === 'interrupted' ? '已停止生成' : '生成失败')}</small>
              <button
                disabled={!!activeTurn || busy || !online}
                onClick={() => action('retryMessage', {
                  requestId: crypto.randomUUID(),
                  messageId: message.id,
                })}
              >
                <RotateCcw />
                重试
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
  const composer = (
    <div className="compose">
      <Sparkles size={20} color="#6358ea" />
      {multi && !isDemo && panel !== 'new' && (
        <select aria-label="意见类型" value={mode} onChange={(e) => switchMode(e.target.value)}>
          <option value="note">补充意见</option>
          <option value="plan">修改计划</option>
        </select>
      )}
      <input
        value={text}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (!e.nativeEvent.isComposing && e.key === 'Enter') send()
        }}
        placeholder={multi && !isDemo ? '针对所选任务提出要求…' : '给 Codex 发送消息…'}
      />
      {activeTurn && !multi ? (
        <button
          className="primary"
          title="停止生成"
          disabled={busy || activeTurn.status === 'interrupting'}
          onClick={() => action('interruptTurn', {
            requestId: crypto.randomUUID(),
            turnId: activeTurn.id,
          })}
        >
          <Square />
        </button>
      ) : (
        <button
          className="primary"
          title="发送"
          disabled={!text.trim() || busy || !online || (!multi && !!activeTurn)}
          onClick={send}
        >
          <ArrowUp />
        </button>
      )}
    </div>
  )
  return (
    <div className={'app ' + (collapsed ? 'collapsed' : '')}>
      <nav>
        <div className="brand">
          <img src="/orbit.svg" />
          Orbit
        </div>
        <button className="folder" onClick={() => toggle('workspace')} title={value.cwd}>
          <Folder />
          {value.name}
          <ChevronRight size={13} />
        </button>
        <div className="tabs">
          <button className={tab === 'map' ? 'on' : ''} onClick={() => view('map')}>
            <Network />
            项目全景
          </button>
          <button className={tab === 'time' ? 'on' : ''} onClick={() => view('time')}>
            <ChartNoAxesGantt />
            协作时间线
          </button>
        </div>
        <div className="right">
          <span className="connection">
            <i className={online ? 'green' : 'red'} />
            {online ? '本机已连接' : '连接已断开'}
          </span>
          <button className="icon bell" title="阶段报告" onClick={() => toggle('reports')}>
            <Bell />
            {!!count && <em>{count}</em>}
          </button>
          <button className="user" onClick={() => toggle('workspace')}>
            我
          </button>
        </div>
      </nav>
      <main>
        <aside>
          <section className="summary">
            <div className="line">
              <h3>项目进度</h3>
              <button className="icon" title="计划历史" onClick={() => show('history')}>
                <History />
              </button>
            </div>
            <div className="score">
              <strong>
                {Math.round((100 * approved) / (tasks.length || 1))}
                <span>%</span>
              </strong>
              <span>
                已完成 {approved} / {tasks.length}
              </span>
            </div>
            <div className="progress">
              {tasks.map((a) => (
                <i key={a.id} className={a.status} />
              ))}
            </div>
            <div className="counts">
              <span>
                <i className="running" />
                {working.length} 执行中
              </span>
              <span>
                <i className="review" />
                {count} 待处理
              </span>
            </div>
          </section>
          <section>
            <div className="line">
              <h3>Agent 团队</h3>
              <small>{new Set(tasks.map((a) => a.owner)).size}</small>
            </div>
            {roles
              .filter((r) => tasks.some((a) => a.owner === r))
              .map((owner) => {
                const own = tasks.filter((a) => a.owner === owner)
                const a = own.find(active) || own.find((a) => a.status !== 'done') || own.at(-1)!
                return (
                  <button
                    className="agent"
                    key={owner}
                    onClick={() => jump(a.id)}
                    title={status[label(a, tasks)]}
                  >
                    <Avatar owner={owner} size={35} />
                    <span>
                      <b>{owner} Agent</b>
                      <small>{a.title}</small>
                    </span>
                    <i className={a.status} />
                  </button>
                )
              })}
            {!tasks.length && <p>确认计划后显示分工</p>}
          </section>
          <section className="feed">
            <div className="line">
              <h3>最近动态</h3>
              <button
                className="icon"
                title="全部记录"
                onClick={() => {
                  view('time')
                  select([])
                }}
              >
                <ArrowRight />
              </button>
            </div>
            {s.events
              .slice(-6)
              .reverse()
              .map((a) => (
                <button
                  key={a.id}
                  onClick={() => (a.task && a.task !== '@plan' ? open(a.task) : view('time'))}
                >
                  <i />
                  <span title={a.text}>
                    {a.owner && a.owner + ' · '}
                    {a.text}
                    <small>{clock(a.at)}</small>
                  </span>
                </button>
              ))}
          </section>
          <button className="inbox" onClick={() => show('reports')}>
            <FileText />
            阶段报告<span>{s.reports.length}</span>
          </button>
        </aside>
        <article>
          <div className="heading">
            <button className="icon" title="切换侧栏" onClick={() => fold(!collapsed)}>
              <PanelLeft />
            </button>
            <h2 title={s.goal}>{s.name}</h2>
            <button className="ver" onClick={() => show('workspace')}>
              {isDemo ? '示例项目' : draftOnly ? '草案' : 'v' + s.version}
            </button>
            <div className="actions">
              {isDemo ? (
                <button
                  className="primary"
                  onClick={
                    value.version
                      ? () => {
                          setSample(false)
                          show('')
                        }
                      : newProject
                  }
                >
                  {value.version ? <Undo2 /> : <Plus />}
                  {value.version ? '返回项目' : '创建项目'}
                </button>
              ) : (
                <>
                  {count > 0 && (
                    <button className="attention" onClick={() => show('reports')}>
                      <ClipboardCheck />
                      {count} 待处理
                    </button>
                  )}
                  {!!tasks.length && (
                    <button onClick={() => startEdit(tasks)}>
                      <GitBranch />
                      编辑计划
                    </button>
                  )}
                  {s.draft && (
                    <button className="primary" onClick={() => startEdit(s.draft!)}>
                      审阅方案
                    </button>
                  )}
                  {!!tasks.length && (
                    <button onClick={() => action(s.hold ? 'resume' : 'pause', { all: true })}>
                      {s.hold ? <Play /> : <Pause />}
                      {s.hold ? '恢复项目' : '全局暂停'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
          {!isDemo && !!tasks.length && (
            <div className="objective" title={s.goal}>
              <span>项目目标</span>
              {s.goal}
            </div>
          )}
          <div className="stage">
            {tab === 'time' ? (
              <Timeline {...props} />
            ) : draftOnly ? (
              <Graph
                s={draftGraph}
                ids={[]}
                select={() => {}}
                open={(id) => startEdit(s.draft!, id)}
                link={link}
                focus=""
                onViewport={() => {}}
              />
            ) : tasks.length ? (
              <Graph
                {...props}
                key={isDemo ? 'example' : s.version}
                focus={focus}
                link={link}
                viewport={vp.current}
                onViewport={(v) => (vp.current = v)}
              />
            ) : (
              <div className="empty">
                <img src="/orbit.svg" />
                <h2>{s.planning ? '正在制定方案' : s.draft ? '项目方案已生成' : '制定项目计划'}</h2>
                <p>{s.goal}</p>
                {s.draft && (
                  <button className="primary" onClick={() => startEdit(s.draft!)}>
                    审阅计划
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="dock">
            {conversationView}
            {!online && <div className="strip">本机服务已断开，请从 Codex 重新打开工作区。</div>}
            {s.planning && (
              <div className="strip">
                <LoaderCircle className="spin" />
                AI 正在分析项目与依赖…
                <button onClick={() => action('cancelPlan')}>
                  <Square />
                  停止规划
                </button>
              </div>
            )}
            {(s.question || s.problem) && (
              <div className="strip">
                {s.question || s.problem}
                {s.problem && (
                  <button onClick={() => action('plan', { text: s.planRequest || s.goal })}>重试</button>
                )}
              </div>
            )}
            {multi && (
              <div className="strip">
                <button onClick={() => open(t.id)}>
                  {selected.length === 1 ? t.title : '已选 ' + selected.length + ' 项'}
                </button>
                {!isDemo && controls(selected)}
                <button title="取消选择" onClick={() => chooseIds([])}>
                  <X />
                </button>
              </div>
            )}
            {panel !== 'new' && composer}
          </div>
        </article>
      </main>
      {panel && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) show('')
          }}
        >
          <div className={'drawer ' + panel}>
            <div className="line">
              <h2>
                {
                  {
                    workspace: '当前工作区',
                    reports: '阶段报告',
                    report: '阶段验收',
                    new: '创建项目',
                    edit: '计划变更预览',
                    task: '任务详情',
                    history: '计划历史',
                  }[panel]
                }
              </h2>
              <button className="icon" title="关闭" onClick={() => show('')}>
                <X />
              </button>
            </div>
            {panel === 'workspace' && (
              <>
                <h3>{value.name}</h3>
                <p>{value.cwd}</p>
                <p>{value.goal || '当前工作区尚未设置项目目标。'}</p>
                <button
                  className="primary"
                  onClick={() => {
                    setSample(false)
                    show('')
                    if (!value.version && !value.goal) newProject()
                  }}
                >
                  {value.version ? '返回当前项目' : '开始规划'}
                </button>
                <button
                  onClick={() => {
                    setSample(true)
                    show('')
                  }}
                >
                  查看示例项目
                </button>
                <button onClick={() => window.open('/#' + token, '_blank', 'noopener')}>
                  <Maximize2 />
                  在新窗口打开
                </button>
                <p>关闭页面后本机仍会继续执行，直到需要你确认。离开前可在项目页全局暂停。</p>
                <button
                  onClick={async () => {
                    if (
                      confirm('停止此工作区的本机服务？进度会保留，之后需重新唤起插件。') &&
                      (await action('exit'))
                    ) {
                      show('')
                      alert('服务已关闭，可通过插件重新打开。')
                    }
                  }}
                >
                  停止本机服务
                </button>
              </>
            )}
            {panel === 'new' && (
              <>
                <p>{value.cwd}</p>
                <h3>你希望完成什么？</h3>
                <textarea
                  autoFocus
                  placeholder="例如，为这个项目增加一个可以导出阶段报告的功能…"
                  value={text}
                  onChange={(e) => write(e.target.value)}
                />
                <p>Codex 将先只读分析工作区。你可以在执行前修改分工、依赖和验收条件。</p>
                <button className="primary" disabled={!text.trim() || busy || !online} onClick={send}>
                  <Sparkles />
                  生成项目计划
                </button>
              </>
            )}
            {panel === 'history' && (
              <>
                <p>{s.goal}</p>
                {s.versions.map((v, i) => (
                  <button key={i} onClick={() => startEdit(v.tasks)}>
                    v{i + 1} · {new Date(v.at).toLocaleString()} 预览
                  </button>
                ))}
                {!s.versions.length && <p>暂无已确认的计划版本</p>}
              </>
            )}
            {panel === 'task' && t && (
              <>
                <div className="line">
                  <h3>{t.title}</h3>
                  <Badge state={label(t, tasks)} />
                </div>
                <div className="row">
                  <Avatar owner={t.owner} />
                  {t.owner} Agent · {t.write ? '工作区写入' : '只读'} ·{' '}
                  {t.gate ? '人工验收' : '自动汇报'}
                </div>
                <p>{t.goal}</p>
                {t.status === 'unknown' && (
                  <p>连接意外中断，请先核对已有改动和残留进程，解除全局暂停后再重试。</p>
                )}
                <h4>验收标准</h4>
                <p>{t.check}</p>
                <h4>依赖任务</h4>
                <div className="row">
                  {tasks
                    .filter((a) => t.deps.includes(a.id))
                    .map((a) => (
                      <button key={a.id} onClick={() => open(a.id)}>
                        {a.title}
                      </button>
                    ))}
                  {!t.deps.length && '无前置依赖'}
                </div>
                <div className="row">
                  {!isDemo && controls([t])}
                  <button onClick={() => jump(t.id)}>
                    <Focus />
                    定位
                  </button>
                </div>
                {s.reports
                  .filter((r) => r.task === t.id)
                  .map((r) => (
                    <button key={r.at} onClick={() => reportView(r)}>
                      <FileText />
                      阶段报告 · {clock(r.at)}
                    </button>
                  ))}
                {!isDemo && (
                  <>
                    <textarea
                      placeholder="给当前任务补充意见…"
                      value={text}
                      onChange={(e) => write(e.target.value)}
                    />
                    <button
                      disabled={!text.trim()}
                      onClick={() => action('note', { text }).then((ok) => ok && write(''))}
                    >
                      提交意见
                    </button>
                  </>
                )}
                <h4>操作与改动</h4>
                {[...(t.notes || []), ...(t.log || [])].reverse().map((v, i) => (
                  <pre key={i}>{v}</pre>
                ))}
              </>
            )}
            {panel === 'reports' && (
              <>
                {s.approvals.map((a) => (
                  <section key={a.id}>
                    <h3>操作授权 · {a.task}</h3>
                    <pre>{a.text}</pre>
                    <div className="row">
                      <button onClick={() => action('authorize', { id: a.id, yes: false })}>拒绝</button>
                      <button onClick={() => action('authorize', { id: a.id, yes: true })}>
                        仅允许本次
                      </button>
                    </div>
                  </section>
                ))}
                {pending.map((a) => (
                  <button key={a.id} onClick={() => open(a.id)}>
                    <Badge state={a.status} />
                    {a.title}
                  </button>
                ))}
                <h4>全部报告</h4>
                {!s.reports.length && <p>任务完成后在此查看验收证据。</p>}
                {s.reports.map((r) => (
                  <button className="reportLink" key={r.at + r.task} onClick={() => reportView(r)}>
                    <FileText />
                    {r.title}
                    <small>
                      v{r.version} · {clock(r.at)}
                    </small>
                    <ChevronRight />
                  </button>
                ))}
              </>
            )}
            {panel === 'report' && report && (
              <>
                <div className="line">
                  <h3>{report.title}</h3>
                  <button
                    onClick={() => {
                      const a = document.createElement('a')
                      a.href = URL.createObjectURL(
                        new Blob([reportText(report)], { type: 'text/markdown;charset=utf-8' }),
                      )
                      a.download = 'Orbit-' + report.task + '-v' + report.version + '.md'
                      a.click()
                      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
                    }}
                  >
                    <Download />
                    导出报告
                  </button>
                </div>
                <Badge
                  state={
                    t?.run === report.run && t?.status === 'review'
                      ? 'review'
                      : report.passed
                        ? 'done'
                        : 'failed'
                  }
                />
                <p>{report.summary}</p>
                <h4>验收证据</h4>
                <pre>{report.evidence}</pre>
                <h4>风险与下一步</h4>
                <p>{report.risk}</p>
                <p>{report.next}</p>
                <details>
                  <summary>操作和文件差异</summary>
                  {report.log.map((l, i) => (
                    <pre key={i}>{l}</pre>
                  ))}
                </details>
                {!isDemo && t?.status === 'review' && t.run === report.run && (
                  <>
                    <textarea
                      placeholder="退回修改时填写要求"
                      value={text}
                      onChange={(e) => write(e.target.value)}
                    />
                    <div className="row">
                      <button
                        disabled={!text.trim()}
                        onClick={() =>
                          action('redo', { text }).then((ok) => {
                            if (ok) {
                              write('')
                              show('')
                            }
                          })
                        }
                      >
                        退回修改
                      </button>
                      <button
                        className="primary"
                        onClick={() => action('approve').then((ok) => ok && show(''))}
                      >
                        <Check />
                        验收通过
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
            {panel === 'edit' && current && (
              <>
                <p>{s.goal}</p>
                {draftOnly && (
                  <button onClick={() => show('')}>
                    <Network />
                    在画布查看方案
                  </button>
                )}
                <div className="planList">
                  {plans.map((a, i) => (
                    <button
                      key={a.id}
                      className={editId === a.id ? 'on' : ''}
                      onClick={() => choose(a.id)}
                    >
                      {i + 1}. {a.title} {impacted.includes(a.id) ? '•' : ''}
                    </button>
                  ))}
                </div>
                <div className="row">
                  <label>
                    任务名称
                    <input value={current.title} onChange={(e) => patch({ title: e.target.value })} />
                  </label>
                  <label>
                    负责人
                    <select value={current.owner} onChange={(e) => patch({ owner: e.target.value })}>
                      {roles.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  任务目标
                  <textarea value={current.goal} onChange={(e) => patch({ goal: e.target.value })} />
                </label>
                <label>
                  验收条件
                  <textarea value={current.check} onChange={(e) => patch({ check: e.target.value })} />
                </label>
                <div className="row">
                  <label>
                    <input
                      type="checkbox"
                      checked={current.write}
                      onChange={(e) => patch({ write: e.target.checked })}
                    />
                    允许写入工作区
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={current.gate}
                      onChange={(e) => patch({ gate: e.target.checked })}
                    />
                    完成后等我确认
                  </label>
                </div>
                <h4>前置依赖</h4>
                <div className="row">
                  {plans
                    .filter((a) => a !== current)
                    .map((a) => (
                      <label key={a.id}>
                        <input
                          type="checkbox"
                          checked={current.deps.includes(a.id)}
                          onChange={(e) =>
                            patch({
                              deps: e.target.checked
                                ? [...current.deps, a.id]
                                : current.deps.filter((d) => d !== a.id),
                            })
                          }
                        />
                        {a.title}
                      </label>
                    ))}
                </div>
                <section className="impact">
                  <b>变更影响 · {impacted.length} 项</b>
                  {impacted.map((id: string) => {
                    const old = tasks.find((a) => a.id === id),
                      next = plans.find((a) => a.id === id)
                    return (
                      <details key={id}>
                        <summary>
                          {old
                            ? next
                              ? old.status === 'done'
                                ? '重新验证'
                                : '调整'
                              : '移除'
                            : '新增'}{' '}
                          · {next?.title || old?.title}
                        </summary>
                        {[old, next].map(
                          (a, i) =>
                            a && (
                              <p key={i}>
                                {i ? '新' : '原'} · {a.owner} · {a.gate ? '人工验收' : '自动'} ·{' '}
                                {a.write ? '可写' : '只读'} · 依赖 {a.deps.join(', ') || '无'}
                                <br />
                                {a.goal}
                                <br />
                                {a.check}
                              </p>
                            ),
                        )}
                      </details>
                    )
                  })}
                  {!!stopList.length && (
                    <button onClick={() => action('pause', { ids: stopList.map((a) => a.id) })}>
                      先暂停 {stopList.map((a) => a.title).join('、')}
                    </button>
                  )}
                  <small>未受影响的路线照常推进。已暂停的任务在应用后需手动恢复。</small>
                </section>
                <button
                  className="primary confirm"
                  disabled={!!stopList.length || busy || s.planning || !online}
                  onClick={async () => {
                    try {
                      validate(plans)
                      if (await action('apply', { tasks: plans, version: editVersion.current })) {
                        show('')
                        select([])
                        view('map')
                        vp.current = undefined
                      }
                    } catch (e) {
                      toast(e)
                    }
                  }}
                >
                  <Check />
                  {s.version ? '确认应用计划' : '确认并开始执行'}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {error && (
        <div className="toast" onClick={() => alert('')}>
          {error}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
