import type { FlameId, LanternId, ToolId } from '../core/gear.ts'
import type { LootItem } from '../core/loot.ts'
import { rollChest } from '../core/loot.ts'
import { mixSeed, Rng } from '../core/rng.ts'
import { STAGE_LIST, STAGES, type StageDef, type StageId } from '../core/stages.ts'
import type { FloorRecord, Goods, Save, StageRecord } from './save.ts'

/** なくなることのない初期装備 */
export const STARTER_FLAME: FlameId = 'ember'
export const STARTER_LANTERN: LanternId = 'old'
export const MAX_PLUS = 20

const EMPTY_STAGE: StageRecord = { tries: 0, clears: 0, best: 0, floors: [] }

export const stageRecord = (save: Save, id: StageId): StageRecord => save.stages[id] ?? EMPTY_STAGE

export const isCleared = (save: Save, id: StageId): boolean => stageRecord(save, id).clears > 0

/** 前のステージをクリアしていれば挑める */
export function isOpen(save: Save, id: StageId): boolean {
  const { no } = STAGES[id]
  return no === 1 || isCleared(save, STAGE_LIST[no - 2]!.id)
}

export const clearedCount = (save: Save): number =>
  STAGE_LIST.filter((s) => s.id !== 'endless' && isCleared(save, s.id)).length

/** いま挑めるなかで、いちばん先のステージ */
export const frontier = (save: Save): StageDef => STAGE_LIST.findLast((s) => isOpen(save, s.id))!

/** 初期装備の強化値。クリアしたステージが増えるほど上がる。 */
export const starterPlus = (save: Save): number => Math.max(0, clearedCount(save) - 1)

/** 持ち込める道具の数 */
export const toolSlots = (save: Save): number => (clearedCount(save) >= 3 ? 3 : 2)

/** 強さに応じた、光の欠片の基準量 */
const unit = (power: number) => 3 + power * 1.5

export const gearPrice = (plus: number): number => Math.round(12 * unit(plus))
export const toolPrice = (power: number): number => Math.round(4.5 * unit(power))
/** 同じ装備 2 つを鍛えて、強化値を 1 上げるのにかかる欠片 */
export const forgeCost = (plus: number): number => Math.round(4 * unit(plus))
/** 分解して得られる欠片 */
export const gearScrap = (plus: number): number => Math.round(gearPrice(plus) * 0.35)
export const toolScrap = (save: Save): number => Math.round(toolPrice(frontier(save).power) * 0.35)

/** 行商人の品ぞろえ。いちばん先のステージで見つかるものから選ぶ。 */
export function stockMerchant(save: Save, seed: number): Goods[] {
  const stage = frontier(save)
  const rng = new Rng(mixSeed(seed, 77))
  const plus = Math.max(0, stage.power - 1)
  const tools = new Set<ToolId>()
  while (tools.size < 2) tools.add(rng.weighted(stage.drops.tools))
  const items: LootItem[] = [
    { type: 'flame', id: rng.weighted(stage.drops.flames), plus },
    { type: 'lantern', id: rng.weighted(stage.drops.lanterns), plus },
    ...[...tools].map((id) => ({ type: 'tool' as const, id })),
  ]
  return items.map((item) => ({
    item,
    price: item.type === 'tool' ? toolPrice(stage.power) : gearPrice(plus),
    sold: false,
  }))
}

/** はじめて生きて帰ったときの贈り物。2 回目の挑戦を派手にするためのもの。 */
export const FIRST_RETURN: LootItem[] = [
  { type: 'flame', id: 'burst', plus: 0 },
  { type: 'tool', id: 'oil' },
]

/** ステージをはじめてクリアしたときの報酬。次のステージで見つかるものを先に渡す。 */
export function firstClearReward(stage: StageDef, seed: number): LootItem[] {
  const next = STAGE_LIST[stage.no] ?? stage
  const rng = new Rng(mixSeed(seed, stage.no, 91))
  const items = Array.from({ length: 3 }, () => rollChest(next, 2, rng))
  return [{ type: 'shard', n: Math.round(unit(next.power) * 12) }, ...items]
}

/** 記録から求めた、その層の突破にかかる平均の tick 数。突破したことがなければ null */
export const averageTicks = (r: FloorRecord | undefined): number | null =>
  r && r.clears > 0 ? r.ticks / r.clears : null
