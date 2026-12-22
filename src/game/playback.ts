import { runToEnd, Sim, TICK_RATE } from '../core/sim.ts'
import type { ActiveRun } from './save.ts'

/** これより遅れていたら、早送りで追いかける(tick) */
const CATCH_UP_FROM = 2 * TICK_RATE
/** 追いつく直前に、滑らかに等速へ戻すための時定数(秒) */
const EASE_SECONDS = 1.4
/** 追いつくまでに、少なくともこれだけ等速より速く進める(tick/秒)。ないと、最後のわずかな遅れがなかなか消えない。 */
const MIN_CHASE = 20
/** 早送り中に層を突破したとき、立ち止まって見せる時間(秒) */
const HOLD_SECONDS = 0.6

/** 遅れを見せるのにかける時間の目安(秒)。長く留守にしても、だいたい 1 分半で見終わる。 */
function showSeconds(behind: number): number {
  return 8 + 15 * Math.log2(1 + behind / (10 * 60 * TICK_RATE))
}

/** 出発した時刻から、いま計算が進んでいるはずの tick を求める */
export const realTick = (run: ActiveRun, now: number): number =>
  Math.max(0, Math.floor(((now - run.startedAt) / 1000) * TICK_RATE))

/**
 * 端末の時計が巻き戻っていたら、見終えたところから続くように開始時刻をずらす。
 * そのままにすると、時計が追いつくまで挑戦が止まって見える。
 */
export function healClock(run: ActiveRun, now: number): ActiveRun {
  if (realTick(run, now) >= run.seenTick) return run
  return { ...run, startedAt: now - (run.seenTick / TICK_RATE) * 1000 }
}

const ends = new Map<number, number>()

/** 挑戦が終わる tick。最後まで計算して求め、同じ挑戦では使い回す。 */
export function endTickOf(run: ActiveRun): number {
  const known = ends.get(run.cfg.seed)
  if (known !== undefined) return known
  const sim = runToEnd(run.cfg)
  ends.clear()
  ends.set(run.cfg.seed, sim.tick)
  return sim.tick
}

/**
 * 挑戦の表示を進める。
 *
 * 計算は実時間に縛られないので、留守のあいだの分は、開いたときにまとめて計算できる。
 * そのまま飛ばさず、前回見たところから早送りで見せ、追いついたら等速に戻す。
 */
export class Playback {
  readonly sim: Sim
  readonly run: ActiveRun
  readonly endTick: number
  /** 表示している時点。端数は、次の tick までの割合を表す。 */
  tick: number
  /** いまの再生速度(1 が等速) */
  speed = 1
  catchingUp = false
  /** 早送りの速さの倍率。プレイヤーが変えられる。 */
  boost = 1
  private top = TICK_RATE
  private hold = 0

  constructor(run: ActiveRun) {
    this.run = run
    this.endTick = endTickOf(run)
    this.sim = new Sim(run.cfg)
    while (this.sim.tick < run.seenTick && !this.sim.outcome) this.sim.step()
    this.tick = this.sim.tick
  }

  get done(): boolean {
    return this.sim.outcome !== null
  }

  /** 留守のあいだに終わっていれば、終わったところまで。そうでなければ現在まで。 */
  goal(now: number): number {
    return Math.min(realTick(this.run, now), this.endTick)
  }

  /** 次の tick までの割合。等速で動いているときの補間に使う。 */
  alpha(now: number): number {
    if (this.catchingUp || this.done) return 1
    const exact = ((now - this.run.startedAt) / 1000) * TICK_RATE
    return Math.min(1, Math.max(0, exact - this.sim.tick))
  }

  /**
   * 1 フレーム進める。進めた tick 数を返す。
   * each は 1 tick ごとに呼ばれ、描画側が火の軌跡を記録するのに使う。
   */
  advance(now: number, dt: number, each?: (index: number, count: number) => void): number {
    if (this.done) return 0
    const behind = this.goal(now) - this.tick
    if (!this.catchingUp) {
      if (behind < CATCH_UP_FROM) {
        this.speed = 1
        return this.stepTo(this.goal(now), each)
      }
      this.catchingUp = true
      this.speed = 1
      this.top = Math.max(TICK_RATE * 2, behind / showSeconds(behind))
    }
    if (this.hold > 0) {
      this.hold -= dt * this.boost
      return 0
    }
    if (behind <= 1) {
      this.catchingUp = false
      this.speed = 1
      return this.stepTo(this.goal(now), each)
    }
    const chase = Math.max(MIN_CHASE, (behind / EASE_SECONDS) * this.boost)
    const want = Math.min(this.top * this.boost, TICK_RATE + chase)
    const rate = this.speed * TICK_RATE
    // 動き出しは滑らかに速め、追いつくときの減速はそのまま従う
    const next = want < rate ? want : rate + (want - rate) * (1 - Math.exp(-dt * 2.2))
    this.speed = next / TICK_RATE
    this.tick = Math.min(this.goal(now), this.tick + next * dt)
    const before = this.sim.floor
    const phase = this.sim.phase
    const steps = this.stepTo(Math.floor(this.tick), each, true)
    if (this.sim.phase === 'stairs' && (phase !== 'stairs' || this.sim.floor !== before)) {
      this.hold = HOLD_SECONDS
    }
    return steps
  }

  /** 早送りを省いて、いまの時点まで一気に進める */
  skip(now: number): void {
    const goal = this.goal(now)
    while (this.sim.tick < goal && !this.sim.outcome) this.sim.step()
    this.tick = this.sim.tick
    this.catchingUp = false
    this.hold = 0
    this.speed = 1
  }

  private stepTo(
    goal: number,
    each?: (index: number, count: number) => void,
    watch = false,
  ): number {
    const { sim } = this
    const count = goal - sim.tick
    let n = 0
    while (sim.tick < goal && !sim.outcome) {
      const digging = sim.phase === 'dig'
      sim.step()
      each?.(n, count)
      n++
      // 層を突破した瞬間で止め、突破の演出を見せる
      if (watch && digging && sim.phase === 'stairs') break
    }
    // 端数を捨てると早送りが追いつけなくなるので、最後まで進めたときは残しておく
    if (!watch || sim.tick < goal) this.tick = sim.tick
    return n
  }
}
