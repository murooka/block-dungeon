import { runToEnd, Sim, STAIRS_TICKS, TICK_RATE } from '../core/sim.ts'
import type { Outcome, RunConfig } from '../core/types.ts'
import type { RunSummary, Save } from './save.ts'

// 結果は出発時の条件とシードだけで決まるので、条件を変えて計算し直せば、別の選択をした場合の結末が分かる

/** 別の選択をした場合の結末 */
export interface Ending {
  outcome: Outcome
  floor: number
  progress: number
  /** 残りの灯りの割合 */
  light: number
}

/** 灯りが尽きた階層を突破するのに足りなかったもの */
export interface Shortage {
  /** 灯りの量。突破しても灯りが残っていれば、0 以下になる。 */
  light: number
  ticks: number
}

/** 階層を突破した時点の状況 */
export interface Pace {
  /** 残りの灯りの割合 */
  light: number
  /** 出発からの tick 数 */
  ticks: number
}

export interface Comparison {
  /** 両方の挑戦で突破した、最も深い階層 */
  floor: number
  now: Pace
  past: Pace
  run: RunSummary
}

export interface Review {
  /** 目標を 1 つ深くした場合の結末。リタイアした挑戦では、続けた場合の結末。 */
  ending: Ending | null
  /** 階層を突破する見込みが立たなければ null */
  shortage: Shortage | null
  comparison: Comparison | null
}

/** 階層の突破にこれより長くかかる場合は、計算を打ち切る */
export const SHORTAGE_LIMIT = 60 * 60 * TICK_RATE

export function reviewOf(runs: Save['runs'], sim: Sim): Review {
  const { cfg, outcome } = sim
  const deeper = outcome === 'success' && sim.floor < sim.stage.floors
  const other = deeper ? { ...cfg, target: sim.target + 1 } : outcome === 'retire' ? cfg : null
  return {
    ending: other && endingOf(other),
    shortage: outcome === 'fail' || outcome === 'escape' ? shortageOf(sim) : null,
    comparison: compareWithPast(runs, sim),
  }
}

function endingOf(cfg: RunConfig): Ending {
  const sim = runToEnd(cfg)
  return {
    outcome: sim.outcome!,
    floor: sim.floor,
    progress: sim.progress,
    light: sim.lightRatio,
  }
}

/** 灯りが尽きても進み続けた場合を計算し、階層の突破に足りなかった灯りと時間を求める */
function shortageOf(sim: Sim): Shortage | null {
  const again = new Sim(sim.cfg)
  again.canFail = false
  // 帰還の羽が働くと突破の前に挑戦が終わるため、使用済みとして扱う
  again.spent.push('feather')
  let lowest = Infinity
  while (again.history.length < sim.floor) {
    if (again.tick > sim.tick + SHORTAGE_LIMIT) return null
    lowest = Math.min(lowest, again.light)
    again.step()
  }
  return { light: -lowest, ticks: again.tick - sim.tick }
}

/** 同じステージの過去の挑戦のうち、最も深い階層まで比べられるものと比べる */
function compareWithPast(runs: Save['runs'], sim: Sim): Comparison | null {
  const cleared = sim.outcome === 'success' ? sim.floor : sim.floor - 1
  const shared = (r: RunSummary) => Math.min(cleared, r.cleared, r.floors.length)
  const past = runs.filter((r) => r.cfg.stage === sim.cfg.stage)
  const floor = Math.max(0, ...past.map(shared))
  // runs は新しい順に並んでいるので、同じ深さまで比べられる挑戦が複数あれば、最近のものを選ぶ
  const run = past.find((r) => shared(r) === floor)
  if (floor === 0 || run == null) return null
  return { floor, now: paceAt(floorSummaries(sim), floor), past: paceAt(run.floors, floor), run }
}

const paceAt = (floors: RunSummary['floors'], floor: number): Pace => ({
  light: floors[floor - 1]!.left,
  ticks: floors.slice(0, floor).reduce((n, f) => n + f.ticks, STAIRS_TICKS * (floor - 1)),
})

/** 挑戦の記録に残す、階層ごとの要約 */
export const floorSummaries = (sim: Sim): RunSummary['floors'] =>
  sim.history.map((f) => ({ ticks: f.ticks, left: f.lightLeft }))
