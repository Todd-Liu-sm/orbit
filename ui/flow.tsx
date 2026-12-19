import { useEffect, useRef, useState } from 'react'
import { ZoomIn, ZoomOut, Network, Maximize2, ChevronDown, ChevronRight } from 'lucide-react'
import { Mascot } from './mascot'
import { excerpt } from './preview'
import { colors, clock, state, titles, short, type Thread, type Ev } from './core'
import { arrange, checkpoints, taskName, taskThreads, hiddenTasks, type Point } from './graph'
import './graph.css'
export const face = (t: Thread, p: any, i: number) => {
  const seed = [...t.id].reduce((s, c) => s + c.charCodeAt(0), 0)
  return (
    p.looks?.[t.id] ||
    (t.parent && ((t.nick && p.looks?.['nick:' + t.nick]) || (t.role && p.looks?.['role:' + t.role]))) ||
    p.looks?.[t.parent ? 'child' : 'main'] || {
      type: t.parent ? 1 + (seed % 3) : 0,
      variant: t.parent ? seed % 3 : 0,
      color: colors[t.parent ? 1 + (seed % 5) : 0],
    }
  )
}
function label(p: Point) {
  const raw = excerpt(taskName(p.t, p.call))
    .split('## My request:')
    .at(-1)!
    .split('The next image')[0]
    .trim()
  return raw || '当前任务'
}
function wire(p: Point) {
  const a = p.parent!,
    y = a.y + 166,
    end = p.y + 55
  return (
    'M' +
    a.x +
    ' ' +
    y +
    ' C' +
    a.x +
    ' ' +
    (y + 49) +
    ' ' +
    p.x +
    ' ' +
    (end - 56) +
    ' ' +
    p.x +
    ' ' +
    end
  )
}
type Props = { threads: Thread[]; now: number; prefs: any; inspect: (t: Thread, e?: Ev) => void }
export function Scene({ threads: source, now, prefs, inspect }: Props) {
  const { threads: all, originals } = taskThreads(source)
  const [history, showHistory] = useState(false)
  const hidden = hiddenTasks(all, originals)
  const threads = history ? all : all.filter((t) => !hidden.has(t.id))
  const area = useRef<HTMLDivElement>(null)
  const [width, measure] = useState(760),
    [zoom, scale] = useState<number>(),
    [folded, fold] = useState(new Set<string>()),
    [focus, select] = useState('')
  const drag = useRef<number[]>([])
  const { points, width: w, height: h } = arrange(threads, folded)
  const fit = Math.min(1, width / w, 615 / h)
  const z = zoom ?? Math.max(0.72, fit)
  const height = Math.max(205, Math.min(625, h * z + 18))
  const roles = points.map((p, i) => face(originals.get(p.t.id) || p.t, prefs, i))
  useEffect(() => {
    const element = area.current!
    const watcher = new ResizeObserver((entries) => measure(entries[0].contentRect.width))
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [])
  function center(x: number, y: number, next = z) {
    const a = area.current
    if (!a) return
    a.scrollLeft = x * next - a.clientWidth / 2
    a.scrollTop = y * next - a.clientHeight / 2
  }
  const first = points.filter((p) => !p.parent).sort((a, b) => b.children.length - a.children.length)[0]
  const current = points.find((p) => !p.parent && p.t.state === 'active') || first
  useEffect(() => {
    if (first && !focus) center(first.x, 0)
  }, [first?.t.id, first?.x, width, history])
  function resize(next: number | undefined) {
    const a = area.current!,
      x = (a.scrollLeft + a.clientWidth / 2) / z,
      y = (a.scrollTop + a.clientHeight / 2) / z
    scale(next)
    requestAnimationFrame(() => center(x, y, next ?? Math.max(0.72, fit)))
  }
  const toggle = (id: string) => {
    select('')
    fold((old) => {
      const copy = new Set(old)
      if (copy.has(id)) copy.delete(id)
      else copy.add(id)
      return copy
    })
  }
  function locate(id: string) {
    select(id)
    const target = arrange(threads, new Set()).points.find((p) => p.t.id === id)
    if (!target) return
    fold(new Set())
    scale(1)
    requestAnimationFrame(() => center(target.x, target.y + 91, 1))
  }
  const links = points.filter((p) => p.parent)
  const live = threads.filter((t) => t.state === 'active' && state(t, now) !== 'unknown').length
  return (
    <div className="network">
      <div className="netbar">
        <h3>
          <Network />
          任务全景
        </h3>
        <small>
          {live} 活跃 · {new Set(threads.map((t) => originals.get(t.id)?.id || t.id)).size} 个 Agent
        </small>
        <div className="grow" />
        <button title="缩小" onClick={() => resize(Math.max(0.07, z / 1.2))}>
          <ZoomOut />
        </button>
        <button title="原始大小" onClick={() => resize(1)}>
          {Math.round(z * 100)}%
        </button>
        <button title="放大" onClick={() => resize(Math.min(2, z * 1.2))}>
          <ZoomIn />
        </button>
        <button title="适应全图" onClick={() => resize(fit)}>
          <Maximize2 />
        </button>
      </div>
      <div className="netbar">
        <select aria-label="定位任务" value={focus} onChange={(e) => locate(e.target.value)}>
          <option value="">定位任务或角色</option>
          {threads.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nick || t.role || '主 Agent'} · {short(excerpt(taskName(t)), 32)}
            </option>
          ))}
        </select>
        {current && current !== first && <button onClick={() => locate(current.t.id)}>当前任务</button>}
        {hidden.size > 0 && (
          <button
            className={history ? 'sel' : ''}
            onClick={() => {
              showHistory(!history)
              select('')
              scale(undefined)
              fold(new Set())
            }}
          >
            {history ? '返回近期' : '历史委派 +' + hidden.size}
          </button>
        )}
        {folded.size > 0 && <button onClick={() => fold(new Set())}>全部展开</button>}
        <small>
          ↓ 委派　<span>↑ 收到结束事件</span>
        </small>
      </div>
      {points.length > 6 && (w * z > width || h * z > height) && (
        <svg
          className="navigator"
          role="group"
          aria-label="分支导航"
          viewBox={'0 0 ' + w + ' ' + h}
          preserveAspectRatio="none"
        >
          {links.map((p) => (
            <path
              key={p.t.id}
              d={wire(p)}
              vectorEffect="non-scaling-stroke"
              stroke="#9fbfb3"
              fill="none"
            />
          ))}
          {points.map((p) => (
            <rect
              key={p.t.id}
              x={p.x - 91}
              y={p.y + 34}
              width="182"
              height="125"
              rx="34"
              fill={focus === p.t.id ? '#dd7327' : p.t.state === 'active' ? '#117963' : '#829eac'}
              onClick={() => locate(p.t.id)}
            >
              <title>{label(p)}</title>
            </rect>
          ))}
        </svg>
      )}
      <div
        className="netarea"
        ref={area}
        style={{ height }}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch' || e.button !== 0 || (e.target as Element).closest('button'))
            return
          const a = e.currentTarget
          drag.current = [e.clientX, e.clientY, a.scrollLeft, a.scrollTop]
          a.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const a = e.currentTarget
          if (!a.hasPointerCapture(e.pointerId) || !drag.current.length) return
          const [x, y, l, t] = drag.current
          a.scrollLeft = l + x - e.clientX
          a.scrollTop = t + y - e.clientY
        }}
        onLostPointerCapture={() => (drag.current = [])}
        onWheel={(e) => {
          if (e.ctrlKey) resize(Math.min(2, Math.max(0.07, z * (e.deltaY < 0 ? 1.1 : 0.9))))
        }}
      >
        <div
          style={{
            width: w * z,
            height: h * z,
            margin: 'auto',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          <div className="netplane" style={{ width: w, height: h, transform: 'scale(' + z + ')' }}>
            <svg className="wires" width={w} height={h}>
              {links.map((p) => (
                <g key={p.t.id}>
                  <path className="task-link" d={wire(p)} />
                  <path d={'M' + (p.x - 4) + ' ' + (p.y + 48) + 'l4 7 4 -7'} className="arrow" />
                  {p.returned && (
                    <>
                      <path className="backlink" transform="translate(8 0)" d={wire(p)} />
                      <path
                        d={'M' + (p.parent!.x + 5) + ' ' + (p.parent!.y + 195) + 'l3 -6 3 6'}
                        style={{ stroke: '#4781c3' }}
                      />
                    </>
                  )}
                  {p.t.state === 'active' &&
                    state(p.t, now) !== 'unknown' &&
                    prefs.motion !== false &&
                    !window.matchMedia('(prefers-reduced-motion: reduce)').matches && (
                      <circle r="4" fill="#138368">
                        <animateMotion dur="3s" path={wire(p)} repeatCount="indefinite" />
                      </circle>
                    )}
                </g>
              ))}
            </svg>
            {points.map((p, i) => {
              const { t, x, y } = p,
                look = roles[i],
                action = state(t, now),
                steps = checkpoints(t),
                last = t.events.at(-1)
              const actor = look.name || t.nick || t.role || (t.parent ? '子 Agent' : '主 Agent')
              const isActive = t.state === 'active' && action !== 'unknown'
              const original = originals.get(t.id) || t
              const detail = t.parent
                ? t.events.find((e) => e.kind === 'answer')
                : t.events.findLast((e) => e.kind === 'user')
              return (
                <div
                  className={
                    'task-station ' +
                    (isActive ? 'busy ' : '') +
                    (focus === t.id ? 'targeted ' : '') +
                    (t.state === 'done' ? 'finished' : '')
                  }
                  key={t.id}
                  data-id={t.id}
                  style={
                    {
                      left: x - 108,
                      top: y,
                      '--tone': look.color,
                      '--fromX': (p.parent ? p.parent.x - x : 0) + 'px',
                      '--fromY': (p.parent ? p.parent.y - y : -24) + 'px',
                    } as any
                  }
                >
                  <button
                    className="task-actor"
                    title={actor + ' · ' + titles[action]}
                    onClick={() => inspect(original, original !== t ? detail : undefined)}
                  >
                    <span className="jumper" key={last?.time || 0}>
                      <Mascot size={61} look={look} action={action} />
                    </span>
                    <span>
                      {original !== t ? '历史 · ' : ''}
                      {short(actor, 12)}
                    </span>
                  </button>
                  <div className="task-base">
                    <button
                      className="task-title"
                      onClick={() => inspect(original, detail)}
                      title={taskName(t, p.call) + (detail ? '\n' + detail.text : '')}
                    >
                      <b>{short(label(p), 27)}</b>
                      <span>
                        <i />
                        {titles[action] || '待核对'} · {last ? clock(last.time) : '暂无记录'}
                        {p.returned ? ' · 已回传状态' : ''}
                      </span>
                    </button>
                    <div className="milestones">
                      {steps.map((e, j) => (
                        <button
                          className={e.kind}
                          key={e.time + '-' + j}
                          title={titles[e.kind] + ' · ' + e.text}
                          onClick={() => inspect(original, e)}
                        >
                          {titles[e.kind]
                            ?.replace('工具调用', '工具')
                            .replace('工作汇报', '汇报')
                            .replace('写文件', '写入')}
                        </button>
                      ))}
                    </div>
                  </div>
                  {!!p.children.length && (
                    <button
                      className="fork"
                      aria-label={folded.has(t.id) ? '展开分支' : '收起分支'}
                      onClick={() => toggle(t.id)}
                    >
                      {folded.has(t.id) ? <ChevronRight /> : <ChevronDown />}
                      {p.children.length}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <div className="netfoot">
        <small>
          {points.length} 个任务 · {links.length} 条调用关系
        </small>
        <small>拖动画布 · 点步骤查看记录</small>
      </div>
      <Trail
        key={focus || current?.t.id}
        point={points.find((p) => p.t.id === focus) || current}
        prefs={prefs}
        inspect={inspect}
        originals={originals}
      />
    </div>
  )
}

function Trail({
  point,
  prefs,
  inspect,
  originals,
}: {
  point?: Point
  prefs: any
  inspect: Props['inspect']
  originals: Map<string, Thread>
}) {
  const [at, set] = useState<number>()
  const [playing, play] = useState(false)
  const t = point?.t
  const list: Ev[] = []
  if (t)
    for (const e of t.events.slice(
      Math.max(
        0,
        t.events.findLastIndex((e) => e.kind === 'start'),
      ),
    )) {
      if (e.kind === 'user') continue
      if (['read', 'test', 'tool', 'write'].includes(e.kind) && list.at(-1)?.kind === e.kind) list.pop()
      list.push(e)
    }
  const index = Math.min(at ?? list.length - 1, list.length - 1)
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!strip.current) return
    strip.current.scrollLeft = (index + 0.5) * 124 - strip.current.clientWidth / 2
    if (!playing) return
    if (index === list.length - 1) {
      play(false)
      return
    }
    const timer = setTimeout(() => set(index + 1), 1000)
    return () => clearTimeout(timer)
  }, [index, playing, list.length])
  if (!t || !list.length) return null
  const target = originals.get(t.id) || t
  const look = face(target, prefs, 0)
  return (
    <div className="trace">
      <div className="line">
        <strong>{look.name || t.nick || '主 Agent'} · 工作步骤</strong>
        <small>
          {index + 1} / {list.length}
        </small>
        <div className="grow" />
        <button
          onClick={() => {
            if (!playing && (at === undefined || index === list.length - 1))
              set(Math.max(0, list.length - 8))
            play(!playing)
          }}
        >
          {playing ? '暂停回放' : '回放步骤'}
        </button>
        {at != null && (
          <button
            onClick={() => {
              play(false)
              set(undefined)
            }}
          >
            最新
          </button>
        )}
      </div>
      <div className="rail" ref={strip}>
        <div style={{ width: list.length * 124, position: 'relative' }}>
          <div className="runner" style={{ left: index * 124 + 39 }}>
            <div key={index} className="jumper">
              <Mascot size={46} look={look} action={list[index].kind} />
            </div>
          </div>
          {list.map((e, n) => {
            return (
              <button
                key={n}
                style={{ left: n * 124 + 4 }}
                title={e.text}
                className={index === n ? 'sel' : ''}
                onClick={() => {
                  play(false)
                  if (index === n) inspect(target, e)
                  else set(n)
                }}
              >
                {titles[e.kind]}
                <time>{clock(e.time)}</time>
              </button>
            )
          })}
        </div>
      </div>
      <input
        type="range"
        aria-label="工作步骤回看"
        min={0}
        max={list.length - 1}
        value={index}
        onChange={(e) => {
          play(false)
          set(+e.target.value)
        }}
      />
      <button className="trace-detail" onClick={() => inspect(target, list[index])}>
        {at == null ? '最新' : '回看'} · {short(excerpt(list[index].text), 90)} ↗
      </button>
    </div>
  )
}
