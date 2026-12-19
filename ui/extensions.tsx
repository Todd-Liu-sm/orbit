import { useEffect, useRef, useState } from 'react'
import { Mascot } from './mascot'
import { skins, colors, titles, packet, views, type Thread } from './core'
export const saveFile = (data: any, name: string) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  a.download = name.replace(/[^\w\u4e00-\u9fff-]/g, '_') + '.orbit.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
export function validatePack(p: any) {
  if (
    p.version !== 1 ||
    typeof p.name !== 'string' ||
    !p.name.trim() ||
    !['角色', '视图', '组件', '分析', '适配器', '主题'].includes(p.kind)
  )
    throw Error('资源包版本或类型不正确')
  if (p.name.length > 60 || views.includes(p.name)) throw Error('名称过长或与内置视图重名')
  if (p.kind === '角色') {
    const a = p.look
    if (!a || ![0, 1, 2, 3].includes(a.type) || ![0, 1, 2].includes(a.variant))
      throw Error('角色参数错误')
    if (
      (a.name != null && typeof a.name !== 'string') ||
      [a.color, a.accent].some((c) => c != null && (typeof c !== 'string' || !/^#[a-f0-9]{6}$/i.test(c)))
    )
      throw Error('昵称或配色无效')
    if (
      a.actions &&
      (typeof a.actions !== 'object' || Object.keys(a.actions).some((k) => !Object.hasOwn(titles, k)))
    )
      throw Error('角色动作无效')
    for (const img of [a.image, ...Object.values(a.actions || {})])
      if (
        img != null &&
        (typeof img !== 'string' || !/^data:image\/(png|gif|webp|jpeg|svg\+xml);base64,/.test(img))
      )
        throw Error('图片必须内嵌')
  } else if (p.kind === '主题') {
    if (typeof p.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(p.color)) throw Error('主题色无效')
  } else if (p.kind === '视图' && p.blocks) {
    if (
      p.code != null ||
      !Array.isArray(p.blocks) ||
      p.blocks.length > 24 ||
      !p.blocks.length ||
      p.blocks.some((b: any) => !['概况', '角色', '记录', '用量'].includes(b))
    )
      throw Error('组件无效')
  } else if (typeof p.code !== 'string') throw Error('缺少 SDK 代码')
  return p
}
export function Frame({
  pack,
  threads,
  raw = '',
  onResult,
}: {
  pack: any
  threads: Thread[]
  raw?: string
  onResult?: (v: any) => void
}) {
  const el = useRef<HTMLIFrameElement>(null)
  const data = JSON.stringify({ threads: packet(threads), raw })
  const ready = useRef(false)
  const ref = useRef(onResult)
  ref.current = onResult
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source === el.current?.contentWindow && e.data?.orbit === 1) ref.current?.(e.data.result)
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [])
  useEffect(() => {
    if (ready.current) el.current?.contentWindow?.postMessage(JSON.parse(data), '*')
  }, [data])
  const html =
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';script-src \'unsafe-inline\';img-src data:;base-uri \'none\';form-action \'none\'"><div id="app"></div><script>const app=document.getElementById("app");const emit=result=>parent.postMessage({orbit:1,result},"*");onmessage=e=>{const data=e.data;try{' +
    pack.code +
    '}catch(err){app.textContent=String(err)}}<\/script>'
  return (
    <iframe
      sandbox="allow-scripts"
      ref={el}
      onLoad={() => {
        ready.current = true
        el.current?.contentWindow?.postMessage(JSON.parse(data), '*')
      }}
      title={pack.name}
      srcDoc={html}
    />
  )
}
export function Studio({ prefs, patch, threads, saveLook, applyAdapter }: any) {
  const [target, choose] = useState('main'),
    [action, act] = useState('idle'),
    [name, title] = useState('我的角色')
  const [blocks, set] = useState<string[]>(['角色', '记录'])
  const [error, fail] = useState('')
  const [pack, preview] = useState<any>(),
    [raw, input] = useState('')
  const [result, output] = useState('')
  const looks = prefs.looks || {},
    packs = prefs.packs || []
  const look = { type: 0, variant: 0, color: colors[0], ...looks[target] }
  const update = (d: any) => saveLook(target, { ...look, ...d })
  async function file(f: File, img = false) {
    if (!f) return
    fail('')
    preview(null)
    if (f.size > 1100000) return fail('文件需小于 1.1 MB')
    try {
      if (img) {
        const r = new FileReader()
        r.onload = () => {
          const a = { ...look, image: r.result }
          try {
            validatePack({ kind: '角色', version: 1, name, look: a })
            update(
              action === 'idle'
                ? { image: r.result }
                : { actions: { ...look.actions, [action]: r.result } },
            )
          } catch (e) {
            fail(String(e))
          }
        }
        r.readAsDataURL(f)
      } else preview(validatePack(JSON.parse(await f.text())))
    } catch (e) {
      fail(String(e))
    }
  }
  const install = (p: any) => {
    try {
      validatePack(p)
      if (new Blob([JSON.stringify(p)]).size > 1100000) throw Error('资源包需小于 1.1 MB')
    } catch (e) {
      fail(String(e))
      return
    }
    patch({ packs: [...packs.filter((x: any) => x.name !== p.name), p] })
    preview(null)
  }
  const make = (kind: string) => ({
    kind,
    name,
    version: 1,
    ...(kind === '角色' ? { look } : { blocks }),
  })
  return (
    <div className="pile">
      <section>
        <h3>角色工作室</h3>
        <div className="line">
          <select value={target} onChange={(e) => choose(e.target.value)}>
            <option value="main">主 Agent</option>
            <option value="child">所有子 Agent</option>
            {Array.from(
              new Set<string>(
                threads.filter((t: Thread) => t.parent && t.role).map((t: Thread) => t.role),
              ),
            ).map((s) => (
              <option key={'role:' + s} value={'role:' + s}>
                职责 · {s}
              </option>
            ))}
            {Array.from(
              new Set<string>(
                threads.filter((t: Thread) => t.parent && t.nick).map((t: Thread) => t.nick),
              ),
            ).map((s) => (
              <option key={'nick:' + s} value={'nick:' + s}>
                昵称 · {s}
              </option>
            ))}
            {threads
              .filter((t: Thread) => t.parent)
              .map((t: Thread) => (
                <option value={t.id} key={t.id}>
                  {t.nick || t.title}
                </option>
              ))}
          </select>
          <select value={action} onChange={(e) => act(e.target.value)}>
            {Object.entries(titles).map(([id, t]) => (
              <option key={id} value={id}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="preview">
          <Mascot look={look} action={action} size={130} />
        </div>
        <div className="line">
          {skins.map((s, i) => (
            <button
              key={s}
              className={i === look.type ? 'sel' : ''}
              onClick={() => update({ type: i, image: null, actions: {} })}
            >
              {s}
            </button>
          ))}
        </div>
        <div className="line">
          {[0, 1, 2].map((i) => (
            <button
              key={i}
              className={i === look.variant ? 'sel' : ''}
              onClick={() => update({ variant: i })}
            >
              <Mascot look={{ ...look, variant: i, image: null }} size={48} />
            </button>
          ))}
        </div>
        <label>
          角色昵称
          <input
            value={look.name || ''}
            placeholder="跟随原生名称"
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        <div className="line">
          主色
          <input type="color" value={look.color} onChange={(e) => update({ color: e.target.value })} />
          配色
          <input
            type="color"
            value={look.accent || '#fff6df'}
            onChange={(e) => update({ accent: e.target.value })}
          />
          <label>
            眼镜
            <input
              type="checkbox"
              checked={!!look.glasses}
              onChange={(e) => update({ glasses: e.target.checked })}
            />
          </label>
        </div>
        <label>
          导入当前动作图片 · 待机用作默认
          <input type="file" accept="image/*" onChange={(e) => file(e.target.files![0], true)} />
        </label>
        <details>
          <summary>用原生 Codex 创作角色</summary>
          <p>将下面的描述连同参考图发到原生对话。生成后在这里导入资源包。</p>
          <textarea
            readOnly
            value={
              '请为 Orbit 创作原创角色「' +
              name +
              '」，使用 ' +
              look.color +
              ' 配色。制作透明背景待机、阅读、测试和工作动画。生成 .orbit.json，结构为 ' +
              JSON.stringify({
                version: 1,
                kind: '角色',
                name,
                look: {
                  type: look.type,
                  variant: look.variant,
                  image: 'data:image/png;base64,…',
                  actions: { read: '…', test: '…', write: '…' },
                },
              }) +
              '。图片使用内嵌 PNG 或动画 WebP，每包小于 1.1 MB。'
            }
          />
        </details>
      </section>
      <section>
        <h3>创建资源包</h3>
        <input value={name} onChange={(e) => title(e.target.value)} />
        <button onClick={() => saveFile(make('角色'), name)}>导出角色</button>
        <h4>视图编辑器 · 按点击顺序排布</h4>
        <div className="line">
          {['概况', '角色', '用量', '记录'].map((b) => (
            <button key={b} onClick={() => set([...blocks, b])}>
              ＋ {b}
            </button>
          ))}
        </div>
        <div className="line">
          {blocks.map((b, i) => (
            <button className="sel" key={i} onClick={() => set(blocks.filter((_, j) => j !== i))}>
              {b} ×
            </button>
          ))}
        </div>
        <div className="line">
          <button disabled={!name || !blocks.length} onClick={() => install(make('视图'))}>
            保存视图
          </button>
          <button onClick={() => saveFile(make('视图'), name)}>导出视图</button>
        </div>
      </section>
      <section>
        <h3>本地扩展</h3>
        <p>仅安装信任的来源。脚本在独立沙箱运行，默认只接收动作和用量，适配器仅接收手动输入。</p>
        <input type="file" accept=".json" onChange={(e) => file(e.target.files![0])} />
        {error}
        {pack && (
          <div>
            <h4>
              {pack.kind} · {pack.name}
            </h4>
            {pack.code && <pre>{pack.code}</pre>}
            <button onClick={() => install(pack)}>确认安装或替换</button>
            <button onClick={() => preview(null)}>取消</button>
          </div>
        )}
        {packs.map((p: any) => (
          <div key={p.name}>
            <h4>
              {p.kind} · {p.name}
            </h4>
            <div className="line">
              {p.kind === '角色' && (
                <button onClick={() => saveLook(target, p.look)}>应用到所选角色</button>
              )}
              {p.kind === '主题' && <button onClick={() => patch({ accent: p.color })}>使用主题</button>}
              {p.kind === '适配器' && (
                <button
                  onClick={() => {
                    input('')
                    output('')
                    patch({ adapter: p.name })
                  }}
                >
                  打开适配器
                </button>
              )}
              <button onClick={() => saveFile(p, p.name)}>导出</button>
              <button onClick={() => patch({ packs: packs.filter((x: any) => x.name !== p.name) })}>
                卸载
              </button>
            </div>
            {p.kind === '适配器' && prefs.adapter === p.name && (
              <>
                <textarea
                  placeholder="粘贴第三方记录"
                  value={raw}
                  onChange={(e) => input(e.target.value)}
                />
                <Frame pack={p} threads={[]} raw={raw} onResult={(v) => output(JSON.stringify(v))} />
                <pre>{result}</pre>
                <button
                  disabled={!result}
                  onClick={() => {
                    try {
                      applyAdapter(JSON.parse(result))
                    } catch (e) {
                      fail(String(e))
                    }
                  }}
                >
                  载入观察面板
                </button>
              </>
            )}
          </div>
        ))}
      </section>
    </div>
  )
}
