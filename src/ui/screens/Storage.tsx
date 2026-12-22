import { useState } from 'react'
import {
  FLAME_IDS,
  FLAMES,
  flameAtk,
  LANTERN_IDS,
  LANTERNS,
  lanternCapacity,
  TOOL_IDS,
} from '../../core/gear.ts'
import type { LootItem } from '../../core/loot.ts'
import { canForge, forge, gearCount, scrapGear, scrapTool } from '../../game/actions.ts'
import { forgeCost, gearScrap, starterPlus, toolScrap } from '../../game/rules.ts'
import { Button, Dialog, itemDesc, itemLabel, ItemLine, Section } from '../components.tsx'
import { ItemIcon, ShardIcon } from '../icons.tsx'
import { store, useSave } from '../store.ts'

export function Storage() {
  const save = useSave()
  const [open, setOpen] = useState<LootItem | null>(null)
  const plus = starterPlus(save)
  const flames = save.stock.flames.toSorted(
    (a, b) => FLAME_IDS.indexOf(a.id) - FLAME_IDS.indexOf(b.id) || b.plus - a.plus,
  )
  const lanterns = save.stock.lanterns.toSorted(
    (a, b) => LANTERN_IDS.indexOf(a.id) - LANTERN_IDS.indexOf(b.id) || b.plus - a.plus,
  )
  const tools = TOOL_IDS.filter((t) => (save.stock.tools[t] ?? 0) > 0)
  return (
    <div className="storage">
      <header className="screen-head">
        <div>
          <h1>倉庫</h1>
          <p>
            同じ装備が2つあれば、光の欠片を使って鍛えられる。いらないものは分解すると欠片になる。
          </p>
        </div>
      </header>
      <Section title="火">
        <ul className="tiles">
          <Tile item={{ type: 'flame', id: 'ember', plus }} n={Infinity} onOpen={setOpen} />
          {flames.map((f) => (
            <Tile
              key={f.id + f.plus}
              item={{ type: 'flame', id: f.id, plus: f.plus }}
              n={f.n}
              ready={canForge(save, 'flame', f.id, f.plus)}
              onOpen={setOpen}
            />
          ))}
        </ul>
      </Section>
      <Section title="ランタン">
        <ul className="tiles">
          <Tile item={{ type: 'lantern', id: 'old', plus }} n={Infinity} onOpen={setOpen} />
          {lanterns.map((l) => (
            <Tile
              key={l.id + l.plus}
              item={{ type: 'lantern', id: l.id, plus: l.plus }}
              n={l.n}
              ready={canForge(save, 'lantern', l.id, l.plus)}
              onOpen={setOpen}
            />
          ))}
        </ul>
      </Section>
      <Section title="道具">
        {tools.length === 0 ? (
          <p className="empty">道具はまだない。宝箱から見つかるほか、行商人からも買える。</p>
        ) : (
          <ul className="tiles">
            {tools.map((id) => (
              <Tile
                key={id}
                item={{ type: 'tool', id }}
                n={save.stock.tools[id]!}
                onOpen={setOpen}
              />
            ))}
          </ul>
        )}
      </Section>
      {open && <Detail item={open} onClose={() => setOpen(null)} onMove={setOpen} />}
    </div>
  )
}

function Tile({
  item,
  n,
  ready = false,
  onOpen,
}: {
  item: LootItem
  n: number
  ready?: boolean
  onOpen: (item: LootItem) => void
}) {
  const { name, plus } = itemLabel(item)
  return (
    <li>
      <button type="button" className="tile" onClick={() => onOpen(item)}>
        <ItemIcon item={item} />
        <span className="tile-name">{name}</span>
        <span className="tile-meta">
          {plus !== null && <b className="plus">+{plus}</b>}
          {n === Infinity ? <small>なくならない</small> : <span className="count">×{n}</span>}
        </span>
        {ready && <span className="tile-ready">鍛えられる</span>}
      </button>
    </li>
  )
}

function Detail({
  item,
  onClose,
  onMove,
}: {
  item: LootItem
  onClose: () => void
  onMove: (item: LootItem | null) => void
}) {
  const save = useSave()
  const { name } = itemLabel(item)
  const starter = item.type !== 'shard' && (item.id === 'ember' || item.id === 'old')
  const n =
    item.type === 'tool'
      ? (save.stock.tools[item.id] ?? 0)
      : item.type === 'shard'
        ? 0
        : gearCount(save.stock, item.type, item.id, item.plus)
  return (
    <Dialog title={name} onClose={onClose}>
      <div className="detail">
        <ItemLine item={item}>{!starter && <span className="count">×{n}</span>}</ItemLine>
        <p>{itemDesc(item)}</p>
        <Stats item={item} />
        {starter && (
          <p className="empty">失敗してもなくならない。ステージを踏破するほど、強くなっていく。</p>
        )}
        {!starter && (item.type === 'flame' || item.type === 'lantern') && (
          <div className="detail-actions">
            <div>
              <Button
                kind="main"
                disabled={!canForge(save, item.type, item.id, item.plus)}
                onClick={() => {
                  store.update((s) => forge(s, item.type, item.id, item.plus))
                  onMove({ ...item, plus: item.plus + 1 })
                }}
              >
                +{item.plus + 1} に鍛える
              </Button>
              <p>
                同じ強さのもの2つと、
                <Cost n={forgeCost(item.plus)} short={save.stock.shards < forgeCost(item.plus)} />
              </p>
            </div>
            <div>
              <Button
                disabled={n < 1}
                onClick={() => {
                  store.update((s) => scrapGear(s, item.type, item.id, item.plus))
                  if (n <= 1) onClose()
                }}
              >
                1つ分解する
              </Button>
              <p>
                <Cost n={gearScrap(item.plus)} />
                になる
              </p>
            </div>
          </div>
        )}
        {item.type === 'tool' && (
          <div className="detail-actions">
            <div>
              <Button
                disabled={n < 1}
                onClick={() => {
                  store.update((s) => scrapTool(s, item.id))
                  if (n <= 1) onClose()
                }}
              >
                1つ分解する
              </Button>
              <p>
                <Cost n={toolScrap(save)} />
                になる
              </p>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}

export const Cost = ({ n, short = false }: { n: number; short?: boolean }) => (
  <span className={`cost ${short ? 'is-short' : ''}`}>
    <ShardIcon />
    {n}
  </span>
)

function Stats({ item }: { item: LootItem }) {
  if (item.type === 'flame') {
    const f = FLAMES[item.id]
    return (
      <dl className="stats">
        <Stat name="攻撃" value={flameAtk(item.id, item.plus).toFixed(1)} />
        <Stat name="速さ" value={`毎秒 ${f.speed} マス`} />
        <Stat name="大きさ" value={`直径 ${(f.radius * 2).toFixed(2)} マス`} />
      </dl>
    )
  }
  if (item.type === 'lantern') {
    const l = LANTERNS[item.id]
    return (
      <dl className="stats">
        <Stat name="灯りの容量" value={lanternCapacity(item.id, item.plus).toFixed(0)} />
        <Stat name="灯りの減る速さ" value={`×${l.drain}`} />
        {l.contact !== 1 && <Stat name="茨・爆風・番人から失う量" value={`×${l.contact}`} />}
        {l.poison !== 1 && <Stat name="毒で失う量" value={`×${l.poison}`} />}
      </dl>
    )
  }
  return null
}

const Stat = ({ name, value }: { name: string; value: string }) => (
  <div>
    <dt>{name}</dt>
    <dd>{value}</dd>
  </div>
)
