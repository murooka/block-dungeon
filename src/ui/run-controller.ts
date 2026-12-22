import { sound } from '../audio/sound.ts'
import { BOSSES } from '../core/bosses.ts'
import type { LootItem } from '../core/loot.ts'
import type { Sim } from '../core/sim.ts'
import { fanOut, type LogEntry } from '../core/types.ts'
import { healClock, Playback } from '../game/playback.ts'
import type { ActiveRun } from '../game/save.ts'
import { MARGIN, Renderer } from '../render/renderer.ts'

/** 盤面の周りに文字で出す情報。描画より低い頻度で更新する。 */
export interface Hud {
  floor: number
  lightRatio: number
  light: number
  capacity: number
  progress: number
  goal: 'ratio' | 'seals' | 'boss'
  bossName: string | null
  sealsLeft: number
  balls: number
  poisoned: boolean
  stairs: boolean
  speed: number
  catchingUp: boolean
  /** まだ見ていない、留守のあいだの分(tick) */
  behind: number
  elapsed: number
  loot: readonly LootItem[]
  log: readonly LogEntry[]
  done: boolean
}

const HUD_INTERVAL = 110
const SAVE_INTERVAL = 3000
/** 終わったあと、結果へ移るまでに余韻を見せる時間(秒) */
const AFTERGLOW = 2.4

interface Options {
  canvas: HTMLCanvasElement
  /** 盤面を収める枠。大きさの変化に追従する。 */
  frame: HTMLElement
  run: ActiveRun
  calm: boolean
  onHud(hud: Hud): void
  onSeen(tick: number): void
  onEnd(sim: Sim): void
}

/** 1 回の挑戦について、計算、描画、音、画面の表示をつなぐ */
export class RunController {
  readonly playback: Playback
  private readonly o: Options
  private renderer: Renderer
  private readonly observer: ResizeObserver
  private raf = 0
  private last = 0
  private hudAt = 0
  private savedAt = 0
  private marks = ''
  private ended = 0
  private closed = false

  constructor(o: Options) {
    this.o = o
    this.playback = new Playback(healClock(o.run, Date.now()))
    this.renderer = new Renderer(o.canvas)
    this.attach()
    this.observer = new ResizeObserver(() => this.fit())
    this.observer.observe(o.frame)
    o.canvas.addEventListener('webglcontextlost', this.onLost)
    o.canvas.addEventListener('webglcontextrestored', this.onRestored)
    document.addEventListener('visibilitychange', this.onVisibility)
    window.addEventListener('pagehide', this.saveSeen)
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  private attach(): void {
    this.renderer.attach(this.playback.sim)
    this.renderer.fx.calm = this.o.calm
    this.playback.sim.events = fanOut(this.renderer.fx, sound)
    this.fit()
  }

  private readonly onLost = (e: Event) => e.preventDefault()
  private readonly onRestored = () => {
    this.renderer = new Renderer(this.o.canvas)
    this.attach()
  }

  private readonly onVisibility = () => {
    if (document.hidden) {
      this.saveSeen()
      sound.pause()
    } else {
      this.last = performance.now()
      sound.resume()
    }
  }

  private readonly saveSeen = () => this.o.onSeen(this.playback.sim.tick)

  /** 枠に収まるいちばん大きな盤面にする */
  private fit(): void {
    const { frame, canvas } = this.o
    const { sim } = this.playback
    const aspect = (sim.w + MARGIN * 2) / (sim.h + MARGIN * 2)
    const box = frame.getBoundingClientRect()
    if (box.width < 2 || box.height < 2) return
    const w = Math.floor(Math.min(box.width, box.height * aspect))
    const h = Math.floor(w / aspect)
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`
    this.renderer.resize(w, h, devicePixelRatio)
  }

  private readonly frame = (t: number) => {
    if (this.closed) return
    this.raf = requestAnimationFrame(this.frame)
    // 裏に回っていたあとの大きな間隔は、演出の時間としては数えない
    const dt = Math.min(0.1, Math.max(0.001, (t - this.last) / 1000))
    this.last = t
    const now = Date.now()
    const { playback, renderer } = this
    renderer.fx.begin(playback.catchingUp ? playback.speed * 60 * dt : 1)
    sound.rush = playback.speed > 3
    const ticks = playback.advance(now, dt, (i, n) => renderer.record(playback.sim, i, n))
    renderer.draw(playback.alpha(now), dt, ticks)
    this.publish(t, now)
    if (playback.done) {
      if (this.ended === 0) this.saveSeen()
      this.ended += dt
      if (this.ended > AFTERGLOW) {
        this.dispose()
        this.o.onEnd(playback.sim)
      }
    } else if (t - this.savedAt > SAVE_INTERVAL) {
      this.savedAt = t
      this.saveSeen()
    }
  }

  private publish(t: number, now: number): void {
    const { playback } = this
    const { sim } = playback
    // 拾い物や層の変化はすぐに、数値の変化は間をあけて伝える
    const marks = `${sim.floor}:${sim.phase}:${sim.log.length}:${playback.catchingUp}`
    if (marks === this.marks && t - this.hudAt < HUD_INTERVAL) return
    this.marks = marks
    this.hudAt = t
    const boss = sim.bosses[0]
    this.o.onHud({
      floor: sim.floor,
      lightRatio: sim.lightRatio,
      light: Math.max(0, sim.light),
      capacity: sim.stats.capacity,
      progress: sim.progress,
      goal: boss ? 'boss' : sim.sealsTotal > 0 ? 'seals' : 'ratio',
      bossName: boss ? BOSSES[boss.def.id].name : null,
      sealsLeft: sim.seals,
      balls: sim.balls,
      poisoned: sim.poisonTicks > 0,
      stairs: sim.phase === 'stairs',
      speed: playback.speed,
      catchingUp: playback.catchingUp,
      behind: Math.max(0, playback.goal(now) - playback.tick),
      elapsed: sim.tick,
      loot: sim.loot.slice(),
      log: sim.log.slice(-60),
      done: playback.done,
    })
  }

  setBoost(boost: number): void {
    this.playback.boost = boost
  }

  skip(): void {
    const { sim } = this.playback
    const { events } = sim
    // 飛ばす分の演出と音は出さない
    sim.events = fanOut()
    this.playback.skip(Date.now())
    sim.events = events
    this.renderer.attach(sim)
    if (this.playback.done) this.ended = AFTERGLOW - 0.6
  }

  retire(): void {
    this.playback.sim.retire()
  }

  dispose(): void {
    if (this.closed) return
    this.closed = true
    cancelAnimationFrame(this.raf)
    this.observer.disconnect()
    this.o.canvas.removeEventListener('webglcontextlost', this.onLost)
    this.o.canvas.removeEventListener('webglcontextrestored', this.onRestored)
    document.removeEventListener('visibilitychange', this.onVisibility)
    window.removeEventListener('pagehide', this.saveSeen)
    this.saveSeen()
  }
}
