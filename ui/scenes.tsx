import { Database } from 'lucide-react'
import { clock, short, titles, count, metrics, type Thread } from './core'
import { Frame } from './extensions'
import { Scene } from './flow'
import { ActivityList } from './timeline'
export function Stats({ t, prefs: p }: { t: Thread; prefs: any }) {
  const u = t.total || {},
    m = metrics(t, p),
    items = t.events.filter((e) => e.kind === 'done'),
    last = items.at(-1)
  const points = t.usage.slice(-60)
  return (
    <section>
      <h3>
        <Database />
        {short(t.nick || t.title, 32)}
      </h3>
      <p>
        {t.model} · {t.effort} · {t.limits?.plan_type || '套餐未知'}
      </p>
      <div className="figures">
        {[
          ['本轮总量', t.turnUsage?.total_tokens],
          ['上次请求', t.last?.total_tokens],
          ['输入', u.input_tokens],
          ['缓存输入', u.cached_input_tokens],
          ['输出', u.output_tokens],
          ['总量', u.total_tokens ?? t.tokens],
          ['推理输出', u.reasoning_output_tokens],
          ['首字延迟 ms', last?.latency],
          ['轮次耗时 ms', last?.duration],
          ['异常事件', t.events.filter((e) => e.kind === 'error').length],
          ['已记录压缩', t.events.filter((e) => e.kind === 'compact').length],
        ].map(([s, n]) => (
          <div key={s}>
            <small>{s}</small>
            <b title={String(n ?? '未提供')}>{count(n)}</b>
          </div>
        ))}
      </div>
      <p>
        上次输入 {count(m.context)} / 窗口 {count(t.window)} · 缓存占比{' '}
        {u.input_tokens && Number.isFinite(u.cached_input_tokens)
          ? Math.round((100 * u.cached_input_tokens) / u.input_tokens) + '%'
          : '—'}
      </p>
      {points.length > 1 && (
        <svg viewBox="0 0 300 60" className="spark">
          <polyline
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2"
            points={points
              .map(
                (a, i) =>
                  (i * 298) / (points.length - 1) +
                  ',' +
                  (58 -
                    (56 * (a.context || 0)) /
                      (t.window || Math.max(1, ...points.map((a) => a.context)))),
              )
              .join(' ')}
          />
        </svg>
      )}
      {['primary', 'secondary'].map((k) => {
        const a = t.limits?.[k]
        return a ? (
          <p key={k}>
            {a.window_minutes / 60} 小时额度已用 {a.used_percent}% ·{' '}
            {new Date(a.resets_at * 1000).toLocaleString()} 重置
          </p>
        ) : null
      })}
      <p>
        额度快照 {clock(t.limitTime)} · {t.limits?.rate_limit_reached_type || '未记录限流'} · 余额{' '}
        {t.limits?.credits?.balance ?? '—'}
      </p>
      <p>
        {t.unavailable ? '记录不可用' : t.usage.length ? '实测' : '暂无用量'} · 最近采样 {t.usage.length}{' '}
        次，额度按会话内最新快照显示
      </p>
      <p>实际账单 · 原生记录未提供</p>
      {p.estimate && (
        <p className="amber">
          估算 · 等价 API 费用 {m.cost == null ? '请先设置单价' : '$' + m.cost.toFixed(4)} ·
          按非缓存输入、缓存输入与输出分别计价
        </p>
      )}
      {p.predict && (
        <p className="blue">
          预测 ·{' '}
          {m.eta
            ? '按最近至多 10 个样本的输入增长趋势，约 ' +
              Math.ceil(m.eta / 60000) +
              ' 分钟触及窗口上限。' +
              (m.range ? '按增长样本波动约 ' + m.range.join('–') + ' 分钟。' : '') +
              '实际压缩可能提前。'
            : '增长样本不足，暂不外推。'}
        </p>
      )}
    </section>
  )
}
export function Visual({ pack, ctx }: any) {
  if (pack.code)
    return (
      <section>
        <Frame pack={pack} threads={ctx.threads} />
      </section>
    )
  return pack.blocks.map((b: string, i: number) => (
    <section key={i}>
      {b === '角色' ? (
        <Scene {...ctx} />
      ) : b === '记录' ? (
        <ActivityList {...ctx} />
      ) : b === '概况' ? (
        ctx.threads.map((t: Thread) => (
          <p key={t.id}>
            {t.goal || t.title} · {titles[t.state]}
          </p>
        ))
      ) : (
        ctx.threads.map((t: Thread) => <Stats key={t.id} t={t} prefs={ctx.prefs} />)
      )}
    </section>
  ))
}
