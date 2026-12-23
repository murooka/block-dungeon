import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { B, BLOCKS } from './blocks.ts'
import { FLAME_IDS, LANTERN_IDS, TOOL_IDS } from './gear.ts'
import { lootPlus } from './loot.ts'
import { mixSeed, Rng } from './rng.ts'
import { RULES_VERSION, runToEnd, Sim, TICK_RATE } from './sim.ts'
import { buildFloor, depthOf, STAGE_LIST, STAGES } from './stages.ts'
import { NO_EVENTS, type RunConfig, type SimEvents } from './types.ts'

function config(over: Partial<RunConfig> = {}): RunConfig {
  return {
    stage: 'moss',
    target: 3,
    flame: { id: 'ember', plus: 0 },
    lantern: { id: 'old', plus: 0 },
    tools: [],
    seed: 1,
    ...over,
  }
}

/** 状態をまるごと比べるための要約 */
function digest(sim: Sim): string {
  return JSON.stringify([
    sim.tick,
    sim.floor,
    sim.outcome,
    sim.light,
    sim.loot,
    sim.log,
    sim.history,
    [...sim.hp],
    [...sim.bx].slice(0, sim.balls),
    [...sim.by].slice(0, sim.balls),
  ])
}

describe('同じ条件からは同じ結果になる', () => {
  it.each(STAGE_LIST.map((s) => s.id))('%s', (stage) => {
    const cfg = config({
      stage,
      target: 2,
      flame: { id: 'split', plus: 8 },
      lantern: { id: 'reaper', plus: 8 },
      tools: ['seed', 'bomb', 'wine'],
      seed: 42,
    })
    expect(digest(runToEnd(cfg))).toBe(digest(runToEnd(cfg)))
  })

  it('結果が変わる修正をしたら、RULES_VERSION も増やしている', () => {
    // 火、ランタン、道具を変えながら、全ステージを最後の層まで進めた結果のハッシュ。
    // 一致しなければ、進行中の挑戦の展開が変わる修正が入っている。意図した修正なら、
    // RULES_VERSION を 1 つ増やしてから、下の値を更新する。
    const hash = createHash('sha256')
    for (const [i, s] of STAGE_LIST.entries()) {
      const plus = s.power + 2
      const cfg = config({
        stage: s.id,
        target: Math.min(s.floors, 18),
        flame: { id: FLAME_IDS[i % FLAME_IDS.length]!, plus },
        lantern: { id: LANTERN_IDS[i % LANTERN_IDS.length]!, plus },
        tools: [i, i + 4, i + 8].map((n) => TOOL_IDS[n % TOOL_IDS.length]!),
        seed: 100 + i,
      })
      hash.update(digest(runToEnd(cfg)))
    }
    const result = hash.digest('hex').slice(0, 16)
    expect({ rules: RULES_VERSION, result }).toEqual({ rules: 1, result: '3bf418cec9af0359' })
  })

  it('描画用の通知を受け取っても、計算の結果は変わらない', () => {
    const cfg = config({ flame: { id: 'bolt', plus: 3 }, seed: 9 })
    const plain = runToEnd(cfg)
    const watched = new Sim(cfg)
    let count = 0
    watched.events = new Proxy(watched.events, { get: () => () => count++ })
    while (!watched.outcome) watched.step()
    expect(count).toBeGreaterThan(0)
    expect(digest(watched)).toBe(digest(plain))
  })

  it('実行環境によって値が変わりうる機能を、計算に使っていない', () => {
    const banned =
      /Math\.(random|sin|cos|tan|atan2?|exp|log2?|log10|pow|hypot|cbrt)|Date\b|performance|crypto|\*\*(?! 2\b)/
    for (const file of readdirSync(import.meta.dirname)) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue
      const code = readFileSync(`${import.meta.dirname}/${file}`, 'utf8').replaceAll(
        /\/\*[\s\S]*?\*\/|\/\/.*/g,
        '',
      )
      expect(code.match(banned)?.[0], file).toBeUndefined()
    }
  })
})

describe('計算の途中で、状態が壊れない', () => {
  // 装備と道具を乱数で組み合わせ、全ステージを一定時間だけ動かす
  const rng = new Rng(2024)
  const cases = STAGE_LIST.flatMap((s) =>
    Array.from({ length: 4 }, () => ({
      stage: s.id,
      target: s.floors,
      flame: { id: rng.pick(FLAME_IDS), plus: s.power + 2 },
      lantern: { id: rng.pick(LANTERN_IDS), plus: s.power + 2 },
      tools: [rng.pick(TOOL_IDS), rng.pick(TOOL_IDS)],
      seed: rng.int(1e9),
    })),
  )
  it.each(cases)('$stage $flame.id $lantern.id $tools', (cfg) => {
    const sim = new Sim(cfg)
    for (let n = 0; n < 60 * 60 * 12 && !sim.outcome; n++) {
      sim.step()
      if (n % 97 !== 0) continue
      let counted = 0
      let seals = 0
      for (const k of sim.kind) {
        if (BLOCKS[k]!.counted) counted++
        if (k === B.seal) seals++
      }
      expect(sim.alive).toBe(counted)
      if (sim.sealsTotal > 0) expect(sim.seals).toBe(seals)
      expect(sim.light).toBeLessThanOrEqual(sim.stats.capacity + 1e-9)
      expect(sim.balls).toBeGreaterThanOrEqual(1)
      for (let i = 0; i < sim.balls; i++) {
        const x = sim.bx[i]!
        const y = sim.by[i]!
        expect(x >= 0 && x < sim.w && y >= 0 && y < sim.h).toBe(true)
        expect(sim.kind[Math.floor(y) * sim.w + Math.floor(x)]).toBe(B.empty)
        expect(Math.abs(sim.dx[i]! ** 2 + sim.dy[i]! ** 2 - 1)).toBeLessThan(1e-6)
      }
    }
  })
})

describe('地形', () => {
  it.each(STAGE_LIST.map((s) => [s.id, s] as const))('%s は、どの層も掘れる', (_, stage) => {
    for (let floor = 1; floor <= Math.min(stage.floors, 20); floor++) {
      for (let seed = 1; seed <= 12; seed++) {
        const b = buildFloor(stage, floor, mixSeed(seed, 5))
        const start = b.get(Math.floor(b.start.x), Math.floor(b.start.y))
        expect(start).toBe(B.empty)
        if (stage.goal === 'seals') {
          expect(b.cells.filter((k) => k === B.seal).length).toBeGreaterThanOrEqual(3)
        } else if (b.bosses.length === 0) {
          expect(b.countTargets()).toBeGreaterThan(60)
        }
        const last = floor === stage.floors && stage.goal === 'ratio' && stage.id !== 'endless'
        expect(b.bosses.length, `${stage.id} ${floor}`).toBe(
          last || stage.id === 'guardians' || (stage.id === 'endless' && floor % 5 === 0) ? 1 : 0,
        )
      }
    }
  })
})

describe('層の深さ', () => {
  it('最初の層が 0、最後の層が 1 で、果てなき縦穴だけは 1 を超える', () => {
    for (const s of STAGE_LIST) {
      expect(depthOf(s, 1)).toBe(0)
      if (s.id === 'endless') expect(depthOf(s, s.floors)).toBeGreaterThan(1)
      else expect(depthOf(s, s.floors)).toBe(1)
    }
  })

  it('深い層ほど強い装備が見つかり、最後の層では目安の強さに届く', () => {
    const rng = new Rng(3)
    const range = (floor: number) => {
      const list = Array.from({ length: 200 }, () => lootPlus(STAGES.swamp, floor, rng))
      return [Math.min(...list), Math.max(...list)]
    }
    const { swamp } = STAGES
    expect(range(1)).toEqual([swamp.power - 2, swamp.power - 2])
    expect(range(swamp.floors)).toEqual([swamp.power, swamp.power])
    for (let f = 2; f <= swamp.floors; f++) {
      expect(range(f)[0]).toBeGreaterThanOrEqual(range(f - 1)[0]!)
    }
  })

  it('深い層ほど、同じ時間で失う灯りが多い', () => {
    const cfg = config({ target: 6, flame: { id: 'hammer', plus: 12 } })
    const { history } = runToEnd({ ...cfg, lantern: { id: 'old', plus: 12 } })
    const pace = history.map((f) => f.lost.time / f.ticks)
    expect(pace).toHaveLength(6)
    expect(pace).toEqual(pace.toSorted((a, b) => a - b))
  })

  it('目標の層を突破すると、深さに見合った装備が最後に 1 つ見つかる', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const strong = {
        flame: { id: 'hammer', plus: 12 },
        lantern: { id: 'old', plus: 12 },
      } as const
      const sim = runToEnd(config({ stage: 'steel', target: 4, seed, ...strong }))
      expect(sim.outcome).toBe('success')
      const last = sim.loot.at(-1)!
      expect(last.type === 'flame' || last.type === 'lantern').toBe(true)
      expect(sim.log.at(-2)).toMatchObject({ k: 'loot', item: last })
    }
  })
})

describe('ステージの特徴', () => {
  it.each([
    ['thorn', 'thorn'],
    ['swamp', 'poison'],
    ['magazine', 'blast'],
  ] as const)('%s では、番人のいる層に着く前から、%s で灯りを失う', (stage, cause) => {
    // 浅い層を往復して備え方を考える遊びなので、特徴が番人の層にだけ偏ってはいけない
    const { power } = STAGES[stage]
    const gear = {
      flame: { id: 'ember', plus: power },
      lantern: { id: 'old', plus: power },
    } as const
    let lost = 0
    let all = 0
    for (let seed = 1; seed <= 4; seed++) {
      for (const f of runToEnd(config({ stage, target: 5, seed, ...gear })).history) {
        lost += f.lost[cause]
        all += Object.values(f.lost).reduce((a, b) => a + b)
      }
    }
    expect(lost / all).toBeGreaterThan(0.15)
  })
})

describe('封印の迷宮', () => {
  it('運が悪くても、封印石を探して長く迷うことはない', () => {
    // 掘る時間がほとんどかからない強い装備で、迷う時間だけを見る
    for (const flame of ['ember', 'seeker'] as const) {
      for (let seed = 1; seed <= 4; seed++) {
        const gear = { flame: { id: flame, plus: 24 }, lantern: { id: 'old', plus: 24 } } as const
        const sim = new Sim(config({ stage: 'maze', target: 9, seed, ...gear }))
        const limit = 20 * 60 * TICK_RATE
        while (!sim.outcome && sim.floorTick < limit) {
          sim.light = sim.stats.capacity
          sim.step()
        }
        expect(sim.outcome, `${flame} シード${seed} ${sim.floor}層`).toBe('success')
      }
    }
  })
})

describe('装備と道具', () => {
  const lossOf = (cfg: RunConfig, cause: 'thorn' | 'poison' | 'time') => {
    let total = 0
    for (let seed = 1; seed <= 6; seed++) {
      const sim = new Sim({ ...cfg, seed })
      for (let n = 0; n < 60 * 90 && !sim.outcome; n++) {
        sim.light = sim.stats.capacity
        sim.step()
      }
      sim.retire()
      for (const f of sim.history) total += f.lost[cause]
    }
    return total
  }
  const thorn = config({ stage: 'thorn', target: 10 })
  const swamp = config({ stage: 'swamp', target: 10 })

  it('茨除けのランタンと革の手甲は、茨で失う灯りを減らす', () => {
    const plain = lossOf(thorn, 'thorn')
    expect(plain).toBeGreaterThan(0)
    expect(lossOf({ ...thorn, lantern: { id: 'guard', plus: 0 } }, 'thorn')).toBeLessThan(plain / 2)
    expect(lossOf({ ...thorn, tools: ['glove'] }, 'thorn')).toBeCloseTo(plain / 2)
  })

  it('銀のランタンと解毒の香は、毒で失う灯りを減らす', () => {
    const plain = lossOf(swamp, 'poison')
    expect(plain).toBeGreaterThan(0)
    expect(lossOf({ ...swamp, lantern: { id: 'silver', plus: 0 } }, 'poison')).toBeLessThan(
      plain / 4,
    )
    expect(lossOf({ ...swamp, tools: ['incense'] }, 'poison')).toBeCloseTo(plain * 0.3)
  })

  it('貫きの火は、当たったブロックの後ろにも同時にダメージを与える', () => {
    /** 火が 1 つのあいだに、同じ瞬間に 2 つ以上のブロックへ当たった回数 */
    const doubles = (flame: 'ember' | 'lance') => {
      const sim = new Sim(config({ flame: { id: flame, plus: 0 } }))
      let hits = 0
      const events: SimEvents = { ...NO_EVENTS, hit: () => void hits++ }
      sim.events = events
      let count = 0
      for (let n = 0; n < 60 * 60 && !sim.outcome; n++) {
        hits = 0
        sim.step()
        if (sim.balls === 1 && hits >= 3) count++
      }
      return count
    }
    expect(doubles('ember')).toBe(0)
    expect(doubles('lance')).toBeGreaterThan(0)
  })

  it('稲妻は、届く範囲に茨があれば、ほかのブロックより先に狙う', () => {
    const sim = new Sim(config({ stage: 'thorn', flame: { id: 'bolt', plus: 0 } }))
    const range = sim.stats.bolt!.range
    let struck = -1
    let casting = -1
    let aimed = 0
    sim.events = {
      ...NO_EVENTS,
      hit: (cell) => void (struck = cell),
      bolt: (x, y, tx, ty) => {
        // 1 度に何本か走るうちの、最初の 1 本だけを見る
        if (casting === struck) return
        casting = struck
        const thorns = [...sim.kind.keys()].filter((c) => {
          const ex = (c % sim.w) + 0.5 - x
          const ey = Math.floor(c / sim.w) + 0.5 - y
          return sim.kind[c] === B.thorn && c !== struck && ex * ex + ey * ey <= range * range
        })
        if (thorns.length === 0) return
        expect(thorns).toContain(Math.floor(ty) * sim.w + Math.floor(tx))
        aimed++
      },
    }
    for (let n = 0; n < 60 * 60 && !sim.outcome; n++) sim.step()
    expect(aimed).toBeGreaterThan(0)
  })

  it('油瓶は、灯りが減ったときに 1 度だけ使われる', () => {
    const sim = runToEnd(config({ target: 6, tools: ['oil'] }))
    expect(sim.spent).toEqual(['oil'])
    expect(sim.log.filter((e) => e.k === 'tool')).toHaveLength(1)
  })

  it('帰還の羽があれば、灯りが尽きる前に戻る', () => {
    const sim = runToEnd(config({ stage: 'abyss', target: 12, tools: ['feather'] }))
    expect(sim.outcome).toBe('escape')
    expect(sim.light).toBeGreaterThan(0)
  })

  it.for([
    { goal: 'ブロックを壊す', stage: 'abyss' },
    { goal: '封印石を壊す', stage: 'maze' },
    { goal: '番人を倒す', stage: 'guardians' },
  ] as const)('灯りが尽きても、突破までの進み具合は尽きた時点のまま残る: $goal', ({ stage }) => {
    // Arrange
    const sim = new Sim(config({ stage, tools: ['wind'], seed: 3 }))
    let last = 0

    // Act
    while (!sim.outcome) {
      last = sim.progress
      sim.step()
    }

    // Assert
    expect(sim.outcome).toBe('fail')
    expect(last).toBeLessThan(1)
    expect(sim.progress).toBeCloseTo(last, 1)
  })

  it('途中であきらめると、挑んでいた層までの記録が残る', () => {
    const sim = new Sim(config())
    for (let n = 0; n < 600; n++) sim.step()
    sim.retire()
    expect(sim.outcome).toBe('retire')
    expect(sim.history.map((f) => f.floor)).toEqual([1])
  })
})
