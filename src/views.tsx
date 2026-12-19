import { useEffect, useMemo, useState, useRef } from 'react'
import {
  ReactFlow,
  Background,
  BaseEdge,
  getBezierPath,
  Handle,
  Position,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  SelectionMode,
  type EdgeProps,
  type NodeProps,
  type Node,
  type Viewport,
} from '@xyflow/react'
import {
  Check,
  Pause,
  Scan,
  Plus,
  Minus,
  LockKeyhole,
  ChevronRight,
  Hourglass,
  Clock3,
  CircleDashed,
  MousePointer2,
  Hand,
  Workflow,
  CodeXml,
  SwatchBook,
  Compass,
  FlaskConical,
  Bot,
} from 'lucide-react'
import { type Project, type Task, roles, label, status, clock } from './model'
import { formatElapsed } from './elapsed'

export function Avatar({ owner, size = 28 }: { owner: string; size?: number }) {
  const i = roles.indexOf(owner)
  const Icon = [Compass, SwatchBook, CodeXml, FlaskConical][i] || Bot
  return (
    <span className={'avatar av' + i} style={{ width: size, height: size }}>
      <Icon size={size * 0.59} strokeWidth={2.2} />
    </span>
  )
}
export function Badge({ state }: { state: string }) {
  const Icon =
    state === 'done'
      ? Check
      : state === 'review'
        ? Hourglass
        : state === 'paused'
          ? Pause
          : state === 'blocked'
            ? LockKeyhole
            : state === 'ready'
              ? Clock3
              : CircleDashed
  return (
    <span className={'badge ' + state}>
      <Icon size={12} strokeWidth={2.4} />
      {status[state]}
    </span>
  )
}
type CardNode = Node<{ t: Task; state: string; open: () => void; narrow: boolean }, 'card'>
function Card({ data: { t, state, open, narrow }, selected }: NodeProps<CardNode>) {
  const { zoom } = useViewport()
  return (
    <div
      className={
        'card ' +
        state +
        (selected ? ' selected' : '') +
        (zoom < 0.64 || (narrow && zoom < 1.23) ? ' far' : '')
      }
    >
      <Handle type="target" position={narrow ? Position.Top : Position.Left} />
      <header>
        <span>
          {t.gate ? '◆ ' : ''}
          {t.id}
        </span>
        <Badge state={state} />
      </header>
      <strong title={t.title}>{t.title}</strong>
      {zoom >= 1.23 && <div className="detail nowheel">{t.log?.at(-1) || t.check}</div>}
      <footer>
        <Avatar owner={t.owner} size={23} />
        {t.owner} Agent{' '}
        <button
          className="icon nodrag"
          aria-label="查看任务"
          onClick={(e) => {
            e.stopPropagation()
            open()
          }}
        >
          <ChevronRight size={16} />
        </button>
      </footer>
      <Handle type="source" position={narrow ? Position.Bottom : Position.Right} />
    </div>
  )
}
function Link(p: EdgeProps) {
  const [path] = getBezierPath({ ...p, curvature: 0.52 })
  return <BaseEdge id={p.id} path={path} style={p.style} />
}
const nodeTypes = { card: Card },
  edgeTypes = { route: Link }
export function layout(tasks: Task[], width = 0) {
  const levels = new Map<string, number>()
  function depth(t: Task): number {
    if (levels.has(t.id)) return levels.get(t.id)!
    const x = 1 + Math.max(-1, ...t.deps.map((d) => depth(tasks.find((a) => a.id === d)!)))
    levels.set(t.id, x)
    return x
  }
  tasks.forEach(depth)
  const groups = tasks.map((t) => tasks.filter((a) => depth(a) === depth(t)))
  const height = Math.max(...groups.map((g) => g.length))
  const col = width ? Math.min(164, Math.max(104, (width - 6) / 3)) : 194
  return tasks.map((t, i) => {
    const cross = ((height - groups[i].length) / 2 + groups[i].indexOf(t)) * col
    return width ? { x: cross, y: depth(t) * 87 } : { x: depth(t) * 302, y: cross }
  })
}
type Props = { s: Project; ids: string[]; select: (a: string[]) => void; open: (id: string) => void }
type GraphProps = Props & {
  link: (from: string, to: string, old?: string) => void
  focus: string
  viewport?: Viewport
  onViewport: (v: Viewport) => void
}
function Canvas({ s, ids, select, open, link, focus, viewport, onViewport }: GraphProps) {
  const rf = useReactFlow(),
    { zoom } = useViewport()
  const box = useRef<HTMLDivElement>(null)
  const [width, size] = useState(innerWidth < 650 ? innerWidth : 0)
  const narrow = width > 0
  useEffect(() => {
    let old = box.current!.parentElement!.clientWidth,
      h = box.current!.parentElement!.clientHeight
    let timer: number | undefined
    const observer = new ResizeObserver(([r]) => {
      if (
        Math.abs(old - r.contentRect.width) > 1 ||
        (innerWidth < 650 && Math.abs(h - r.contentRect.height) > 1)
      ) {
        h = r.contentRect.height
        old = r.contentRect.width
        size(innerWidth < 650 ? innerWidth : 0)
        clearTimeout(timer)
        timer = window.setTimeout(
          () => rf.fitView({ padding: innerWidth < 650 ? 0.04 : 0.105, maxZoom: 1.12 }),
          120,
        )
      }
    })
    observer.observe(box.current!.parentElement!)
    return () => {
      observer.disconnect()
      clearTimeout(timer)
    }
  }, [rf])
  const [pan, setPan] = useState(false)
  const key = JSON.stringify(s.tasks.map((t) => [t.id, t.deps]))
  const [hidden, hide] = useState<string[]>([])
  const shown = s.tasks
    .filter((t) => !hidden.includes(t.id))
    .map((t) => ({ ...t, deps: t.deps.filter((id) => !hidden.includes(id)) }))
  const coords = useMemo(() => layout(shown, width), [key, hidden, width])
  const selected = ids[0]
  const children = shown.filter((a) => a.deps.includes(selected))
  function collapse() {
    const set = new Set<string>()
    for (let i = 0; i < shown.length; i++)
      for (const a of shown)
        if (a.deps.length && a.deps.every((d) => d === selected || set.has(d))) set.add(a.id)
    hide([...hidden, ...set])
    setMoves({})
  }
  useEffect(() => setMoves({}), [width])
  useEffect(() => {
    if (focus) hide([])
  }, [focus])
  const [moves, setMoves] = useState<Record<string, { x: number; y: number }>>({})
  const fit = () => rf.fitView({ padding: 0.105, maxZoom: 1.12, duration: 340 })
  useEffect(() => {
    if (focus) rf.fitView({ nodes: [{ id: focus.split(':')[0] }], maxZoom: 1.38, duration: 450 })
  }, [focus])
  const nodes: CardNode[] = shown.map((t, i) => ({
    id: t.id,
    type: 'card',
    position: moves[t.id] || coords[i],
    selected: ids.includes(t.id),
    data: { t, narrow, state: label(t, s.tasks), open: () => open(t.id) },
  }))
  const edges = shown.flatMap((t) =>
    t.deps.map((d) => {
      const done = s.tasks.find((a) => a.id === d)?.status === 'done'
      return {
        id: d + '~' + t.id,
        type: 'route',
        source: d,
        target: t.id,
        animated: done && t.status === 'running',
        style: {
          stroke: done ? '#8782f3' : '#bfc6d5',
          strokeWidth: 2,
          strokeDasharray: done ? undefined : '5 6',
        },
      }
    }),
  )
  return (
    <>
      <ReactFlow
        key={narrow ? 'vertical' : 'horizontal'}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView={!viewport}
        defaultViewport={viewport}
        fitViewOptions={{ padding: narrow ? 0.05 : 0.105, maxZoom: 1.12 }}
        minZoom={0.27}
        maxZoom={1.65}
        deleteKeyCode={null}
        onMoveEnd={(_, v) => onViewport(v)}
        onConnect={(c) => link(c.source, c.target)}
        onReconnect={(e, c) => link(c.source, c.target, e.id)}
        onNodesChange={(changes) => {
          const set = new Set(ids)
          let changed = false
          for (const c of changes) {
            if (c.type === 'position' && c.position) setMoves((m) => ({ ...m, [c.id]: c.position! }))
            if (c.type === 'select') {
              changed = true
              c.selected ? set.add(c.id) : set.delete(c.id)
            }
          }
          if (changed) select([...set])
        }}
        onPaneClick={() => select([])}
        onNodeDoubleClick={(_, n) => open(n.id)}
        panOnDrag={pan ? true : [1, 2]}
        selectionOnDrag={!pan}
        selectionMode={SelectionMode.Partial}
        multiSelectionKeyCode={['Shift', 'Control', 'Meta']}
      >
        <Background gap={22} size={1.1} color="#cdd3e2" />
      </ReactFlow>
      {zoom < 0.64 && !narrow && (
        <div className="strategy float">
          <b title={s.goal}>{s.goal}</b>
          <span>
            {s.tasks.filter((t) => t.gate).length} 个人工验收点 ·{' '}
            {s.tasks.filter((a) => label(a, s.tasks) === 'blocked').length} 项等待依赖
          </span>
          {s.tasks
            .filter((a) => ['failed', 'unknown', 'review', 'stuck'].includes(a.status))
            .map((t) => (
              <button key={t.id} onClick={() => open(t.id)}>
                {status[t.status]} · {t.title}
              </button>
            ))}
        </div>
      )}
      <div ref={box} className="tools float">
        <button title="框选任务" className={!pan ? 'on' : ''} onClick={() => setPan(false)}>
          <MousePointer2 />
        </button>
        <button
          title="平移画布（或按空格拖动）"
          className={pan ? 'on' : ''}
          onClick={() => setPan(true)}
        >
          <Hand />
        </button>
        <i />
        <button title="缩小" onClick={() => rf.zoomOut()}>
          <Minus />
        </button>
        <button className="num" title="还原缩放" onClick={() => rf.zoomTo(1)}>
          {Math.round(zoom * 100)}%
        </button>
        <button title="放大" onClick={() => rf.zoomIn()}>
          <Plus />
        </button>
        {ids.length === 1 && children.some((a) => a.deps.length === 1) && (
          <button onClick={collapse}>折叠</button>
        )}
        {!!hidden.length && (
          <button
            onClick={() => {
              hide([])
              setMoves({})
            }}
          >
            展开 {hidden.length}
          </button>
        )}
        <button title="适应屏幕" onClick={fit}>
          <Scan />
        </button>
      </div>
      <div className="level">
        <Workflow size={15} />
        {zoom < 0.64 || (narrow && zoom < 1.23) ? '战略' : zoom < 1.23 ? '任务' : '执行'}层
      </div>
    </>
  )
}
export function Graph(props: GraphProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}

export function Timeline({ s, ids, select, open }: Props) {
  const [time, now] = useState(Date.now())
  const [cursor, seek] = useState(100)
  useEffect(() => {
    const id = setInterval(() => now(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const events = s.events,
    start = events[0]?.at || time,
    end = Math.max(
      start + 1000,
      s.tasks.some((t) => t.status === 'running') ? time : events.at(-1)?.at || time,
    )
  const at = start + ((end - start) * cursor) / 100
  const pos = (a: number) => ((a - start) / (end - start)) * 100
  const lanes = [...new Set(events.filter((e) => e.owner).map((e) => e.owner!))]
  return (
    <div className="timeline">
      <div className="chart">
        <header>
          任务轨迹{' '}
          <small>
            {clock(start)} — {clock(end)}
          </small>
        </header>
        {lanes.map((owner) => (
          <div className="lane" key={owner}>
            <b>
              <Avatar owner={owner} />
              {owner}
            </b>
            <div>
              {events.map((e, i) => {
                if (e.kind !== 'start' || e.owner !== owner || e.at > at) return null
                const finish =
                  events.slice(i + 1).find((a) => a.task === e.task && a.kind === 'end')?.at || end
                return (
                  <button
                    title={e.title + ' · ' + formatElapsed(Math.min(finish, at) - e.at)}
                    key={e.id}
                    className={
                      'bar av' + roles.indexOf(owner) + (ids.includes(e.task!) ? ' chosen' : '')
                    }
                    style={{
                      left: pos(e.at) + '%',
                      width: Math.max(0.7, pos(Math.min(finish, at)) - pos(e.at)) + '%',
                    }}
                    onClick={() => e.task !== '@plan' && open(e.task!)}
                  >
                    {e.title}
                  </button>
                )
              })}
              {events
                .filter(
                  (e) =>
                    e.owner === owner &&
                    e.at <= at &&
                    ['note', 'event'].includes(e.kind) &&
                    /暂停|中断|验收|送达|恢复|保存|授权/.test(e.text),
                )
                .map((e) => (
                  <i
                    className="pin"
                    key={e.id}
                    title={clock(e.at) + ' ' + e.text}
                    style={{ left: pos(e.at) + '%' }}
                  />
                ))}
              <span style={{ left: cursor + '%' }} />
            </div>
          </div>
        ))}
        <div className="seek">
          <b>{clock(at)}</b>
          <input
            aria-label="回看时间"
            type="range"
            value={cursor}
            onChange={(e) => seek(+e.target.value)}
            max={100}
          />
          <button onClick={() => seek(100)}>最新</button>
        </div>
      </div>
      <div className="handovers">
        {s.tasks
          .filter(
            (t) =>
              t.deps.length &&
              (!ids.length || ids.includes(t.id) || t.deps.some((d) => ids.includes(d))),
          )
          .map((t) => {
            const hand = events.find((e) => e.task === t.id && e.kind === 'start' && e.at <= at)
            return (
              <button key={t.id} onClick={() => open(t.id)}>
                {s.tasks
                  .filter((a) => t.deps.includes(a.id))
                  .map((a) => a.title)
                  .join(' + ')}{' '}
                → {t.title} <small>{hand ? clock(hand.at) + ' 交接' : '等待交接'}</small>
              </button>
            )
          })}
      </div>
      <h3>
        执行记录 <button onClick={() => select([])}>全部记录</button>
      </h3>
      {events
        .filter((e) => e.at <= at && (!ids.length || ids.includes(e.task!)))
        .reverse()
        .map((e) => (
          <button
            key={e.id}
            className="entry"
            onClick={() => e.task && e.task !== '@plan' && open(e.task)}
          >
            <time>{clock(e.at)}</time>
            <b>{e.owner || '项目'}</b>
            <span title={e.text}>
              {e.title && e.title + ' · '}
              {e.text}
            </span>
          </button>
        ))}
    </div>
  )
}
