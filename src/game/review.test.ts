import { describe, expect, it } from 'vitest'
import { runToEnd, Sim, TICK_RATE } from '../core/sim.ts'
import type { RunConfig } from '../core/types.ts'
import { reviewOf } from './review.ts'
import type { RunSummary } from './save.ts'

const plan: Omit<RunConfig, 'seed'> = {
  stage: 'moss',
  target: 6,
  flame: { id: 'ember', plus: 0 },
  lantern: { id: 'old', plus: 0 },
  tools: [],
}

/** 条件に合う挑戦を、シードを変えながら探す */
function findRun(over: Partial<RunConfig>, matches: (sim: Sim) => boolean): Sim {
  for (let seed = 1; seed <= 300; seed++) {
    const sim = runToEnd({ ...plan, ...over, seed })
    if (matches(sim)) return sim
  }
  throw new Error('条件に合う挑戦が見つかりませんでした')
}

describe('別の選択をした場合の結末', () => {
  it.for([
    { outcome: 'success', result: '突破できる' },
    { outcome: 'fail', result: '灯りが尽きる' },
  ])('生還した挑戦では、目標を1つ深くした場合の結末を示す: $result', ({ outcome }) => {
    // Arrange
    const deeper = (sim: Sim) => runToEnd({ ...sim.cfg, target: 4 })
    const sim = findRun(
      { target: 3 },
      (s) => s.outcome === 'success' && deeper(s).outcome === outcome,
    )

    // Act
    const { ending, shortage } = reviewOf([], sim)

    // Assert
    const { floor, progress, lightRatio } = deeper(sim)
    expect(ending).toEqual({ outcome, floor, progress, light: lightRatio })
    expect(shortage).toBeNull()
  })

  it('踏破した挑戦では、これより深い階層がないので示さない', () => {
    // Arrange
    const sim = findRun({ lantern: { id: 'old', plus: 6 } }, (s) => s.outcome === 'success')

    // Act
    const { ending, shortage } = reviewOf([], sim)

    // Assert
    expect(ending).toBeNull()
    expect(shortage).toBeNull()
  })

  it('リタイアした挑戦では、同じ目標のまま続けた場合の結末を示す', () => {
    // Arrange
    const sim = new Sim({ ...plan, target: 2, seed: 1 })
    while (sim.tick < 30 * TICK_RATE) sim.step()
    sim.retire()

    // Act
    const { ending } = reviewOf([], sim)

    // Assert
    const { outcome, floor } = runToEnd(sim.cfg)
    expect(ending).toMatchObject({ outcome, floor })
  })
})

describe('突破に足りなかった灯り', () => {
  it.for([
    { margin: 0.001, cleared: true },
    { margin: -0.001, cleared: false },
  ])(
    '足りなかった分に$marginを加えた灯りがあれば、示した時間で突破する: $cleared',
    ({ margin, cleared }) => {
      // Arrange
      const sim = findRun({}, (s) => s.outcome === 'fail')
      const retried = new Sim(sim.cfg)
      while (retried.tick < sim.tick - 1) retried.step()

      // Act
      const { shortage } = reviewOf([], sim)

      // Assert
      expect.assert(shortage != null)
      retried.light += shortage.light + margin
      while (retried.tick < sim.tick + shortage.ticks && !retried.outcome) retried.step()
      expect(retried.log.some((e) => e.k === 'clear' && e.floor === sim.floor)).toBe(cleared)
    },
  )

  it.for([{ cleared: true }, { cleared: false }])(
    '脱出した挑戦では、帰還の羽がなくても突破できたかが分かる: $cleared',
    ({ cleared }) => {
      // Arrange
      const wouldClear = (sim: Sim) => runToEnd({ ...sim.cfg, tools: [] }).floor > sim.floor
      const sim = findRun(
        { tools: ['feather'] },
        (s) => s.outcome === 'escape' && s.floor < s.target && wouldClear(s) === cleared,
      )

      // Act
      const { shortage } = reviewOf([], sim)

      // Assert
      expect.assert(shortage != null)
      expect(shortage.light < 0).toBe(cleared)
    },
  )
})

describe('過去の挑戦との比較', () => {
  const floors = (n: number) => Array.from({ length: n }, () => ({ ticks: 600, left: 0.5 }))
  const past = (over: Partial<RunSummary>): RunSummary => ({
    cfg: { ...plan, seed: 1 },
    endedAt: 0,
    outcome: 'fail',
    cause: 'time',
    cleared: 0,
    ticks: 0,
    floors: [],
    ...over,
  })
  const sim = findRun({ target: 3 }, (s) => s.outcome === 'success')

  it('両方が突破した最も深い階層で比べ、同じ深さなら新しい挑戦を選ぶ', () => {
    // Arrange
    const runs = [
      past({ endedAt: 50, cleared: 1, floors: floors(2) }),
      past({ endedAt: 40, cleared: 2, floors: floors(3) }),
      past({ endedAt: 30, cleared: 2, floors: floors(3) }),
    ]

    // Act
    const { comparison } = reviewOf(runs, sim)

    // Assert
    expect(comparison).toMatchObject({ floor: 2, run: { endedAt: 40 }, past: { light: 0.5 } })
  })

  it('階層を突破した時点の、残りの灯りと経過時間を示す', () => {
    // Arrange
    const runs = [past({ cleared: 2, floors: floors(3) })]

    // Act
    const { comparison } = reviewOf(runs, sim)

    // Assert
    const cleared = sim.log.find((e) => e.k === 'clear' && e.floor === 2)
    expect.assert(cleared != null)
    expect(comparison?.now).toEqual({ light: sim.history[1]!.lightLeft, ticks: cleared.t })
  })

  it.for([
    { name: '別のステージの挑戦', run: { cfg: { ...plan, stage: 'steel', seed: 1 } } },
    { name: '1層も突破していない挑戦', run: { cleared: 0 } },
    { name: '階層ごとの要約がない挑戦', run: { floors: [] } },
  ] satisfies { name: string; run: Partial<RunSummary> }[])('$nameとは比べない', ({ run }) => {
    // Arrange
    const runs = [past({ cleared: 2, floors: floors(3), ...run })]

    // Act
    const { comparison } = reviewOf(runs, sim)

    // Assert
    expect(comparison).toBeNull()
  })
})
