export function reportText(r: {
  title: string
  summary: string
  evidence: string
  risk: string
  next: string
}): string {
  return `# ${r.title}

## 摘要
${r.summary}

## 证据
${r.evidence}

## 风险
${r.risk}

## 下一步
${r.next}`
}
