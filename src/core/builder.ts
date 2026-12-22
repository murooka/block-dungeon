import { B, BLOCKS, type BlockId } from './blocks.ts'
import type { BossId } from './bosses.ts'
import type { Rng } from './rng.ts'

export interface BossPlacement {
  id: BossId
  x: number
  y: number
  w: number
  h: number
}

type CellTest = (kind: number, x: number, y: number) => boolean

/** 1 層ぶんの地形を組み立てる。乱数は渡された Rng だけから取る。 */
export class FloorBuilder {
  readonly w: number
  readonly h: number
  readonly rng: Rng
  readonly cells: Uint8Array
  readonly bosses: BossPlacement[] = []
  start: { x: number; y: number }

  constructor(w: number, h: number, rng: Rng) {
    this.w = w
    this.h = h
    this.rng = rng
    this.cells = new Uint8Array(w * h)
    this.start = { x: w / 2, y: h / 2 }
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h
  }

  get(x: number, y: number): number {
    return this.inside(x, y) ? this.cells[y * this.w + x]! : B.wall
  }

  set(x: number, y: number, kind: BlockId): void {
    if (this.inside(x, y)) this.cells[y * this.w + x] = kind
  }

  fill(kind: BlockId): void {
    this.cells.fill(kind)
  }

  rect(x: number, y: number, w: number, h: number, kind: BlockId): void {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, kind)
  }

  frame(x: number, y: number, w: number, h: number, kind: BlockId): void {
    for (let i = x; i < x + w; i++) {
      this.set(i, y, kind)
      this.set(i, y + h - 1, kind)
    }
    for (let j = y; j < y + h; j++) {
      this.set(x, j, kind)
      this.set(x + w - 1, j, kind)
    }
  }

  disc(cx: number, cy: number, r: number, kind: BlockId): void {
    const r2 = r * r
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x + 0.5 - cx
        const dy = y + 0.5 - cy
        if (dx * dx + dy * dy <= r2) this.set(x, y, kind)
      }
    }
  }

  /** 自然な洞窟の形に空洞をくり抜く。open は空洞になる割合の目安。 */
  caves(open: number, smooth = 3): void {
    const { w, h, rng } = this
    let map = new Uint8Array(w * h)
    for (let i = 0; i < map.length; i++) map[i] = rng.chance(open) ? 1 : 0
    for (let pass = 0; pass < smooth; pass++) {
      const next = new Uint8Array(w * h)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let n = 0
          for (let j = -1; j <= 1; j++) {
            for (let i = -1; i <= 1; i++) {
              const xx = x + i
              const yy = y + j
              if (xx >= 0 && yy >= 0 && xx < w && yy < h && map[yy * w + xx]) n++
            }
          }
          next[y * w + x] = n >= 5 ? 1 : 0
        }
      }
      map = next
    }
    for (let i = 0; i < map.length; i++) if (map[i]) this.cells[i] = B.empty
  }

  /** ふらつきながら進む坑道を掘る */
  tunnels(count: number, length: number, width: number, kind: BlockId = B.empty): void {
    const { rng } = this
    for (let n = 0; n < count; n++) {
      let x = rng.range(2, this.w - 2)
      let y = rng.range(2, this.h - 2)
      let dx = rng.range(-1, 1)
      let dy = rng.range(-1, 1)
      for (let s = 0; s < length; s++) {
        dx += rng.range(-0.55, 0.55)
        dy += rng.range(-0.55, 0.55)
        const len = Math.sqrt(dx * dx + dy * dy) || 1
        dx /= len
        dy /= len
        x += dx
        y += dy
        if (x < 1 || x > this.w - 1) {
          dx = -dx
          x += dx * 2
        }
        if (y < 1 || y > this.h - 1) {
          dy = -dy
          y += dy * 2
        }
        this.disc(x, y, width, kind)
      }
    }
  }

  /** つながった塊をいくつか置く。on で置き換えてよいマスを絞る。 */
  blobs(kind: BlockId, count: number, lo: number, hi: number, on: CellTest = solidTest): void {
    const { rng, w, h } = this
    for (let n = 0; n < count; n++) {
      const seed = this.find(on)
      if (!seed) return
      const size = rng.between(lo, hi)
      const edge = [seed]
      this.set(seed.x, seed.y, kind)
      for (let placed = 1; placed < size && edge.length > 0;) {
        const i = rng.int(edge.length)
        const at = edge[i]!
        const free = DIRS.filter(([dx, dy]) => {
          const x = at.x + dx
          const y = at.y + dy
          if (x < 0 || y < 0 || x >= w || y >= h) return false
          const k = this.cells[y * w + x]!
          return k !== kind && on(k, x, y)
        })
        if (free.length === 0) {
          edge.splice(i, 1)
          continue
        }
        const [dx, dy] = rng.pick(free)
        this.set(at.x + dx, at.y + dy, kind)
        edge.push({ x: at.x + dx, y: at.y + dy })
        placed++
      }
    }
  }

  /** 条件に合うマスへ、1 つずつ散らす。置けた数を返す。 */
  scatter(kind: BlockId, count: number, on: CellTest = solidTest): number {
    let placed = 0
    for (let n = 0; n < count; n++) {
      const at = this.find(on)
      if (!at) break
      this.set(at.x, at.y, kind)
      placed++
    }
    return placed
  }

  /** 条件に合うマスを 1 つ選ぶ */
  find(on: CellTest): { x: number; y: number } | null {
    const { rng, w, h } = this
    for (let t = 0; t < 60; t++) {
      const x = rng.int(w)
      const y = rng.int(h)
      if (on(this.cells[y * w + x]!, x, y)) return { x, y }
    }
    // 乱択で見つからなければ、端から数えて選ぶ
    const all: { x: number; y: number }[] = []
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) if (on(this.cells[y * w + x]!, x, y)) all.push({ x, y })
    }
    return all.length > 0 ? rng.pick(all) : null
  }

  /** 空洞に面したマスを選ぶための条件を作る */
  facingOpen(kinds: readonly number[]): CellTest {
    return (k, x, y) =>
      kinds.includes(k) && DIRS.some(([dx, dy]) => this.get(x + dx, y + dy) === B.empty)
  }

  /** 左半分を右半分へ写して、左右対称の遺跡のような形にする */
  mirror(): void {
    const { w, h, cells } = this
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w >> 1; x++) cells[y * w + (w - 1 - x)] = cells[y * w + x]!
    }
  }

  /** 開始地点の周りを空ける */
  openStart(x: number, y: number, r = 2.2): void {
    this.start = { x, y }
    this.disc(x, y, r, B.empty)
  }

  placeBoss(id: BossId, x: number, y: number, w: number, h: number): void {
    this.bosses.push({ id, x, y, w, h })
    this.rect(x, y, w, h, B.boss)
  }

  /**
   * 火が届かないブロックを岩盤に変える。
   * 届かないブロックが残ると、突破に必要な数を壊せなくなるため。
   */
  sealUnreachable(): void {
    const { w, h, cells } = this
    const seen = new Uint8Array(w * h)
    const queue = [Math.floor(this.start.y) * w + Math.floor(this.start.x)]
    seen[queue[0]!] = 1
    const portals: number[] = []
    for (let i = 0; i < cells.length; i++) if (cells[i] === B.portal) portals.push(i)
    while (queue.length > 0) {
      const c = queue.pop()!
      const x = c % w
      const y = (c - x) / w
      if (cells[c] === B.portal) {
        const pair = portals[portals.indexOf(c) ^ 1]
        if (pair !== undefined && !seen[pair]) {
          seen[pair] = 1
          queue.push(pair)
        }
      }
      for (const [dx, dy] of DIRS) {
        const xx = x + dx
        const yy = y + dy
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
        const n = yy * w + xx
        if (seen[n] || cells[n] === B.wall) continue
        seen[n] = 1
        queue.push(n)
      }
    }
    for (let i = 0; i < cells.length; i++) if (!seen[i]) cells[i] = B.wall
  }

  /** 突破に必要な数に数えるブロックの数 */
  countTargets(): number {
    let n = 0
    for (const k of this.cells) if (BLOCKS[k]!.counted) n++
    return n
  }
}

export const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

const solidTest: CellTest = (k) => k !== B.empty && k !== B.wall && k !== B.boss && k !== B.portal
