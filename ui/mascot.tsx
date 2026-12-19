import { colors } from './core'
export function Mascot({
  look = {},
  index = 0,
  action = 'idle',
  size = 68,
}: {
  look?: any
  index?: number
  action?: string
  size?: number
}) {
  const color = look.color || colors[index % 6],
    type = look.type ?? index % 4,
    v = look.variant || 0
  const item = look.actions?.[action] || look.image
  const accent = look.accent || '#fff6df',
    ink = '#29363b'
  const activity: Record<string, string> = {
    active: '•••',
    read: '📖',
    tool: '⌨',
    write: '✎',
    test: '⚗',
    search: '⌕',
    error: '!',
    team: '✉',
    done: '✓',
    paused: 'Ⅱ',
    unknown: '?',
  }
  return (
    <div className={'mascot m-' + action} style={{ width: size, height: size }}>
      <svg
        viewBox="0 0 100 100"
        width="100%"
        height="100%"
        fill={color}
        stroke={ink}
        strokeWidth="3"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <ellipse cx="50" cy="91" rx="33" ry="5" fill="#24353520" stroke="none" />
        {item ? (
          <image href={item} x="5" y="4" width="90" height="88" />
        ) : (
          <g className="breath">
            <path d="M33 69L30 86Q31 94 44 90L48 82H54L58 90Q72 93 70 85L66 68Z" />
            {type === 0 && (
              <>
                {v === 0 ? (
                  <path d="M17 46L18 14Q19 8 38 25L62 25Q81 8 82 14L84 46Z" />
                ) : v === 1 ? (
                  <>
                    <ellipse cx="34" cy="26" rx="10" ry="23" />
                    <ellipse cx="66" cy="26" rx="10" ry="23" />
                  </>
                ) : (
                  <>
                    <circle cx="25" cy="27" r="14" />
                    <circle cx="75" cy="27" r="14" />
                  </>
                )}
                <rect x="12" y="23" width="76" height="54" rx="26" />
                <ellipse cx="50" cy="55" rx="30" ry="19" stroke="none" fill={accent} />
                <path d="M46 59q4 5 5 0q3 5 6 0" fill="none" strokeWidth="2" />
              </>
            )}
            {type === 1 && (
              <>
                <path d="M50 12V25" />
                <circle cx="50" cy="11" r="6" fill={accent} />
                <rect x="6" y="42" width="88" height="20" rx="7" />
                <rect x="12" y="24" width="76" height="53" rx={[17, 26, 8][v]} />
                <rect x="21" y="35" width="58" height="31" rx="13" fill={ink} />
              </>
            )}
            {type === 2 && (
              <>
                <path d="M50 23Q24 24 15 51Q4 74 27 76L72 76Q94 71 82 45Q70 25 50 23Z" />
                <path d="M50 25Q30 25 30 9Q48 8 50 25Q55 6 71 7Q70 21 50 25Z" fill={accent} />
                {v === 2 && <path d="M33 26L26 9 43 15 50 6 61 16 74 9 66 26Z" fill="#ffd671" />}
                {v > 0 && (
                  <path d="M14 55Q-3 39 5 35Q16 31 23 40M85 55Q102 39 95 35Q84 31 77 40" fill={accent} />
                )}
              </>
            )}
            {type === 3 && (
              <>
                <path d="M14 38H22V26H35V18H65V26H78V38H86V67H77V76H23V67H14Z" />
                <path d="M22 44H78V64H22Z" fill={accent} />
                {v === 2 && <path d="M23 27H77V36H23Z" fill="#865bc3" />}
                {v > 0 && <path d="M25 25V14H38V25M62 25V14H75V25" />}
              </>
            )}
            <g className="blink" stroke="none" fill={type === 1 ? '#99f5e1' : ink}>
              <rect x="34" y="45" width="6" height="11" rx="3" />
              <rect x="60" y="45" width="6" height="11" rx="3" />
            </g>
            {look.glasses && (
              <g fill="none" strokeWidth="2">
                <circle cx="37" cy="50" r="11" />
                <circle cx="63" cy="50" r="11" />
                <path d="M48 50H52" />
              </g>
            )}
            <path d="M23 70Q8 68 17 79L29 81Z" />
            <path className="paw" d="M72 73Q83 57 88 68Q89 79 75 81Z" />
            {['write', 'tool', 'read', 'test'].includes(action) && (
              <g className="prop">
                <path d="M30 69H70L66 88H34Z" fill={action === 'read' ? '#fff' : '#728c9e'} />
                <circle cx="50" cy="78" r="3" fill="white" stroke="none" />
              </g>
            )}
          </g>
        )}
      </svg>
      {activity[action] && <em>{activity[action]}</em>}
    </div>
  )
}
