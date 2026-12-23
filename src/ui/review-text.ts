import { BOSSES } from '../core/bosses.ts'
import { type Sim, TICK_RATE } from '../core/sim.ts'
import { STAGES } from '../core/stages.ts'
import { type Ending, type Review, type Shortage, SHORTAGE_LIMIT } from '../game/review.ts'
import type { RunSummary } from '../game/save.ts'
import { duration, percentLeft } from './format.ts'

/** 挑戦がどこまで進んだか */
export function progressText(sim: Sim, newBest: boolean): string {
  const { floor, stage } = sim
  switch (sim.outcome!) {
    case 'success':
      if (floor === stage.floors) return `${stage.name}の最終階層を突破した。`
      return newBest ? `初めて${floor}層を突破した。` : `${floor}層を突破した。`
    case 'escape':
      return `${floor}層で帰還の羽を使い、脱出した。`
    case 'retire':
      return `${floor}層でリタイアした。`
    case 'fail': {
      const boss = sim.bosses[0]
      const left = percentLeft(1 - sim.progress)
      if (boss) return `${BOSSES[boss.def.id].name}の耐久値は残り${left}だった。`
      if (sim.sealsTotal > 0) return `${floor}層の封印石は残り${sim.seals}個だった。`
      return `${floor}層の突破まで残り${left}だった。`
    }
  }
}

/** 別の選択をした場合や、灯りがもっとあった場合の結末 */
export function whatIfText(sim: Sim, { ending, shortage }: Review): string | null {
  switch (sim.outcome!) {
    case 'success':
      return ending && deeperText(sim, ending)
    case 'retire':
      return ending && continuedText(sim, ending)
    case 'fail':
      return shortageText(sim, shortage)
    case 'escape':
      return shortage != null && shortage.light <= 0
        ? `脱出しなくても、${sim.floor}層を突破できていた。`
        : `脱出しなければ、${sim.floor}層を突破する前に灯りが尽きていた。`
  }
}

/** 目標をもう 1 つ深くしていた場合 */
function deeperText({ target, stage }: Sim, { outcome, floor, progress, light }: Ending): string {
  const goal = target + 1
  if (outcome === 'success') {
    return goal === stage.floors
      ? `目標を${goal}層にしていれば、灯りを${percentLeft(light)}残して踏破できていた。`
      : `目標を${goal}層にしていても突破でき、灯りは${percentLeft(light)}残っていた。`
  }
  if (outcome === 'escape') {
    return `目標を${goal}層にしていたら、${floor}層で帰還の羽を使い、脱出していた。`
  }
  // 狂い酒は目標の階層でだけ働くため、目標を変えると、元の目標の階層で灯りが尽きることもある
  return floor < goal
    ? `目標を${goal}層にしていたら、${floor}層で灯りが尽きていた。`
    : `目標を${goal}層にしていたら、突破まで残り${percentLeft(1 - progress)}で灯りが尽きていた。`
}

/** リタイアせずに続けていた場合 */
function continuedText({ target, stage }: Sim, { outcome, floor, light }: Ending): string {
  if (outcome === 'success') {
    const end = target === stage.floors ? '踏破' : '生還'
    return `リタイアしなければ、灯りを${percentLeft(light)}残して${end}できていた。`
  }
  return outcome === 'escape'
    ? `リタイアしなければ、${floor}層で帰還の羽を使い、脱出していた。`
    : `リタイアしなくても、${floor}層で灯りが尽きていた。`
}

function shortageText(sim: Sim, shortage: Shortage | null): string {
  if (shortage == null) {
    return `灯りがあと${duration(SHORTAGE_LIMIT)}続いても、${sim.floor}層を突破できなかった。`
  }
  const light = Math.ceil(shortage.light)
  const ratio = percentLeft(light / sim.stats.capacity)
  const time = duration(Math.max(TICK_RATE, shortage.ticks))
  return `灯りがあと${ratio}（${light}）あれば、${time}後に突破できた。`
}

/** 挑戦の結末を 1 行にまとめる */
export function outcomeText({ cfg, outcome, cleared, floors }: RunSummary): string {
  const reached = cleared + 1
  const left = floors.at(-1)?.left
  // 階層ごとの要約を保存する前の挑戦では、残りの灯りが分からない
  const light = left == null ? '' : `、残りの灯り${percentLeft(left)}`
  switch (outcome) {
    case 'success':
      return cleared === STAGES[cfg.stage].floors
        ? `踏破${light}`
        : `${cleared}層を突破して生還${light}`
    case 'escape':
      return `${reached}層で脱出${light}`
    case 'fail':
      return `${reached}層で灯りが尽きた`
    case 'retire':
      return `${reached}層でリタイア`
  }
}
