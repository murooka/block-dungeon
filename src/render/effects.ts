import { B } from '../core/blocks.ts'
import type { LootItem } from '../core/loot.ts'
import type { Sim } from '../core/sim.ts'
import type { LossCause, Outcome, SimEvents } from '../core/types.ts'
import type { InstanceBuffer } from './gl.ts'
import { CHIP, HURT, type RGB } from './palette.ts'
import { SHAPE } from './shaders/scene.ts'

const MAX_PARTICLES = 1400
const FIELDS = 17
/** 粒子 1 つぶんの値の並び */
const F = {
  x: 0,
  y: 1,
  vx: 2,
  vy: 3,
  sx: 4,
  sy: 5,
  grow: 6,
  angle: 7,
  spin: 8,
  life: 9,
  max: 10,
  shape: 11,
  param: 12,
  power: 13,
  r: 14,
  g: 15,
  b: 16,
} as const

interface Spawn {
  shape: number
  x: number
  y: number
  vx?: number
  vy?: number
  sx: number
  sy?: number
  /** 1 秒あたりの大きさの増え方(倍率) */
  grow?: number
  angle?: number
  spin?: number
  life: number
  param?: number
  power: number
  color: RGB
}

export interface LightPulse {
  x: number
  y: number
  reach: number
  power: number
  color: RGB
  life: number
  max: number
}

/**
 * シミュレーションの出来事を、粒子や光や揺れに変える。
 * ここでの動きはすべて実時間で進み、計算の結果には影響しない。
 */
export class Effects implements SimEvents {
  /** マスごとの、当たった直後の光り方 */
  flash = new Float32Array(0)
  bossFlash = 0
  shake = 0
  hurtColor: [number, number, number] = [0, 0, 0]
  lights: LightPulse[] = []
  /** 突破してからの崩れの進み具合と、層に入ってからの出現の進み具合 */
  collapse = 0
  enter = 0
  collapsing = false
  focus = { x: 0, y: 0 }
  bossRise = 0
  bossHeat = 0
  /** 影の移動を滑らかに見せるための、移動元のマスと残り時間 */
  readonly shadeFrom = new Map<number, { x: number; y: number; t: number }>()
  calm = false

  private readonly data = new Float32Array(MAX_PARTICLES * FIELDS)
  private count = 0
  private budget = 0
  private w = 1
  /** 灯りの容量 */
  private capacity = 1
  private flameColor: RGB = [1, 1, 1]
  /** 高速再生中は、1 つ 1 つの演出を控えめにする */
  private rush = 0

  reset(sim: Sim, color: RGB): void {
    this.w = sim.w
    this.capacity = sim.stats.capacity
    this.flameColor = color
    this.flash = new Float32Array(sim.w * sim.h)
    this.count = 0
    this.lights = []
    this.shadeFrom.clear()
    this.collapse = 0
    this.collapsing = false
    this.enter = 0
    this.bossRise = 0
    this.focus = { x: sim.bx[0]!, y: sim.by[0]! }
  }

  /** 1 フレームの計算を始める前に呼ぶ。ticks はこのフレームで進める tick 数。 */
  begin(ticks: number): void {
    this.rush = Math.min(1, Math.max(0, ticks - 1) / 40)
    this.budget = this.calm ? 24 : 90
  }

  update(dt: number): void {
    const decay = Math.exp(-dt * 11)
    for (let i = 0; i < this.flash.length; i++) {
      if (this.flash[i]! > 0) this.flash[i] = this.flash[i]! < 0.02 ? 0 : this.flash[i]! * decay
    }
    this.bossFlash *= decay
    this.bossHeat *= Math.exp(-dt * 2)
    this.shake *= Math.exp(-dt * 8)
    for (let i = 0; i < 3; i++) this.hurtColor[i]! *= Math.exp(-dt * 5)
    this.enter = Math.min(1, this.enter + dt / 0.85)
    this.bossRise = Math.min(1, this.bossRise + dt / 1.1)
    if (this.collapsing) this.collapse = Math.min(1, this.collapse + dt / 0.75)
    for (const s of this.shadeFrom.values()) s.t -= dt / 0.45
    for (const [cell, s] of this.shadeFrom) if (s.t <= 0) this.shadeFrom.delete(cell)
    for (const l of this.lights) l.life -= dt
    this.lights = this.lights.filter((l) => l.life > 0)

    const { data } = this
    for (let i = this.count - 1; i >= 0; i--) {
      const o = i * FIELDS
      data[o + F.life]! -= dt
      if (data[o + F.life]! <= 0) {
        const last = --this.count * FIELDS
        if (last !== o) data.copyWithin(o, last, last + FIELDS)
        continue
      }
      data[o + F.x]! += data[o + F.vx]! * dt
      data[o + F.y]! += data[o + F.vy]! * dt
      const drag = Math.exp(-dt * 4.2)
      data[o + F.vx]! *= drag
      data[o + F.vy]! *= drag
      data[o + F.angle]! += data[o + F.spin]! * dt
      const g = 1 + data[o + F.grow]! * dt
      data[o + F.sx]! *= g
      data[o + F.sy]! *= g
    }
  }

  /** 粒子を描画用の入れ物へ書き出す */
  write(out: InstanceBuffer): void {
    const { data } = this
    for (let i = 0; i < this.count; i++) {
      const o = i * FIELDS
      const at = out.next()
      if (at < 0) return
      const d = out.data
      const left = data[o + F.life]! / data[o + F.max]!
      const shape = data[o + F.shape]!
      d[at] = data[o + F.x]!
      d[at + 1] = data[o + F.y]!
      d[at + 2] = data[o + F.sx]!
      d[at + 3] = data[o + F.sy]!
      d[at + 4] = data[o + F.angle]!
      d[at + 5] = shape
      d[at + 6] = shape === SHAPE.ring ? 1 - left : data[o + F.param]!
      d[at + 7] = data[o + F.power]! * (shape === SHAPE.chip ? left : left * left)
      d[at + 8] = data[o + F.r]!
      d[at + 9] = data[o + F.g]!
      d[at + 10] = data[o + F.b]!
    }
  }

  private spawn(p: Spawn, important = false): void {
    if (this.count >= MAX_PARTICLES) return
    if (!important && this.budget-- <= 0) return
    const o = this.count++ * FIELDS
    const d = this.data
    d[o + F.x] = p.x
    d[o + F.y] = p.y
    d[o + F.vx] = p.vx ?? 0
    d[o + F.vy] = p.vy ?? 0
    d[o + F.sx] = p.sx
    d[o + F.sy] = p.sy ?? p.sx
    d[o + F.grow] = p.grow ?? 0
    d[o + F.angle] = p.angle ?? 0
    d[o + F.spin] = p.spin ?? 0
    d[o + F.life] = p.life
    d[o + F.max] = p.life
    d[o + F.shape] = p.shape
    d[o + F.param] = p.param ?? Math.random()
    d[o + F.power] = p.power
    d[o + F.r] = p.color[0]
    d[o + F.g] = p.color[1]
    d[o + F.b] = p.color[2]
  }

  private sparks(x: number, y: number, n: number, speed: number, color: RGB, power = 1.6): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283
      const v = speed * (0.35 + Math.random())
      this.spawn({
        shape: SHAPE.spark,
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        angle: a,
        sx: 0.12 + v * 0.028,
        sy: 0.045,
        life: 0.16 + Math.random() * 0.26,
        power,
        color,
      })
    }
  }

  private chips(cell: number, kind: number, n: number): void {
    const cx = (cell % this.w) + 0.5
    const cy = Math.floor(cell / this.w) + 0.5
    const color = CHIP[kind] ?? [0.6, 0.6, 0.6]
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283
      const v = 1.2 + Math.random() * 4.2
      const s = 0.06 + Math.random() * 0.12
      this.spawn({
        shape: SHAPE.chip,
        x: cx + (Math.random() - 0.5) * 0.7,
        y: cy + (Math.random() - 0.5) * 0.7,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        angle: a,
        spin: (Math.random() - 0.5) * 14,
        sx: s,
        sy: s * (0.6 + Math.random() * 0.5),
        grow: -1.1,
        life: 0.35 + Math.random() * 0.4,
        power: 1,
        color,
      })
    }
  }

  private ring(x: number, y: number, r: number, life: number, color: RGB, power: number): void {
    this.spawn(
      { shape: SHAPE.ring, x, y, sx: r * 0.55, grow: 1.4 / life, life, power, color },
      true,
    )
  }

  private pulse(
    x: number,
    y: number,
    reach: number,
    power: number,
    life: number,
    color: RGB,
  ): void {
    if (this.lights.length >= 14) this.lights.shift()
    this.lights.push({ x, y, reach, power: power * (1 - this.rush * 0.5), life, max: life, color })
  }

  private jolt(amount: number): void {
    if (this.calm) return
    this.shake = Math.min(1, this.shake + amount * (1 - this.rush * 0.75))
  }

  // ---------------------------------------------------------------- 出来事

  hit(cell: number, x: number, y: number, kind: number): void {
    if (kind === B.boss) {
      this.bossFlash = Math.min(1, this.bossFlash + 0.55)
      this.sparks(x, y, 5, 9, this.flameColor)
      return
    }
    this.flash[cell] = 1
    this.sparks(x, y, 2, 6, this.flameColor, 1.2)
  }

  deflect(x: number, y: number): void {
    this.sparks(x, y, 4, 11, [0.8, 0.92, 1], 2)
    this.spawn({ shape: SHAPE.star, x, y, sx: 0.55, life: 0.14, power: 1.6, color: [0.75, 0.9, 1] })
  }

  bounce(x: number, y: number): void {
    this.sparks(x, y, 1, 3.5, this.flameColor, 0.7)
  }

  destroy(cell: number, kind: number): void {
    const x = (cell % this.w) + 0.5
    const y = Math.floor(cell / this.w) + 0.5
    this.flash[cell] = 0
    this.chips(cell, kind, this.rush > 0.5 ? 4 : 7)
    if (kind === B.crystal || kind === B.seal) {
      const color: RGB = kind === B.seal ? [0.5, 0.65, 1] : [0.9, 0.92, 1]
      this.pulse(x, y, 7, 2.6, 0.45, color)
      this.ring(x, y, 2.2, 0.45, color, 1.1)
      this.sparks(x, y, 12, 13, color, 2)
    } else if (kind === B.chest) {
      this.pulse(x, y, 6, 2, 0.8, [1, 0.75, 0.3])
      this.spawn(
        { shape: SHAPE.star, x, y, sx: 1.5, life: 0.6, power: 2, color: [1, 0.8, 0.4], spin: 1 },
        true,
      )
    } else {
      this.spawn({
        shape: SHAPE.smoke,
        x,
        y,
        sx: 0.55,
        grow: 1.6,
        life: 0.4,
        power: 0.16,
        color: CHIP[kind] ?? [0.5, 0.5, 0.5],
      })
    }
  }

  explode(x: number, y: number, radius: number, kind: number): void {
    const color: RGB =
      kind === B.empty ? this.flameColor : kind === B.hellpowder ? [1, 0.3, 0.06] : [1, 0.6, 0.22]
    const big = kind === B.empty ? 0.6 : 1
    this.ring(x, y, radius * 1.15, 0.38, color, 1.6 * big)
    this.pulse(x, y, radius * 3.4, 3.4 * big, 0.34, color)
    this.spawn(
      {
        shape: SHAPE.glow,
        x,
        y,
        sx: radius * 1.25,
        grow: 1.5,
        life: 0.26,
        power: 1.8 * big,
        color,
      },
      true,
    )
    this.sparks(x, y, Math.round(12 * big), 15 * big, color, 2.2)
    for (let i = 0; i < 4 * big; i++) {
      const a = Math.random() * 6.283
      this.spawn({
        shape: SHAPE.smoke,
        x: x + Math.cos(a) * radius * 0.4,
        y: y + Math.sin(a) * radius * 0.4,
        vx: Math.cos(a) * 2.4,
        vy: Math.sin(a) * 2.4,
        sx: radius * 0.42,
        grow: 1.2,
        life: 0.6 + Math.random() * 0.4,
        power: 0.32,
        color: [0.34, 0.2, 0.14],
      })
    }
    this.jolt(kind === B.empty ? 0.05 : kind === B.hellpowder ? 0.34 : 0.22)
  }

  bolt(x0: number, y0: number, x1: number, y1: number): void {
    const dx = x1 - x0
    const dy = y1 - y0
    const len = Math.sqrt(dx * dx + dy * dy)
    this.spawn({
      shape: SHAPE.bolt,
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      sx: len / 2,
      sy: 0.6,
      angle: Math.atan2(dy, dx),
      life: 0.16,
      power: 1.5,
      color: this.flameColor,
    })
    this.pulse(x1, y1, 2.6, 0.7, 0.12, this.flameColor)
  }

  split(x: number, y: number, count: number): void {
    this.spawn({ shape: SHAPE.star, x, y, sx: 1.1, life: 0.3, power: 1.7, color: this.flameColor })
    if (count > 2) {
      this.ring(x, y, 1.7, 0.4, this.flameColor, 1.1)
      this.pulse(x, y, 6, 1.6, 0.35, this.flameColor)
    }
  }

  ignite(cell: number): void {
    const x = (cell % this.w) + 0.5
    const y = Math.floor(cell / this.w) + 0.5
    this.sparks(x, y, 2, 4, [1, 0.5, 0.12], 1.4)
  }

  regrow(cell: number, kind: number): void {
    const x = (cell % this.w) + 0.5
    const y = Math.floor(cell / this.w) + 0.5
    const color = CHIP[kind] ?? [0.5, 0.5, 0.5]
    this.spawn({ shape: SHAPE.glow, x, y, sx: 0.9, life: 0.4, power: 0.5, color })
  }

  shadeMove(from: number, to: number): void {
    this.shadeFrom.delete(from)
    this.shadeFrom.set(to, {
      x: (from % this.w) + 0.5,
      y: Math.floor(from / this.w) + 0.5,
      t: 1,
    })
  }

  teleport(x0: number, y0: number, x1: number, y1: number): void {
    for (const [x, y] of [
      [x0, y0],
      [x1, y1],
    ] as const) {
      this.ring(x, y, 1.1, 0.35, [0.5, 0.85, 1], 1.1)
      this.spawn({ shape: SHAPE.star, x, y, sx: 0.9, life: 0.3, power: 1.5, color: [0.6, 0.9, 1] })
    }
  }

  hurt(cause: LossCause, amount: number, x: number, y: number): void {
    const c = HURT[cause]
    // 画面の縁の光は、灯り全体のうち失った割合で決める。わずかな損失にも気づけるように、平方根を取る。
    const k = Math.min(1, Math.sqrt(amount / this.capacity) * 4)
    const [r, g, b] = this.hurtColor
    const next = [r + c[0] * k, g + c[1] * k, b + c[2] * k] as const
    // 立て続けに失っても明るくなりすぎないように、色合いを保ったまま上限で抑える。早送りでは、さらに控えめにする。
    const limit = 0.5 * (1 - this.rush * 0.7) * (this.calm ? 0.4 : 1)
    const fit = Math.min(1, limit / Math.max(...next))
    this.hurtColor = [next[0] * fit, next[1] * fit, next[2] * fit]
    this.sparks(x, y, 2, 5, [c[0] + 0.3, c[1] + 0.05, c[2] + 0.1], 1.4)
  }

  heal(amount: number, x: number, y: number): void {
    if (amount < 1) return
    this.ring(x, y, 2, 0.6, [0.4, 1, 0.65], 0.9)
    this.pulse(x, y, 6, 1.2, 0.5, [0.4, 1, 0.65])
  }

  loot(item: LootItem, x: number, y: number): void {
    const color: RGB = item.type === 'shard' ? [0.6, 0.85, 1] : [1, 0.82, 0.42]
    this.sparks(x, y, 10, 8, color, 2)
  }

  tool(): void {
    this.pulse(this.focus.x, this.focus.y, 8, 1, 0.5, this.flameColor)
  }

  floorStart(): void {
    // 盤面の作り直しは Renderer が reset を呼んで行う
  }

  floorClear(): void {
    this.collapsing = true
    this.collapse = 0
  }

  bossAct(_id: string, x: number, y: number): void {
    this.ring(x, y, 5.5, 0.7, [1, 0.8, 0.6], 0.8)
    this.bossHeat = 1
    this.jolt(0.18)
  }

  bossDown(_id: string, x: number, y: number): void {
    this.ring(x, y, 9, 0.9, [1, 0.92, 0.78], 2)
    this.ring(x, y, 5, 0.6, this.flameColor, 2)
    this.pulse(x, y, 16, 5, 1.1, [1, 0.9, 0.75])
    this.jolt(0.9)
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * 6.283
      const v = 2 + Math.random() * 9
      const s = 0.12 + Math.random() * 0.3
      this.spawn(
        {
          shape: SHAPE.chip,
          x: x + (Math.random() - 0.5) * 5,
          y: y + (Math.random() - 0.5) * 4,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          angle: a,
          spin: (Math.random() - 0.5) * 10,
          sx: s,
          sy: s * 0.8,
          grow: -0.6,
          life: 0.7 + Math.random() * 0.7,
          power: 1,
          color: CHIP[B.boss]!,
        },
        true,
      )
    }
  }

  end(outcome: Outcome): void {
    if (outcome === 'success') this.collapsing = true
  }
}
