import type { FlameId, LanternId, ToolId } from './gear.ts'
import type { Rng } from './rng.ts'
import { depthOf, type StageDef } from './stages.ts'

export type LootItem =
  | { type: 'flame'; id: FlameId; plus: number }
  | { type: 'lantern'; id: LanternId; plus: number }
  | { type: 'tool'; id: ToolId }
  | { type: 'shard'; n: number }

/** 強さに応じた、光の欠片の基準量。値段や報酬はすべてこの倍数で決める。 */
export const shardUnit = (power: number): number => 3 + power * 1.5

/**
 * 拾える装備の強化値。目安より 2 低い値から始まり、最後の層で目安と同じになる。
 * 最初の層でも、前のステージの最後の層と同じ強さのものが出る。これより弱くすると、
 * 失敗して手持ちを失ったときに、浅い層を何十回も往復しないと立て直せない。
 */
export function lootPlus(stage: StageDef, floor: number, rng: Rng): number {
  return Math.max(0, stage.power - 2 + Math.floor(depthOf(stage, floor) * 2 + rng.next() * 0.8))
}

/** 層の深さに見合った装備を 1 つ決める */
export function rollGear(stage: StageDef, floor: number, rng: Rng): LootItem {
  const plus = lootPlus(stage, floor, rng)
  return rng.chance(0.55)
    ? { type: 'flame', id: rng.weighted(stage.drops.flames), plus }
    : { type: 'lantern', id: rng.weighted(stage.drops.lanterns), plus }
}

/** 宝箱の中身を 1 つ決める */
export function rollChest(stage: StageDef, floor: number, rng: Rng): LootItem {
  const r = rng.next()
  if (r < 0.46) return { type: 'tool', id: rng.weighted(stage.drops.tools) }
  if (r < 0.9) return rollGear(stage, floor, rng)
  return { type: 'shard', n: Math.round(shardUnit(stage.power) * rng.range(2, 4)) }
}
