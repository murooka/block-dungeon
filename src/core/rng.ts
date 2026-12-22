/** 32 ビット整数をよくかき混ぜる。シードを組み合わせるときに使う。 */
function scramble(n: number): number {
  let h = n | 0
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad)
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97)
  return (h ^ (h >>> 15)) >>> 0
}

/** 複数の整数から 1 つのシードを作る。順序が違えば結果も変わる。 */
export function mixSeed(...parts: number[]): number {
  let h = 0x9e3779b9
  for (const p of parts) h = scramble((h + 0x9e3779b9) ^ scramble(p))
  return h >>> 0
}

/**
 * sfc32 による擬似乱数。同じシードなら必ず同じ列を返す。
 * 層の途中から計算し直せるように、層ごとに新しく作って使う。
 */
export class Rng {
  private a: number
  private b: number
  private c: number
  private d: number

  constructor(seed: number) {
    this.a = scramble(seed)
    this.b = scramble(this.a + 0x9e3779b9)
    this.c = scramble(this.b + 0x9e3779b9)
    this.d = 1
    for (let i = 0; i < 12; i++) this.next()
  }

  /** 0 以上 1 未満 */
  next(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0
    this.d = (this.d + 1) | 0
    this.a = this.b ^ (this.b >>> 9)
    this.b = (this.c + (this.c << 3)) | 0
    this.c = (this.c << 21) | (this.c >>> 11)
    this.c = (this.c + t) | 0
    return (t >>> 0) / 4294967296
  }

  /** 0 以上 n 未満の整数 */
  int(n: number): number {
    return Math.floor(this.next() * n)
  }

  /** lo 以上 hi 未満の実数 */
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next()
  }

  /** lo 以上 hi 以下の整数 */
  between(lo: number, hi: number): number {
    return lo + this.int(hi - lo + 1)
  }

  chance(p: number): boolean {
    return this.next() < p
  }

  pick<T>(items: readonly T[]): T {
    return items[this.int(items.length)]!
  }

  /** 重みに比例した確率で 1 つ選ぶ */
  weighted<T>(items: readonly (readonly [T, number])[]): T {
    let total = 0
    for (const [, w] of items) total += w
    let r = this.next() * total
    for (const [item, w] of items) {
      r -= w
      if (r < 0) return item
    }
    return items[items.length - 1]![0]
  }
}

/** 整数乗。Math.pow は実装によって末尾の桁が変わりうるので、掛け算だけで求める。 */
export function powInt(base: number, n: number): number {
  let r = 1
  for (let i = 0; i < n; i++) r *= base
  for (let i = 0; i > n; i--) r /= base
  return r
}
