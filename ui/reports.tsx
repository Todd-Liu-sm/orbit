import { Preview, excerpt } from './preview'
import { useState } from 'react'
import { FileText, Download } from 'lucide-react'
import { clock, short, titles, type Thread, type Ev } from './core'

type Stage = { t: Thread; at: Ev; start: number; end: number }
// 只使用当前轮到该节点之间的证据，避免把上一轮的修改归给本轮。
export function stages(threads: Thread[]) {
  const result: Stage[] = []
  for (const t of threads) {
    let start = 0
    t.events.forEach((e, i) => {
      if (e.kind === 'start') start = i
      if (['plan', 'answer', 'compact', 'done', 'paused'].includes(e.kind)) {
        result.push({ t, at: e, start, end: i + 1 })
      }
    })
  }
  return result.sort((a, b) => b.at.time - a.at.time)
}
function describe({ t, at, start, end }: Stage) {
  const scope = t.events.slice(start, end)
  const last = (kind: string) => scope.findLast((e) => e.kind === kind)?.text
  const evidence = scope.filter((e) => ['write', 'test', 'team', 'error'].includes(e.kind))
  return [
    '# ' + t.title,
    '',
    '## ' + titles[at.kind] + ' · ' + new Date(at.time).toLocaleString(),
    '',
    '## 本轮目标',
    '',
    last('user') || t.goal || t.title,
    '',
    '## 最近汇报',
    '',
    last('answer') || last('plan') || at.text,
    '',
    '## 本轮截至此时的记录',
    '',
    ...evidence.map(
      (e) => '- ' + clock(e.time) + ' · ' + titles[e.kind] + ' · ' + e.text.replace(/\s+/g, ' '),
    ),
    '',
    evidence.length
      ? '验证事件仅表示执行过命令，结果以原生对话为准。'
      : '未记录写入、验证、协作或异常。',
    '',
    '来源 · ' + t.id + ' / ' + (at.turn || '轮次未提供'),
  ].join('\n')
}
function download(s: Stage) {
  const a = document.createElement('a')
  a.download = 'Orbit-' + s.at.time + '.md'
  a.href = URL.createObjectURL(new Blob([describe(s)], { type: 'text/markdown;charset=utf-8' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
export function Reports({
  threads,
  inspect,
}: {
  threads: Thread[]
  inspect: (a: Thread, e: Ev) => void
}) {
  const [limit, more] = useState(4)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const items = stages(threads)
  if (!items.length)
    return (
      <section>
        <h3>阶段报告</h3>
        <p>等待计划、工作汇报或本轮结束。</p>
      </section>
    )
  return (
    <section>
      <h3>
        <FileText />
        阶段报告<small>按原生事件整理</small>
      </h3>
      {items.slice(0, limit).map((s) => (
        <details
          key={s.t.id + s.at.time + s.at.kind}
          onToggle={(event) => {
            const open = event.currentTarget.open
            setExpanded((prev) => ({ ...prev, [s.t.id + s.at.time + s.at.kind]: open }))
          }}
        >
          <summary>
            {clock(s.at.time)} · {short(s.t.nick || s.t.role || s.t.title, 14)} · {titles[s.at.kind]}
            <p>{short(excerpt(s.at.text), 72)}</p>
          </summary>
          {expanded[s.t.id + s.at.time + s.at.kind] && <Preview text={describe(s)} id={s.t.id} />}
          <div className="line">
            <button onClick={() => inspect(s.t, s.at)}>查看来源</button>
            <button onClick={() => download(s)}>
              <Download />
              导出 Markdown
            </button>
          </div>
        </details>
      ))}
      {items.length > limit && <button onClick={() => more(limit + 10)}>更多阶段</button>}
    </section>
  )
}
