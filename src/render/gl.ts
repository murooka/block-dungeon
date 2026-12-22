/** WebGL2 の決まり文句をまとめた補助関数 */

export type GL = WebGL2RenderingContext

export interface Program {
  use(): void
  /** uniform の位置。使われていない名前なら null */
  loc(name: string): WebGLUniformLocation | null
  dispose(): void
}

function compile(gl: GL, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!
  gl.shaderSource(
    shader,
    `#version 300 es\nprecision highp float;\nprecision highp int;\n${source}`,
  )
  gl.compileShader(shader)
  return shader
}

export function createProgram(gl: GL, vert: string, frag: string): Program {
  const program = gl.createProgram()!
  const vs = compile(gl, gl.VERTEX_SHADER, vert)
  const fs = compile(gl, gl.FRAGMENT_SHADER, frag)
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    const log = [
      gl.getShaderInfoLog(vs),
      gl.getShaderInfoLog(fs),
      gl.getProgramInfoLog(program),
    ].join('\n')
    throw new Error(`シェーダーのコンパイルに失敗しました\n${log}`)
  }
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  const cache = new Map<string, WebGLUniformLocation | null>()
  return {
    use: () => gl.useProgram(program),
    loc(name) {
      if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name))
      return cache.get(name)!
    },
    dispose: () => gl.deleteProgram(program),
  }
}

export interface Target {
  fbo: WebGLFramebuffer
  tex: WebGLTexture
  w: number
  h: number
  dispose(): void
}

export interface PixelFormat {
  internal: number
  format: number
  type: number
  /** 1 を超える明るさを保てるか */
  hdr: boolean
}

/** 描き込める浮動小数点テクスチャを探す。なければ 8 ビットを使う。 */
export function pickFormat(gl: GL): PixelFormat {
  const ldr = { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, hdr: false }
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float'))
    return ldr
  const hdr = { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT, hdr: true }
  const probe = createTarget(gl, 4, 4, hdr)
  gl.bindFramebuffer(gl.FRAMEBUFFER, probe.fbo)
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  probe.dispose()
  return ok ? hdr : ldr
}

export function createTarget(gl: GL, w: number, h: number, f: PixelFormat): Target {
  const tex = gl.createTexture()!
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texImage2D(gl.TEXTURE_2D, 0, f.internal, w, h, 0, f.format, f.type, null)
  setSampling(gl, gl.TEXTURE_2D, gl.LINEAR)
  const fbo = gl.createFramebuffer()!
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  gl.viewport(0, 0, w, h)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  return {
    fbo,
    tex,
    w,
    h,
    dispose() {
      gl.deleteFramebuffer(fbo)
      gl.deleteTexture(tex)
    },
  }
}

export function setSampling(gl: GL, target: number, filter: number): void {
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter)
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter)
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
}

/** マスごとの値を渡すための小さなテクスチャ */
export function createDataTexture(gl: GL, filter: number): WebGLTexture {
  const tex = gl.createTexture()!
  gl.bindTexture(gl.TEXTURE_2D, tex)
  setSampling(gl, gl.TEXTURE_2D, filter)
  return tex
}

/** 四角形をまとめて描くための、インスタンスごとの値の入れ物 */
export class InstanceBuffer {
  readonly data: Float32Array
  count = 0
  private readonly gl: GL
  private readonly vao: WebGLVertexArrayObject
  private readonly vbo: WebGLBuffer
  private readonly stride: number

  /** sizes は、シェーダーの location 1 番以降に割り当てる要素数 */
  constructor(gl: GL, quad: WebGLBuffer, sizes: readonly number[], capacity: number) {
    this.gl = gl
    this.stride = sizes.reduce((a, b) => a + b, 0)
    this.data = new Float32Array(this.stride * capacity)
    this.vao = gl.createVertexArray()!
    this.vbo = gl.createBuffer()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, quad)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo)
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW)
    let offset = 0
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(i + 1)
      gl.vertexAttribPointer(i + 1, size, gl.FLOAT, false, this.stride * 4, offset * 4)
      gl.vertexAttribDivisor(i + 1, 1)
      offset += size
    })
    gl.bindVertexArray(null)
  }

  clear(): void {
    this.count = 0
  }

  /** 1 件ぶんの書き込み位置を返す。満杯なら -1 */
  next(): number {
    const at = this.count * this.stride
    if (at + this.stride > this.data.length) return -1
    this.count++
    return at
  }

  draw(): void {
    if (this.count === 0) return
    const { gl } = this
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * this.stride)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count)
    gl.bindVertexArray(null)
  }
}
