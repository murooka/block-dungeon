import { B } from '../core/blocks.ts'
import type { LossCause } from '../core/types.ts'
import type { StageId } from '../core/stages.ts'

export type RGB = readonly [number, number, number]

export interface StagePalette {
  /** 火の届かない場所の、かすかな明るさ */
  ambient: RGB
  ground: RGB
  wall: RGB
}

/** ステージごとの空気の色 */
export const PALETTES: Record<StageId, StagePalette> = {
  moss: { ambient: [0.1, 0.13, 0.14], ground: [0.98, 1.0, 0.92], wall: [0.95, 1.02, 0.95] },
  steel: { ambient: [0.1, 0.12, 0.17], ground: [0.88, 0.94, 1.05], wall: [0.9, 0.98, 1.15] },
  garden: { ambient: [0.09, 0.14, 0.12], ground: [0.88, 1.02, 0.84], wall: [0.9, 1.06, 0.92] },
  thorn: { ambient: [0.14, 0.1, 0.14], ground: [1.06, 0.88, 0.92], wall: [1.12, 0.9, 1.0] },
  swamp: { ambient: [0.12, 0.11, 0.17], ground: [0.92, 0.94, 0.9], wall: [0.98, 0.92, 1.15] },
  frost: { ambient: [0.1, 0.14, 0.2], ground: [0.86, 0.98, 1.16], wall: [0.9, 1.04, 1.28] },
  magazine: { ambient: [0.16, 0.11, 0.09], ground: [1.1, 0.92, 0.8], wall: [1.18, 0.94, 0.84] },
  maze: { ambient: [0.11, 0.11, 0.19], ground: [0.9, 0.9, 1.08], wall: [1.05, 1.02, 1.4] },
  guardians: { ambient: [0.14, 0.12, 0.11], ground: [1.04, 0.98, 0.88], wall: [1.1, 1.0, 0.92] },
  abyss: { ambient: [0.1, 0.08, 0.14], ground: [0.88, 0.82, 1.0], wall: [0.98, 0.86, 1.2] },
  endless: { ambient: [0.1, 0.1, 0.15], ground: [0.94, 0.92, 1.0], wall: [1.0, 0.96, 1.15] },
}

/** 砕けた破片の色 */
export const CHIP: Record<number, RGB> = {
  [B.dirt]: [0.62, 0.43, 0.27],
  [B.stone]: [0.64, 0.64, 0.66],
  [B.steel]: [0.62, 0.74, 0.84],
  [B.vine]: [0.42, 0.7, 0.28],
  [B.thorn]: [0.68, 0.22, 0.3],
  [B.spore]: [0.66, 0.34, 0.74],
  [B.powder]: [0.7, 0.46, 0.24],
  [B.hellpowder]: [0.9, 0.36, 0.12],
  [B.crystal]: [0.8, 0.86, 1.0],
  [B.chest]: [0.95, 0.72, 0.3],
  [B.moss]: [0.42, 0.95, 0.66],
  [B.shade]: [0.3, 0.2, 0.46],
  [B.seal]: [0.52, 0.62, 0.98],
  [B.boss]: [0.78, 0.74, 0.7],
  [B.ice]: [0.78, 0.92, 1.0],
}

/** 自分で光るブロックの、光の色と強さ */
export const EMIT: Record<number, { color: RGB; power: number; reach: number }> = {
  [B.moss]: { color: [0.3, 0.95, 0.6], power: 0.34, reach: 2.6 },
  [B.crystal]: { color: [0.75, 0.8, 1.0], power: 0.28, reach: 2.6 },
  [B.hellpowder]: { color: [1.0, 0.32, 0.08], power: 0.22, reach: 2.1 },
  [B.chest]: { color: [1.0, 0.72, 0.25], power: 0.3, reach: 2.4 },
  [B.seal]: { color: [0.42, 0.56, 1.0], power: 0.55, reach: 3.2 },
  [B.spore]: { color: [0.6, 0.9, 0.3], power: 0.07, reach: 1.7 },
  [B.portal]: { color: [0.5, 0.8, 1.0], power: 0.4, reach: 2.6 },
}

/** 灯りを失ったときの、画面の縁の色 */
export const HURT: Record<LossCause, RGB> = {
  time: [0, 0, 0],
  poison: [0.3, 0.5, 0.05],
  thorn: [0.6, 0.05, 0.12],
  blast: [0.75, 0.22, 0.02],
  shade: [0.2, 0.05, 0.4],
  boss: [0.6, 0.08, 0.2],
}
