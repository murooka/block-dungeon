import { B } from '../core/blocks.ts'
import { BOSS_IDS, type BossId } from '../core/bosses.ts'
import { Atlas, VARIANTS } from './atlas.ts'
import { createProgram } from './gl.ts'
import { FULL_VERT } from './shaders/common.ts'

const SIZE = 96
const COLS = 6
/** 盤面の素材から作るアイコン。並び順がそのまま画像の中の位置になる。 */
const KINDS: number[] = [
  B.dirt,
  B.stone,
  B.steel,
  B.vine,
  B.thorn,
  B.spore,
  B.powder,
  B.hellpowder,
  B.crystal,
  B.chest,
  B.moss,
  B.seal,
  B.ice,
]
const ROWS = Math.ceil((KINDS.length + BOSS_IDS.length) / COLS)

const ICON_FRAG = /* glsl */ `
precision highp sampler2DArray;
in vec2 vUv;
out vec4 o;
uniform sampler2DArray uTile;
uniform sampler2DArray uShape;
uniform sampler2D uBossColor;
uniform sampler2D uBossShape;
uniform float uLayer; // 負なら番人
void main() {
  vec2 uv = vec2(vUv.x, 1. - vUv.y);
  vec4 c, s;
  if (uLayer >= 0.) {
    uv = (uv - .5) * 1.04 + .5;
    c = texture(uTile, vec3(uv, uLayer));
    s = texture(uShape, vec3(uv, uLayer));
  } else {
    // 番人の面は横長なので、上下に余白を取る
    uv.y = (uv.y - .5) * 1.2 + .5;
    float inside = step(0., uv.y) * step(uv.y, 1.);
    c = texture(uBossColor, uv) * vec4(1., 1., 1., inside);
    s = texture(uBossShape, uv);
  }
  vec3 n = normalize(vec3((s.xy * 2. - 1.) * 1.5, 1.));
  vec3 l = normalize(vec3(-.5, -.75, .8));
  float d = max(dot(n, l), 0.);
  float spec = pow(max(dot(n, normalize(l + vec3(0., 0., 1.))), 0.), 24.) * s.w;
  vec3 col = c.rgb * c.rgb * (.35 + d * 1.35) + spec * .35 + c.rgb * c.rgb * s.z * 1.1;
  o = vec4(sqrt(clamp(col, 0., 1.)) * c.a, c.a);
}
`

/** 盤面と同じ素材を使って、画面のアイコンをまとめた画像を 1 枚作る */
export async function bakeIconSheet(): Promise<string | null> {
  const canvas = document.createElement('canvas')
  canvas.width = COLS * SIZE
  canvas.height = ROWS * SIZE
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false })
  if (!gl) return null
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
  const quad = gl.createVertexArray()!
  gl.bindVertexArray(quad)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  const atlas = new Atlas(gl, quad)
  const program = createProgram(gl, FULL_VERT, ICON_FRAG)
  const bind = (unit: number, target: number, tex: WebGLTexture, name: string) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(target, tex)
    gl.uniform1i(program.loc(name), unit)
  }
  const cell = (index: number) => {
    const row = ROWS - 1 - Math.floor(index / COLS)
    gl.viewport((index % COLS) * SIZE, row * SIZE, SIZE, SIZE)
  }
  const draw = (index: number, layer: number, boss: BossId) => {
    const face = atlas.boss(boss, false)
    program.use()
    bind(0, gl.TEXTURE_2D_ARRAY, atlas.tiles.color, 'uTile')
    bind(1, gl.TEXTURE_2D_ARRAY, atlas.tiles.shape, 'uShape')
    bind(2, gl.TEXTURE_2D, face.color, 'uBossColor')
    bind(3, gl.TEXTURE_2D, face.shape, 'uBossShape')
    gl.uniform1f(program.loc('uLayer'), layer)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindVertexArray(quad)
    cell(index)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  gl.disable(gl.BLEND)
  for (const [i, kind] of KINDS.entries()) draw(i, kind * VARIANTS + 1, 'rock')
  for (const [i, id] of BOSS_IDS.entries()) draw(KINDS.length + i, -1, id)
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done))
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return blob && URL.createObjectURL(blob)
}

function at(index: number) {
  return {
    backgroundSize: `${COLS * 100}% ${ROWS * 100}%`,
    backgroundPosition: `${((index % COLS) / (COLS - 1)) * 100}% ${(Math.floor(index / COLS) / (ROWS - 1)) * 100}%`,
  }
}

/** アイコン画像の中の位置を、CSS の値で返す。アイコンのない種類なら null */
export function blockSprite(kind: number) {
  const i = KINDS.indexOf(kind)
  return i < 0 ? null : at(i)
}
export const bossSprite = (id: BossId) => at(KINDS.length + BOSS_IDS.indexOf(id))
