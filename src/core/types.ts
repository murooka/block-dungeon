import type { BossId } from './bosses.ts'
import type { FlameId, LanternId, ToolId } from './gear.ts'
import type { LootItem } from './loot.ts'
import type { StageId } from './stages.ts'

export interface Gear<Id extends string> {
  id: Id
  plus: number
}

/** 出発前に決めること。これとシードだけで、結果がすべて決まる。 */
export interface RunConfig {
  stage: StageId
  target: number
  flame: Gear<FlameId>
  lantern: Gear<LanternId>
  tools: ToolId[]
  seed: number
}

/** 灯りを失った原因 */
export const LOSS_CAUSES = ['time', 'poison', 'thorn', 'blast', 'shade', 'boss'] as const
export type LossCause = (typeof LOSS_CAUSES)[number]

/** 1 層ごとの記録。結果画面とステージの記録に使う。 */
export interface FloorStats {
  floor: number
  ticks: number
  lost: Record<LossCause, number>
  healed: number
  hits: number
  /** 装甲でダメージの大半を失った回数 */
  deflected: number
  destroyed: number
  /** 同時に存在した火の最大数 */
  peakBalls: number
  /** 層を出たときに残っていた灯りの割合 */
  lightLeft: number
  /** 層に入ったときにあったブロックの種類。種類の番号のビットを立てる。 */
  kinds: number
  boss: BossId | null
}

/** 挑戦の終わり方。retire は、プレイヤーが途中であきらめた場合。 */
export const OUTCOMES = ['success', 'escape', 'fail', 'retire'] as const
export type Outcome = (typeof OUTCOMES)[number]

export type LogEntry = { t: number } & (
  | { k: 'floor'; floor: number }
  | { k: 'clear'; floor: number }
  | { k: 'loot'; item: LootItem }
  | { k: 'tool'; id: ToolId }
  | { k: 'boss'; id: BossId }
  | { k: 'bossDown'; id: BossId }
  | { k: 'danger' }
  | { k: 'end'; outcome: Outcome; cause: LossCause | null }
)

/** 描画と音のために、シミュレーション中の出来事を受け取る口。計算には影響しない。 */
export interface SimEvents {
  hit(cell: number, x: number, y: number, kind: number, power: number): void
  deflect(x: number, y: number): void
  bounce(x: number, y: number): void
  destroy(cell: number, kind: number): void
  explode(x: number, y: number, radius: number, kind: number): void
  bolt(x0: number, y0: number, x1: number, y1: number): void
  split(x: number, y: number, count: number): void
  ignite(cell: number): void
  regrow(cell: number, kind: number): void
  shadeMove(from: number, to: number): void
  teleport(x0: number, y0: number, x1: number, y1: number): void
  hurt(cause: LossCause, amount: number, x: number, y: number): void
  heal(amount: number, x: number, y: number): void
  loot(item: LootItem, x: number, y: number): void
  tool(id: ToolId): void
  floorStart(floor: number): void
  floorClear(floor: number): void
  bossAct(id: string, x: number, y: number): void
  bossDown(id: string, x: number, y: number): void
  end(outcome: Outcome): void
}

const nop = () => {}
export const NO_EVENTS: SimEvents = {
  hit: nop,
  deflect: nop,
  bounce: nop,
  destroy: nop,
  explode: nop,
  bolt: nop,
  split: nop,
  ignite: nop,
  regrow: nop,
  shadeMove: nop,
  teleport: nop,
  hurt: nop,
  heal: nop,
  loot: nop,
  tool: nop,
  floorStart: nop,
  floorClear: nop,
  bossAct: nop,
  bossDown: nop,
  end: nop,
}

/** 1 つの出来事を、複数の受け手へ配る */
export function fanOut(...targets: SimEvents[]): SimEvents {
  const names = Object.keys(NO_EVENTS) as (keyof SimEvents)[]
  return Object.fromEntries(
    names.map((name) => [
      name,
      (...args: unknown[]) => {
        for (const t of targets) (t[name] as (...a: unknown[]) => void)(...args)
      },
    ]),
  ) as unknown as SimEvents
}
