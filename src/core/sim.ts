import { B, BLOCKS } from './blocks.ts'
import { BOSSES, type BossDef } from './bosses.ts'
import { DIRS } from './builder.ts'
import {
  ATK_GROWTH,
  FLAMES,
  flameAtk,
  LANTERNS,
  lanternCapacity,
  LIGHT_GROWTH,
  type ToolId,
} from './gear.ts'
import { type LootItem, rollChest, rollGear, shardUnit } from './loot.ts'
import { mixSeed, powInt, Rng } from './rng.ts'
import { buildFloor, depthOf, type StageDef, STAGES } from './stages.ts'
import {
  type FloorStats,
  type LogEntry,
  LOSS_CAUSES,
  type LossCause,
  NO_EVENTS,
  type Outcome,
  type RunConfig,
  type SimEvents,
} from './types.ts'

/**
 * 計算のルールを変えたら増やす。
 * 進行中の挑戦は途中経過を保存せず、出発時の条件から計算し直すので、
 * ルールが変わると別の結果になる。番号が違う挑戦は、取り消して装備を返す。
 */
export const RULES_VERSION = 1

/** 1 秒あたりの計算回数。実時間 1 秒が 60 tick に対応する。 */
export const TICK_RATE = 60
/** 層を突破してから次の層に入るまでの間 */
export const STAIRS_TICKS = 210

const MAX_BALLS = 256
/** 分かれた火の攻撃力と、触れたときに失う灯りの倍率 */
const CHILD_ATK = 0.6
const SPLIT_FLAME_CHILD_ATK = 0.9
const CHILD_HURT = 0.4
/** 1 回に進める距離の上限。これより速い火は、1 tick を分けて動かす。 */
const MAX_STRIDE = 0.34
/** 跳ね返るたびに加える角度の揺らぎ(ラジアン) */
const JITTER = 0.3
/** 縦か横にまっすぐ往復し続けないための、各軸の最小成分 */
const MIN_AXIS = 0.17
/** 外壁で跳ね返るとき、残っているブロックの方へ向かう確率と、探すマスの数。2 つ目は導きの笛がある場合。 */
const WALL_AIM = [0.6, 0.75] as const
const WALL_AIM_TRIES = [6, 40] as const
/**
 * 封印石を砕けない時間が続くほど、封印石のほうから火を強く呼ぶようになる。その強さが最大になるまでの時間。
 * 運だけで同じ場所を何十分も迷い、浅い層で失敗することを防ぐ。
 */
const CALL_TICKS = 3 * 60 * TICK_RATE
/** 抜け穴を通ったあと、次の抜け穴に入れるようになるまでの時間。2 つ目は、封印石に強く呼ばれているとき。 */
const PORTAL_REST = [90, 20 * TICK_RATE] as const
/**
 * 火勢。火が 1 つだけのときに、この数のブロックを壊すと、火が分かれて一時的に増える。
 * 分かれているあいだも溜まるようにすると、分裂が分裂を呼んで層が一瞬で終わる。
 */
export const VIGOR_GOAL = 32
const VIGOR_SPLIT = 3
const VIGOR_SECONDS = 9
/** 深い層ほど闇が濃く、灯りを多く失う。最初の層での倍率と、最後の層までに増える量。 */
const DARK_BASE = 0.55
const DARK_GROWTH = 0.9
/** 同じ層にこれより長く留まると、闇が濃くなって灯りの減りが速くなる */
const DEEP_DARK_TICKS = 15 * 60 * TICK_RATE
/** 闇が濃くなり始めてから、灯りの減りが 1 倍分だけ増えるまでの時間 */
const DEEP_DARK_PACE = 8 * 60 * TICK_RATE
/** 1 つの蔦が生え直せる回数。上限がないと、壊す速さと釣り合って層が終わらなくなる。 */
const MAX_REGROW = 2

const CAUSE = Object.fromEntries(LOSS_CAUSES.map((c, i) => [c, i])) as Record<LossCause, number>

export interface BossState {
  def: BossDef
  x: number
  y: number
  w: number
  h: number
  hp: number
  maxHp: number
  /** 次に力を使うまでの残り(1/4 秒単位) */
  timer: number
  /** 鋼面の番人が口を開けているか */
  open: boolean
  acts: number
  /** 燃えている残り時間(1/4 秒単位) */
  burn: number
}

/** 装備と道具から求めた、挑戦中は変わらない値 */
function deriveStats(cfg: RunConfig) {
  const f = FLAMES[cfg.flame.id]
  const l = LANTERNS[cfg.lantern.id]
  const has = (id: ToolId) => cfg.tools.includes(id)
  return {
    atk: flameAtk(cfg.flame.id, cfg.flame.plus),
    speed: f.speed * (has('wind') ? 1.15 : 1),
    radius: f.radius,
    pierce: f.pierce ?? null,
    split: f.split ?? null,
    childAtk: f.split ? SPLIT_FLAME_CHILD_ATK : CHILD_ATK,
    burst: f.burst ?? null,
    bolt: f.bolt ?? null,
    homing: f.homing ?? 0,
    burn: f.burn ?? null,
    armorMul: has('whet') ? 0.4 : 1,
    capacity: lanternCapacity(cfg.lantern.id, cfg.lantern.plus),
    drain: l.drain,
    contact: l.contact * (has('glove') ? 0.5 : 1),
    poison: l.poison * (has('incense') ? 0.3 : 1),
    rest: l.rest,
    harvest: l.harvest * powInt(LIGHT_GROWTH, cfg.lantern.plus),
    luck: l.luck + (has('bell') ? 0.6 : 0),
    bomb: has('bomb'),
    seed: has('seed'),
    whistle: has('whistle'),
    wine: has('wine'),
  }
}

/**
 * 1 回の挑戦を計算する。
 *
 * 同じ RunConfig から始めて同じ回数だけ step を呼べば、必ず同じ状態になる。
 * 時計や Math.random は使わず、乱数は層ごとにシードから作った Rng だけから取る。
 * 描画側は状態を読むだけにして、書き換えてはならない。
 */
export class Sim {
  readonly cfg: RunConfig
  readonly stage: StageDef
  readonly stats: ReturnType<typeof deriveStats>
  readonly target: number
  events: SimEvents = NO_EVENTS
  /** 灯りが 0 になったら失敗とするか。false なら、灯りを負の値にして計算を続ける。 */
  canFail = true

  tick = 0
  floor = 0
  floorTick = 0
  phase: 'dig' | 'stairs' | 'done' = 'dig'
  outcome: Outcome | null = null
  failCause: LossCause | null = null
  light: number
  poisonTicks = 0

  // 盤面
  readonly w: number
  readonly h: number
  kind: Uint8Array
  hp: Float64Array
  maxHp: Float64Array
  burning: Uint8Array
  bosses: BossState[] = []
  /** 突破の条件になるブロックの、はじめの数と残りの数 */
  total = 0
  alive = 0
  seals = 0
  sealsTotal = 0
  /** 火勢の溜まり具合。VIGOR_GOAL に届くと火が分かれる。 */
  vigor = 0

  // 火。0 番が本体で、ほかは一時的に分かれた火。
  balls = 0
  readonly bx = new Float64Array(MAX_BALLS)
  readonly by = new Float64Array(MAX_BALLS)
  readonly px = new Float64Array(MAX_BALLS)
  readonly py = new Float64Array(MAX_BALLS)
  readonly dx = new Float64Array(MAX_BALLS)
  readonly dy = new Float64Array(MAX_BALLS)
  readonly life = new Int32Array(MAX_BALLS)
  readonly gen = new Uint8Array(MAX_BALLS)
  readonly hits = new Int32Array(MAX_BALLS)
  readonly slowUntil = new Int32Array(MAX_BALLS)
  readonly ready = new Int32Array(MAX_BALLS)
  readonly aim = new Int32Array(MAX_BALLS)
  readonly noPortal = new Int32Array(MAX_BALLS)
  /** 最後にブロックへ当たった時点(層に入ってからの tick) */
  readonly hitAt = new Int32Array(MAX_BALLS)
  private readonly ballInts = [
    this.life,
    this.hits,
    this.slowUntil,
    this.ready,
    this.aim,
    this.noPortal,
    this.hitAt,
  ]
  private readonly ballFloats = [this.bx, this.by, this.px, this.py, this.dx, this.dy]

  // 挑戦全体の記録
  loot: LootItem[] = []
  log: LogEntry[] = []
  history: FloorStats[] = []
  spent: ToolId[] = []
  cur: FloorStats = newFloorStats(0)

  private rng = new Rng(0)
  private lootRng = new Rng(0)
  private lost = new Float64Array(LOSS_CAUSES.length)
  private stairsEnd = 0
  private burnList: number[] = []
  private gone: number[] = []
  private readonly regrown: Uint8Array
  private fuses: { cell: number; at: number; kind: number }[] = []
  private shades: { cell: number; next: number }[] = []
  private portals: number[] = []
  /** 各マスから、いちばん近い封印石までの歩数。封印石のある層だけで使う。 */
  private flow: Int16Array | null = null
  /** 最後に封印石を砕いた時点(層に入ってからの tick) */
  private sealAt = 0
  private warned = false
  private bossFloor = false
  private readonly candidates = new Int32Array(256)
  private readonly risky = new Int32Array(256)

  // 層ごとに決まる倍率
  private hpScale = 1
  private armorScale = 1
  private lightScale = 1
  private drainPerTick = 0
  private atkNow = 1

  constructor(cfg: RunConfig) {
    this.cfg = cfg
    this.stage = STAGES[cfg.stage]
    this.target = Math.min(cfg.target, this.stage.floors)
    this.stats = deriveStats(cfg)
    this.w = this.stage.w
    this.h = this.stage.h
    const n = this.w * this.h
    this.kind = new Uint8Array(n)
    this.hp = new Float64Array(n)
    this.maxHp = new Float64Array(n)
    this.burning = new Uint8Array(n)
    this.regrown = new Uint8Array(n)
    this.light = this.stats.capacity
    this.enterFloor(1)
  }

  /** 灯りの残りの割合 */
  get lightRatio(): number {
    return Math.max(0, this.light / this.stats.capacity)
  }

  /** この層の突破までの進み具合。0〜1。挑戦が終わったあとは、終わった時点の値を返す。 */
  get progress(): number {
    if (this.isCleared()) return 1
    if (this.bosses.length > 0) {
      let hp = 0
      let max = 0
      for (const b of this.bosses) {
        hp += Math.max(0, b.hp)
        max += b.maxHp
      }
      return 1 - hp / max
    }
    if (this.sealsTotal > 0) return 1 - this.seals / this.sealsTotal
    const need = this.total * this.stage.clear
    return Math.min(1, (this.total - this.alive) / need)
  }

  step(): void {
    if (this.outcome) return
    this.tick++
    if (this.phase === 'stairs') {
      if (this.tick >= this.stairsEnd) this.enterFloor(this.floor + 1)
      return
    }
    this.floorTick++
    this.drainLight()
    if (this.outcome) return
    if (this.fuses.length > 0) this.burnFuses()
    this.scheduledTools()
    this.moveBalls()
    if (this.floorTick % 15 === 0) this.quarterSecond()
    this.cur.ticks = this.floorTick
    if (this.isCleared()) this.clearFloor()
    else if (this.light <= 0 && this.canFail) this.finish('fail')
  }

  /** 途中であきらめる */
  retire(): void {
    if (!this.outcome) this.finish('retire')
  }

  // ---------------------------------------------------------------- 層の出入り

  private enterFloor(floor: number): void {
    const { stage, cfg } = this
    this.floor = floor
    this.floorTick = 0
    this.phase = 'dig'
    this.rng = new Rng(mixSeed(cfg.seed, stage.no, floor, 2))
    this.lootRng = new Rng(mixSeed(cfg.seed, stage.no, floor, 3))
    this.cur = newFloorStats(floor)
    this.lost.fill(0)

    const t = stage.tuning
    this.hpScale = t.hp * powInt(ATK_GROWTH, stage.power) * (1 + t.growth * (floor - 1))
    this.armorScale = powInt(ATK_GROWTH, stage.power)
    this.lightScale =
      powInt(LIGHT_GROWTH, stage.power) * (DARK_BASE + DARK_GROWTH * depthOf(stage, floor))
    this.drainPerTick = (t.drain * this.lightScale * this.stats.drain) / TICK_RATE
    this.atkNow = this.stats.atk
    if (this.stats.wine && floor === this.target) {
      this.atkNow *= 2
      this.drainPerTick *= 1.5
      this.events.tool('wine')
    }

    const b = buildFloor(stage, floor, cfg.seed)
    this.kind.set(b.cells)
    this.burning.fill(0)
    this.regrown.fill(0)
    this.burnList = []
    this.gone = []
    this.fuses = []
    this.shades = []
    this.portals = []
    this.total = 0
    this.seals = 0
    for (let c = 0; c < this.kind.length; c++) {
      const k = this.kind[c]!
      const def = BLOCKS[k]!
      const hp = k === B.empty ? 0 : this.rng.range(def.hp[0], def.hp[1]) * this.hpScale
      this.hp[c] = hp
      this.maxHp[c] = hp
      this.cur.kinds |= 1 << k
      if (def.counted) this.total++
      if (k === B.shade) this.shades.push({ cell: c, next: this.rng.between(60, 180) })
      else if (k === B.portal) this.portals.push(c)
      else if (k === B.seal) this.seals++
    }
    this.alive = this.total
    this.sealsTotal = stage.goal === 'seals' ? this.seals : 0
    this.bosses = b.bosses.map((p) => {
      const def = BOSSES[p.id]
      const hp = def.hp * this.hpScale * t.boss
      return {
        def,
        x: p.x,
        y: p.y,
        w: p.w,
        h: p.h,
        hp,
        maxHp: hp,
        timer: def.period * 4,
        open: false,
        acts: 0,
        burn: 0,
      }
    })
    this.bossFloor = this.bosses.length > 0
    this.cur.boss = b.bosses[0]?.id ?? null
    this.flow = null
    this.sealAt = 0
    if (this.sealsTotal > 0) this.updateFlow()

    this.vigor = 0
    this.balls = 0
    const down = b.start.y < this.h / 2 ? 1 : -1
    this.spawnBall(b.start.x, b.start.y, this.rng.range(-0.8, 0.8), down, -1, 0)
    this.warned = false
    this.log.push({ t: this.tick, k: 'floor', floor })
    for (const boss of this.bosses) this.log.push({ t: this.tick, k: 'boss', id: boss.def.id })
    this.events.floorStart(floor)
  }

  private isCleared(): boolean {
    if (this.bossFloor) return this.bosses.length === 0
    if (this.sealsTotal > 0) return this.seals === 0
    return this.alive <= this.total * (1 - this.stage.clear)
  }

  private closeFloorStats(): void {
    const { cur } = this
    for (const cause of LOSS_CAUSES) cur.lost[cause] = this.lost[CAUSE[cause]]!
    cur.lightLeft = this.lightRatio
    this.history.push(cur)
  }

  private clearFloor(): void {
    this.closeFloorStats()
    this.log.push({ t: this.tick, k: 'clear', floor: this.floor })
    const { stage } = this
    const shards = Math.round(shardUnit(stage.power) * (0.8 + this.floor * 0.1))
    this.loot.push({ type: 'shard', n: shards })
    this.events.floorClear(this.floor)
    if (this.floor >= this.target) {
      // 目標の層まで進めば、必ず装備が 1 つ手に入る
      this.gain(rollGear(stage, this.floor, this.lootRng), this.bx[0]!, this.by[0]!)
      this.finish('success')
      return
    }
    const cursed = stage.curseFrom > 0 && this.floor >= stage.curseFrom
    const rest = (stage.tuning.rest + this.stats.rest) * (cursed ? 0.5 : 1)
    // 休憩がまったくないステージでは、焚き火のランタンでも少ししか休めない
    const amount = stage.tuning.rest === 0 ? this.stats.rest * 0.08 : rest
    this.heal(amount * this.stats.capacity, this.bx[0]!, this.by[0]!)
    this.poisonTicks = 0
    this.phase = 'stairs'
    this.stairsEnd = this.tick + STAIRS_TICKS
  }

  private finish(outcome: Outcome): void {
    if (outcome !== 'success' && this.phase === 'dig') this.closeFloorStats()
    if (outcome === 'fail' || outcome === 'escape') {
      let worst: LossCause = 'time'
      const sum = (c: LossCause) => this.history.reduce((n, f) => n + f.lost[c], 0)
      for (const c of LOSS_CAUSES) if (sum(c) > sum(worst)) worst = c
      this.failCause = worst
    }
    if (outcome === 'fail') this.light = 0
    this.phase = 'done'
    this.outcome = outcome
    this.log.push({ t: this.tick, k: 'end', outcome, cause: this.failCause })
    this.events.end(outcome)
  }

  // ---------------------------------------------------------------- 灯り

  private drainLight(): void {
    let d = this.drainPerTick
    if (this.floorTick > DEEP_DARK_TICKS) {
      d *= 1 + (this.floorTick - DEEP_DARK_TICKS) / DEEP_DARK_PACE
    }
    this.light -= d
    this.lost[0]! += d
    if (this.poisonTicks > 0) {
      this.poisonTicks--
      const p = (0.16 * this.lightScale * this.stage.tuning.hazard * this.stats.poison) / TICK_RATE
      this.light -= p
      this.lost[1]! += p
    }
    this.watchLight()
  }

  /** 灯りが少なくなったときに働く道具を使う */
  private watchLight(): void {
    const cap = this.stats.capacity
    if (this.light >= cap * 0.3) return
    if (this.unused('oil')) {
      this.useTool('oil')
      this.heal(cap * 0.5, this.bx[0]!, this.by[0]!)
      return
    }
    if (!this.warned && this.light < cap * 0.2) {
      this.warned = true
      this.log.push({ t: this.tick, k: 'danger' })
    }
    if (this.light < cap * 0.08 && this.unused('feather')) {
      this.useTool('feather')
      this.finish('escape')
    }
  }

  /** 1 度だけ働く道具を持っていて、まだ使っていないか */
  private unused(id: ToolId): boolean {
    return this.cfg.tools.includes(id) && !this.spent.includes(id)
  }

  private useTool(id: ToolId): void {
    this.spent.push(id)
    this.log.push({ t: this.tick, k: 'tool', id })
    this.events.tool(id)
  }

  private hurt(cause: LossCause, amount: number, x: number, y: number): void {
    if (amount <= 0) return
    const n = amount * this.lightScale * this.stage.tuning.hazard
    this.light -= n
    this.lost[CAUSE[cause]]! += n
    this.events.hurt(cause, n, x, y)
  }

  private heal(amount: number, x: number, y: number): void {
    const n = Math.min(amount, this.stats.capacity - this.light)
    if (n <= 0) return
    this.light += n
    this.cur.healed += n
    this.events.heal(n, x, y)
  }

  // ---------------------------------------------------------------- 火の動き

  private spawnBall(
    x: number,
    y: number,
    dx: number,
    dy: number,
    life: number,
    gen: number,
  ): number {
    if (this.balls >= MAX_BALLS) return -1
    const i = this.balls++
    const len = Math.sqrt(dx * dx + dy * dy) || 1
    this.bx[i] = this.px[i] = x
    this.by[i] = this.py[i] = y
    this.dx[i] = dx / len
    this.dy[i] = dy / len
    this.life[i] = life
    this.gen[i] = gen
    this.hits[i] = 0
    this.slowUntil[i] = 0
    this.ready[i] = 0
    this.aim[i] = -1
    this.noPortal[i] = 0
    this.hitAt[i] = this.floorTick
    if (this.balls > this.cur.peakBalls) this.cur.peakBalls = this.balls
    return i
  }

  /** 火を count 個に分ける。分かれた火は seconds 秒で消える。 */
  private splitAt(x: number, y: number, count: number, seconds: number, gen: number): void {
    let made = 0
    for (let n = 0; n < count; n++) {
      const dx = this.rng.range(-1, 1)
      const dy = this.rng.range(-1, 1)
      const life = Math.round(seconds * TICK_RATE * this.rng.range(0.85, 1.15))
      if (this.spawnBall(x, y, dx, dy, life, gen) >= 0) made++
    }
    if (made > 0) this.events.split(x, y, made)
  }

  private moveBalls(): void {
    const { bx, by, px, py, life, stats } = this
    const n = this.balls
    const base = stats.speed / TICK_RATE
    for (let i = 0; i < n; i++) {
      px[i] = bx[i]!
      py[i] = by[i]!
      // 番人は大きく、少し曲げるだけで当て続けられるので、曲がる力を弱める
      if (stats.homing > 0) this.steer(i, stats.homing * (this.bosses.length > 0 ? 0.7 : 1))
      const len = this.slowUntil[i]! > this.floorTick ? base * 0.55 : base
      const parts = len > MAX_STRIDE ? Math.ceil(len / MAX_STRIDE) : 1
      const stride = len / parts
      for (let k = 0; k < parts; k++) {
        this.moveX(i, stride)
        this.moveY(i, stride)
      }
    }
    for (let i = this.balls - 1; i > 0; i--) {
      if (life[i]! > 0 && --life[i]! === 0) this.removeBall(i)
    }
  }

  private removeBall(i: number): void {
    const j = --this.balls
    if (i === j) return
    for (const a of this.ballFloats) a[i] = a[j]!
    for (const a of this.ballInts) a[i] = a[j]!
    this.gen[i] = this.gen[j]!
  }

  private moveX(i: number, stride: number): void {
    const { w, h, kind, bx, by, dx } = this
    const r = this.stats.radius
    const x = bx[i]!
    const y = by[i]!
    const d = dx[i]!
    const nx = x + d * stride
    const lead = d > 0 ? nx + r : nx - r
    if (lead < 0 || lead >= w) {
      dx[i] = -d
      this.leaveWall(i)
      this.events.bounce(d > 0 ? w : 0, y)
      return
    }
    const cx = lead | 0
    const row = y | 0
    let c = row * w + cx
    if (kind[c] === 0) {
      const lo = (y - r * 0.9) | 0
      const hi = (y + r * 0.9) | 0
      if (lo !== row && kind[lo * w + cx] !== 0) c = lo * w + cx
      else if (hi !== row && hi < h && kind[hi * w + cx] !== 0) c = hi * w + cx
      else {
        bx[i] = nx
        return
      }
    }
    if (this.strike(c, i)) {
      bx[i] = nx
      return
    }
    // 瞬間移動した直後は、跳ね返らせない
    if (bx[i] !== x || by[i] !== y) return
    bx[i] = d > 0 ? Math.max(x, cx - r - 0.001) : Math.min(x, cx + 1 + r + 0.001)
    dx[i] = -d
    if (kind[c] === B.wall) this.leaveWall(i)
    else this.turn(i, JITTER)
  }

  private moveY(i: number, stride: number): void {
    const { w, h, kind, bx, by, dy } = this
    const r = this.stats.radius
    const x = bx[i]!
    const y = by[i]!
    const d = dy[i]!
    const ny = y + d * stride
    const lead = d > 0 ? ny + r : ny - r
    if (lead < 0 || lead >= h) {
      dy[i] = -d
      this.leaveWall(i)
      this.events.bounce(x, d > 0 ? h : 0)
      return
    }
    const cy = lead | 0
    const col = x | 0
    let c = cy * w + col
    if (kind[c] === 0) {
      const lo = (x - r * 0.9) | 0
      const hi = (x + r * 0.9) | 0
      if (lo !== col && kind[cy * w + lo] !== 0) c = cy * w + lo
      else if (hi !== col && hi < w && kind[cy * w + hi] !== 0) c = cy * w + hi
      else {
        by[i] = ny
        return
      }
    }
    if (this.strike(c, i)) {
      by[i] = ny
      return
    }
    if (bx[i] !== x || by[i] !== y) return
    by[i] = d > 0 ? Math.max(y, cy - r - 0.001) : Math.min(y, cy + 1 + r + 0.001)
    dy[i] = -d
    if (kind[c] === B.wall) this.leaveWall(i)
    else this.turn(i, JITTER)
  }

  /** 向きを少しだけ揺らし、縦や横にまっすぐ往復する向きを避ける */
  private turn(i: number, amount: number): void {
    const a = (this.rng.next() - 0.5) * amount
    const ox = this.dx[i]!
    const oy = this.dy[i]!
    let x = ox - a * oy
    let y = oy + a * ox
    if (x > -MIN_AXIS && x < MIN_AXIS) x = ox < 0 ? -MIN_AXIS : MIN_AXIS
    if (y > -MIN_AXIS && y < MIN_AXIS) y = oy < 0 ? -MIN_AXIS : MIN_AXIS
    const inv = 1 / Math.sqrt(x * x + y * y)
    this.dx[i] = x * inv
    this.dy[i] = y * inv
  }

  /**
   * 壊れない壁で跳ね返ったあとの向きを決める。
   * 普通に反射するだけだと、空洞が広がるほど何にも当たらない時間が長くなる。
   * 無作為に選んだマスにブロックがあればそちらへ向かわせ、間延びを抑える。
   * 迷宮では、代わりに封印石への道のりに沿って向かわせる。
   */
  private leaveWall(i: number): void {
    const { rng, kind, w } = this
    const guided = this.stats.whistle ? 1 : 0
    const call = this.sealCall()
    if (rng.chance(WALL_AIM[guided] + (0.95 - WALL_AIM[guided]) * call)) {
      const boss = this.bosses[0]
      let to = !this.flow ? -1 : this.seenFlow(i, (guided ? 4 : 3) + Math.round(call * 5))
      if (boss && rng.chance(0.5)) {
        to = (boss.y + rng.int(boss.h)) * w + boss.x + rng.int(boss.w)
      }
      for (let t = 0; to < 0 && t < WALL_AIM_TRIES[guided]; t++) {
        const c = rng.int(kind.length)
        if (breakable(kind[c]!)) to = c
      }
      if (to >= 0) {
        this.dx[i] = (to % w) + 0.5 - this.bx[i]!
        this.dy[i] = Math.floor(to / w) + 0.5 - this.by[i]!
        const inv = 1 / (Math.sqrt(this.dx[i]! ** 2 + this.dy[i]! ** 2) + 1e-9)
        this.dx[i]! *= inv
        this.dy[i]! *= inv
      }
    }
    this.turn(i, JITTER * 0.4)
  }

  /** 封印石が火を呼ぶ強さ。0〜1 */
  private sealCall(): number {
    return this.flow ? Math.min(1, (this.floorTick - this.sealAt) / CALL_TICKS) : 0
  }

  /** 近くの目標へ曲げる */
  private steer(i: number, strength: number): void {
    if (((this.floorTick + i) & 7) === 0 || this.aim[i] === -1) {
      const near = this.flow && this.shades.length === 0 ? this.seenFlow(i, 4) : -1
      this.aim[i] = near >= 0 ? near : this.nearest(this.bx[i]!, this.by[i]!)
    }
    const t = this.aim[i]!
    if (t < 0) return
    // 曲がる強さが一定だと、目標の周りを回り続けることがある。当たらない時間が長いほど強く曲げる。
    const wait = (this.floorTick - this.hitAt[i]!) / TICK_RATE
    const pull = Math.min(0.8, strength * (1 + wait * wait))
    const tx = (t % this.w) + 0.5 - this.bx[i]!
    const ty = Math.floor(t / this.w) + 0.5 - this.by[i]!
    const inv = pull / (Math.sqrt(tx * tx + ty * ty) + 1e-6)
    const x = this.dx[i]! + tx * inv
    const y = this.dy[i]! + ty * inv
    const len = Math.sqrt(x * x + y * y)
    if (len < 1e-6) return
    this.dx[i] = x / len
    this.dy[i] = y / len
  }

  /** 封印石までの歩数を、全マスについて求め直す */
  private updateFlow(): void {
    const { w, h, kind } = this
    const flow = new Int16Array(w * h).fill(-1)
    const queue: number[] = []
    for (let c = 0; c < kind.length; c++) {
      if (kind[c] !== B.seal) continue
      flow[c] = 0
      queue.push(c)
    }
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q]!
      const x = c % w
      const y = Math.floor(c / w)
      for (const [dx, dy] of DIRS) {
        const xx = x + dx
        const yy = y + dy
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
        const n = yy * w + xx
        if (flow[n] !== -1 || kind[n] === B.wall || kind[n] === B.portal) continue
        flow[n] = flow[c]! + 1
        queue.push(n)
      }
    }
    this.flow = flow
  }

  /** 封印石への道のりを steps 歩だけ進んだ先のマス */
  private alongFlow(i: number, steps: number): number {
    const { w, h } = this
    const flow = this.flow!
    let c = Math.floor(this.by[i]!) * w + Math.floor(this.bx[i]!)
    if (flow[c]! < 0) return -1
    for (let s = 0; s < steps && flow[c]! > 0; s++) {
      const x = c % w
      const y = Math.floor(c / w)
      for (const [dx, dy] of DIRS) {
        const xx = x + dx
        const yy = y + dy
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
        const n = yy * w + xx
        if (flow[n]! >= 0 && flow[n]! < flow[c]!) {
          c = n
          break
        }
      }
    }
    return c
  }

  /** 封印石への道のりを reach 歩まで進んだうち、壁に遮られずに見通せる、いちばん先のマス */
  private seenFlow(i: number, reach: number): number {
    let best = -1
    for (let steps = 1; steps <= reach; steps++) {
      const c = this.alongFlow(i, steps)
      if (c < 0 || !this.sees(this.bx[i]!, this.by[i]!, c)) break
      best = c
    }
    return best
  }

  /** 点 (x, y) からマス c の中心まで、壁がないか */
  private sees(x: number, y: number, c: number): boolean {
    const { w, kind } = this
    const dx = (c % w) + 0.5 - x
    const dy = Math.floor(c / w) + 0.5 - y
    const n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 3)
    for (let k = 1; k <= n; k++) {
      const cx = Math.floor(x + (dx * k) / n)
      const cy = Math.floor(y + (dy * k) / n)
      if (kind[cy * w + cx] === B.wall) return false
    }
    return true
  }

  /** 目標にするマス。番人、影、封印石、近くのブロックの順に優先する。 */
  private nearest(x: number, y: number): number {
    const { w, h, kind } = this
    const boss = this.bosses[0]
    if (boss) return Math.floor(boss.y + boss.h / 2) * w + Math.floor(boss.x + boss.w / 2)
    let best = -1
    let bd = Infinity
    if (this.sealsTotal > 0 || this.shades.length > 0) {
      const wanted = this.shades.length > 0 ? B.shade : B.seal
      for (let c = 0; c < kind.length; c++) {
        if (kind[c] !== wanted) continue
        const ex = (c % w) + 0.5 - x
        const ey = Math.floor(c / w) + 0.5 - y
        const d = ex * ex + ey * ey
        if (d < bd) {
          bd = d
          best = c
        }
      }
      if (best >= 0) return best
    }
    const cx = x | 0
    const cy = y | 0
    const reach = Math.max(w, h)
    for (let r = 1; r < reach; r++) {
      if (best >= 0 && (r - 1) * (r - 1) > bd) break
      for (let yy = cy - r; yy <= cy + r; yy++) {
        if (yy < 0 || yy >= h) continue
        const edge = yy === cy - r || yy === cy + r
        for (let xx = cx - r; xx <= cx + r; xx += edge ? 1 : r * 2) {
          if (xx < 0 || xx >= w) continue
          const c = yy * w + xx
          if (!breakable(kind[c]!)) continue
          const ex = xx + 0.5 - x
          const ey = yy + 0.5 - y
          const d = ex * ex + ey * ey
          if (d < bd) {
            bd = d
            best = c
          }
        }
      }
    }
    return best
  }

  // ---------------------------------------------------------------- 衝突と破壊

  /** 火 i がマス c に当たった。通り抜けるなら true を返す。 */
  private strike(c: number, i: number): boolean {
    const { w, stats, events } = this
    const k = this.kind[c]!
    const x = this.bx[i]!
    const y = this.by[i]!
    if (k === B.wall) {
      events.bounce(x, y)
      return false
    }
    if (k === B.portal) return this.teleport(c, i)

    const child = this.gen[i]! > 0
    const def = BLOCKS[k]!
    this.cur.hits++
    this.hitAt[i] = this.floorTick
    if (def.contact > 0) {
      this.hurt('thorn', def.contact * stats.contact * (child ? CHILD_HURT : 1), x, y)
    }
    if (def.poison > 0 && stats.poison > 0) {
      const add = def.poison * TICK_RATE * (child ? CHILD_HURT : 1)
      this.poisonTicks = Math.min(this.poisonTicks + add, 40 * TICK_RATE)
    }
    if (k === B.ice) this.slowUntil[i] = this.floorTick + 90

    const raw = this.atkNow * (child ? stats.childAtk : 1)
    let armor = def.armor * this.armorScale
    let boss: BossState | null = null
    if (k === B.boss) {
      boss = this.bossAt(c)
      if (!boss) return false
      armor = boss.def.armor * this.armorScale
      if (boss.def.id === 'steel') armor = boss.open ? 0 : armor * 1.6
      if (boss.def.contact > 0) {
        this.hurt('boss', boss.def.contact * stats.contact * (child ? CHILD_HURT : 1), x, y)
      }
    }
    const dmg = Math.max(raw * 0.06, raw - armor * stats.armorMul)
    if (dmg < raw * 0.4) {
      this.cur.deflected++
      events.deflect(x, y)
    } else {
      events.hit(c, x, y, k, dmg)
    }
    // 貫きの火は、番人にも深く刺さる。後ろへ抜けないぶん、効き目は 1 マス先への一撃だけにする。
    if (boss) this.damageBoss(boss, dmg * (1 + (stats.pierce?.[1] ?? 0)))
    else this.damage(c, dmg)
    if (stats.pierce && !boss) this.skewer(c, i, raw)

    if (stats.burst && ++this.hits[i]! >= stats.burst.every) {
      this.hits[i] = 0
      this.explode(x, y, stats.burst.radius, raw * stats.burst.power, B.empty)
    }
    if (stats.bolt && this.floorTick >= this.ready[i]!) this.castBolt(c, i, raw)
    if (stats.burn && boss) boss.burn = stats.burn.seconds * 4
    else if (stats.burn && this.kind[c] !== B.empty) this.ignite(c)
    if (stats.split && !boss && this.kind[c] === B.empty) {
      const chance = stats.split.chance / (1 + this.gen[i]!)
      if (this.rng.chance(chance)) {
        const cx = (c % w) + 0.5
        const cy = Math.floor(c / w) + 0.5
        this.splitAt(cx, cy, 1, stats.split.life, this.gen[i]! + 1)
      }
    }
    return stats.pierce !== null && this.kind[c] === B.empty
  }

  /** 当たったマスの後ろに並ぶブロックへ、貫いた分のダメージを与える */
  private skewer(c: number, i: number, raw: number): void {
    const { w, h, kind, stats } = this
    const x = (c % w) + 0.5
    const y = Math.floor(c / w) + 0.5
    for (const [n, share] of stats.pierce!.entries()) {
      const xx = Math.floor(x + this.dx[i]! * (n + 1) * 1.2)
      const yy = Math.floor(y + this.dy[i]! * (n + 1) * 1.2)
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) return
      const to = yy * w + xx
      const k = kind[to]!
      if (k === B.wall || k === B.boss || k === B.portal) return
      if (k === B.empty) continue
      const power = raw * share
      const armor = BLOCKS[k]!.armor * this.armorScale * stats.armorMul
      const dmg = Math.max(power * 0.06, power - armor)
      this.events.hit(to, xx + 0.5, yy + 0.5, k, dmg)
      this.damage(to, dmg)
    }
  }

  private bossAt(c: number): BossState | null {
    const x = c % this.w
    const y = Math.floor(c / this.w)
    for (const b of this.bosses) {
      if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return b
    }
    return null
  }

  private damage(c: number, amount: number): void {
    const hp = this.hp[c]! - amount
    this.hp[c] = hp
    if (hp <= 0) this.destroy(c)
  }

  private damageBoss(b: BossState, amount: number): void {
    if (b.hp <= 0) return
    b.hp -= amount
    if (b.hp > 0) return
    b.hp = 0
    this.bosses = this.bosses.filter((o) => o !== b)
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) this.kind[y * this.w + x] = B.empty
    }
    this.log.push({ t: this.tick, k: 'bossDown', id: b.def.id })
    const x = b.x + b.w / 2
    const y = b.y + b.h / 2
    this.events.bossDown(b.def.id, x, y)
    this.dropChest(x, y)
    this.dropChest(x, y)
  }

  private destroy(c: number): void {
    const k = this.kind[c]!
    const { w, stats, events } = this
    const x = (c % w) + 0.5
    const y = Math.floor(c / w) + 0.5
    this.kind[c] = B.empty
    this.hp[c] = 0
    this.burning[c] = 0
    this.cur.destroyed++
    events.destroy(c, k)
    const def = BLOCKS[k]!
    if (def.counted) {
      this.alive--
      if (this.balls === 1 && ++this.vigor >= VIGOR_GOAL) {
        this.vigor = 0
        this.splitAt(this.bx[0]!, this.by[0]!, VIGOR_SPLIT, VIGOR_SECONDS, 1)
      }
      if (stats.harvest > 0) {
        this.light = Math.min(stats.capacity, this.light + stats.harvest)
        this.cur.healed += stats.harvest
      }
    }
    if (def.blast) this.fuses.push({ cell: c, at: this.floorTick + 7, kind: k })
    switch (k) {
      case B.vine:
        if (this.regrown[c]! < MAX_REGROW) this.gone.push(c)
        break
      case B.crystal:
        this.splitAt(x, y, 4, 9, 1)
        break
      case B.chest:
        this.dropChest(x, y)
        break
      case B.moss:
        this.heal(stats.capacity * 0.04, x, y)
        break
      case B.seal:
        this.seals--
        this.sealAt = this.floorTick
        if (this.seals > 0) this.updateFlow()
        break
      case B.shade:
        this.shades = this.shades.filter((s) => s.cell !== c)
        break
    }
  }

  private dropChest(x: number, y: number): void {
    const count = 1 + (this.lootRng.chance(this.stats.luck) ? 1 : 0)
    for (let n = 0; n < count; n++) {
      this.gain(rollChest(this.stage, this.floor, this.lootRng), x, y)
    }
  }

  private gain(item: LootItem, x: number, y: number): void {
    this.loot.push(item)
    this.log.push({ t: this.tick, k: 'loot', item })
    this.events.loot(item, x, y)
  }

  private burnFuses(): void {
    const now = this.floorTick
    const due = this.fuses.filter((f) => f.at <= now)
    if (due.length === 0) return
    this.fuses = this.fuses.filter((f) => f.at > now)
    for (const f of due) {
      const blast = BLOCKS[f.kind]!.blast!
      const x = (f.cell % this.w) + 0.5
      const y = Math.floor(f.cell / this.w) + 0.5
      this.explode(x, y, blast.radius, blast.power * this.hpScale, f.kind)
      if (blast.hurt > 0) this.blastHurt(x, y, blast.radius, blast.hurt)
    }
  }

  /** 爆風に巻き込まれた火のぶん、灯りを失う */
  private blastHurt(x: number, y: number, radius: number, amount: number): void {
    const r2 = (radius + 0.3) * (radius + 0.3)
    let share = 0
    for (let i = 0; i < this.balls; i++) {
      const ex = this.bx[i]! - x
      const ey = this.by[i]! - y
      if (ex * ex + ey * ey > r2) continue
      share = Math.max(share, i === 0 ? 1 : CHILD_HURT)
    }
    if (share > 0) this.hurt('blast', amount * share * this.stats.contact, x, y)
  }

  /** 爆発。装甲を無視して、範囲内のブロックすべてにダメージを与える。 */
  private explode(x: number, y: number, radius: number, power: number, kind: number): void {
    const { w, h } = this
    this.events.explode(x, y, radius, kind)
    const r2 = radius * radius
    let boss: BossState | null = null
    for (let yy = Math.max(0, Math.floor(y - radius)); yy <= Math.min(h - 1, y + radius); yy++) {
      for (let xx = Math.max(0, Math.floor(x - radius)); xx <= Math.min(w - 1, x + radius); xx++) {
        const ex = xx + 0.5 - x
        const ey = yy + 0.5 - y
        if (ex * ex + ey * ey > r2) continue
        const c = yy * w + xx
        const k = this.kind[c]!
        if (k === B.boss) boss ??= this.bossAt(c)
        else if (breakable(k)) this.damage(c, power)
      }
    }
    if (boss) this.damageBoss(boss, power * 1.5)
  }

  private castBolt(from: number, i: number, raw: number): void {
    const { w, h, kind, candidates, risky } = this
    const bolt = this.stats.bolt!
    this.ready[i] = this.floorTick + Math.round(bolt.cooldown * TICK_RATE)
    const x = this.bx[i]!
    const y = this.by[i]!
    const r = bolt.range
    let n = 0
    let m = 0
    for (let yy = Math.max(0, Math.floor(y - r)); yy <= Math.min(h - 1, y + r); yy++) {
      for (let xx = Math.max(0, Math.floor(x - r)); xx <= Math.min(w - 1, x + r); xx++) {
        const c = yy * w + xx
        const k = kind[c]!
        if (c === from || (!breakable(k) && k !== B.boss)) continue
        const ex = xx + 0.5 - x
        const ey = yy + 0.5 - y
        if (ex * ex + ey * ey > r * r) continue
        const def = BLOCKS[k]!
        if (def.contact > 0 || def.poison > 0) risky[m++] = c
        else candidates[n++] = c
      }
    }
    for (let t = 0; t < bolt.targets && n + m > 0; t++) {
      const list = m > 0 ? risky : candidates
      const last = m > 0 ? --m : --n
      const j = this.rng.int(last + 1)
      const c = list[j]!
      list[j] = list[last]!
      this.events.bolt(x, y, (c % w) + 0.5, Math.floor(c / w) + 0.5)
      if (kind[c] === B.boss) {
        const b = this.bossAt(c)
        if (b) this.damageBoss(b, raw * bolt.power)
      } else if (breakable(kind[c]!)) {
        this.damage(c, raw * bolt.power)
      }
    }
  }

  private teleport(c: number, i: number): boolean {
    const { w, h, kind } = this
    const pair = this.portals[this.portals.indexOf(c) ^ 1]
    if (pair === undefined || this.noPortal[i]! > this.floorTick) return false
    const px = pair % w
    const py = Math.floor(pair / w)
    const spots = DIRS.filter(([dx, dy]) => {
      const x = px + dx
      const y = py + dy
      return x >= 0 && y >= 0 && x < w && y < h && kind[y * w + x] === B.empty
    })
    if (spots.length === 0) return false
    const [dx, dy] = this.rng.pick(spots)
    const x0 = this.bx[i]!
    const y0 = this.by[i]!
    this.bx[i] = this.px[i] = px + dx + 0.5
    this.by[i] = this.py[i] = py + dy + 0.5
    // 封印石への道の途中に抜け穴があると、戻ってくるたびに吸い込まれて先へ進めないことがある
    const [usual, called] = PORTAL_REST
    this.noPortal[i] = this.floorTick + Math.round(usual + (called - usual) * this.sealCall())
    this.events.teleport(x0, y0, this.bx[i]!, this.by[i]!)
    return false
  }

  // ---------------------------------------------------------------- 燃焼、再生、影

  private ignite(c: number): void {
    const burn = this.stats.burn!
    const def = BLOCKS[this.kind[c]!]!
    if (def.burn <= 0) return
    if (this.burning[c] === 0) {
      this.burnList.push(c)
      this.events.ignite(c)
    }
    this.burning[c] = burn.seconds * 4
  }

  private quarterSecond(): void {
    if (this.burnList.length > 0) this.spreadFire()
    if (this.shades.length > 0) this.moveShades()
    if (this.gone.length > 0 && this.floorTick % 60 === 0) this.regrow()
    for (const b of this.bosses) this.bossThink(b)
  }

  private spreadFire(): void {
    const { w, h, kind, burning } = this
    const burn = this.stats.burn!
    const power = (this.atkNow * burn.power) / 4
    const list = this.burnList
    this.burnList = []
    for (const c of list) {
      if (burning[c] === 0) continue
      const factor = BLOCKS[kind[c]!]!.burn
      burning[c]!--
      this.damage(c, power * Math.min(1, 0.1 + factor))
      const x = c % w
      const y = Math.floor(c / w)
      for (const [dx, dy] of DIRS) {
        const xx = x + dx
        const yy = y + dy
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
        const n = yy * w + xx
        const f = BLOCKS[kind[n]!]!.burn
        if (f > 0 && burning[n] === 0 && this.rng.chance(burn.spread * f)) this.ignite(n)
      }
      if (burning[c] !== 0) this.burnList.push(c)
    }
  }

  private occupied(c: number): boolean {
    const x = (c % this.w) + 0.5
    const y = Math.floor(c / this.w) + 0.5
    const r = this.stats.radius + 0.55
    for (let i = 0; i < this.balls; i++) {
      const ex = this.bx[i]! - x
      const ey = this.by[i]! - y
      if (ex < r && ex > -r && ey < r && ey > -r) return true
    }
    return false
  }

  /** 空いているマスにブロックを生やす */
  private grow(c: number, kind: number, hpRatio = 1): boolean {
    if (this.kind[c] !== B.empty || this.occupied(c)) return false
    const def = BLOCKS[kind]!
    const hp = this.rng.range(def.hp[0], def.hp[1]) * this.hpScale * hpRatio
    this.kind[c] = kind
    this.hp[c] = hp
    this.maxHp[c] = hp
    this.burning[c] = 0
    if (def.counted) {
      this.alive++
      if (this.alive > this.total) this.total = this.alive
    }
    if (kind === B.shade) this.shades.push({ cell: c, next: this.floorTick + 60 })
    this.events.regrow(c, kind)
    return true
  }

  private regrow(): void {
    const { w, h, kind } = this
    const rest: number[] = []
    for (const c of this.gone) {
      if (kind[c] !== B.empty) continue
      const x = c % w
      const y = Math.floor(c / w)
      let near = 0
      for (const [dx, dy] of DIRS) {
        const xx = x + dx
        const yy = y + dy
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && kind[yy * w + xx] === B.vine) near++
      }
      if (near > 0 && this.rng.chance(0.012 * near) && this.grow(c, B.vine, 0.7)) {
        this.regrown[c]!++
        continue
      }
      rest.push(c)
    }
    this.gone = rest
  }

  private moveShades(): void {
    const { w, h, kind } = this
    const drain = (0.02 / 4) * this.shades.length
    this.hurtQuiet('shade', drain)
    for (const s of this.shades) {
      if (this.floorTick < s.next) continue
      s.next = this.floorTick + this.rng.between(50, 130)
      const x = s.cell % w
      const y = Math.floor(s.cell / w)
      const free = DIRS.filter(([dx, dy]) => {
        const xx = x + dx
        const yy = y + dy
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) return false
        const c = yy * w + xx
        return kind[c] === B.empty && !this.occupied(c)
      })
      if (free.length === 0) continue
      const [dx, dy] = this.rng.pick(free)
      const to = (y + dy) * w + x + dx
      kind[to] = B.shade
      this.hp[to] = this.hp[s.cell]!
      this.maxHp[to] = this.maxHp[s.cell]!
      this.burning[to] = 0
      kind[s.cell] = B.empty
      this.burning[s.cell] = 0
      this.events.shadeMove(s.cell, to)
      s.cell = to
    }
  }

  /** 少しずつ失う灯り。画面の演出は出さない。 */
  private hurtQuiet(cause: LossCause, amount: number): void {
    const n = amount * this.lightScale * this.stage.tuning.hazard
    this.light -= n
    this.lost[CAUSE[cause]]! += n
  }

  // ---------------------------------------------------------------- 道具

  private scheduledTools(): void {
    const { stats, floorTick } = this
    if (stats.seed && floorTick === 45) {
      this.events.tool('seed')
      this.splitAt(this.bx[0]!, this.by[0]!, 4, 50, 1)
    }
    if (stats.bomb && floorTick >= 90 && floorTick <= 150 && (floorTick - 90) % 60 === 0) {
      if (floorTick === 90) this.events.tool('bomb')
      const c = this.densest()
      if (c >= 0) {
        const x = (c % this.w) + 0.5
        const y = Math.floor(c / this.w) + 0.5
        this.explode(x, y, 2.3, 45 * this.hpScale, B.powder)
      }
    }
  }

  /** 周りにブロックがいちばん多いマス */
  private densest(): number {
    const { w, h, kind } = this
    let best = -1
    let most = 0
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        let n = 0
        for (let j = -2; j <= 2; j++) {
          for (let i = -2; i <= 2; i++) {
            const xx = x + i
            const yy = y + j
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
            const k = kind[yy * w + xx]!
            if (k === B.boss) n += 3
            else if (BLOCKS[k]!.counted) n++
          }
        }
        if (n > most) {
          most = n
          best = y * w + x
        }
      }
    }
    return best
  }

  // ---------------------------------------------------------------- 番人

  private bossThink(b: BossState): void {
    const { id } = b.def
    if (b.burn > 0) {
      b.burn--
      this.damageBoss(b, (this.atkNow * this.stats.burn!.power) / 4)
      if (b.hp <= 0) return
    }
    if (id === 'root') this.rootHeal(b)
    if (id === 'eater') this.hurtQuiet('boss', 0.03 / 4)
    // 番人の間では、ときどき分光の結晶が降ってくる
    if (this.floorTick % (45 * TICK_RATE) === 0) this.seedCells(B.crystal, 1)
    if (--b.timer > 0) return
    b.timer = b.def.period * 4
    b.acts++
    this.events.bossAct(id, b.x + b.w / 2, b.y + b.h / 2)
    this.bossAct(b, id)
  }

  private bossAct(b: BossState, id: string): void {
    switch (id) {
      case 'rock':
        this.seedCells(B.dirt, 7)
        this.seedCells(B.stone, 3)
        break
      case 'steel':
        b.open = !b.open
        b.timer = (b.open ? 6 : b.def.period) * 4
        break
      case 'root':
        this.seedCells(B.vine, 5)
        break
      case 'thorn':
        this.seedCells(B.thorn, 3)
        break
      case 'mire':
        if (this.stats.poison > 0) {
          this.poisonTicks = Math.min(this.poisonTicks + 5 * TICK_RATE, 40 * TICK_RATE)
        }
        this.seedCells(B.spore, 6)
        break
      case 'frost':
        for (let i = 0; i < this.balls; i++) this.slowUntil[i] = this.floorTick + 4 * TICK_RATE
        this.seedCells(B.ice, 8)
        break
      case 'blaze':
        this.seedCells(B.hellpowder, 2)
        break
      case 'shadow':
        if (b.acts % 3 === 0) this.relocate(b)
        else if (this.shades.length < 5) this.seedCells(B.shade, 2)
        break
      case 'eater': {
        const left = b.hp / b.maxHp
        const moves =
          left > 0.66
            ? ['rock', 'shadow']
            : left > 0.33
              ? ['thorn', 'mire', 'shadow']
              : ['blaze', 'frost', 'thorn', 'shadow']
        this.bossAct(b, moves[b.acts % moves.length]!)
        break
      }
    }
  }

  private rootHeal(b: BossState): void {
    let vines = 0
    for (const k of this.kind) if (k === B.vine) vines++
    b.hp = Math.min(b.maxHp, b.hp + (b.maxHp * 0.000025 * Math.min(vines, 40)) / 4)
  }

  /** 空いているマスに、count 個までブロックを撒く */
  private seedCells(kind: number, count: number): void {
    let open = 0
    for (const k of this.kind) if (k === B.empty) open++
    if (open < this.kind.length * 0.3) return
    for (let n = 0, tries = 0; n < count && tries < 80; tries++) {
      if (this.grow(this.rng.int(this.kind.length), kind)) n++
    }
  }

  /** 影面の番人が別の場所へ移る */
  private relocate(b: BossState): void {
    const { w, h, kind } = this
    for (let t = 0; t < 30; t++) {
      const x = this.rng.between(1, w - b.w - 1)
      const y = this.rng.between(1, h - b.h - 1)
      let ok = x !== b.x || y !== b.y
      for (let yy = y; ok && yy < y + b.h; yy++) {
        for (let xx = x; xx < x + b.w; xx++) {
          const c = yy * w + xx
          if ((kind[c] !== B.empty && kind[c] !== B.boss) || this.occupied(c)) {
            ok = false
            break
          }
        }
      }
      if (!ok) continue
      const paint = (k: number) => {
        for (let yy = b.y; yy < b.y + b.h; yy++) {
          for (let xx = b.x; xx < b.x + b.w; xx++) kind[yy * w + xx] = k
        }
      }
      paint(B.empty)
      b.x = x
      b.y = y
      paint(B.boss)
      return
    }
  }
}

const breakable = (k: number) => k !== B.empty && k !== B.wall && k !== B.portal && k !== B.boss

function newFloorStats(floor: number): FloorStats {
  return {
    floor,
    ticks: 0,
    lost: { time: 0, poison: 0, thorn: 0, blast: 0, shade: 0, boss: 0 },
    healed: 0,
    hits: 0,
    deflected: 0,
    destroyed: 0,
    peakBalls: 0,
    lightLeft: 1,
    kinds: 0,
    boss: null,
  }
}

/** 結果が出るまで一気に計算する */
export function runToEnd(cfg: RunConfig): Sim {
  const sim = new Sim(cfg)
  while (!sim.outcome) sim.step()
  return sim
}
