import type { BossId } from '../core/bosses.ts'
import { createProgram, type GL, type Program, setSampling } from './gl.ts'
import { FULL_VERT } from './shaders/common.ts'
import { BOSS_FRAG, CRACK_KIND, GROUND_FRAG, TILE_FRAG } from './shaders/tiles.ts'

/** ブロックの種類ごとに用意する模様の数 */
export const VARIANTS = 4
const TILE_PX = 96
const GROUND_PX = 22

const BOSS_ORDER: BossId[] = [
  'rock',
  'steel',
  'root',
  'thorn',
  'mire',
  'frost',
  'blaze',
  'shadow',
  'eater',
]
const STEEL_OPEN = 9

export interface TexturePair {
  color: WebGLTexture
  shape: WebGLTexture
}

/** 見た目の素材を GPU で描いてテクスチャに残す。画像ファイルは使わない。 */
export class Atlas {
  private readonly gl: GL
  private readonly quad: WebGLVertexArrayObject
  private readonly fbo: WebGLFramebuffer
  private readonly bossCache = new Map<string, TexturePair>()
  /** 層が変わるたびに使うので、コンパイルは初回だけにする */
  private readonly programs = new Map<string, Program>()
  readonly tiles: TexturePair

  constructor(gl: GL, quad: WebGLVertexArrayObject) {
    this.gl = gl
    this.quad = quad
    this.fbo = gl.createFramebuffer()!
    this.tiles = this.bakeTiles()
  }

  private bakeTiles(): TexturePair {
    const { gl } = this
    const layers = (CRACK_KIND + 1) * VARIANTS
    const levels = Math.floor(Math.log2(TILE_PX)) + 1
    const make = () => {
      const tex = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex)
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, TILE_PX, TILE_PX, layers)
      setSampling(gl, gl.TEXTURE_2D_ARRAY, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      return tex
    }
    const color = make()
    const shape = make()
    const program = createProgram(gl, FULL_VERT, TILE_FRAG)
    program.use()
    gl.bindVertexArray(this.quad)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
    gl.viewport(0, 0, TILE_PX, TILE_PX)
    gl.disable(gl.BLEND)
    for (let kind = 2; kind <= CRACK_KIND; kind++) {
      for (let v = 0; v < VARIANTS; v++) {
        const layer = kind * VARIANTS + v
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, color, 0, layer)
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, shape, 0, layer)
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
        gl.uniform1i(program.loc('uKind'), kind)
        gl.uniform1f(program.loc('uSeed'), v * 1.37 + kind * 0.61)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
    }
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0)
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, null, 0, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    for (const tex of [color, shape]) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex)
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
    }
    program.dispose()
    return { color, shape }
  }

  /** 2 次元のテクスチャを count 枚、1 回の描画で作る */
  private bake(
    w: number,
    h: number,
    count: number,
    frag: string,
    setup: (loc: (name: string) => WebGLUniformLocation | null) => void,
  ): WebGLTexture[] {
    const { gl } = this
    const out: WebGLTexture[] = []
    const slots: number[] = []
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo)
    for (let i = 0; i < count; i++) {
      const tex = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      setSampling(gl, gl.TEXTURE_2D, gl.LINEAR)
      const slot = gl.COLOR_ATTACHMENT0 + i
      gl.framebufferTexture2D(gl.FRAMEBUFFER, slot, gl.TEXTURE_2D, tex, 0)
      out.push(tex)
      slots.push(slot)
    }
    gl.drawBuffers(slots)
    const program = this.programs.get(frag) ?? createProgram(gl, FULL_VERT, frag)
    this.programs.set(frag, program)
    program.use()
    setup(program.loc)
    gl.disable(gl.BLEND)
    gl.viewport(0, 0, w, h)
    gl.bindVertexArray(this.quad)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    for (const slot of slots) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, slot, gl.TEXTURE_2D, null, 0)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    for (const tex of out) {
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    }
    return out
  }

  boss(id: BossId, open: boolean): TexturePair {
    const steelOpen = id === 'steel' && open
    const key = steelOpen ? 'steel-open' : id
    const hit = this.bossCache.get(key)
    if (hit) return hit
    const kind = steelOpen ? STEEL_OPEN : BOSS_ORDER.indexOf(id)
    const [color, shape] = this.bake(480, 400, 2, BOSS_FRAG, (loc) => {
      this.gl.uniform1i(loc('uKind'), kind)
      this.gl.uniform1f(loc('uSeed'), 0)
    })
    const pair = { color: color!, shape: shape! }
    this.bossCache.set(key, pair)
    return pair
  }

  /** 地面と岩盤。w と h は、縁を含む盤面の大きさ(マス) */
  ground(w: number, h: number, seed: number) {
    const [ground, wall, normal] = this.bake(
      Math.round(w * GROUND_PX),
      Math.round(h * GROUND_PX),
      3,
      GROUND_FRAG,
      (loc) => {
        this.gl.uniform2f(loc('uSize'), w, h)
        this.gl.uniform1f(loc('uSeed'), seed)
      },
    )
    return { ground: ground!, wall: wall!, normal: normal! }
  }
}
