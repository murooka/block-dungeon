import { B } from '../core/blocks.ts'
import { FLAMES } from '../core/gear.ts'
import type { Sim } from '../core/sim.ts'
import { Atlas, VARIANTS } from './atlas.ts'
import { Effects } from './effects.ts'
import {
  createDataTexture,
  createProgram,
  createTarget,
  type GL,
  InstanceBuffer,
  pickFormat,
  type PixelFormat,
  type Program,
  type Target,
} from './gl.ts'
import { EMIT, PALETTES, type RGB } from './palette.ts'
import { FULL_VERT } from './shaders/common.ts'
import {
  COPY_FRAG,
  DOWN_FRAG,
  FINAL_FRAG,
  FINAL_VERT,
  FLAT_FRAG,
  LIGHT_FRAG,
  LIGHT_VERT,
  SCENE_FRAG,
  SHAPE,
  SPRITE_FRAG,
  SPRITE_VERT,
  TRAIL_FRAG,
  TRAIL_VERT,
  UP_FRAG,
} from './shaders/scene.ts'

/** 盤面の外側に見せる岩盤の幅(マス) */
export const MARGIN = 0.6
const LIGHT_PX = 8
const MAX_PIXELS = 2_200_000
const BLOOM_LEVELS = 5
/** 高速再生で 1 フレームに記録する、火の光の位置の数 */
const LIGHT_SAMPLES = 5

const linear = (c: RGB): RGB => [c[0] * c[0], c[1] * c[1], c[2] * c[2]]
/** 照明に使う色。火の色そのままだと周りの色が潰れるので、白に寄せる。 */
const lamp = (c: RGB): RGB => {
  const l = linear(c)
  return [l[0] * 0.66 + 0.34, l[1] * 0.66 + 0.32, l[2] * 0.66 + 0.26]
}

/** 盤面を WebGL2 で描く。Sim の状態は読むだけで、書き換えない。 */
export class Renderer {
  readonly fx = new Effects()
  readonly canvas: HTMLCanvasElement
  private readonly gl: GL
  private readonly format: PixelFormat
  private readonly atlas: Atlas
  private readonly quad: WebGLVertexArrayObject
  private readonly programs: Record<
    'light' | 'scene' | 'trail' | 'copy' | 'flat' | 'sprite' | 'down' | 'up' | 'final',
    Program
  >
  private readonly lights: InstanceBuffer
  private readonly trails: InstanceBuffer
  private readonly sprites: InstanceBuffer
  private readonly gridTex: WebGLTexture
  private readonly occTex: WebGLTexture
  private gridData = new Uint8Array(0)
  private occData = new Uint8Array(0)

  private sceneRT: Target | null = null
  private trailRT: Target | null = null
  private lightRT: Target | null = null
  private bloom: Target[] = []
  private ground: ReturnType<Atlas['ground']> | null = null

  private sim: Sim | null = null
  private floor = 0
  private variants = new Uint8Array(0)
  private flame: RGB = [1, 1, 1]
  private samples: number[] = []
  private time = 0
  private level = 1
  private fade = 0

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    })
    if (!gl) throw new Error('このブラウザーでは WebGL2 を使えません')
    this.gl = gl
    this.format = pickFormat(gl)
    const quadBuffer = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    this.quad = gl.createVertexArray()!
    gl.bindVertexArray(this.quad)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindVertexArray(null)
    this.atlas = new Atlas(gl, this.quad)
    this.programs = {
      light: createProgram(gl, LIGHT_VERT, LIGHT_FRAG),
      scene: createProgram(gl, FULL_VERT, SCENE_FRAG),
      trail: createProgram(gl, TRAIL_VERT, TRAIL_FRAG),
      copy: createProgram(gl, FULL_VERT, COPY_FRAG),
      flat: createProgram(gl, FULL_VERT, FLAT_FRAG),
      sprite: createProgram(gl, SPRITE_VERT, SPRITE_FRAG),
      down: createProgram(gl, FULL_VERT, DOWN_FRAG),
      up: createProgram(gl, FULL_VERT, UP_FRAG),
      final: createProgram(gl, FINAL_VERT, FINAL_FRAG),
    }
    this.lights = new InstanceBuffer(gl, quadBuffer, [4, 3], 1600)
    this.trails = new InstanceBuffer(gl, quadBuffer, [4, 2, 3], 6000)
    this.sprites = new InstanceBuffer(gl, quadBuffer, [4, 4, 3], 2600)
    this.gridTex = createDataTexture(gl, gl.NEAREST)
    this.occTex = createDataTexture(gl, gl.LINEAR)
  }

  /** 表示する挑戦を切り替える */
  attach(sim: Sim): void {
    this.sim = sim
    this.flame = FLAMES[sim.cfg.flame.id].color
    sim.events = this.fx
    this.floor = 0
    this.fade = 0
    this.level = sim.lightRatio
    this.syncFloor(sim)
  }

  /** 表示サイズ(CSS ピクセル)に合わせて、描画先の大きさを決める */
  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    const ratio = Math.min(dpr, 2.5, Math.sqrt(MAX_PIXELS / Math.max(1, cssWidth * cssHeight)))
    const w = Math.max(2, Math.round(cssWidth * ratio))
    const h = Math.max(2, Math.round(cssHeight * ratio))
    if (this.canvas.width === w && this.canvas.height === h && this.sceneRT) return
    this.canvas.width = w
    this.canvas.height = h
    const { gl, format } = this
    for (const t of [this.sceneRT, this.trailRT, ...this.bloom]) t?.dispose()
    this.sceneRT = createTarget(gl, w, h, format)
    const half = ratio > 1.4 ? 0.6 : 1
    this.trailRT = createTarget(gl, Math.round(w * half), Math.round(h * half), format)
    this.bloom = []
    let bw = w
    let bh = h
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      bw = Math.max(2, bw >> 1)
      bh = Math.max(2, bh >> 1)
      this.bloom.push(createTarget(gl, bw, bh, format))
    }
  }

  /** 1 tick 進めるたびに呼び、火の通った跡を記録する */
  record(sim: Sim, index: number, ticks: number): void {
    this.syncFloor(sim)
    if (sim.phase !== 'dig') return
    const out = this.trails
    const main = linear(this.flame)
    const thin = ticks > 1 ? 1 / Math.sqrt(1 + ticks * 0.16) : 1
    for (let i = 0; i < sim.balls; i++) {
      const at = out.next()
      if (at < 0) break
      const child = sim.gen[i]! > 0
      const d = out.data
      d[at] = sim.px[i]!
      d[at + 1] = sim.py[i]!
      d[at + 2] = sim.bx[i]!
      d[at + 3] = sim.by[i]!
      d[at + 4] = sim.stats.radius * (child ? 0.62 : 0.95)
      d[at + 5] = (child ? 0.34 : 0.62) * thin
      d[at + 6] = main[0]
      d[at + 7] = main[1]
      d[at + 8] = main[2]
    }
    if (ticks > 1 && index % Math.ceil(ticks / LIGHT_SAMPLES) === 0) {
      for (let i = 0; i < sim.balls; i++) this.samples.push(sim.bx[i]!, sim.by[i]!, sim.gen[i]!)
    }
  }

  /** 層が変わっていたら、地形に合わせて作り直す */
  private syncFloor(sim: Sim): void {
    if (this.floor === sim.floor) return
    this.floor = sim.floor
    const { gl } = this
    const { w, h } = sim
    this.fx.reset(sim, this.flame)
    this.variants = new Uint8Array(w * h)
    let portals = 0
    for (let c = 0; c < this.variants.length; c++) {
      const mix = Math.imul(c + 1, 2654435761) >>> 0
      this.variants[c] = sim.kind[c] === B.portal ? portals++ >> 1 : (mix >>> 13) % VARIANTS
    }
    if (this.gridData.length !== w * h * 4) {
      this.gridData = new Uint8Array(w * h * 4)
      this.occData = new Uint8Array((w + 2) * (h + 2) * 2)
      this.lightRT?.dispose()
      this.lightRT = createTarget(
        gl,
        Math.round((w + MARGIN * 2) * LIGHT_PX),
        Math.round((h + MARGIN * 2) * LIGHT_PX),
        this.format,
      )
    }
    if (this.ground) for (const t of Object.values(this.ground)) gl.deleteTexture(t)
    this.ground = this.atlas.ground(
      w + MARGIN * 2,
      h + MARGIN * 2,
      (sim.stage.no * 7.3 + sim.floor * 3.1) % 50,
    )
    this.trails.clear()
    this.samples.length = 0
    if (this.trailRT) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.trailRT.fbo)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
  }

  /**
   * 1 フレーム描く。
   * alpha は次の tick までの割合(0〜1)、dt は前のフレームからの実時間(秒)、
   * ticks はこのフレームで進めた tick 数。
   */
  draw(alpha: number, dt: number, ticks: number): void {
    const { sim, gl, sceneRT, trailRT, lightRT } = this
    if (!sim || !sceneRT || !trailRT || !lightRT || gl.isContextLost()) return
    this.time += dt
    this.syncFloor(sim)
    this.fx.update(dt)
    const target = sim.outcome === 'fail' ? 0 : sim.lightRatio
    this.level += (target - this.level) * (1 - Math.exp(-dt * 4))
    const wantFade = sim.outcome === 'fail' || sim.outcome === 'escape' ? 0 : 1
    this.fade += (wantFade - this.fade) * (1 - Math.exp(-dt * (wantFade ? 5 : 1.6)))

    this.uploadGrid(sim)
    this.drawLights(sim, alpha, ticks, lightRT)
    this.drawScene(sim, sceneRT, lightRT)
    this.drawTrails(sim, trailRT, dt, ticks)
    this.drawSprites(sim, alpha, sceneRT, trailRT, lightRT)
    this.drawBloom(sceneRT)
    this.drawFinal(sceneRT)
  }

  private bind(
    unit: number,
    tex: WebGLTexture,
    program: Program,
    name: string,
    array = false,
  ): void {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, tex)
    gl.uniform1i(program.loc(name), unit)
  }

  private board(program: Program, sim: Sim): void {
    this.gl.uniform2f(program.loc('uSize'), sim.w, sim.h)
    this.gl.uniform1f(program.loc('uMargin'), MARGIN)
  }

  private target(t: Target): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, t.fbo)
    this.gl.viewport(0, 0, t.w, t.h)
  }

  private fill(): void {
    this.gl.bindVertexArray(this.quad)
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4)
  }

  private uploadGrid(sim: Sim): void {
    const { gl, gridData, occData, variants, fx } = this
    const { w, h, kind, hp, maxHp, burning } = sim
    const maxBurn = (sim.stats.burn?.seconds ?? 1) * 4
    for (let c = 0; c < kind.length; c++) {
      const o = c * 4
      gridData[o] = kind[c]! + variants[c]! * 32
      gridData[o + 1] = maxHp[c]! > 0 ? Math.max(0, Math.min(1, hp[c]! / maxHp[c]!)) * 255 : 255
      gridData[o + 2] = fx.flash[c]! * 255
      gridData[o + 3] = burning[c]! > 0 ? 80 + (burning[c]! / maxBurn) * 175 : 0
    }
    const ow = w + 2
    for (let y = -1; y <= h; y++) {
      for (let x = -1; x <= w; x++) {
        const o = ((y + 1) * ow + x + 1) * 2
        const inside = x >= 0 && y >= 0 && x < w && y < h
        const k = inside ? kind[y * w + x]! : B.wall
        occData[o] = k === B.empty || k === B.shade || k === B.portal ? 0 : 255
        occData[o + 1] = k === B.wall ? 255 : 0
      }
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.gridTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, gridData)
    gl.bindTexture(gl.TEXTURE_2D, this.occTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, ow, h + 2, 0, gl.RG, gl.UNSIGNED_BYTE, occData)
  }

  private light(x: number, y: number, reach: number, shadow: boolean, c: RGB, power: number): void {
    const at = this.lights.next()
    if (at < 0) return
    const d = this.lights.data
    d[at] = x
    d[at + 1] = y
    d[at + 2] = reach
    d[at + 3] = shadow ? 1 : 0
    d[at + 4] = c[0] * power
    d[at + 5] = c[1] * power
    d[at + 6] = c[2] * power
  }

  private drawLights(sim: Sim, alpha: number, ticks: number, rt: Target): void {
    const { gl, lights, fx, samples } = this
    lights.clear()
    const flame = lamp(this.flame)
    const vigor = 0.45 + 0.55 * Math.sqrt(this.level)
    const flicker = 1 + Math.sin(this.time * 11) * 0.025 + Math.sin(this.time * 17.3) * 0.02
    const reach = 13 * (0.55 + 0.45 * vigor)
    const power = 3 * vigor * flicker
    const ball = (x: number, y: number, gen: number, weight: number, i: number) => {
      const child = gen > 0
      this.light(
        x,
        y,
        child ? reach * 0.62 : reach,
        i < 28,
        flame,
        power * weight * (child ? 0.42 : 1),
      )
    }
    if (sim.phase !== 'done' || sim.outcome === 'success') {
      if (ticks > 1 && samples.length > 0) {
        const n = Math.max(1, Math.ceil(ticks / Math.ceil(ticks / LIGHT_SAMPLES)))
        for (let i = 0; i < samples.length; i += 3) {
          ball(samples[i]!, samples[i + 1]!, samples[i + 2]!, 1 / n, i / 3)
        }
      } else {
        for (let i = 0; i < sim.balls; i++) {
          const x = sim.px[i]! + (sim.bx[i]! - sim.px[i]!) * alpha
          const y = sim.py[i]! + (sim.by[i]! - sim.py[i]!) * alpha
          ball(x, y, sim.gen[i]!, 1, i)
        }
      }
    }
    samples.length = 0
    for (const l of fx.lights) {
      const k = l.life / l.max
      this.light(l.x, l.y, l.reach, false, linear(l.color), l.power * k * k)
    }
    const fire = 0.8 + Math.sin(this.time * 9) * 0.12
    for (let c = 0; c < sim.kind.length; c++) {
      const e = EMIT[sim.kind[c]!]
      const x = (c % sim.w) + 0.5
      const y = Math.floor(c / sim.w) + 0.5
      if (e) this.light(x, y, e.reach, false, e.color, e.power)
      if (sim.burning[c]! > 0) this.light(x, y, 2.6, false, [1, 0.32, 0.05], 0.5 * fire)
    }
    for (const b of sim.bosses) {
      const glow: RGB = b.open ? [1, 0.4, 0.15] : [0.9, 0.62, 0.45]
      this.light(b.x + b.w / 2, b.y + b.h / 2, 6.5, false, glow, b.open ? 0.9 : 0.3)
    }
    this.target(rt)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    const p = this.programs.light
    p.use()
    this.board(p, sim)
    this.bind(0, this.occTex, p, 'uOcc')
    lights.draw()
  }

  private drawScene(sim: Sim, rt: Target, lightRT: Target): void {
    const { gl, fx, atlas, ground } = this
    const palette = PALETTES[sim.stage.id]
    // 番人の素材は初めて使うときに描くので、描画先を決める前に用意しておく
    const boss = sim.bosses[0]
    const face = atlas.boss(boss?.def.id ?? 'rock', boss?.open ?? false)
    const p = this.programs.scene
    this.target(rt)
    gl.disable(gl.BLEND)
    p.use()
    this.board(p, sim)
    const dim = 0.9 + 0.9 * this.level
    gl.uniform1f(p.loc('uTime'), this.time)
    gl.uniform1f(p.loc('uCollapse'), fx.collapse)
    gl.uniform1f(p.loc('uEnter'), fx.enter)
    gl.uniform2f(p.loc('uFocus'), fx.focus.x, fx.focus.y)
    const [ar, ag, ab] = palette.ambient
    gl.uniform3f(p.loc('uAmbient'), ar * dim, ag * dim, ab * dim)
    gl.uniform3f(p.loc('uGroundTint'), ...palette.ground)
    gl.uniform3f(p.loc('uWallTint'), ...palette.wall)
    gl.uniform3f(p.loc('uFlame'), ...this.flame)
    gl.uniform2f(p.loc('uLightTexel'), 1.5 / lightRT.w, 1.5 / lightRT.h)
    this.bind(0, this.gridTex, p, 'uGrid')
    this.bind(1, this.occTex, p, 'uOcc')
    this.bind(2, lightRT.tex, p, 'uLight')
    this.bind(3, ground!.ground, p, 'uGround')
    this.bind(4, ground!.wall, p, 'uWall')
    this.bind(5, ground!.normal, p, 'uNormal')
    this.bind(6, atlas.tiles.color, p, 'uTile', true)
    this.bind(7, atlas.tiles.shape, p, 'uShape', true)
    this.bind(8, face.color, p, 'uBossColor')
    this.bind(9, face.shape, p, 'uBossShape')
    if (boss) {
      const tremble = fx.bossFlash * 0.05
      const jx = Math.sin(this.time * 71) * tremble
      const jy = Math.cos(this.time * 63) * tremble
      gl.uniform4f(p.loc('uBoss'), boss.x + jx, boss.y + jy, boss.w, boss.h)
      gl.uniform4f(
        p.loc('uBossState'),
        boss.hp / boss.maxHp,
        fx.bossFlash,
        fx.bossRise,
        fx.bossHeat + (boss.burn > 0 ? 0.6 : 0),
      )
    } else {
      gl.uniform4f(p.loc('uBoss'), 0, 0, 0, 0)
    }
    this.fill()
  }

  private drawTrails(sim: Sim, rt: Target, dt: number, ticks: number): void {
    const { gl } = this
    this.target(rt)
    gl.enable(gl.BLEND)
    const flat = this.programs.flat
    // いまの内容を、時間に応じて薄める
    const keep = Math.exp(-dt / (ticks > 4 ? 0.34 : 0.16))
    gl.blendColor(keep, keep, keep, keep)
    gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR)
    flat.use()
    gl.uniform4f(flat.loc('uColor'), 0, 0, 0, 0)
    this.fill()
    if (!this.format.hdr) {
      // 8 ビットでは掛け算だけだと 0 まで下がりきらないので、少しずつ引く
      gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT)
      gl.blendFunc(gl.ONE, gl.ONE)
      gl.uniform4f(flat.loc('uColor'), 0.006, 0.006, 0.006, 0)
      this.fill()
      gl.blendEquation(gl.FUNC_ADD)
    }
    gl.blendFunc(gl.ONE, gl.ONE)
    const p = this.programs.trail
    p.use()
    this.board(p, sim)
    this.trails.draw()
    this.trails.clear()
  }

  private sprite(
    x: number,
    y: number,
    sx: number,
    sy: number,
    shape: number,
    param: number,
    power: number,
    c: RGB,
    angle = 0,
  ): void {
    const at = this.sprites.next()
    if (at < 0) return
    const d = this.sprites.data
    d[at] = x
    d[at + 1] = y
    d[at + 2] = sx
    d[at + 3] = sy
    d[at + 4] = angle
    d[at + 5] = shape
    d[at + 6] = param
    d[at + 7] = power
    d[at + 8] = c[0]
    d[at + 9] = c[1]
    d[at + 10] = c[2]
  }

  private drawSprites(sim: Sim, alpha: number, rt: Target, trailRT: Target, lightRT: Target): void {
    const { gl, sprites, fx } = this
    this.target(rt)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    const copy = this.programs.copy
    copy.use()
    this.bind(0, trailRT.tex, copy, 'uTex')
    gl.uniform1f(copy.loc('uGain'), 1)
    this.fill()

    sprites.clear()
    for (let c = 0; c < sim.kind.length; c++) {
      if (sim.kind[c] !== B.shade) continue
      let x = (c % sim.w) + 0.5
      let y = Math.floor(c / sim.w) + 0.5
      const from = fx.shadeFrom.get(c)
      if (from) {
        const t = from.t * from.t * (3 - 2 * from.t)
        x += (from.x - x) * t
        y += (from.y - y) * t
      }
      const left = Math.max(0.35, sim.hp[c]! / sim.maxHp[c]!)
      this.sprite(x, y, 0.95, 0.95, SHAPE.shade, (c * 0.137) % 1, left * fx.enter, [1, 1, 1])
    }
    fx.write(sprites)
    if (sim.phase !== 'done') {
      const color = this.flame
      const glow = linear(color)
      const vigor = 0.55 + 0.45 * this.level
      for (let i = sim.balls - 1; i >= 0; i--) {
        const x = sim.px[i]! + (sim.bx[i]! - sim.px[i]!) * alpha
        const y = sim.py[i]! + (sim.by[i]! - sim.py[i]!) * alpha
        const child = sim.gen[i]! > 0
        const dying = child ? Math.min(1, sim.life[i]! / 40) : 1
        const r = sim.stats.radius * (child ? 0.72 : 1.05)
        const p = vigor * dying
        this.sprite(x, y, r * 4.6, r * 4.6, SHAPE.glow, 0, 1.15 * p, glow)
        this.sprite(x, y, r, r, SHAPE.core, 0, 2.6 * p, glow)
      }
    }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const p = this.programs.sprite
    p.use()
    this.board(p, sim)
    gl.uniform1f(p.loc('uTime'), this.time)
    gl.uniform2f(p.loc('uResolution'), rt.w, rt.h)
    this.bind(0, lightRT.tex, p, 'uLight')
    sprites.draw()
  }

  private drawBloom(scene: Target): void {
    const { gl, bloom } = this
    gl.disable(gl.BLEND)
    const down = this.programs.down
    down.use()
    let src = scene
    for (const [i, dst] of bloom.entries()) {
      this.target(dst)
      this.bind(0, src.tex, down, 'uTex')
      gl.uniform2f(down.loc('uTexel'), 1 / src.w, 1 / src.h)
      gl.uniform1f(down.loc('uThreshold'), i === 0 ? 0.55 : 0)
      this.fill()
      src = dst
    }
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    const up = this.programs.up
    up.use()
    for (let i = bloom.length - 1; i > 0; i--) {
      const from = bloom[i]!
      this.target(bloom[i - 1]!)
      this.bind(0, from.tex, up, 'uTex')
      gl.uniform2f(up.loc('uTexel'), 1 / from.w, 1 / from.h)
      gl.uniform1f(up.loc('uGain'), 0.85)
      this.fill()
    }
  }

  private drawFinal(scene: Target): void {
    const { gl, fx, canvas } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.disable(gl.BLEND)
    const p = this.programs.final
    p.use()
    this.bind(0, scene.tex, p, 'uScene')
    this.bind(1, this.bloom[0]!.tex, p, 'uBloom')
    const s = fx.shake * fx.shake * 0.012
    gl.uniform2f(p.loc('uShake'), Math.sin(this.time * 93) * s, Math.cos(this.time * 81) * s)
    gl.uniform1f(p.loc('uLevel'), this.level)
    gl.uniform1f(p.loc('uFade'), this.fade)
    gl.uniform1f(p.loc('uTime'), this.time)
    gl.uniform1f(p.loc('uBloomGain'), 0.42)
    gl.uniform3f(p.loc('uFlash'), ...fx.hurtColor)
    this.fill()
  }

  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
