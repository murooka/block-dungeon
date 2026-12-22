import type { FlameId, LanternId, ToolId } from './gear.ts'
import type { Rng } from './rng.ts'
import type { StageDef } from './stages.ts'

export type LootItem =
  | { type: 'flame'; id: FlameId; plus: number }
  | { type: 'lantern'; id: LanternId; plus: number }
  | { type: 'tool'; id: ToolId }
  | { type: 'shard'; n: number }

/** 拾える装備の強化値。深い層ほど高くなり、最後の層でステージの目安の強さに届く。 */
export function lootPlus(stage: StageDef, floor: number, rng: Rng): number {
  // 果てなき縦穴では、12 層ごとに最後の層と同じだけ深くなったとみなす
  const last = Math.min(stage.floors, 12)
  const depth = (floor - 1) / (last - 1)
  return Math.max(0, stage.power - 2 + Math.floor(depth * 1.6 + rng.next() * 0.8))
}

/** 宝箱の中身を 1 つ決める */
export function rollChest(stage: StageDef, floor: number, rng: Rng): LootItem {
  const r = rng.next()
  if (r < 0.46) return { type: 'tool', id: rng.weighted(stage.drops.tools) }
  if (r < 0.7) {
    return {
      type: 'flame',
      id: rng.weighted(stage.drops.flames),
      plus: lootPlus(stage, floor, rng),
    }
  }
  if (r < 0.9) {
    return {
      type: 'lantern',
      id: rng.weighted(stage.drops.lanterns),
      plus: lootPlus(stage, floor, rng),
    }
  }
  return { type: 'shard', n: Math.round((8 + stage.power * 5) * rng.range(1.5, 2.5)) }
}
