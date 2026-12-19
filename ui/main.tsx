import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Settings2,
  Maximize2,
  Minimize2,
  BookOpen,
  GalleryVerticalEnd,
  ChevronDown,
  Network,
  History,
  ChartColumn,
  Brain,
  Palette,
  X,
  Lock,
  Orbit,
  LayoutGrid,
  ArrowUpRight,
} from 'lucide-react'
import {
  views,
  rules,
  adapterRows,
  short,
  state,
  count,
  titles,
  clock,
  type Data,
  type Thread,
  type Ev,
} from './core'
import { Stats, Visual } from './scenes'
import { Scene, face } from './flow'
import { ActivityList } from './timeline'
import { Settings, Memory, Layout } from './panels'
import { Studio, Frame } from './extensions'
import { Mascot } from './mascot'
import { Reports } from './reports'
import { EventBody } from './preview'
import './app.css'
const auth = location.hash.slice(1) || sessionStorage.getItem('observer') || ''
if (auth) {
  sessionStorage.setItem('observer', auth)
  history.replaceState(null, '', '/')
}
const icons = [Network, History, ChartColumn, Brain]
function App() {
  const [data, show] = useState<Data>(),
    [online, connected] = useState(false),
    [drawer, panel] = useState(''),
    [now, tick] = useState(Date.now()),
    [error, warn] = useState('')
  const [expanded, expand] = useState(!!document.fullscreenElement),
    [target, set] = useState<{ id: string; event?: Ev }>()
  const [external, importRows] = useState<Thread[]>()
  const pending = useRef(Promise.resolve())
  const optimistic = useRef(new Map<string, any>())
  useEffect(() => {
    let ws: WebSocket,
      stop = false
    function start() {
      if (stop || !auth) return
      ws = new WebSocket('ws://' + location.host + '/stream', auth)
      ws.onmessage = (e) => {
        connected(true)
        const d = JSON.parse(e.data)
        for (const [key, val] of optimistic.current) {
          if (JSON.stringify(d.prefs[key]) === JSON.stringify(val)) optimistic.current.delete(key)
          else d.prefs[key] = val
        }
        show(d)
      }
      ws.onclose = () => {
        connected(false)
        setTimeout(start, 2200)
      }
    }
    start()
    const a = setInterval(() => tick(Date.now()), 2000)
    const update = () => expand(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', update)
    return () => {
      stop = true
      ws?.close()
      clearInterval(a)
      document.removeEventListener('fullscreenchange', update)
    }
  }, [])
  const observed = external || data?.threads
  const events = React.useMemo(
    () =>
      (observed || [])
        .flatMap((t) => t.events.map((e) => ({ ...e, t })))
        .sort((a, b) => a.time - b.time),
    [observed],
  )
  if (!data)
    return (
      <main className="empty">
        <Orbit /> Orbit · {auth ? '连接本地观察服务中…' : '请在 Codex 中用 Orbit 打开工作区'}
      </main>
    )
  const { prefs: p, rows, cwd, id, mode } = data
  const threads = external || data.threads
  const t = threads.find((t) => t.id === id) || threads[0]
  const detail = threads.find((t) => t.id === target?.id)
  const packs: any[] = p.packs || [],
    extra = packs.filter((x) => x.kind === '视图')
  const active = extra.find((x) => x.name === p.view),
    view = active?.name || (views.includes(p.view) ? p.view : views[0])
  async function post(type: string, data: any) {
    try {
      const res = await fetch('/settings', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, data, cwd }),
      })
      const v = await res.json()
      if (v.error) throw Error(v.error)
      return v
    } catch (e) {
      warn(String(e))
      return false
    }
  }
  function patch(next: any) {
    for (const [k, v] of Object.entries(next)) optimistic.current.set(k, v)
    show((d) => d && { ...d, prefs: { ...d.prefs, ...next } })
    pending.current = pending.current.then(async () => {
      const result = await post('prefs', next)
      for (const [k, v] of Object.entries(next))
        if (optimistic.current.get(k) === v) optimistic.current.delete(k)
      if (!result) warn('未能保存本次设置，请刷新并检查本地连接或资源包大小。')
    })
  }
  const inspect = (a: Thread, e?: Ev) => {
    set({ id: a.id, event: e })
    panel('详情')
  }
  const ctx = { prefs: p, threads, events, now, inspect, patch, post, data }
  const lock = (mode: string, lock: string) => {
    importRows(undefined)
    patch({ mode, lock, projectCwd: mode === 'project' ? rows.find((r) => r.id === lock)?.cwd : '' })
    panel('')
  }
  const prof = expanded ? 'wide' : 'side'
  const defaults = ['状态概览', '主视图', '认知提醒', '活动', '阶段报告'].map((name, i) => ({
    name,
    width: expanded && i === 1 ? 2 : expanded && i > 1 ? 1 : 3,
  }))
  const widgets = packs.filter((x) => x.kind === '组件')
  const all = [...defaults, ...widgets.map((x) => ({ name: '组件 · ' + x.name, width: 3 }))]
  const saved = p[prof] || defaults
  const layout = [
    ...saved.filter((b: any) => all.some((a) => a.name === b.name)),
    ...all.filter((a) => !saved.some((b: any) => a.name === b.name)),
  ]
  const analysis = threads.map((a) => rules(a, a.cwd === cwd ? data.notes : []))
  const alerts = analysis
    .flatMap((a, i) => a.alerts.map((x) => ({ ...x, t: threads[i] })))
    .filter((x) => x.source.time > (p.reviewed?.[x.t.id] || 0))
    .sort((a, b) => a.source.time - b.source.time)
  const review = () => {
    const reviewed = { ...p.reviewed }
    for (const x of alerts) reviewed[x.t.id] = x.source.time
    patch({ reviewed })
  }
  const latestLimit = threads.filter((a) => a.limits).sort((a, b) => b.limitTime - a.limitTime)[0]
  const bar = (label: string, n: number, text: string, cls = '') => (
    <div className={'meter ' + cls}>
      <small>{label}</small>
      <b>{text}</b>
      <div>
        <i style={{ width: Math.max(0, Math.min(100, n || 0)) + '%' }} />
      </div>
    </div>
  )
  const summary = t && (
    <section className="summary">
      <div className="line">
        <strong>
          {external
            ? '外部快照'
            : mode === 'global'
              ? '全局观察'
              : mode === 'project'
                ? cwd.split('\\').at(-1)
                : t.model || '模型未记录'}
        </strong>
        <small>{mode === 'project' || mode === 'global' ? threads.length + ' 个对话' : t.effort}</small>
        <div className="grow" />
        <span className="live">
          <i />
          {threads.filter((a) => a.state === 'active' && state(a, now) !== 'unknown').length} 活跃
        </span>
      </div>
      <div className="meters">
        {['global', 'project'].includes(mode) ? (
          <div>
            <small>累计 Token</small>
            <b>{count(threads.reduce((v, a) => v + (a.total?.total_tokens ?? a.tokens ?? 0), 0))}</b>
          </div>
        ) : (
          bar(
            '上次输入 / 窗口',
            (t.last?.input_tokens / t.window) * 100,
            t.window && t.last ? Math.round((t.last.input_tokens / t.window) * 100) + '%' : '—',
          )
        )}
        {['primary', 'secondary'].map((k) => {
          const l = latestLimit?.limits?.[k]
          return (
            <div
              key={k}
              title={
                l
                  ? '记录于 ' +
                    new Date(latestLimit.limitTime).toLocaleString() +
                    ' · 重置 ' +
                    new Date(l.resets_at * 1000).toLocaleString()
                  : ''
              }
            >
              {bar(
                l ? (l.window_minutes === 10080 ? '周' : l.window_minutes / 60 + 'h') + '已用' : '额度',
                l?.used_percent,
                l ? l.used_percent + '%' : '—',
                k,
              )}
            </div>
          )
        })}
      </div>
      <div className="line">
        <small>
          {external ? '手动导入' : '原生记录'} · {clock(events.at(-1)?.time || 0)}{' '}
          {t.warnings ? '· 部分行不可读' : ''}
        </small>
        <div className="grow" />
        <button onClick={() => patch({ view: views[2] })}>
          用量详情 <ArrowUpRight />
        </button>
      </div>
    </section>
  )
  const content = !threads.length ? (
    <section>
      <h3>等待绑定原生对话</h3>
      <p>未找到可确认的当前对话。无活动时不会创建示例或任务。</p>
      <button onClick={() => panel('观察范围')}>选择对话</button>
    </section>
  ) : active ? (
    <Visual pack={active} ctx={ctx} />
  ) : view === views[1] ? (
    <ActivityList {...ctx} timeline />
  ) : view === views[2] ? (
    <div className="pile">
      {threads.map((a) => (
        <Stats key={a.id} t={a} prefs={p} />
      ))}
    </div>
  ) : view === views[3] ? (
    <div className="pile">
      {threads.map((a, i) => (
        <section key={a.id}>
          <h3>{short(a.title, 38)}</h3>
          <p>
            上次输入 {count(a.last?.input_tokens)} · 窗口 {count(a.window)} · 本地记录不保证仍在上下文中
          </p>
          {a.retention && (
            <p>
              最近压缩的保留记录 · 完整用户消息 {a.retention.complete}/{a.retention.messages} ·
              已确认问答 {a.retention.answers} 组{a.retention.incomplete ? ' · 记录不完整' : ''}
            </p>
          )}
          {p.cognition !== false && (
            <>
              <h4>目标与最近汇报</h4>
              <p>{analysis[i].goal}</p>
              <p>{analysis[i].summary}</p>
              {analysis[i].question && (
                <details>
                  <summary>最近提问 · 待核对是否解决</summary>
                  <p>{analysis[i].question?.text}</p>
                </details>
              )}
              <h4>已确认约束</h4>
              {a.cwd === cwd &&
                data.notes
                  .filter((n) => n.tag === '约束' || n.pin)
                  .map((n) => <p key={n.id}>{n.text}</p>)}
            </>
          )}
          {Object.entries({
            用户与需求: ['user', 'decision'],
            计划和汇报: ['plan', 'answer'],
            文件与工具: ['read', 'write', 'tool', 'test', 'search'],
            上下文压缩: ['compact'],
          }).map(([n, k]) => {
            const list = a.events.filter((e) => k.includes(e.kind))
            return (
              <details key={n}>
                <summary>
                  {n} · {list.length}
                </summary>
                {list.reverse().map((e, j) => (
                  <button className="candidate" key={j} onClick={() => inspect(a, e)}>
                    {clock(e.time)} {e.retained ? '保留记录已匹配 · ' : ''}
                    {short(e.text, 110)}
                  </button>
                ))}
              </details>
            )
          })}
          <details>
            <summary>写入文件 · {a.files.length}</summary>
            {a.files.map((f) => (
              <p key={f}>{f}</p>
            ))}
          </details>
        </section>
      ))}
    </div>
  ) : (
    <Scene {...ctx} />
  )
  const blocks: Record<string, React.ReactNode> = {
    阶段报告: threads.length > 0 ? <Reports threads={threads} inspect={inspect} /> : null,
    状态概览: summary,
    主视图: content,
    活动: events.length > 0 && view !== views[1] ? <ActivityList {...ctx} /> : null,
    认知提醒:
      p.cognition !== false && alerts.length ? (
        <section className="alert">
          <h3>需留意 · {alerts.length}</h3>
          {alerts
            .slice()
            .reverse()
            .map((a, i) => (
              <button key={i} className="candidate" onClick={() => inspect(a.t, a.source)}>
                {a.title} · {short(a.text, 80)}
              </button>
            ))}
          <button onClick={review}>全部标为已查看</button>
        </section>
      ) : null,
  }
  for (const x of widgets)
    blocks['组件 · ' + x.name] = (
      <section>
        <Frame pack={x} threads={threads} />
      </section>
    )
  const full = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (expanded) expand(false)
      else await document.documentElement.requestFullscreen()
    } catch {
      expand(!expanded)
      warn('宿主限制了全屏，已切换展开布局。可使用 Codex 自带的面板展开按钮。')
    }
  }
  const viewsList = [...views, ...extra.map((x) => x.name)]
  return (
    <main
      className={(expanded ? 'wide ' : '') + (p.motion === false ? 'still' : '')}
      style={{ '--accent': p.accent || '#197963' } as any}
    >
      <header>
        <div className="brand">
          <Orbit />
          Orbit
        </div>
        <div className="grow" />
        {(
          [
            ['布局', LayoutGrid],
            ['角色与扩展', Palette],
            ['项目记忆', BookOpen],
            ['设置', Settings2],
          ] as const
        ).map(([n, I]) => (
          <button key={n} title={n} aria-label={n} onClick={() => panel(n)}>
            <I />
          </button>
        ))}
        <button title={expanded ? '退出全屏' : '全屏'} onClick={full}>
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </button>
      </header>
      <button className="scope" onClick={() => panel('观察范围')}>
        {mode === 'follow' ? <Orbit /> : <Lock />}
        <small>
          {external ? '导入' : { follow: '跟随', project: '项目', global: '全局', thread: '锁定' }[mode]}
        </small>
        <b>
          {external
            ? t?.title
            : mode === 'global'
              ? '所有项目'
              : mode === 'project'
                ? cwd
                : t?.title || '选择对话'}
        </b>
        <ChevronDown />
      </button>
      {external && (
        <button className="alert" onClick={() => importRows(undefined)}>
          扩展导入数据 · 返回 Codex 实时记录
        </button>
      )}
      {p.cognition !== false && alerts.length > 0 && (
        <button className="alert" onClick={() => panel('认知提醒')}>
          观察提醒 · {alerts.at(-1)!.title} · {alerts.length} 项
        </button>
      )}
      {!online && <p className="alert">数据连接中断 · 保留最后快照</p>}
      <nav>
        {viewsList.map((v, i) => {
          const I = icons[i] || GalleryVerticalEnd
          return (
            <button
              title={v}
              aria-label={v}
              key={v}
              className={view === v ? 'sel' : ''}
              onClick={() => patch({ view: v })}
            >
              <I />
              <span>{v}</span>
            </button>
          )
        })}
      </nav>
      <div className="modules">
        {layout
          .filter((b: any) => !b.hide && blocks[b.name])
          .map((b: any) => (
            <div
              key={b.name}
              style={{
                gridColumn: 'span ' + b.width,
                gridRow:
                  expanded &&
                  b.name === '主视图' &&
                  b.width === 2 &&
                  layout.filter((v: any) => !v.hide && v.width === 1 && blocks[v.name]).length > 1
                    ? 'span 2'
                    : undefined,
                minWidth: 0,
                maxHeight: b.height || undefined,
                overflow: b.height ? 'auto' : undefined,
              }}
            >
              {blocks[b.name]}
            </div>
          ))}
      </div>
      {drawer && (
        <div
          className="veil"
          onClick={(e) => {
            if (e.currentTarget === e.target) panel('')
          }}
        >
          <div className="drawer">
            <div className="line sticky">
              <h3>{drawer}</h3>
              <div className="grow" />
              <button title="关闭" onClick={() => panel('')}>
                <X />
              </button>
            </div>
            {drawer === '观察范围' && (
              <>
                <button onClick={() => lock('follow', '')}>跟随当前对话</button>
                <button onClick={() => lock('global', '')}>全局视图</button>
                <p>
                  按插件唤起、可信钩子或桌面路由变化跟随。后台活动不会触发切换。全局会在本机读取已索引的各工作区会话。
                </p>
                {Array.from(new Set(rows.map((a) => a.cwd))).map((dir) => (
                  <section key={dir}>
                    <button
                      className="candidate"
                      onClick={() => lock('project', rows.find((a) => a.cwd === dir)!.id)}
                    >
                      锁定项目 · {dir}
                    </button>
                    {rows
                      .filter((a) => a.cwd === dir)
                      .map((a) => (
                        <button
                          className={'candidate ' + (a.id === id ? 'sel' : '')}
                          key={a.id}
                          onClick={() => lock('thread', a.id)}
                        >
                          {a.title} · {a.id.slice(-6)}
                        </button>
                      ))}
                  </section>
                ))}
              </>
            )}
            {drawer === '认知提醒' && (blocks['认知提醒'] || <p>已查看全部提醒。</p>)}
            {drawer === '设置' && <Settings key={cwd} {...ctx} />}
            {drawer === '项目记忆' && <Memory key={cwd} {...ctx} />}
            {drawer === '布局' && <Layout {...ctx} layout={layout} full={expanded} />}
            {drawer === '角色与扩展' && (
              <Studio
                {...ctx}
                applyAdapter={(v: unknown) => {
                  importRows(adapterRows(v))
                  panel('')
                }}
                saveLook={(k: string, l: any) => patch({ looks: { ...p.looks, [k]: l } })}
              />
            )}
            {drawer === '详情' && detail && (
              <>
                <Mascot
                  look={face(detail, p, threads.indexOf(detail))}
                  size={90}
                  action={state(detail, now)}
                />
                <h3>{detail.title}</h3>
                <p>{detail.cwd}</p>
                {target?.event && (
                  <div>
                    {new Date(target.event.time).toLocaleString()} · {titles[target.event.kind]}
                    {'\n'}
                    <EventBody e={target.event} id={detail.id} />
                  </div>
                )}
                <Stats t={detail} prefs={p} />
                <h4>最近事件</h4>
                {detail.events
                  .slice(-50)
                  .reverse()
                  .map((e) => (
                    <details key={e.time + '-' + e.kind + '-' + e.text.slice(0, 16)}>
                      <summary>
                        {clock(e.time)} · {titles[e.kind]}
                      </summary>
                      <EventBody e={e} id={detail.id} />
                    </details>
                  ))}
              </>
            )}
          </div>
        </div>
      )}
      {error && (
        <button className="toast" onClick={() => warn('')}>
          {error} ×
        </button>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
