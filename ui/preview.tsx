import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useState, useEffect, memo } from 'react'
import type { Ev } from './core'

export const excerpt = (s: string) =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/^#+\s+|\*\*|~~|\x60/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
function Picture({ src, alt, id }: { src: string; alt: string; id: string }) {
  const [image, set] = useState('')
  const [large, zoom] = useState(false)
  useEffect(() => {
    let live = true
    if (!src || id.startsWith('import-')) return
    fetch('/settings', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + sessionStorage.getItem('observer'),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'image', data: { src, id } }),
    })
      .then((r) => r.json())
      .then((v) => {
        if (live) set(v.image || '')
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [src, id])
  return image ? (
    <button className="picture" title="切换图片大小" onClick={() => zoom(!large)}>
      <img src={image} alt={alt} style={{ maxHeight: large ? 'none' : 260 }} onError={() => set('')} />
    </button>
  ) : (
    <span className="missing">图 · {alt || '无法预览'}</span>
  )
}
export const Preview = memo(function Preview({ text, id }: { text: string; id: string }) {
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        urlTransform={(url, key) =>
          key === 'src'
            ? url
            : /^https?:\/\//i.test(url) && !url.includes('%E2%80%A6') && !url.includes('…')
              ? url
              : ''
        }
        components={{
          img: ({ src, alt }) => (
            <Picture key={String(src)} src={String(src || '')} alt={alt || ''} id={id} />
          ),
          a: ({ href, children }) =>
            href ? (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
})
export function EventBody({ e, id }: { e: Ev; id: string }) {
  return ['answer', 'plan', 'user', 'decision'].includes(e.kind) ? (
    <Preview text={e.text} id={id} />
  ) : (
    <pre>{e.text}</pre>
  )
}
