import { describe, expect, it } from 'vitest'
import { Sim, TICK_RATE } from '../core/sim.ts'
import type { Outcome, RunConfig } from '../core/types.ts'
import type { Ending, Shortage } from '../game/review.ts'
import type { RunSummary } from '../game/save.ts'
import { outcomeText, progressText, whatIfText } from './review-text.ts'

const cfg: RunConfig = {
  stage: 'moss',
  target: 3,
  flame: { id: 'ember', plus: 0 },
  lantern: { id: 'old', plus: 0 },
  tools: [],
  seed: 1,
}

/** 結末と階層を決め打ちにした、終わった挑戦 */
function finished(outcome: Outcome, floor: number, target = floor): Sim {
  const sim = new Sim({ ...cfg, target })
  sim.outcome = outcome
  sim.floor = floor
  return sim
}

describe('どこまで進んだか', () => {
  it.for([
    { outcome: 'success', floor: 3, newBest: true, text: '初めて3層を突破した。' },
    { outcome: 'success', floor: 3, newBest: false, text: '3層を突破した。' },
    { outcome: 'success', floor: 6, newBest: true, text: '苔むす洞窟の最終階層を突破した。' },
    { outcome: 'escape', floor: 4, newBest: false, text: '4層で帰還の羽を使い、脱出した。' },
    { outcome: 'retire', floor: 2, newBest: false, text: '2層でリタイアした。' },
  ] as const)('$text', ({ outcome, floor, newBest, text }) => {
    // Act
    const actual = progressText(finished(outcome, floor), newBest)

    // Assert
    expect(actual).toBe(text)
  })

  it.for([
    { alive: 1, text: '5層の突破まで残り100%だった。' },
    { alive: 0.32, text: '5層の突破まで残り20%だった。' },
    { alive: 0.1501, text: '5層の突破まで残り1%だった。' },
  ])('ブロックが$alive残って失敗: $text', ({ alive, text }) => {
    // Arrange
    const sim = finished('fail', 5)
    sim.alive = sim.total * alive

    // Act
    const actual = progressText(sim, false)

    // Assert
    expect(actual).toBe(text)
  })
})

describe('別の選択をした場合', () => {
  const endingWith = (over: Partial<Ending>): Ending => ({
    outcome: 'fail',
    floor: 4,
    progress: 0,
    light: 0,
    ...over,
  })

  it.for<{ target: number; ending: Ending; text: string }>([
    {
      target: 3,
      ending: endingWith({ outcome: 'success', light: 0.25 }),
      text: '目標を4層にしていても突破でき、灯りは25%残っていた。',
    },
    {
      target: 5,
      ending: endingWith({ outcome: 'success', floor: 6, light: 0.003 }),
      text: '目標を6層にしていれば、灯りを1%残して踏破できていた。',
    },
    {
      target: 3,
      ending: endingWith({ progress: 0.76 }),
      text: '目標を4層にしていたら、突破まで残り24%で灯りが尽きていた。',
    },
    {
      target: 3,
      ending: endingWith({ floor: 3 }),
      text: '目標を4層にしていたら、3層で灯りが尽きていた。',
    },
    {
      target: 3,
      ending: endingWith({ outcome: 'escape' }),
      text: '目標を4層にしていたら、4層で帰還の羽を使い、脱出していた。',
    },
  ])('$target層で生還: $text', ({ target, ending, text }) => {
    // Act
    const actual = whatIfText(finished('success', target), {
      ending,
      shortage: null,
      comparison: null,
    })

    // Assert
    expect(actual).toBe(text)
  })

  it.for<{ target: number; ending: Ending; text: string }>([
    {
      target: 4,
      ending: endingWith({ outcome: 'success', light: 0.3 }),
      text: 'リタイアしなければ、灯りを30%残して生還できていた。',
    },
    {
      target: 6,
      ending: endingWith({ outcome: 'success', floor: 6, light: 0.3 }),
      text: 'リタイアしなければ、灯りを30%残して踏破できていた。',
    },
    {
      target: 6,
      ending: endingWith({ outcome: 'escape' }),
      text: 'リタイアしなければ、4層で帰還の羽を使い、脱出していた。',
    },
    {
      target: 6,
      ending: endingWith({ outcome: 'fail' }),
      text: 'リタイアしなくても、4層で灯りが尽きていた。',
    },
  ])('$target層を目指してリタイア: $text', ({ target, ending, text }) => {
    // Act
    const actual = whatIfText(finished('retire', 2, target), {
      ending,
      shortage: null,
      comparison: null,
    })

    // Assert
    expect(actual).toBe(text)
  })

  it.for<{ outcome: Outcome; shortage: Shortage | null; text: string }>([
    {
      outcome: 'fail',
      shortage: { light: 9.2, ticks: 114 * TICK_RATE },
      text: '灯りがあと10%（10）あれば、1分54秒後に突破できた。',
    },
    {
      outcome: 'fail',
      shortage: null,
      text: '灯りがあと1時間続いても、5層を突破できなかった。',
    },
    {
      outcome: 'escape',
      shortage: { light: -3, ticks: 60 * TICK_RATE },
      text: '脱出しなくても、5層を突破できていた。',
    },
    {
      outcome: 'escape',
      shortage: { light: 3, ticks: 60 * TICK_RATE },
      text: '脱出しなければ、5層を突破する前に灯りが尽きていた。',
    },
  ])('5層で$outcome: $text', ({ outcome, shortage, text }) => {
    // Arrange
    const sim = finished(outcome, 5)

    // Act
    const actual = whatIfText(sim, { ending: null, shortage, comparison: null })

    // Assert
    expect(actual).toBe(text)
  })
})

describe('挑戦の結末を1行にまとめる', () => {
  const floorsWith = (...left: number[]) => left.map((l) => ({ ticks: 600, left: l }))

  it.for<{ outcome: Outcome; cleared: number; floors: RunSummary['floors']; text: string }>([
    {
      outcome: 'success',
      cleared: 2,
      floors: floorsWith(0.9, 0.46),
      text: '2層を突破して生還、残りの灯り46%',
    },
    { outcome: 'success', cleared: 6, floors: floorsWith(0.46), text: '踏破、残りの灯り46%' },
    { outcome: 'success', cleared: 2, floors: [], text: '2層を突破して生還' },
    {
      outcome: 'escape',
      cleared: 1,
      floors: floorsWith(0.9, 0.08),
      text: '2層で脱出、残りの灯り8%',
    },
    { outcome: 'fail', cleared: 1, floors: floorsWith(0.9, 0), text: '2層で灯りが尽きた' },
    { outcome: 'retire', cleared: 1, floors: floorsWith(0.9, 0.7), text: '2層でリタイア' },
  ])('$text', ({ outcome, cleared, floors, text }) => {
    // Act
    const actual = outcomeText({ cfg, outcome, cleared, floors, endedAt: 0, cause: null, ticks: 0 })

    // Assert
    expect(actual).toBe(text)
  })
})
