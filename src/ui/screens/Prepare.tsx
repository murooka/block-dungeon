import { useState } from 'react'
import { B, BLOCKS } from '../../core/blocks.ts'
import {
  FLAME_IDS,
  FLAMES,
  flameAtk,
  LANTERN_IDS,
  lanternCapacity,
  type FlameId,
  type LanternId,
  TOOL_IDS,
  type ToolId,
  TOOLS,
} from '../../core/gear.ts'
import type { LootItem } from '../../core/loot.ts'
import { powerFloor, type StageDef, type StageId, STAGES } from '../../core/stages.ts'
import { LOSS_CAUSES } from '../../core/types.ts'
import { depart, gearCount, keepsGear, type Plan, planProblem } from '../../game/actions.ts'
import {
  averageTicks,
  STARTER_FLAME,
  STARTER_LANTERN,
  stageRecord,
  starterPlus,
  toolSlots,
} from '../../game/rules.ts'
import type { FloorRecord, Save } from '../../game/save.ts'
import { BlockIcon, BossIcon, Button, Dialog, itemDesc, ItemLine, Section } from '../components.tsx'
import { CAUSE_NAME, duration, ja, percent } from '../format.ts'
import { UiIcon } from '../icons.tsx'
import { outcomeText } from '../review-text.ts'
import { go } from '../route.ts'
import { freshSeed, store, useSave } from '../store.ts'

type Picking = 'flame' | 'lantern' | number | null

/** 前に同じステージへ挑んだときの構成を、まだ持っている範囲で引き継ぐ */
function initialPlan(save: Save, stage: StageDef): Plan {
  const plan: Plan = {
    stage: stage.id,
    target: Math.min(stage.floors, stageRecord(save, stage.id).best + 1),
    flame: { id: STARTER_FLAME, plus: starterPlus(save, 'flame') },
    lantern: { id: STARTER_LANTERN, plus: starterPlus(save, 'lantern') },
    tools: [],
  }
  const last = save.runs.find((r) => r.cfg.stage === stage.id)?.cfg
  if (!last) return plan
  const { flame, lantern } = last
  if (gearCount(save.stock, 'flame', flame.id, flame.plus) > 0) plan.flame = flame
  if (gearCount(save.stock, 'lantern', lantern.id, lantern.plus) > 0) plan.lantern = lantern
  plan.tools = last.tools.filter((t) => (save.stock.tools[t] ?? 0) > 0)
  plan.target = Math.min(stage.floors, last.target)
  return plan
}

export function Prepare({ id }: { id: StageId }) {
  const save = useSave()
  const stage = STAGES[id]
  const [plan, setPlan] = useState(() => initialPlan(save, stage))
  const [picking, setPicking] = useState<Picking>(null)
  const problem = planProblem(save, plan)
  const start = () => {
    store.update((s) => depart(s, plan, Date.now(), freshSeed()))
    go({ name: 'run' }, true)
  }
  const suited = powerFloor(stage)
  return (
    <div className="prepare">
      <header className="screen-head">
        <button
          type="button"
          className="icon-btn"
          aria-label="拠点へ戻る"
          onClick={() => go({ name: 'home' })}
        >
          <UiIcon name="back" />
        </button>
        <div>
          <h1>{stage.name}</h1>
          <p>{stage.lead}</p>
        </div>
      </header>
      {save.totals.runs === 0 && (
        <p className="notice">
          {ja`初めての挑戦では、浅い階層を目標にするのがおすすめ。
              出発すると火が自動で跳ね回り、ブロックを壊していく。操作は必要ない。
              目標の階層を突破すれば戦利品を持ち帰れるが、その前に灯りが尽きるとすべて失う。`}
        </p>
      )}
      <div className="prepare-grid">
        <FloorPicker
          stage={stage}
          target={plan.target}
          onPick={(target) => setPlan({ ...plan, target })}
        />
        <div className="prepare-side">
          <Section
            title="持ち込む装備と道具"
            note={`推奨強化値は${suited === stage.floors ? '最終階層' : `${suited}層付近`}に挑む際の基準。`}
          >
            <div className="slots">
              <Slot
                label="火"
                hint="武器"
                item={{ type: 'flame', ...plan.flame }}
                need={stage.power}
                stat={`攻撃力 ${flameAtk(plan.flame.id, plan.flame.plus).toFixed(0)}`}
                onClick={() => setPicking('flame')}
              />
              <Slot
                label="ランタン"
                hint="防具"
                item={{ type: 'lantern', ...plan.lantern }}
                need={stage.power}
                stat={`容量 ${lanternCapacity(plan.lantern.id, plan.lantern.plus).toFixed(0)}`}
                onClick={() => setPicking('lantern')}
              />
              <ToolSlots tools={plan.tools} slots={toolSlots(save)} onClick={setPicking} />
            </div>
          </Section>
          <p className="risk">
            {!keepsGear(plan)
              ? '灯りが尽きると、持ち込んだ装備と道具、戦利品をすべて失う。'
              : plan.tools.length > 0
                ? '灯りが尽きても装備は失わないが、道具と戦利品はすべて失う。'
                : '灯りが尽きると、戦利品をすべて失う。残り火と古びたランタンは失われない。'}
          </p>
          <div className="depart">
            <Forecast target={plan.target} floors={stageRecord(save, id).floors} />
            <Button kind="main" className="depart-btn" disabled={problem !== null} onClick={start}>
              {problem ?? `${plan.target}層を目指して出発`}
            </Button>
          </div>
        </div>
      </div>
      {picking !== null && (
        <Picker plan={plan} picking={picking} onPick={setPlan} onClose={() => setPicking(null)} />
      )}
    </div>
  )
}

type FloorPickerProps = {
  stage: StageDef
  target: number
  onPick: (floor: number) => void
}

/** 目標の層を選ぶ一覧。これまでに分かったことも、ここで見せる。 */
function FloorPicker(props: FloorPickerProps) {
  const { stage, target } = props
  const save = useSave()
  const { floors, best } = stageRecord(save, stage.id)
  const last = save.runs.find((r) => r.cfg.stage === stage.id)
  const shown =
    stage.id === 'endless' ? Math.min(stage.floors, Math.max(10, best + 6)) : stage.floors
  return (
    <Section
      title="目標の階層"
      note="目標の階層を突破すると生還し、戦利品を持ち帰れる。深さに応じた装備も必ず1つ手に入る。"
    >
      {last && <p className="last-run">前回：{outcomeText(last)}</p>}
      <div className="floors" role="radiogroup" aria-label="目標の階層">
        {Array.from({ length: shown }, (_, i) => i + 1).map((n) => (
          <label
            key={n}
            className={`floor ${n <= target ? 'is-in' : ''} ${n === target ? 'is-target' : ''}`}
          >
            <input
              type="radio"
              name="target"
              value={n}
              checked={n === target}
              onChange={() => props.onPick(n)}
            />
            <span className="floor-no">
              {n}
              <small>層</small>
            </span>
            <FloorFacts record={floors[n - 1]} last={n === stage.floors} />
          </label>
        ))}
      </div>
    </Section>
  )
}

const HIDDEN_KINDS: number[] = [B.empty, B.wall, B.boss, B.chest, B.crystal, B.moss]

function FloorFacts({ record, last }: { record: FloorRecord | undefined; last: boolean }) {
  if (!record) {
    return <span className="floor-unknown">{last ? '最終階層' : '未到達'}</span>
  }
  const kinds = BLOCKS.filter((b) => record.kinds & (1 << b.id) && !HIDDEN_KINDS.includes(b.id))
  const average = averageTicks(record)
  const total = LOSS_CAUSES.reduce((n, c) => n + record.lost[c], 0) / record.visits
  const worst = LOSS_CAUSES.filter((c) => c !== 'time').toSorted(
    (a, b) => record.lost[b] - record.lost[a],
  )[0]!
  const share = record.lost[worst] / record.visits
  return (
    <>
      <span className="floor-kinds">
        {record.boss && <BossIcon id={record.boss} />}
        {kinds.map((b) => (
          <BlockIcon key={b.id} kind={b.id} />
        ))}
      </span>
      <span className="floor-facts">
        <span>{average === null ? '未突破' : `平均${duration(average)}`}</span>
        <span className="floor-loss">
          灯り −{percent(total)}
          {share > 0.05 && (
            <em data-cause={worst}>
              {CAUSE_NAME[worst]} {percent(share)}
            </em>
          )}
        </span>
      </span>
    </>
  )
}

function Slot({
  label,
  hint,
  item,
  need,
  stat,
  onClick,
}: {
  label: string
  hint: string
  item: LootItem & { plus: number }
  need: number
  stat: string
  onClick: () => void
}) {
  const gap = item.plus - need
  return (
    <button type="button" className="slot" onClick={onClick}>
      <span className="slot-label">
        {label}
        <small>{hint}</small>
        <span className="fit" data-gap={Math.max(-2, Math.min(0, gap))}>
          推奨強化値 +{need}：{gap >= 0 ? '達成' : gap === -1 ? 'やや不足' : '不足'}
        </span>
      </span>
      <ItemLine item={item}>
        <span className="slot-stat">{stat}</span>
      </ItemLine>
      <span className="slot-desc">{itemDesc(item)}</span>
    </button>
  )
}

function ToolSlots({
  tools,
  slots,
  onClick,
}: {
  tools: readonly ToolId[]
  slots: number
  onClick: (index: number) => void
}) {
  return (
    <div className="slot tool-slots">
      <span className="slot-label">
        道具<small>{slots}つまで。1回の挑戦で消費する</small>
      </span>
      <div>
        {Array.from({ length: slots }, (_, i) => {
          const id = tools[i]
          return (
            <button
              key={i}
              type="button"
              className={id ? '' : 'is-empty'}
              onClick={() => onClick(i)}
            >
              {id ? (
                <ItemLine item={{ type: 'tool', id }} />
              ) : (
                <span className="slot-add">
                  <UiIcon name="plus" />
                  選ぶ
                </span>
              )}
            </button>
          )
        })}
      </div>
      {tools.map((id) => (
        <span key={id} className="slot-desc">
          <b>{TOOLS[id].name}</b> {TOOLS[id].desc}
        </span>
      ))}
    </div>
  )
}

/** これまでの記録から求めた、かかる時間の見込み */
function Forecast({ target, floors }: { target: number; floors: readonly FloorRecord[] }) {
  let known = 0
  let unknown = 0
  for (let i = 0; i < target; i++) {
    const t = averageTicks(floors[i])
    if (t === null) unknown++
    else known += t
  }
  return (
    <p className="forecast">
      <UiIcon name="clock" />
      {known === 0
        ? '予想時間：突破記録がないため不明'
        : unknown === 0
          ? `予想時間：約${duration(known)}`
          : `予想時間：約${duration(known)}＋未突破の${unknown}層分`}
    </p>
  )
}

function Picker({
  plan,
  picking,
  onPick,
  onClose,
}: {
  plan: Plan
  picking: Exclude<Picking, null>
  onPick: (plan: Plan) => void
  onClose: () => void
}) {
  const save = useSave()
  const { stock } = save
  const choose = (next: Plan) => {
    onPick(next)
    onClose()
  }
  if (picking === 'flame') {
    const own: { id: FlameId; plus: number; n: number }[] = [
      { id: STARTER_FLAME, plus: starterPlus(save, 'flame'), n: Infinity },
      ...stock.flames.toSorted(
        (a, b) => b.plus - a.plus || FLAME_IDS.indexOf(a.id) - FLAME_IDS.indexOf(b.id),
      ),
    ]
    return (
      <Dialog title="火を選ぶ" onClose={onClose}>
        <ul className="options">
          {own.map((f) => (
            <Option
              key={f.id + f.plus}
              item={{ type: 'flame', id: f.id, plus: f.plus }}
              n={f.n}
              on={plan.flame.id === f.id && plan.flame.plus === f.plus}
              stats={`攻撃力 ${flameAtk(f.id, f.plus).toFixed(0)} / 移動速度 ${FLAMES[f.id].speed}`}
              onClick={() => choose({ ...plan, flame: { id: f.id, plus: f.plus } })}
            />
          ))}
        </ul>
      </Dialog>
    )
  }
  if (picking === 'lantern') {
    const own: { id: LanternId; plus: number; n: number }[] = [
      { id: STARTER_LANTERN, plus: starterPlus(save, 'lantern'), n: Infinity },
      ...stock.lanterns.toSorted(
        (a, b) => b.plus - a.plus || LANTERN_IDS.indexOf(a.id) - LANTERN_IDS.indexOf(b.id),
      ),
    ]
    return (
      <Dialog title="ランタンを選ぶ" onClose={onClose}>
        <ul className="options">
          {own.map((l) => (
            <Option
              key={l.id + l.plus}
              item={{ type: 'lantern', id: l.id, plus: l.plus }}
              n={l.n}
              on={plan.lantern.id === l.id && plan.lantern.plus === l.plus}
              stats={`容量 ${lanternCapacity(l.id, l.plus).toFixed(0)}`}
              onClick={() => choose({ ...plan, lantern: { id: l.id, plus: l.plus } })}
            />
          ))}
        </ul>
      </Dialog>
    )
  }
  const current = plan.tools[picking]
  const put = (id: ToolId | null) => {
    const tools = plan.tools.filter((t) => t !== current && t !== id)
    if (id) tools.splice(Math.min(picking, tools.length), 0, id)
    choose({ ...plan, tools })
  }
  const own = TOOL_IDS.filter((t) => (stock.tools[t] ?? 0) > 0)
  return (
    <Dialog title="道具を選ぶ" onClose={onClose}>
      {own.length === 0 ? (
        <p className="empty">道具を持っていない。宝箱から手に入るほか、行商人からも購入できる。</p>
      ) : (
        <ul className="options">
          {own.map((id) => (
            <Option
              key={id}
              item={{ type: 'tool', id }}
              n={stock.tools[id]!}
              on={plan.tools.includes(id)}
              onClick={() => put(id === current ? null : id)}
            />
          ))}
        </ul>
      )}
      {current && (
        <Button kind="quiet" onClick={() => put(null)}>
          道具を外す
        </Button>
      )}
    </Dialog>
  )
}

function Option({
  item,
  n,
  on,
  stats,
  onClick,
}: {
  item: LootItem
  n: number
  on: boolean
  stats?: string
  onClick: () => void
}) {
  return (
    <li>
      <button
        type="button"
        className={`option ${on ? 'is-on' : ''}`}
        aria-pressed={on}
        onClick={onClick}
      >
        <ItemLine item={item}>
          <span className="count">{n === Infinity ? '初期装備' : `×${n}`}</span>
        </ItemLine>
        <span className="option-desc">{itemDesc(item)}</span>
        {stats && <span className="option-stats">{stats}</span>}
      </button>
    </li>
  )
}
