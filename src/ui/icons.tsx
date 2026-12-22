import type { ReactNode } from 'react'
import { FLAMES, type FlameId, type LanternId, type ToolId } from '../core/gear.ts'
import type { LootItem } from '../core/loot.ts'

const line = (d: string, extra?: ReactNode) => (
  <>
    <path d={d} />
    {extra}
  </>
)
const dot = (cx: number, cy: number, r: number) => (
  <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />
)

function Svg({ children, label }: { children: ReactNode; label?: string | undefined }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {children}
    </svg>
  )
}

const FLAME_GLYPH: Record<FlameId, ReactNode> = {
  ember: line(
    'M12 4.5c.6 3.3 4.2 4.6 4.2 8.6a4.2 4.2 0 0 1-8.4 0c0-1.7.8-2.7 1.6-3.5.3 1.2.9 1.7 1.5 1.7.9-2-.2-4.3 1.1-6.8z',
  ),
  hammer: line('M6.5 5h11v5.5h-11zM12 10.5V20'),
  gale: line('M3.5 9H14a2.6 2.6 0 1 0-2.6-2.6M3.5 13H18a2.6 2.6 0 1 1-2.6 2.6M3.5 17H10'),
  lance: line('M4.5 19.5 19 5M12.5 4.5H19.5V11.5'),
  split: line(
    'M12 4v5.5M12 9.5 6.3 16M12 9.5 17.7 16M12 9.5V17',
    <>
      {dot(5.8, 17.2, 1.7)}
      {dot(18.2, 17.2, 1.7)}
      {dot(12, 19, 1.7)}
    </>,
  ),
  burst: line(
    'M12 3v4.2M12 16.8V21M3 12h4.2M16.8 12H21M5.7 5.7l2.9 2.9M15.4 15.4l2.9 2.9M5.7 18.3l2.9-2.9M15.4 8.6l2.9-2.9',
    dot(12, 12, 2.2),
  ),
  bolt: line('M13.5 3 6.5 13H11l-1 8 7.5-11H13z'),
  seeker: line('M4 19c1.2-8.5 6-12 11.5-12', <circle cx="18.3" cy="7" r="2.7" />),
  wildfire: line(
    'M8.5 20a4 4 0 0 1-2-6.5c1.3-1.5 1.2-2.7.9-4.5 2 .9 3 2.5 3 4.3M12.5 20.5a4.7 4.7 0 0 0 4.7-4.9c0-4.3-4-5.2-4.2-10.6-2.6 2.2-3.1 5-2.6 8.3',
  ),
}

const LANTERN_TINT: Record<LanternId, string> = {
  old: '#b89a74',
  iron: '#a9b4bf',
  travel: '#c9945c',
  silver: '#d9e4f2',
  guard: '#e0798a',
  hearth: '#ff9a4d',
  reaper: '#8fd07a',
  fortune: '#ffd35e',
}
const LANTERN_CORE: Record<LanternId, ReactNode> = {
  old: line('M12 11.5c1.3 1.3 1.7 2 1.7 3a1.7 1.7 0 0 1-3.4 0c0-1 .4-1.7 1.7-3z'),
  iron: line('M10.3 9v9M13.7 9v9'),
  travel: line('M9.5 15.5 12 11l2.5 4.5z'),
  silver: line('M12 11c1.7 2 2.2 2.9 2.2 3.9a2.2 2.2 0 0 1-4.4 0c0-1 .5-1.9 2.2-3.9z'),
  guard: line('M12 10.5 14.8 12v2.4c0 1.6-1.3 2.5-2.8 3.1-1.5-.6-2.8-1.5-2.8-3.1V12z'),
  hearth: line('M9.3 17c-1-3 1.3-3.5 1.7-6.5 2.5 1.2 4.7 4 3.3 6.5'),
  reaper: line('M9.5 16.5c0-4 2-5.5 5-5.5 0 3.5-1.5 5.5-5 5.5zm0 0 2.5-2.7'),
  fortune: line('m12 10.5 1.1 2.3 2.5.3-1.8 1.7.4 2.5-2.2-1.2-2.2 1.2.4-2.5-1.8-1.7 2.5-.3z'),
}

const TOOL_GLYPH: Record<ToolId, ReactNode> = {
  oil: line('M10 3h4v3.5l3 4V20a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-9.5l3-4zM7 14.5h10'),
  feather: line(
    'M20 4C11.5 4 6.5 9 6 18c8.5-.3 14-5 14-14zM4 21l9-10M9.5 14.5l4.5-.5M9.7 11.3 9.5 14.5',
  ),
  bomb: line('M15.2 9.8 18 7c0-2 1-3 2.8-3', <circle cx="10.5" cy="14.5" r="6.3" />),
  seed: line(
    'M12 20.5c-4-1.5-5.5-4-5.5-7 0-3.5 2.5-6 5.5-10 3 4 5.5 6.5 5.5 10 0 3-1.5 5.5-5.5 7zM12 9v7M9.5 12.5 12 15l2.5-2.5',
  ),
  whet: line('M4 15 15 4l5 5L9 20zM8.5 10.5l5 5M11.5 7.5l5 5'),
  incense: line('M5 20.5h14M7.5 20c0-3.5 9-3.5 9 0M12 17V10.5M12 8c-2-2 2-3 0-5'),
  glove: line(
    'M8 21v-5.5l-2.7-4a1.5 1.5 0 0 1 2.5-1.7L9 11.5V5.2a1.4 1.4 0 0 1 2.8 0V10M11.8 10V4.2a1.4 1.4 0 0 1 2.8 0V10M14.6 10V5.7a1.4 1.4 0 0 1 2.8 0V15l-1 6z',
  ),
  wind: line('M7 3h10v18H7zM10 6.5h4M9.5 10.5h5M12 10.5V17M9.8 14h4.4'),
  whistle: line('M3 8.5h18v3h-7.2M8.5 8.5V6', <circle cx="9" cy="14.2" r="5.2" />),
  wine: line(
    'M10 3h4l-.5 4.5c2.8 1.3 4.3 3.5 4.3 6.5 0 4-2.3 7-5.8 7s-5.8-3-5.8-7c0-3 1.5-5.2 4.3-6.5zM9 14c1.5-1.5 3 1.5 4.5 0s1.5-1 1.5-1',
  ),
  bell: line('M12 3v2.2M6.5 17c0-7.5 1.2-11.8 5.5-11.8S17.5 9.5 17.5 17zM4.5 17h15M12 17v3'),
  doll: line(
    'M5.5 12.5c3.5-1.8 9.5-1.8 13 0M9.5 11.5 7.5 21h9l-2-9.5',
    <circle cx="12" cy="6.8" r="3.6" />,
  ),
}

/** 火のアイコン。光る球の上に、壊し方を表す線画を重ねる。 */
export function FlameIcon({ id }: { id: FlameId }) {
  const [r, g, b] = FLAMES[id].color
  return (
    <span className="icon orb" style={{ '--c': `${r * 255} ${g * 255} ${b * 255}` } as never}>
      <Svg>{FLAME_GLYPH[id]}</Svg>
    </span>
  )
}

export function LanternIcon({ id }: { id: LanternId }) {
  return (
    <span className="icon lantern" style={{ color: LANTERN_TINT[id] }}>
      <Svg>
        <path d="M9.8 4.5a2.2 2.2 0 0 1 4.4 0M8 5.5h8l1.5 3h-11zM7.5 8.5V18.5M16.5 8.5V18.5M6.3 18.5h11.4V21H6.3z" />
        {LANTERN_CORE[id]}
      </Svg>
    </span>
  )
}

export const ToolIcon = ({ id }: { id: ToolId }) => (
  <span className="icon tool">
    <Svg>{TOOL_GLYPH[id]}</Svg>
  </span>
)

export const ShardIcon = () => (
  <span className="icon shard">
    <Svg>
      <path d="M12 2.5 17.5 9 12 21.5 6.5 9zM6.5 9h11M12 2.5 9.8 9 12 21.5 14.2 9z" />
    </Svg>
  </span>
)

export function ItemIcon({ item }: { item: LootItem }) {
  switch (item.type) {
    case 'flame':
      return <FlameIcon id={item.id} />
    case 'lantern':
      return <LanternIcon id={item.id} />
    case 'tool':
      return <ToolIcon id={item.id} />
    case 'shard':
      return <ShardIcon />
  }
}

const UI = {
  shaft: 'M5 3v18M19 3v18M5 8h5M19 13h-5M5 17h6M9 3l1.5 3M15 21l-1.5-3',
  chest: 'M4 10V7.5A3.5 3.5 0 0 1 7.5 4h9A3.5 3.5 0 0 1 20 7.5V10M4 10h16v9.5H4zM10.5 10v3h3v-3',
  pack: 'M8 7V5.5A2.5 2.5 0 0 1 10.5 3h3A2.5 2.5 0 0 1 16 5.5V7M6 10a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v10.5H6zM9 13.5h6V17H9zM12 13.5V17',
  book: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M9 7.5h6M9 11h4',
  back: 'M14.5 5 7.5 12l7 7',
  close: 'M6 6l12 12M18 6 6 18',
  fast: 'M4 6l7 6-7 6zM13 6l7 6-7 6z',
  skip: 'M4 6l7 6-7 6zM12 6l7 6-7 6zM20.5 5.5v13',
  flag: 'M6 21V4M6 4.5h11l-2.5 3.5L17 11.5H6',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  mute: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  lock: 'M6.5 11h11v9.5h-11zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  plus: 'M12 5v14M5 12h14',
  clock: 'M12 7.5V12l3 2M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
} as const
export type UiIconName = keyof typeof UI

export const UiIcon = ({ name, label }: { name: UiIconName; label?: string }) => (
  <span className="icon">
    <Svg label={label}>
      <path d={UI[name]} />
    </Svg>
  </span>
)
