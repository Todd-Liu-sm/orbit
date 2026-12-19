import { useState } from 'react'
import { Frame } from './extensions'
import { rules, clock, short, type Thread } from './core'
export function Memory({ data, post, patch, prefs, threads }: any) {
  const [draft, set] = useState<any>({ tag: '决策', text: '' }),
    [query, find] = useState('')
  const { notes, selected, recalls, history } = data
  const [choice, choose] = useState(''),
    [saved, mark] = useState('')
  const roots = threads.filter((t: Thread) => !t.parent && t.cwd === data.cwd)
  const current =
    roots.find((t: Thread) => t.id === choice) ||
    roots.find((t: Thread) => t.id === data.active) ||
    roots[0]
  const save = async () => {
    if (await post('memory', draft)) set({ tag: '决策', text: '' })
  }
  return (
    <div className="pile">
      <section>
        <h3>保存对话摘要</h3>
        <p>本地提取目标、约定和进展。同一对话再次保存会更新摘要，项目中的其他对话可通过 Orbit 查询。</p>
        {roots.length > 1 && (
          <select
            aria-label="选择要压缩的对话"
            value={current?.id}
            onChange={(e) => choose(e.target.value)}
          >
            {roots.map((t: Thread) => (
              <option key={t.id} value={t.id}>
                {t.id === data.active ? '当前 · ' : ''}
                {short(t.title, 32)}
              </option>
            ))}
          </select>
        )}
        {roots.length === 1 && <strong>{short(current.title, 48)}</strong>}
        <button
          className="primary"
          disabled={!current}
          onClick={async () => {
            if (await post('summary', { id: current.id })) mark(current.id)
          }}
        >
          压缩并保存到项目记忆
        </button>
        {saved && saved === current?.id && <p role="status">已更新项目记忆文档</p>}
        {!current && <p>请先切换到项目内的原生对话。</p>}
      </section>
      <section>
        <h3>项目记忆文档 · {notes.length} 条</h3>
        {notes.slice(0, 5).map((n: any) => (
          <details key={n.id}>
            <summary>
              {n.tag} · {short(n.text, 32)}
            </summary>
            <p>{n.text}</p>
          </details>
        ))}
        <details>
          <summary>本地文档位置</summary>
          <p>{data.documentPath}</p>
          <small>由 Orbit 自动生成，请通过记忆管理编辑。</small>
        </details>
      </section>
      <details>
        <summary>手动编辑与恢复设置</summary>
        <div className="pile">
          <section>
            <h3>项目记忆库</h3>
            <p>{data.cwd}</p>
            <div className="line">
              <select value={draft.tag} onChange={(e) => set({ ...draft, tag: e.target.value })}>
                {['目标', '约束', '决策', '进度', '问题', '历史'].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
              <label>
                核心记忆
                <input
                  type="checkbox"
                  checked={!!draft.pin}
                  onChange={(e) => set({ ...draft, pin: e.target.checked })}
                />
              </label>
            </div>
            <textarea
              placeholder="记录重要决策、约束或进度…"
              value={draft.text}
              onChange={(e) => set({ ...draft, text: e.target.value })}
            />
            <button className="primary" disabled={!draft.text.trim()} onClick={save}>
              {draft.id ? '保存修改' : '加入记忆库'}
            </button>
            <input placeholder="搜索项目记忆" value={query} onChange={(e) => find(e.target.value)} />
            {notes
              .filter((n: any) => n.text.includes(query))
              .map((n: any) => (
                <div className="note" key={n.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.includes(n.id)}
                      onChange={(e) =>
                        post(
                          'selected',
                          e.target.checked
                            ? [...selected, n.id]
                            : selected.filter((id: string) => id !== n.id),
                        )
                      }
                    />
                    {n.pin ? '★ ' : ''}
                    {n.tag} · {new Date(n.time).toLocaleDateString()}
                  </label>
                  <p>{n.text}</p>
                  <small>{n.source}</small>
                  <div className="line">
                    <button onClick={() => set(n)}>编辑</button>
                    <button onClick={() => post('memory', { ...n, pin: !n.pin })}>
                      {n.pin ? '取消置顶' : '置顶'}
                    </button>
                    <button
                      onClick={() =>
                        confirm('从当前记忆库删除？版本历史中仍会保留。') &&
                        post('memory', { id: n.id, remove: true })
                      }
                    >
                      删除
                    </button>
                  </div>
                </div>
              ))}
            <p>
              已选 {selected.length} 条。在原生 Codex 输入「调用 Orbit query_memory，selected 设为
              true，恢复所选记忆」。
            </p>
          </section>
          {prefs.cognition !== false && (
            <section>
              <h3>候选决策 · 原始对话</h3>
              <p>只将你确认过的内容加入记忆库。</p>
              {threads
                .filter((t: Thread) => t.cwd === data.cwd)
                .map((t: Thread) =>
                  rules(t, [])
                    .candidates.slice(-14)
                    .reverse()
                    .map((e) => (
                      <button
                        key={e.time}
                        className="candidate"
                        onClick={() => {
                          set({
                            text: e.text,
                            tag: '决策',
                            source: t.title + ' · ' + t.id + ' · ' + new Date(e.time).toLocaleString(),
                          })
                          document.querySelector('.drawer')?.scrollTo(0, 0)
                        }}
                      >
                        ＋ {short(e.text, 135)}
                      </button>
                    )),
                )}
            </section>
          )}
          <Recovery {...{ prefs, patch, post }} topic={data.topic} />
          <section>
            <h3>恢复与版本记录</h3>
            {recalls.map((r: any, i: number) => (
              <details key={i}>
                <summary>
                  {new Date(r.time).toLocaleString()} · {r.trigger} · {r.used.length} 条
                </summary>
                <p>
                  返回 {r.bytes} 字节 / 预算 {r.limit} · 核心优先，其次按关键词相关性
                </p>
                {r.used.map((id: string) => (
                  <p key={id}>{notes.find((n: any) => n.id === id)?.text || '记录已删除'}</p>
                ))}
              </details>
            ))}
            {history.map((r: any, i: number) => (
              <details key={i}>
                <summary>
                  {clock(r.time)} {r.kind} · {short(r.note.text, 28)}
                </summary>
                <p>{r.old?.text}</p>
                <p>{r.note.text}</p>
              </details>
            ))}
          </section>
        </div>
      </details>
    </div>
  )
}
export function Recovery({ prefs: p, patch, post, topic }: any) {
  const triggers = p.triggers || ['startup', 'compact', 'resume']
  return (
    <section>
      <h3>智能恢复</h3>
      <label>
        自动恢复已确认记忆
        <input type="checkbox" checked={!!p.auto} onChange={(e) => patch({ auto: e.target.checked })} />
      </label>
      <p>
        需在 Codex 中信任 Orbit
        钩子。关闭后仍可手动查询。仅在原工作区恢复，用户请求触发时按任务关键词匹配。
      </p>
      {Object.entries({
        startup: '新对话',
        compact: '压缩后',
        resume: '重新进入会话',
        prompt: '提交新任务',
      }).map(([id, n]) => (
        <label key={id}>
          {n}
          <input
            type="checkbox"
            checked={triggers.includes(id)}
            onChange={(e) =>
              patch({
                triggers: e.target.checked
                  ? [...triggers, id]
                  : triggers.filter((x: string) => x !== id),
              })
            }
          />
        </label>
      ))}
      <label>
        Token 上限
        <input
          type="number"
          min={0}
          max={12000}
          defaultValue={p.budget ?? 1200}
          onBlur={(e) => patch({ budget: +e.target.value })}
        />
      </label>
      <small>按 UTF-8 字节保守限制，不足以容纳整条记忆时跳过。</small>
      <input
        defaultValue={topic}
        placeholder="设置长期关注关键词，留空按优先级"
        onBlur={(e) => post('topic', e.target.value)}
      />
    </section>
  )
}
export function Settings({ prefs: p, patch, post, threads, data }: any) {
  const [prompt, write] = useState(''),
    [result, out] = useState(''),
    [key, set] = useState('')
  return (
    <div className="pile">
      <section>
        <h3>观察偏好</h3>
        {Object.entries({
          estimate: '费用估算',
          predict: '趋势预测',
          cognition: '认知辅助和压缩提醒',
          motion: '角色动画',
        }).map(([k, n]) => (
          <label key={k}>
            {n}
            <input
              type="checkbox"
              checked={p[k] ?? ['motion', 'cognition'].includes(k)}
              onChange={(e) => patch({ [k]: e.target.checked })}
            />
          </label>
        ))}
        <label>
          主题色
          <input
            type="color"
            value={p.accent || '#197963'}
            onChange={(e) => patch({ accent: e.target.value })}
          />
        </label>
        {p.estimate && (
          <>
            <p>等价 API 单价 · 美元 / 百万 Token</p>
            {Object.entries({ inputPrice: '输入', cachePrice: '缓存输入', outputPrice: '输出' }).map(
              ([k, n]) => (
                <label key={k}>
                  {n}
                  <input
                    type="number"
                    min="0"
                    step=".01"
                    defaultValue={p[k]}
                    onBlur={(e) => patch({ [k]: e.target.value })}
                  />
                </label>
              ),
            )}
          </>
        )}
      </section>
      <section>
        <h3>分析引擎</h3>
        <select
          value={p.engine || 'rules'}
          onChange={(e) =>
            patch({
              engine: e.target.value,
              model: '',
              endpoint: e.target.value === 'local' ? 'http://127.0.0.1:11434/api/chat' : '',
            })
          }
        >
          <option value="rules">本地规则 · 默认</option>
          <option value="local">本地模型</option>
          <option value="codex">Codex 只读分析</option>
          <option value="external">外部模型</option>
          {(p.packs || [])
            .filter((x: any) => x.kind === '分析')
            .map((x: any) => (
              <option value={'pack:' + x.name} key={x.name}>
                {x.name}
              </option>
            ))}
        </select>
        {p.engine?.startsWith('pack:') ? (
          (p.packs || [])
            .filter((x: any) => 'pack:' + x.name === p.engine)
            .map((pack: any) => (
              <Frame key={pack.name} pack={pack} threads={threads} onResult={(v) => out(String(v))} />
            ))
        ) : p.engine && p.engine !== 'rules' ? (
          <>
            {p.engine !== 'codex' && (
              <>
                <label>
                  完整服务地址
                  <input
                    key={p.engine}
                    defaultValue={p.endpoint}
                    onBlur={(e) => patch({ endpoint: e.target.value })}
                  />
                </label>
                <input
                  type="password"
                  value={key}
                  placeholder="可选 API Key · 仅当前服务进程"
                  onChange={(e) => set(e.target.value)}
                />
                <button
                  onClick={() => {
                    post('key', key)
                    set('')
                  }}
                >
                  设置密钥 / 留空清除
                </button>
              </>
            )}
            <label>
              模型
              <input
                key={'m' + p.engine}
                defaultValue={p.model}
                onBlur={(e) => patch({ model: e.target.value })}
              />
            </label>
            <p>
              仅手动触发，可能产生费用。请核对下面将发送的内容。Codex
              模式会新建只读分析线程，可读取工作区。
            </p>
            <button
              onClick={() =>
                write(
                  threads
                    .map((t: Thread) =>
                      t.events
                        .slice(-5)
                        .map((e) => e.text)
                        .join('\n'),
                    )
                    .join('\n')
                    .slice(0, 6000),
                )
              }
            >
              预览最近事件
            </button>
            <textarea value={prompt} onChange={(e) => write(e.target.value)} />
            <button
              disabled={!prompt}
              onClick={async () => {
                if (
                  confirm(
                    '确认发送预览内容到 ' + (p.engine === 'codex' ? 'Codex' : p.endpoint) + ' 分析？',
                  )
                ) {
                  out('分析中…')
                  out((await post('analyse', prompt))?.text || '分析失败')
                }
              }}
            >
              发送预览内容分析
            </button>
          </>
        ) : (
          <p>只读本地活动、计划和已确认的约束。默认不额外调用模型。</p>
        )}
        {!!result && <pre>{result}</pre>}
      </section>
      <Recovery topic={data.topic} prefs={p} patch={patch} post={post} />
    </div>
  )
}
export function Layout({ prefs, patch, full, layout }: any) {
  const k = full ? 'wide' : 'side',
    presets = prefs[k + 'Saved'] || {}
  const [name, set] = useState(''),
    [from, drag] = useState(0)
  const move = (i: number, j: number) => {
    if (j < 0 || j >= layout.length) return
    const a = [...layout]
    a.splice(j, 0, ...a.splice(i, 1))
    patch({ [k]: a })
  }
  return (
    <section>
      <h3>{full ? '全屏' : '侧栏'}布局</h3>
      <p>拖动排序，或用箭头移动。宽屏可分三栏，窄屏自动单列。高度设为 0 时随内容展开。</p>
      {layout.map((b: any, i: number) => {
        const change = (o: any) =>
          patch({ [k]: layout.map((v: any, j: number) => (i === j ? { ...v, ...o } : v)) })
        return (
          <div
            key={b.name}
            className="note"
            draggable
            onDragStart={() => drag(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => move(from, i)}
          >
            <label>
              <span>⠿ {b.name}</span>
              <input type="checkbox" checked={!b.hide} onChange={() => change({ hide: !b.hide })} />
            </label>
            <div className="line">
              <button onClick={() => move(i, i - 1)}>↑</button>
              <button onClick={() => move(i, i + 1)}>↓</button>
              <input
                aria-label={b.name + '宽度'}
                type="range"
                min="1"
                max="3"
                value={b.width}
                onChange={(e) => change({ width: +e.target.value })}
              />
            </div>
            <label>
              高度 · {b.height ? b.height + 'px' : '自动'}
              <input
                aria-label={b.name + '高度'}
                type="range"
                min="0"
                max="1200"
                step="100"
                value={b.height || 0}
                onChange={(e) => change({ height: +e.target.value })}
              />
            </label>
          </div>
        )
      })}
      <input placeholder="布局名称" value={name} onChange={(e) => set(e.target.value)} />
      <button
        disabled={!name.trim()}
        onClick={() => patch({ [k + 'Saved']: { ...presets, [name]: layout } })}
      >
        保存当前布局
      </button>
      <button onClick={() => patch({ [k]: null })}>恢复默认</button>
      {Object.keys(presets).map((n) => (
        <button key={n} onClick={() => patch({ [k]: presets[n] })}>
          {n}
        </button>
      ))}
    </section>
  )
}
