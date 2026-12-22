import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { B, BLOCKS } from './blocks.ts'
import { FLAME_IDS, LANTERN_IDS, TOOL_IDS } from './gear.ts'
import { mixSeed, Rng } from './rng.ts'
import { runToEnd, Sim } from './sim.ts'
import { buildFloor, STAGE_LIST } from './stages.ts'
import type { RunConfig } from './types.ts'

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

  it('解毒の香は、毒を完全に防ぐ', () => {
    expect(lossOf(swamp, 'poison')).toBeGreaterThan(0)
    expect(lossOf({ ...swamp, tools: ['incense'] }, 'poison')).toBe(0)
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

  it('途中であきらめると、挑んでいた層までの記録が残る', () => {
    const sim = new Sim(config())
    for (let n = 0; n < 600; n++) sim.step()
    sim.retire()
    expect(sim.outcome).toBe('retire')
    expect(sim.history.map((f) => f.floor)).toEqual([1])
  })
})
