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
import {
  bestPlus,
  canForge,
  canTrain,
  forge,
  forgeMaterials,
  type GearKind,
  gearCount,
  scrapGear,
  scrapTool,
  train,
} from '../../game/actions.ts'
import {
  forgeCost,
  frontier,
  gearScrap,
  starterPlus,
  toolScrap,
  trainCost,
  trainLimit,
} from '../../game/rules.ts'
import { Button, Dialog, itemDesc, itemLabel, ItemLine, Section } from '../components.tsx'
import { change, ja } from '../format.ts'
import { ItemIcon, ShardIcon } from '../icons.tsx'
import { store, useSave } from '../store.ts'

export function Storage() {
  const save = useSave()
  const [open, setOpen] = useState<LootItem | null>(null)
  const flames = save.stock.flames.toSorted(
    (a, b) => FLAME_IDS.indexOf(a.id) - FLAME_IDS.indexOf(b.id) || b.plus - a.plus,
  )
  const lanterns = save.stock.lanterns.toSorted(
    (a, b) => LANTERN_IDS.indexOf(a.id) - LANTERN_IDS.indexOf(b.id) || b.plus - a.plus,
  )
  const tools = TOOL_IDS.filter((t) => (save.stock.tools[t] ?? 0) > 0)
  // 鍛えられる組は多いので、手持ちの最高に届くものだけを目立たせる
  const worthy = (kind: GearKind, id: string, plus: number) =>
    plus + 1 >= bestPlus(save, kind) && canForge(save, kind, id, plus)
  return (
    <div className="storage">
      <header className="screen-head">
        <div>
          <h1>倉庫</h1>
          <p>
            {ja`強化値（「+3」など）が同じ火が2つあれば、片方を素材として消費し、もう片方を強化できる。
                ランタンも同様。強化には光の欠片も消費する。
                残り火と古びたランタンは光の欠片だけで強化できる。`}
          </p>
        </div>
      </header>
      <Section title="火">
        <ul className="tiles">
          <Tile
            item={{ type: 'flame', id: 'ember', plus: starterPlus(save, 'flame') }}
            n={Infinity}
            ready={canTrain(save, 'flame')}
            onOpen={setOpen}
          />
          {flames.map((f) => (
            <Tile
              key={f.id + f.plus}
              item={{ type: 'flame', id: f.id, plus: f.plus }}
              n={f.n}
              ready={worthy('flame', f.id, f.plus)}
              onOpen={setOpen}
            />
          ))}
        </ul>
      </Section>
      <Section title="ランタン">
        <ul className="tiles">
          <Tile
            item={{ type: 'lantern', id: 'old', plus: starterPlus(save, 'lantern') }}
            n={Infinity}
            ready={canTrain(save, 'lantern')}
            onOpen={setOpen}
          />
          {lanterns.map((l) => (
            <Tile
              key={l.id + l.plus}
              item={{ type: 'lantern', id: l.id, plus: l.plus }}
              n={l.n}
              ready={worthy('lantern', l.id, l.plus)}
              onOpen={setOpen}
            />
          ))}
        </ul>
      </Section>
      <Section title="道具">
        {tools.length === 0 ? (
          <p className="empty">
            道具を持っていない。宝箱から手に入るほか、行商人からも購入できる。
          </p>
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
          {n === Infinity ? <small>初期装備</small> : <span className="count">×{n}</span>}
        </span>
        {ready && <span className="tile-ready">強化可能</span>}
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
        {starter && <Training item={item} onMove={onMove} />}
        {!starter && (item.type === 'flame' || item.type === 'lantern') && (
          <>
            <Forging key={item.id + item.plus} item={item} onMove={onMove} />
            <div className="detail-actions">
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
                  が手に入る
                </p>
              </div>
            </div>
          </>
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
                が手に入る
              </p>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}

/** 同じ強さの装備を素材にして鍛える */
function Forging({
  item,
  onMove,
}: {
  item: Extract<LootItem, { type: GearKind }>
  onMove: (item: LootItem) => void
}) {
  const save = useSave()
  const [picked, setPicked] = useState<string | null>(null)
  const noun = item.type === 'flame' ? '火' : 'ランタン'
  const materials = forgeMaterials(save, item.type, item.id, item.plus)
  // 同じ種類が余っているときだけ、あらかじめ選んでおく。違う種類は、うっかり失わないように自分で選んでもらう。
  const material = materials.find((m) => m.id === (picked ?? item.id))
  const cost = forgeCost(item.plus)
  if (materials.length === 0) {
    return (
      <p className="empty">
        +{item.plus}の{noun}
        がもう1つあれば、素材として消費して強化できる。種類は問わない。
      </p>
    )
  }
  return (
    <>
      <fieldset className="materials">
        <legend>素材にする{noun}</legend>
        {materials.map((m) => (
          <label key={m.id}>
            <input
              type="radio"
              name="material"
              checked={m === material}
              onChange={() => setPicked(m.id)}
            />
            <ItemLine item={{ ...item, id: m.id } as LootItem}>
              <span className="count">×{m.n}</span>
            </ItemLine>
          </label>
        ))}
      </fieldset>
      <div className="detail-actions">
        <div>
          <Button
            kind="main"
            disabled={!material || !canForge(save, item.type, item.id, item.plus)}
            onClick={() => {
              store.update((s) => forge(s, item.type, item.id, item.plus, material!.id))
              onMove({ ...item, plus: item.plus + 1 })
            }}
          >
            +{item.plus + 1}に強化する
          </Button>
          <p>
            {material ? '素材1つと' : '素材を選んでください。'}
            <Cost n={cost} short={save.stock.shards < cost} />
          </p>
        </div>
      </div>
    </>
  )
}

/** なくならない初期装備を鍛える */
function Training({
  item,
  onMove,
}: {
  item: Extract<LootItem, { type: GearKind }>
  onMove: (item: LootItem) => void
}) {
  const save = useSave()
  const cost = trainCost(item.plus)
  if (item.plus >= trainLimit(save)) {
    return (
      <p className="empty">
        {frontier(save).id === 'endless'
          ? 'これ以上は強化できない。'
          : '現在はこれ以上強化できない。次のステージが開くと上限が上がる。'}
      </p>
    )
  }
  return (
    <>
      <p className="empty">ステージを踏破すると、強化値が一定の値まで自動で上がる。</p>
      <div className="detail-actions">
        <div>
          <Button
            kind="main"
            disabled={!canTrain(save, item.type)}
            onClick={() => {
              store.update((s) => train(s, item.type))
              onMove({ ...item, plus: item.plus + 1 })
            }}
          >
            +{item.plus + 1}に強化する
          </Button>
          <p>
            <Cost n={cost} short={save.stock.shards < cost} />
          </p>
        </div>
      </div>
    </>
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
        <Stat name="攻撃力" value={flameAtk(item.id, item.plus).toFixed(1)} />
        <Stat name="移動速度" value={`毎秒${f.speed}マス`} />
        <Stat name="大きさ" value={`直径${(f.radius * 2).toFixed(2)}マス`} />
      </dl>
    )
  }
  if (item.type === 'lantern') {
    const l = LANTERNS[item.id]
    return (
      <dl className="stats">
        <Stat name="容量" value={lanternCapacity(item.id, item.plus).toFixed(0)} />
        {l.drain !== 1 && <Stat name="灯りの減少速度" value={change(l.drain)} />}
        {l.contact !== 1 && <Stat name="接触と爆風による灯りの減少" value={change(l.contact)} />}
        {l.poison !== 1 && <Stat name="毒による灯りの減少" value={change(l.poison)} />}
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
