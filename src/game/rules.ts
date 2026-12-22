import type { FlameId, LanternId, ToolId } from '../core/gear.ts'
import type { LootItem } from '../core/loot.ts'
import { rollChest, shardUnit } from '../core/loot.ts'
import { mixSeed, Rng } from '../core/rng.ts'
import { depthOf, STAGE_LIST, STAGES, type StageDef, type StageId } from '../core/stages.ts'
import type { FloorRecord, Goods, Save, StageRecord } from './save.ts'

/** なくなることのない初期装備 */
export const STARTER_FLAME: FlameId = 'ember'
export const STARTER_LANTERN: LanternId = 'old'
export const MAX_PLUS = 40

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

/**
 * 初期装備の強化値。欠片を使って鍛えられる。
 * 鍛えていなくても、いちばん先のステージの目安より 2 低い強さはあり、浅い層なら進める。
 */
export const starterPlus = (save: Save, kind: 'flame' | 'lantern'): number =>
  Math.max(0, clearedCount(save) * 2 - 2, save.starter[kind])

/**
 * 初期装備を鍛えられる上限。いちばん先のステージの目安より 1 高いところまでにする。
 * なくならない装備をどこまでも強くできると、危険を冒して装備を選ぶ意味がなくなる。
 */
export const trainLimit = (save: Save): number => frontier(save).power + 1

/** 持ち込める道具の数 */
export const toolSlots = (save: Save): number => (clearedCount(save) >= 3 ? 3 : 2)

export const gearPrice = (plus: number): number => Math.round(12 * shardUnit(plus))
/** 道具の値段。装備を失わずに済む身代わり人形だけは、いつでも買えると失敗の重みがなくなるので高くする。 */
export const toolPrice = (power: number, id?: ToolId): number =>
  Math.round((id === 'doll' ? 12 : 4.5) * shardUnit(power))
/** 装備を素材にして、強化値を 1 上げるのにかかる欠片 */
export const forgeCost = (plus: number): number => Math.round(3 * shardUnit(plus))
/** 初期装備の強化値を 1 上げるのにかかる欠片 */
export const trainCost = (plus: number): number => Math.round(10 * shardUnit(plus))
/** 分解して得られる欠片 */
export const gearScrap = (plus: number): number => Math.round(gearPrice(plus) * 0.2)
export const toolScrap = (save: Save): number => Math.round(toolPrice(frontier(save).power) * 0.2)

/** 行商人の品ぞろえを、挑戦に出ずに入れ替えてもらうのにかかる欠片 */
export const restockCost = (save: Save): number => Math.round(2 * shardUnit(frontier(save).power))

/**
 * 行商人の品ぞろえ。いちばん先のステージで見つかるものから選ぶ。
 * 装備は、そのステージの深くまで進んだことがあるほど強くなる。
 * 安全に進める層で拾えるものは手持ちより弱いので、欠片を貯めれば必ず強くなれる道を残しておく。
 */
export function stockMerchant(save: Save, seed: number): Goods[] {
  const stage = frontier(save)
  const reached = Math.max(0, depthOf(stage, stageRecord(save, stage.id).best))
  const rng = new Rng(mixSeed(seed, 77))
  const tools = new Set<ToolId>()
  while (tools.size < 2) tools.add(rng.weighted(stage.drops.tools))
  const plus = () => Math.max(0, stage.power - 2 + Math.floor(reached * 2) + rng.int(2))
  const items: Exclude<LootItem, { type: 'shard' }>[] = [
    { type: 'flame', id: rng.weighted(stage.drops.flames), plus: plus() },
    { type: 'lantern', id: rng.weighted(stage.drops.lanterns), plus: plus() },
    ...[...tools].map((id) => ({ type: 'tool' as const, id })),
  ]
  return items.map((item) => ({
    item,
    price: item.type === 'tool' ? toolPrice(stage.power, item.id) : gearPrice(item.plus),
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
  return [{ type: 'shard', n: Math.round(shardUnit(next.power) * 6) }, ...items]
}

/** 記録から求めた、その層の突破にかかる平均の tick 数。突破したことがなければ null */
export const averageTicks = (r: FloorRecord | undefined): number | null =>
  r && r.clears > 0 ? r.ticks / r.clears : null
