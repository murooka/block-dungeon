import { FLAMES, LANTERNS, TOOLS, type ToolId } from '../core/gear.ts'
import type { LootItem } from '../core/loot.ts'
import { RULES_VERSION, type Sim } from '../core/sim.ts'
import { STAGES } from '../core/stages.ts'
import { type Gear, LOSS_CAUSES, type Outcome, type RunConfig } from '../core/types.ts'
import {
  FIRST_RETURN,
  firstClearReward,
  forgeCost,
  gearScrap,
  isCleared,
  isOpen,
  MAX_PLUS,
  restockCost,
  STARTER_FLAME,
  STARTER_LANTERN,
  starterPlus,
  stockMerchant,
  toolScrap,
  toolSlots,
  trainCost,
  trainLimit,
} from './rules.ts'
import type { FloorRecord, Save, Stock } from './save.ts'

// どの関数も渡されたセーブを書き換えず、新しいセーブを返す

export type GearKind = 'flame' | 'lantern'
export interface Stack {
  id: string
  plus: number
  n: number
}

const HISTORY_LIMIT = 40

/** 装備の数を増減する。0 になった装備は一覧から消える。 */
function adjust<T extends Stack>(list: T[], id: T['id'], plus: number, by: number): T[] {
  const found = list.some((s) => s.id === id && s.plus === plus)
  const next = found
    ? list.map((s) => (s.id === id && s.plus === plus ? { ...s, n: s.n + by } : s))
    : [...list, { id, plus, n: by } as T]
  if (next.some((s) => s.n < 0)) throw new Error('持っていない装備は減らせません')
  return next.filter((s) => s.n > 0)
}

export function stockGear(
  stock: Stock,
  kind: GearKind,
  id: string,
  plus: number,
  by: number,
): Stock {
  return kind === 'flame'
    ? { ...stock, flames: adjust(stock.flames, id as never, plus, by) }
    : { ...stock, lanterns: adjust(stock.lanterns, id as never, plus, by) }
}

function stockTool(stock: Stock, id: ToolId, by: number): Stock {
  const n = (stock.tools[id] ?? 0) + by
  if (n < 0) throw new Error('持っていない道具は減らせません')
  return { ...stock, tools: { ...stock.tools, [id]: n } }
}

export const gearCount = (stock: Stock, kind: GearKind, id: string, plus: number): number =>
  (kind === 'flame' ? stock.flames : stock.lanterns).find((s) => s.id === id && s.plus === plus)
    ?.n ?? 0

const isStarter = (kind: GearKind, id: string) =>
  id === (kind === 'flame' ? STARTER_FLAME : STARTER_LANTERN)

export function gainItems(save: Save, items: readonly LootItem[]): Save {
  let { stock } = save
  const seen = new Set(save.seen)
  for (const item of items) {
    if (item.type === 'shard') stock = { ...stock, shards: stock.shards + item.n }
    else if (item.type === 'tool') stock = stockTool(stock, item.id, 1)
    else stock = stockGear(stock, item.type, item.id, item.plus, 1)
    if (item.type !== 'shard') seen.add(`${item.type}:${item.id}`)
  }
  return { ...save, stock, seen: [...seen] }
}

export interface Plan {
  stage: RunConfig['stage']
  target: number
  flame: RunConfig['flame']
  lantern: RunConfig['lantern']
  tools: ToolId[]
}

/** 出発できない理由。出発できるなら null */
export function planProblem(save: Save, plan: Plan): string | null {
  const stage = STAGES[plan.stage]
  if (save.run) return 'すでに挑戦中です'
  if (!isOpen(save, plan.stage)) return 'まだ挑めないステージです'
  if (plan.target < 1 || plan.target > stage.floors) return '目標の層が範囲の外です'
  if (plan.tools.length > toolSlots(save)) return '道具が多すぎます'
  if (new Set(plan.tools).size !== plan.tools.length) return '同じ道具は1つしか持てません'
  if (plan.tools.some((t) => (save.stock.tools[t] ?? 0) < 1)) return '持っていない道具があります'
  for (const kind of ['flame', 'lantern'] as const) {
    const gear: Gear<string> = plan[kind]
    if (isStarter(kind, gear.id)) {
      if (gear.plus !== starterPlus(save, kind)) return '初期装備の強化値が違います'
    } else if (gearCount(save.stock, kind, gear.id, gear.plus) < 1) {
      return '持っていない装備です'
    }
  }
  return null
}

/** 出発する。装備と道具は、その時点で倉庫から出ていく。 */
export function depart(save: Save, plan: Plan, now: number, seed: number): Save {
  const problem = planProblem(save, plan)
  if (problem) throw new Error(problem)
  let { stock } = save
  for (const kind of ['flame', 'lantern'] as const) {
    const gear: Gear<string> = plan[kind]
    if (!isStarter(kind, gear.id)) stock = stockGear(stock, kind, gear.id, gear.plus, -1)
  }
  for (const t of plan.tools) stock = stockTool(stock, t, -1)
  return {
    ...save,
    stock,
    run: { cfg: { ...plan, seed }, startedAt: now, seenTick: 0, rules: RULES_VERSION },
  }
}

/** 挑戦をなかったことにして、装備と道具をすべて倉庫へ戻す */
export function refund(save: Save): Save {
  if (!save.run) return save
  const { cfg } = save.run
  return gainItems({ ...save, run: null }, [
    ...returnedGear(cfg),
    ...cfg.tools.map((id) => ({ type: 'tool' as const, id })),
  ])
}

function returnedGear(cfg: RunConfig): LootItem[] {
  const items: LootItem[] = []
  if (!isStarter('flame', cfg.flame.id)) items.push({ type: 'flame', ...cfg.flame })
  if (!isStarter('lantern', cfg.lantern.id)) items.push({ type: 'lantern', ...cfg.lantern })
  return items
}

/** 挑戦の結末。結果画面に出す。 */
export interface Settlement {
  outcome: Outcome
  /** 倉庫に入ったもの */
  gained: LootItem[]
  /** 失ったもの */
  lost: LootItem[]
  /** 倉庫へ戻った装備と道具 */
  kept: LootItem[]
  /** はじめて生還した祝い、またはステージの初クリア報酬 */
  bonus: LootItem[]
  /** 新しく挑めるようになったステージ */
  unlocked: RunConfig['stage'] | null
  /** はじめて到達した深さ */
  newBest: boolean
}

/** 挑戦を終え、持ち物と記録を更新する */
export function settle(
  save: Save,
  sim: Sim,
  now: number,
  seed: number,
): { save: Save; result: Settlement } {
  const run = save.run
  if (!run) throw new Error('挑戦していません')
  const { cfg } = run
  const stage = STAGES[cfg.stage]
  const { outcome } = sim
  if (!outcome) throw new Error('まだ終わっていません')
  const survived = outcome === 'success' || outcome === 'escape'
  const loot = sim.loot
  const gained =
    outcome === 'success' ? loot : outcome === 'escape' ? loot.filter((_, i) => i % 2 === 0) : []
  const gear = returnedGear(cfg)
  const saved = survived || cfg.tools.includes('doll')
  const unspent = cfg.tools.filter((t) => TOOLS[t].oneshot && !sim.spent.includes(t))
  const kept: LootItem[] = [
    ...(saved ? gear : []),
    ...(survived ? unspent.map((id) => ({ type: 'tool' as const, id })) : []),
  ]
  const lost: LootItem[] = survived ? [] : [...(saved ? [] : gear), ...loot]

  const before = save.stages[cfg.stage]
  const cleared = outcome === 'success' ? sim.floor : sim.floor - 1
  const complete = outcome === 'success' && sim.floor === stage.floors
  const firstClear = complete && !isCleared(save, cfg.stage)
  const firstReturn = outcome === 'success' && !save.runs.some((r) => r.outcome === 'success')
  const bonus = [
    ...(firstReturn ? FIRST_RETURN : []),
    ...(firstClear ? firstClearReward(stage, seed) : []),
  ]

  let next = gainItems({ ...save, run: null }, [...kept, ...gained, ...bonus])
  next = {
    ...next,
    stages: {
      ...next.stages,
      [cfg.stage]: {
        tries: (before?.tries ?? 0) + 1,
        clears: (before?.clears ?? 0) + (complete ? 1 : 0),
        best: Math.max(before?.best ?? 0, cleared),
        floors: mergeFloors(before?.floors ?? [], sim),
      },
    },
    runs: [
      {
        cfg,
        endedAt: now,
        outcome,
        cause: sim.failCause,
        cleared,
        ticks: sim.tick,
      },
      ...save.runs,
    ].slice(0, HISTORY_LIMIT),
    totals: {
      ticks: save.totals.ticks + sim.tick,
      destroyed: save.totals.destroyed + sim.history.reduce((n, f) => n + f.destroyed, 0),
      runs: save.totals.runs + 1,
    },
  }
  next = { ...next, merchant: stockMerchant(next, seed) }
  const unlocked = firstClear
    ? (Object.values(STAGES).find((s) => s.no === stage.no + 1)?.id ?? null)
    : null
  return {
    save: next,
    result: {
      outcome,
      gained,
      lost,
      kept,
      bonus,
      unlocked,
      newBest: cleared > (before?.best ?? 0),
    },
  }
}

function mergeFloors(records: FloorRecord[], sim: Sim): FloorRecord[] {
  const next = records.slice()
  const cap = sim.stats.capacity
  for (const f of sim.history) {
    const i = f.floor - 1
    const r = next[i]
    const passed = f.floor < sim.floor || sim.outcome === 'success'
    const lost = Object.fromEntries(
      LOSS_CAUSES.map((c) => [c, (r?.lost[c] ?? 0) + f.lost[c] / cap]),
    ) as FloorRecord['lost']
    next[i] = {
      visits: (r?.visits ?? 0) + 1,
      clears: (r?.clears ?? 0) + (passed ? 1 : 0),
      ticks: (r?.ticks ?? 0) + (passed ? f.ticks : 0),
      lost,
      hits: (r?.hits ?? 0) + f.hits,
      deflected: (r?.deflected ?? 0) + f.deflected,
      kinds: (r?.kinds ?? 0) | f.kinds,
      boss: f.boss ?? r?.boss ?? null,
    }
  }
  return next
}

// ---------------------------------------------------------------- 拠点でできること

/** 装備を鍛えるときに、素材として使える装備。強化値が同じなら、種類は違ってもよい。 */
export function forgeMaterials(save: Save, kind: GearKind, id: string, plus: number): Stack[] {
  const list: Stack[] = kind === 'flame' ? save.stock.flames : save.stock.lanterns
  return list
    .filter((s) => s.plus === plus)
    .map((s) => (s.id === id ? { ...s, n: s.n - 1 } : s))
    .filter((s) => s.n > 0)
}

/** 装備を 1 つ素材にして、もう 1 つの強化値を 1 上げる */
export function forge(
  save: Save,
  kind: GearKind,
  id: string,
  plus: number,
  material: string,
): Save {
  const usable = forgeMaterials(save, kind, id, plus).some((s) => s.id === material)
  if (!usable || !canForge(save, kind, id, plus)) throw new Error('鍛えられません')
  let stock = stockGear(save.stock, kind, id, plus, -1)
  stock = stockGear(stock, kind, material, plus, -1)
  stock = stockGear(stock, kind, id, plus + 1, 1)
  return { ...save, stock: { ...stock, shards: stock.shards - forgeCost(plus) } }
}

export const canForge = (save: Save, kind: GearKind, id: string, plus: number): boolean =>
  plus < MAX_PLUS &&
  gearCount(save.stock, kind, id, plus) > 0 &&
  forgeMaterials(save, kind, id, plus).length > 0 &&
  save.stock.shards >= forgeCost(plus)

/** 手持ちでいちばん高い強化値。初期装備も含める。 */
export const bestPlus = (save: Save, kind: GearKind): number =>
  Math.max(
    starterPlus(save, kind),
    ...(kind === 'flame' ? save.stock.flames : save.stock.lanterns).map((g) => g.plus),
  )

/** 欠片を使って、なくならない初期装備の強化値を 1 上げる */
export function train(save: Save, kind: GearKind): Save {
  if (!canTrain(save, kind)) throw new Error('鍛えられません')
  const plus = starterPlus(save, kind)
  return {
    ...save,
    stock: { ...save.stock, shards: save.stock.shards - trainCost(plus) },
    starter: { ...save.starter, [kind]: plus + 1 },
  }
}

export const canTrain = (save: Save, kind: GearKind): boolean =>
  starterPlus(save, kind) < trainLimit(save) &&
  save.stock.shards >= trainCost(starterPlus(save, kind))

export function scrapGear(save: Save, kind: GearKind, id: string, plus: number): Save {
  const stock = stockGear(save.stock, kind, id, plus, -1)
  return { ...save, stock: { ...stock, shards: stock.shards + gearScrap(plus) } }
}

export function scrapTool(save: Save, id: ToolId): Save {
  const stock = stockTool(save.stock, id, -1)
  return { ...save, stock: { ...stock, shards: stock.shards + toolScrap(save) } }
}

export function buy(save: Save, index: number): Save {
  const goods = save.merchant[index]
  if (!goods || goods.sold || save.stock.shards < goods.price) throw new Error('買えません')
  const paid: Save = {
    ...save,
    stock: { ...save.stock, shards: save.stock.shards - goods.price },
    merchant: save.merchant.map((g, i) => (i === index ? { ...g, sold: true } : g)),
  }
  return gainItems(paid, [goods.item])
}

/** 欠片を払って、行商人の品ぞろえを入れ替える。余った欠片で、欲しい装備を探せるようにするためのもの。 */
export function restock(save: Save, seed: number): Save {
  if (!canRestock(save)) throw new Error('入れ替えられません')
  const shards = save.stock.shards - restockCost(save)
  return { ...save, stock: { ...save.stock, shards }, merchant: stockMerchant(save, seed) }
}

export const canRestock = (save: Save): boolean =>
  save.merchant.length > 0 && save.stock.shards >= restockCost(save)

export function itemName(item: LootItem): string {
  switch (item.type) {
    case 'flame':
      return `${FLAMES[item.id].name} +${item.plus}`
    case 'lantern':
      return `${LANTERNS[item.id].name} +${item.plus}`
    case 'tool':
      return TOOLS[item.id].name
    case 'shard':
      return `光の欠片 ${item.n}`
  }
}
