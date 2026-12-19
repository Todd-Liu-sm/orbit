import { useState } from 'react'
import { Activity, ArrowUpRight } from 'lucide-react'
import { clock, short, titles, type Thread, type Ev } from './core'
import { excerpt } from './preview'
import { timeScale, buckets, duration } from './timeScale'
import './timeline.css'

const palette = [
  ['需求与计划', '#8461c5', ['user', 'plan', 'decision']],
  ['阅读与工具', '#228d87', ['read', 'tool', 'search']],
  ['写入', '#367acc', ['write']],
  ['验证', '#ad7b12', ['test']],
  ['协作与汇报', '#c65392', ['team', 'answer']],
  ['状态', '#57a450', ['start', 'done', 'compact']],
  ['异常与中断', '#e56821', ['error', 'paused']],
] as const
const band = (k: string) =>
  Math.max(
    0,
    palette.findIndex(([, , kinds]) => (kinds as readonly string[]).includes(k)),
  )
type Entry = Ev & { t: Thread }
type Props = { events: Entry[]; inspect: (a: Thread, e: Ev) => void; timeline?: boolean }
const stamp = (t: number) =>
  new Date(t).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) + ' ' + clock(t)
const name = (t: Thread) => t.nick || t.role || t.title
const columns = 48
function Entries({ list, inspect }: { list: Entry[]; inspect: Props['inspect'] }) {
  return (
    <>
      {list.map((e, i) => (
        <button className="entry" key={i} onClick={() => inspect(e.t, e)}>
          <time title={stamp(e.time)}>{clock(e.time)}</time>
          <span className={'dot ' + e.kind} style={{ background: palette[band(e.kind)][1] }} />
          <div>
            <b>
              {titles[e.kind]} · {short(name(e.t), 24)}
            </b>
            <p>{short(excerpt(e.text), 100)}</p>
          </div>
          <ArrowUpRight />
        </button>
      ))}
    </>
  )
}
export function ActivityList({ events, inspect, timeline = false }: Props) {
  const [compact, fold] = useState(true)
  const [recent, setRecent] = useState(0)
  const [focus, setFocus] = useState<[number, number, string]>()
  const [cursor, seek] = useState<number>()
  const [page, turn] = useState(0)
  const [lanePage, shift] = useState(0)
  const [gapLimit, more] = useState(5)
  if (!timeline)
    return (
      <section>
        <div className="line">
          <h3>
            <Activity />
            最新活动
          </h3>
          <small>按时间排序</small>
        </div>
        <Entries list={events.slice(-6).reverse()} inspect={inspect} />
      </section>
    )
  if (!events.length) return <section>暂无时间记录</section>
  const end = events.at(-1)!.time
  const filtered = events.filter(
    (e) =>
      (!focus || e.t.id === focus[2]) &&
      e.time >= (focus?.[0] ?? (recent ? end - recent * 60000 : -Infinity)) &&
      e.time <= (focus?.[1] ?? end),
  )
  const range = filtered.length ? filtered : events
  const scale = timeScale(range, compact)
  const until = Math.max(scale.first, Math.min(cursor ?? scale.last, scale.last))
  const list = range.filter((e) => e.time <= until).reverse()
  const rows = buckets(range, scale, until, band, columns)
  const gaps = [...scale.gaps].sort((a, b) => b.ms - a.ms)
  const lane = Math.min(lanePage, Math.max(0, Math.ceil(rows.length / 12) - 1))
  const current = Math.min(page, Math.max(0, Math.ceil(list.length / 20) - 1))
  const reset = () => {
    seek(undefined)
    turn(0)
    shift(0)
  }
  const zoom = (a: number, b: number, id: string) => {
    reset()
    setFocus([a, b, id])
  }
  const cursorX = scale.fractionAt(until)
  return (
    <section className="timeboard">
      <div className="line">
        <h3>
          <Activity />
          协作时间线
        </h3>
        <small>
          {rows.length} 条泳道 · {list.length} 个事件
        </small>
      </div>
      <div className="line">
        {['紧凑时间', '真实时间'].map((n, i) => (
          <button
            key={n}
            className={compact === (i === 0) ? 'sel' : ''}
            onClick={() => {
              fold(i === 0)
              reset()
            }}
          >
            {n}
          </button>
        ))}
        <select
          aria-label="时间范围"
          value={focus ? 'zoom' : String(recent)}
          onChange={(e) => {
            setRecent(+e.target.value)
            setFocus(undefined)
            reset()
          }}
        >
          {focus && <option value="zoom">局部放大</option>}
          <option value="0">全部记录</option>
          <option value="60">末尾 1 小时</option>
          <option value="15">末尾 15 分钟</option>
          <option value="5">末尾 5 分钟</option>
        </select>
        {focus && (
          <button
            onClick={() => {
              setFocus(undefined)
              reset()
            }}
          >
            退出放大
          </button>
        )}
      </div>
      {gaps.length > 0 && (
        <details>
          <summary>
            {compact ? '已折叠' : '保留原比例'} · {gaps.length} 段超过 2 分钟无记录，最长{' '}
            {duration(gaps[0].ms)}
          </summary>
          <p>
            区间内没有所选会话的事件，无法据此确认 Agent 是否在等待。紧凑模式将这些间隔按 20 秒绘制。
          </p>
          {gaps.slice(0, gapLimit).map((g) => (
            <p key={g.from.time}>
              {stamp(g.from.time)} {titles[g.from.kind]} → {stamp(g.to.time)} {titles[g.to.kind]} ·{' '}
              {duration(g.ms)}
            </p>
          ))}
          {gaps.length > gapLimit && <button onClick={() => more(gapLimit + 10)}>更多间隔</button>}
        </details>
      )}
      <div className="line">
        {palette.map(([label, color]) => (
          <small key={label}>
            <i style={{ display: 'inline-block', background: color }} className="dot" /> {label}
          </small>
        ))}
      </div>
      <div className="timewrap">
        <div className="timechart">
          <div className="timeaxis">
            <small>{stamp(scale.first)}</small>
            <small>{stamp(scale.last)}</small>
          </div>
          {rows.slice(lane * 12, lane * 12 + 12).map((row) => {
            const t = row.values().next().value!.first.t
            return (
              <div className="lane" key={t.id}>
                <small title={name(t)}>{short(name(t), 14)}</small>
                <div>
                  {compact &&
                    scale.gaps.length < 100 &&
                    scale.gaps.map((g) => (
                      <span
                        key={g.from.time}
                        title={'无事件 ' + duration(g.ms)}
                        className="timegap"
                        style={{ left: 100 * scale.ratio(g.x) + '%' }}
                      />
                    ))}
                  {[...row].map(([x, b]) => (
                    <button
                      key={x}
                      className="timebucket"
                      style={{ left: (100 * x) / columns + '%', width: 100 / columns + '%' }}
                      title={
                        clock(b.first.time) +
                        ' – ' +
                        clock(b.last.time) +
                        ' · ' +
                        b.count +
                        ' 条 · ' +
                        [...b.colors].map((i) => palette[i][0]).join(' / ')
                      }
                      onClick={() =>
                        b.count === 1 ? inspect(t, b.first) : zoom(b.first.time, b.last.time, t.id)
                      }
                    >
                      {[...b.colors].map((i) => (
                        <i key={i} style={{ background: palette[i][1], top: i * 6 }} />
                      ))}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      {rows.length > 12 && (
        <div className="line">
          <button disabled={!lane} onClick={() => shift(lane - 1)}>
            上一组
          </button>
          {lane + 1}/{Math.ceil(rows.length / 12)}
          <button disabled={(lane + 1) * 12 >= rows.length} onClick={() => shift(lane + 1)}>
            下一组
          </button>
        </div>
      )}
      <small>
        {focus && focus[0] === focus[1]
          ? '同一毫秒内的记录，按所选线程分页展示。'
          : '点击密集色块放大该线程的时段，单个事件可直接查看来源。'}
      </small>
      <div className="line">
        <b>回看至 {stamp(until)}</b>
        {cursor !== undefined && <button onClick={reset}>回到最新</button>}
      </div>
      <input
        aria-label="历史回看"
        type="range"
        min={0}
        max={10000}
        value={Math.round(cursorX * 10000)}
        onChange={(e) => {
          const x = +e.target.value
          seek(x === 10000 ? undefined : scale.at(x / 10000))
          turn(0)
          shift(0)
        }}
      />
      <Entries list={list.slice(current * 20, current * 20 + 20)} inspect={inspect} />
      {list.length > 20 && (
        <div className="line">
          <button disabled={!current} onClick={() => turn(current - 1)}>
            较新记录
          </button>
          {current + 1}/{Math.ceil(list.length / 20)}
          <button disabled={(current + 1) * 20 >= list.length} onClick={() => turn(current + 1)}>
            更早的记录
          </button>
        </div>
      )}
    </section>
  )
}
