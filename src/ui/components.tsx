import { type ComponentProps, type ReactNode, useEffect, useId, useRef } from 'react'
import { B, BLOCKS } from '../core/blocks.ts'
import { type BossId, BOSSES } from '../core/bosses.ts'
import { FLAMES, LANTERNS, TOOLS } from '../core/gear.ts'
import type { LootItem } from '../core/loot.ts'
import { buildFloor, type StageDef } from '../core/stages.ts'
import { blockSprite, bossSprite } from '../render/icons.ts'
import { CHIP } from '../render/palette.ts'
import { ItemIcon, UiIcon } from './icons.tsx'

export function Button({
  kind = 'plain',
  className = '',
  ...rest
}: ComponentProps<'button'> & { kind?: 'main' | 'plain' | 'quiet' | 'danger' }) {
  return <button type="button" className={`btn btn-${kind} ${className}`} {...rest} />
}

export function Section({
  title,
  note,
  children,
  className = '',
}: {
  title: string
  note?: ReactNode
  children: ReactNode
  className?: string
}) {
  const id = useId()
  return (
    <section className={`section ${className}`} aria-labelledby={id}>
      <header className="section-head">
        <h2 id={id}>{title}</h2>
        {note && <p>{note}</p>}
      </header>
      {children}
    </section>
  )
}

/**
 * ネイティブの dialog を使う。外側を押すか、Esc か、閉じるボタンで閉じる。
 * 開いたときのフォーカスは、中身のうち data-focus を付けた要素に移る。
 */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    // React の autoFocus は、ダイアログが開く前に実行されるので効かない。開いてからフォーカスを移す。
    dialog.querySelector<HTMLElement>('[data-focus]')?.focus()
    // closedby に対応していない、古いブラウザ向けの代わり
    if ('closedBy' in HTMLDialogElement.prototype) return
    const onClick = (e: MouseEvent) => {
      if (e.target !== dialog) return
      const r = dialog.getBoundingClientRect()
      const inside =
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
      if (!inside) dialog.close()
    }
    dialog.addEventListener('click', onClick)
    return () => dialog.removeEventListener('click', onClick)
  }, [])
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={id}
      onClose={onClose}
      {...({ closedby: 'any' } as object)}
    >
      <header className="dialog-head">
        <h1 id={id}>{title}</h1>
        <button
          type="button"
          className="icon-btn"
          aria-label="閉じる"
          onClick={() => ref.current?.close()}
        >
          <UiIcon name="close" />
        </button>
      </header>
      <div className="dialog-body">{children}</div>
    </dialog>
  )
}

type LightGaugeProps = {
  label: string
  /** 容量に対する割合 */
  ratio: number
  poisoned?: boolean
  /** ゲージの右に出す数値 */
  children: ReactNode
}

export function LightGauge(props: LightGaugeProps) {
  const { ratio } = props
  return (
    <div
      className={`light ${ratio < 0.25 ? 'is-low' : ''} ${props.poisoned ? 'is-poisoned' : ''}`}
      role="meter"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(ratio * 100)}
    >
      <span className="light-label">{props.label}</span>
      <span className="light-bar">
        <span style={{ scale: `${ratio} 1` }} />
      </span>
      <span className="light-num">{props.children}</span>
    </div>
  )
}

/** 盤面と同じ素材で描いた、ブロックのアイコン */
export function BlockIcon({ kind, named = false }: { kind: number; named?: boolean }) {
  const { name } = BLOCKS[kind]!
  const sprite = blockSprite(kind)
  const extra = kind === B.shade ? 'is-shade' : kind === B.portal ? 'is-portal' : ''
  return (
    <span
      className={`block-icon ${extra}`}
      style={sprite ?? undefined}
      {...(named ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name, title: name })}
    />
  )
}

export function BossIcon({ id, named = false }: { id: BossId; named?: boolean }) {
  const { name } = BOSSES[id]
  return (
    <span
      className="block-icon"
      style={bossSprite(id)}
      {...(named ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name, title: name })}
    />
  )
}

export function itemLabel(item: LootItem): { name: string; plus: number | null } {
  if (item.type === 'flame') return { name: FLAMES[item.id].name, plus: item.plus }
  if (item.type === 'lantern') return { name: LANTERNS[item.id].name, plus: item.plus }
  if (item.type === 'tool') return { name: TOOLS[item.id].name, plus: null }
  return { name: '光の欠片', plus: null }
}

/** 「残り火 +2」「油瓶」のように、名前と強化値を並べた文字列 */
export const itemText = (item: LootItem): string => {
  const { name, plus } = itemLabel(item)
  return plus === null ? name : `${name} +${plus}`
}

export const itemDesc = (item: LootItem): string => {
  if (item.type === 'flame') return FLAMES[item.id].desc
  if (item.type === 'lantern') return LANTERNS[item.id].desc
  if (item.type === 'tool') return TOOLS[item.id].desc
  return '装備の強化や行商人からの購入に使う。'
}

/** 装備や道具を 1 行で表す */
export function ItemLine({
  item,
  count,
  children,
}: {
  item: LootItem
  count?: number
  children?: ReactNode
}) {
  const { name, plus } = itemLabel(item)
  const amount = item.type === 'shard' ? item.n : count === 1 ? undefined : count
  return (
    <span className="item-line">
      <ItemIcon item={item} />
      <span className="item-name">
        {name}
        {plus !== null && <b className="plus">+{plus}</b>}
      </span>
      {amount !== undefined && <span className="count">×{amount}</span>}
      {children}
    </span>
  )
}

/** 同じものをまとめて数える */
export function groupItems(items: readonly LootItem[]): { item: LootItem; n: number }[] {
  const groups = new Map<string, { item: LootItem; n: number }>()
  for (const item of items) {
    const key =
      item.type === 'shard' ? 'shard' : `${item.type}:${item.id}:${'plus' in item ? item.plus : ''}`
    const g = groups.get(key)
    if (!g) groups.set(key, { item: { ...item }, n: 1 })
    else if (g.item.type === 'shard' && item.type === 'shard') g.item.n += item.n
    else g.n++
  }
  const order = { flame: 0, lantern: 1, tool: 2, shard: 3 }
  return [...groups.values()].toSorted((a, b) => order[a.item.type] - order[b.item.type])
}

export function ItemList({ items }: { items: readonly LootItem[] }) {
  return (
    <ul className="item-list">
      {groupItems(items).map(({ item, n }) => (
        <li
          key={
            item.type === 'shard'
              ? 'shard'
              : `${item.type}${item.id}${'plus' in item ? item.plus : ''}`
          }
        >
          <ItemLine item={item} count={n} />
        </li>
      ))}
    </ul>
  )
}

/** 地形を 1 マス 1 ピクセルで描いた、ステージの見本 */
export function Strata({ stage }: { stage: StageDef }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const a = buildFloor(stage, Math.max(1, Math.ceil(stage.floors / 3)), 20)
    const b = buildFloor(stage, Math.max(2, Math.ceil(stage.floors / 2)), 7)
    const width = a.h
    canvas.width = width * 2
    canvas.height = 14
    const ctx = canvas.getContext('2d')!
    const image = ctx.createImageData(canvas.width, canvas.height)
    for (let x = 0; x < canvas.width; x++) {
      const src = x < width ? a : b
      for (let y = 0; y < canvas.height; y++) {
        // 縦長の地形を横に倒し、2 層ぶんを並べる
        const kind = src.cells[(x % width) * src.w + y + 2]!
        const [r, g, bl] =
          kind === B.empty
            ? [0.07, 0.06, 0.08]
            : kind === B.wall
              ? [0.16, 0.15, 0.18]
              : (CHIP[kind] ?? [0.3, 0.3, 0.3])
        const shade = kind === B.empty ? 1 : 0.72 + (((x * 7 + y * 13) % 5) / 5) * 0.22
        const o = (y * canvas.width + x) * 4
        image.data[o] = r * shade * 255
        image.data[o + 1] = g * shade * 255
        image.data[o + 2] = bl * shade * 255
        image.data[o + 3] = 255
      }
    }
    ctx.putImageData(image, 0, 0)
  }, [stage])
  return <canvas ref={ref} className="strata" aria-hidden="true" />
}
