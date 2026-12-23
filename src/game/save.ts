import * as v from 'valibot'
import { BOSS_IDS } from '../core/bosses.ts'
import { FLAME_IDS, LANTERN_IDS, TOOL_IDS } from '../core/gear.ts'
import { STAGE_LIST } from '../core/stages.ts'
import { LOSS_CAUSES, OUTCOMES } from '../core/types.ts'

const count = v.pipe(v.number(), v.finite(), v.minValue(0))
const int = v.pipe(v.number(), v.safeInteger(), v.minValue(0))
const plus = v.pipe(int, v.maxValue(99))
const flameId = v.picklist(FLAME_IDS)
const lanternId = v.picklist(LANTERN_IDS)
const toolId = v.picklist(TOOL_IDS)
const stageId = v.picklist(STAGE_LIST.map((s) => s.id))

const loot = v.variant('type', [
  v.object({ type: v.literal('flame'), id: flameId, plus }),
  v.object({ type: v.literal('lantern'), id: lanternId, plus }),
  v.object({ type: v.literal('tool'), id: toolId }),
  v.object({ type: v.literal('shard'), n: int }),
])

const lost = v.object(v.entriesFromList(LOSS_CAUSES, count))

/** 層ごとの調査記録。値は、その層を訪れた全挑戦の合計。 */
const floorRecord = v.object({
  visits: int,
  clears: int,
  /** 突破したときの所要 tick の合計 */
  ticks: count,
  /** 失った灯り。灯りの容量に対する割合の合計 */
  lost,
  hits: int,
  deflected: int,
  /** 見たことのあるブロックの種類のビット */
  kinds: int,
  boss: v.nullable(v.picklist(BOSS_IDS)),
})

const stageRecord = v.object({
  tries: int,
  clears: int,
  /** これまでに突破したいちばん深い層 */
  best: int,
  floors: v.array(floorRecord),
})

const runConfig = v.object({
  stage: stageId,
  target: v.pipe(int, v.minValue(1)),
  flame: v.object({ id: flameId, plus }),
  lantern: v.object({ id: lanternId, plus }),
  tools: v.array(toolId),
  seed: int,
})

/** 進行中の挑戦。途中の状態は持たず、条件と開始時刻から計算し直す。 */
const activeRun = v.object({
  cfg: runConfig,
  /** 出発した時刻(ミリ秒) */
  startedAt: count,
  /** 画面で見終わったところ */
  seenTick: count,
  /** 出発したときの計算のルールの番号 */
  rules: int,
})

/** 終わった挑戦の要約 */
const runSummary = v.object({
  cfg: runConfig,
  endedAt: count,
  outcome: v.picklist(OUTCOMES),
  cause: v.nullable(v.picklist(LOSS_CAUSES)),
  /** 突破した層の数 */
  cleared: int,
  ticks: count,
  /** 階層ごとの所要 tick と、突破したときの残りの灯りの割合。項目を追加する前の記録では空にする。 */
  floors: v.optional(v.array(v.object({ ticks: count, left: count })), []),
})

const stack = <T extends string>(id: v.GenericSchema<T>) =>
  v.array(v.object({ id, plus, n: v.pipe(int, v.minValue(1)) }))

const goods = v.object({ item: loot, price: int, sold: v.boolean() })

export const saveSchema = v.object({
  version: v.literal(1),
  createdAt: count,
  stock: v.object({
    flames: stack(flameId),
    lanterns: stack(lanternId),
    tools: v.record(toolId, int),
    shards: int,
  }),
  /** 欠片で鍛えた、初期装備の強化値。鍛える機能がなかったころのデータには入っていない。 */
  starter: v.optional(v.object({ flame: plus, lantern: plus }), { flame: 0, lantern: 0 }),
  stages: v.record(stageId, stageRecord),
  run: v.nullable(activeRun),
  runs: v.array(runSummary),
  merchant: v.array(goods),
  /** 手にしたことのある装備と道具。図鑑に使う。 */
  seen: v.array(v.string()),
  totals: v.object({ ticks: count, destroyed: count, runs: int }),
  settings: v.object({
    volume: v.pipe(v.number(), v.minValue(0), v.maxValue(1)),
    /** 揺れや光の点滅を抑える。null なら OS の設定に従う。 */
    calm: v.nullable(v.boolean()),
    notify: v.boolean(),
  }),
  /** はじめの説明を見終えたか */
  welcomed: v.boolean(),
})

export type Save = v.InferOutput<typeof saveSchema>
export type Stock = Save['stock']
export type ActiveRun = v.InferOutput<typeof activeRun>
export type StageRecord = v.InferOutput<typeof stageRecord>
export type FloorRecord = v.InferOutput<typeof floorRecord>
export type RunSummary = v.InferOutput<typeof runSummary>
export type Goods = v.InferOutput<typeof goods>

export function newSave(now: number): Save {
  return {
    version: 1,
    createdAt: now,
    stock: { flames: [], lanterns: [], tools: {}, shards: 0 },
    starter: { flame: 0, lantern: 0 },
    stages: {},
    run: null,
    runs: [],
    merchant: [],
    seen: [],
    totals: { ticks: 0, destroyed: 0, runs: 0 },
    settings: { volume: 0.6, calm: null, notify: false },
    welcomed: false,
  }
}

/** セーブデータの文字列を読む。壊れていれば null を返す。 */
export function parseSave(text: string): Save | null {
  try {
    const result = v.safeParse(saveSchema, JSON.parse(text))
    return result.success ? result.output : null
  } catch {
    return null
  }
}

// tomoshibi は、以前の題名「ゆけ！ともしび」から付けた名前。変えると、今までのセーブデータを読めなくなる。
const KEY = 'tomoshibi.save'
const BACKUP = 'tomoshibi.backup'
const BROKEN = 'tomoshibi.broken'

export interface LoadResult {
  save: Save
  /** 読めなかったデータがあり、控えか新しいデータで始めたか */
  recovered: 'none' | 'backup' | 'reset'
}

export function loadSave(storage: Storage, now: number): LoadResult {
  const text = storage.getItem(KEY)
  if (text === null) return { save: newSave(now), recovered: 'none' }
  const save = parseSave(text)
  if (save) {
    // 正しく読めた時点のデータを控えに回す
    storage.setItem(BACKUP, text)
    return { save, recovered: 'none' }
  }
  // 読めなかったデータも、調べられるように残しておく
  storage.setItem(BROKEN, text)
  const backup = parseSave(storage.getItem(BACKUP) ?? '')
  return backup ? { save: backup, recovered: 'backup' } : { save: newSave(now), recovered: 'reset' }
}

export function storeSave(storage: Storage, save: Save): void {
  storage.setItem(KEY, JSON.stringify(save))
}
