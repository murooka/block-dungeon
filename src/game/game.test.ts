import { describe, expect, it } from 'vitest'
import { runToEnd, Sim } from '../core/sim.ts'
import type { LootItem } from '../core/loot.ts'
import { STAGES } from '../core/stages.ts'
import {
  buy,
  canForge,
  canRestock,
  canTrain,
  depart,
  forge,
  forgeMaterials,
  gainItems,
  gearCount,
  keepsGear,
  type Plan,
  planProblem,
  refund,
  restock,
  scrapGear,
  settle,
  train,
} from './actions.ts'
import { healClock, Playback, realTick } from './playback.ts'
import {
  FIRST_RETURN,
  forgeCost,
  isOpen,
  restockCost,
  starterPlus,
  stockMerchant,
  toolSlots,
  trainCost,
  trainLimit,
} from './rules.ts'
import { type ActiveRun, loadSave, newSave, parseSave, type Save, storeSave } from './save.ts'

const starter: Plan = {
  stage: 'moss',
  target: 1,
  flame: { id: 'ember', plus: 0 },
  lantern: { id: 'old', plus: 0 },
  tools: [],
}
const equipped: Plan = {
  ...starter,
  target: 6,
  flame: { id: 'hammer', plus: 1 },
  lantern: { id: 'iron', plus: 0 },
  tools: ['oil', 'whet'],
}
const items: LootItem[] = [
  { type: 'flame', id: 'hammer', plus: 1 },
  { type: 'lantern', id: 'iron', plus: 0 },
  { type: 'tool', id: 'oil' },
  { type: 'tool', id: 'whet' },
]

const stocked = () => gainItems(newSave(0), items)
/** ステージをクリア済みにしたセーブ */
const cleared = (save: Save, ...ids: (keyof Save['stages'])[]): Save => ({
  ...save,
  stages: Object.fromEntries(ids.map((id) => [id, { tries: 1, clears: 1, best: 1, floors: [] }])),
})

/** 結果を決め打ちにした、終わった挑戦 */
function finished(save: Save, outcome: Sim['outcome'], loot: LootItem[] = []): Sim {
  const sim = new Sim(save.run!.cfg)
  sim.outcome = outcome
  sim.loot = loot
  return sim
}

describe('出発', () => {
  it('装備と道具は倉庫から出ていく', () => {
    const save = depart(stocked(), equipped, 1000, 7)
    expect(gearCount(save.stock, 'flame', 'hammer', 1)).toBe(0)
    expect(gearCount(save.stock, 'lantern', 'iron', 0)).toBe(0)
    expect(save.stock.tools).toMatchObject({ oil: 0, whet: 0 })
    expect(save.run).toMatchObject({ startedAt: 1000, seenTick: 0 })
  })

  it('初期装備は減らない', () => {
    expect(depart(newSave(0), starter, 0, 1).stock).toEqual(newSave(0).stock)
  })

  it.each([
    ['持っていない装備', { ...equipped, flame: { id: 'bolt', plus: 0 } }],
    ['開いていないステージ', { ...starter, stage: 'steel' }],
    ['道具の持ちすぎ', { ...starter, tools: ['oil', 'whet', 'bomb'] }],
    ['同じ道具を 2 つ', { ...starter, tools: ['oil', 'oil'] }],
    ['深すぎる目標', { ...starter, target: 7 }],
  ] as [string, Plan][])('%sでは出発できない', (_, plan) => {
    expect(planProblem(stocked(), plan)).not.toBeNull()
    expect(() => depart(stocked(), plan, 0, 1)).toThrow()
  })

  it('取り消すと、装備と道具がすべて戻る', () => {
    const before = stocked()
    const after = refund(depart(before, equipped, 0, 1))
    expect(after.run).toBeNull()
    expect(after.stock).toEqual(before.stock)
  })
})

describe('精算', () => {
  const loot: LootItem[] = [
    { type: 'flame', id: 'gale', plus: 0 },
    { type: 'shard', n: 10 },
    { type: 'tool', id: 'bomb' },
    { type: 'shard', n: 5 },
  ]
  const out = depart(stocked(), equipped, 0, 7)

  it('成功すると、装備と使わなかった油瓶が戻り、拾ったものがすべて手に入る', () => {
    const { save, result } = settle(out, finished(out, 'success', loot), 1, 3)
    expect(gearCount(save.stock, 'flame', 'hammer', 1)).toBe(1)
    expect(gearCount(save.stock, 'lantern', 'iron', 0)).toBe(1)
    expect(gearCount(save.stock, 'flame', 'gale', 0)).toBe(1)
    expect(save.stock.tools).toMatchObject({ oil: 1 + 1, whet: 0, bomb: 1 })
    expect(save.stock.shards).toBe(15)
    expect(result.bonus).toEqual(FIRST_RETURN)
  })

  it('失敗すると、装備も道具も拾ったものもすべて失う', () => {
    const { save, result } = settle(out, finished(out, 'fail', loot), 1, 3)
    expect(save.stock).toEqual({
      flames: [],
      lanterns: [],
      tools: { oil: 0, whet: 0 },
      shards: 0,
    })
    expect(result.lost).toHaveLength(2 + loot.length)
  })

  it('途中であきらめても、失敗と同じだけ失う', () => {
    const { save } = settle(out, finished(out, 'retire', loot), 1, 3)
    expect(save.stock.flames).toEqual([])
    expect(save.stock.shards).toBe(0)
  })

  it('身代わり人形があれば、失敗しても火とランタンは残る', () => {
    const own = gainItems(stocked(), [{ type: 'tool', id: 'doll' }])
    const run = depart(own, { ...equipped, tools: ['doll'] }, 0, 7)
    const { save } = settle(run, finished(run, 'fail', loot), 1, 3)
    expect(gearCount(save.stock, 'flame', 'hammer', 1)).toBe(1)
    expect(gearCount(save.stock, 'lantern', 'iron', 0)).toBe(1)
    expect(gearCount(save.stock, 'flame', 'gale', 0)).toBe(0)
    expect(save.stock.tools.doll).toBe(0)
  })

  it.for([
    { gear: '残り火と古びたランタン', plan: starter, keeps: true },
    { gear: '拾った火とランタン', plan: equipped, keeps: false },
    {
      gear: '拾った火と古びたランタン',
      plan: { ...equipped, lantern: starter.lantern },
      keeps: false,
    },
    {
      gear: '拾った火とランタンと身代わり人形',
      plan: { ...equipped, tools: ['doll'] satisfies Plan['tools'] },
      keeps: true,
    },
  ])('$gear を持っていくとき、失敗しても装備を失わない: $keeps', ({ plan, keeps }) => {
    // Act
    const actual = keepsGear(plan)

    // Assert
    expect(actual).toBe(keeps)
  })

  it('帰還の羽で戻ると、装備は残り、拾ったものは半分になる', () => {
    const { save, result } = settle(out, finished(out, 'escape', loot), 1, 3)
    expect(gearCount(save.stock, 'flame', 'hammer', 1)).toBe(1)
    expect(result.gained).toHaveLength(2)
  })

  it('最後の層を突破すると、次のステージが開き、報酬をもらえる', () => {
    const sim = finished(out, 'success')
    sim.floor = 6
    const { save, result } = settle(out, sim, 1, 3)
    expect(result.unlocked).toBe('steel')
    expect(isOpen(save, 'steel')).toBe(true)
    expect(result.bonus.length).toBeGreaterThan(FIRST_RETURN.length)
    // 2 回目からは報酬がない
    const plus = starterPlus(save, 'flame')
    const plan: Plan = {
      ...starter,
      target: 6,
      flame: { id: 'ember', plus },
      lantern: { id: 'old', plus },
    }
    const again = depart(save, plan, 0, 1)
    const second = finished(again, 'success')
    second.floor = 6
    expect(settle(again, second, 1, 3).result).toMatchObject({ bonus: [], unlocked: null })
  })

  it('通しで計算した挑戦の、層ごとの記録が残る', () => {
    const run = depart(newSave(0), { ...starter, target: 1 }, 0, 5)
    const sim = runToEnd(run.run!.cfg)
    const { save } = settle(run, sim, 1, 3)
    const record = save.stages.moss!
    expect(record.tries).toBe(1)
    expect(record.floors[0]).toMatchObject({ visits: 1 })
    expect(record.floors[0]!.lost.time).toBeGreaterThan(0)
    expect(save.merchant).toHaveLength(4)
    expect(parseSave(JSON.stringify(save))).toEqual(save)
  })
})

describe('拠点', () => {
  it('強化値が同じ装備を素材にして鍛えられる。種類は違ってもよい', () => {
    const rich = gainItems(stocked(), [{ type: 'shard', n: 100 }])
    expect(canForge(rich, 'flame', 'hammer', 1)).toBe(false)
    const pair = gainItems(rich, [
      { type: 'flame', id: 'gale', plus: 1 },
      { type: 'flame', id: 'lance', plus: 0 },
      { type: 'lantern', id: 'hearth', plus: 1 },
    ])
    expect(forgeMaterials(pair, 'flame', 'hammer', 1)).toEqual([{ id: 'gale', plus: 1, n: 1 }])
    const after = forge(pair, 'flame', 'hammer', 1, 'gale')
    expect(after.stock.flames).toEqual([
      { id: 'lance', plus: 0, n: 1 },
      { id: 'hammer', plus: 2, n: 1 },
    ])
    expect(after.stock.shards).toBe(100 - forgeCost(1))
    expect(canForge(after, 'flame', 'hammer', 2)).toBe(false)
    // 強化値が違うものは、素材にできない
    expect(() => forge(pair, 'flame', 'hammer', 1, 'lance')).toThrow()
  })

  it('自分自身を素材にはできない', () => {
    const one = gainItems(stocked(), [{ type: 'shard', n: 100 }])
    expect(() => forge(one, 'flame', 'hammer', 1, 'hammer')).toThrow()
    const twin = gainItems(one, [items[0]!])
    expect(forge(twin, 'flame', 'hammer', 1, 'hammer').stock.flames).toEqual([
      { id: 'hammer', plus: 2, n: 1 },
    ])
  })

  it('初期装備は欠片だけで鍛えられ、ステージを踏破しても弱くならない', () => {
    const rich = gainItems(cleared(newSave(0), 'moss'), [{ type: 'shard', n: 1000 }])
    const base = starterPlus(rich, 'flame')
    const once = train(rich, 'flame')
    expect(starterPlus(once, 'flame')).toBe(base + 1)
    expect(starterPlus(once, 'lantern')).toBe(base)
    expect(once.stock.shards).toBe(1000 - trainCost(base))
    // 鍛える前の強化値では出発できない
    const old: Plan = { ...starter, lantern: { id: 'old', plus: base } }
    expect(planProblem(once, { ...old, flame: { id: 'ember', plus: base } })).not.toBeNull()
    expect(planProblem(once, { ...old, flame: { id: 'ember', plus: base + 1 } })).toBeNull()
    // 踏破で上がる強さと、鍛えた強さの、高いほうになる
    const best = train(once, 'flame')
    const later = cleared(best, 'moss', 'steel')
    expect(starterPlus(later, 'flame')).toBeGreaterThanOrEqual(starterPlus(best, 'flame'))
    expect(starterPlus(later, 'lantern')).toBeGreaterThan(base)
    expect(canTrain(newSave(0), 'flame')).toBe(false)
  })

  it('初期装備は、いちばん先のステージの目安より 1 高いところまでしか鍛えられない', () => {
    let save = gainItems(cleared(newSave(0), 'moss'), [{ type: 'shard', n: 99_999 }])
    expect(trainLimit(save)).toBe(STAGES.steel.power + 1)
    while (canTrain(save, 'flame')) save = train(save, 'flame')
    expect(starterPlus(save, 'flame')).toBe(STAGES.steel.power + 1)
    expect(() => train(save, 'flame')).toThrow()
    // 次のステージが開くと、また鍛えられる
    const next = { ...save, stages: cleared(save, 'moss', 'steel').stages }
    expect(canTrain(next, 'flame')).toBe(true)
  })

  it('分解すると欠片になる', () => {
    const after = scrapGear(stocked(), 'flame', 'hammer', 1)
    expect(after.stock.flames).toEqual([])
    expect(after.stock.shards).toBeGreaterThan(0)
  })

  it('買った品は、もう一度は買えない', () => {
    const rich: Save = {
      ...gainItems(newSave(0), [{ type: 'shard', n: 100 }]),
      merchant: [{ item: { type: 'tool', id: 'bell' }, price: 30, sold: false }],
    }
    const after = buy(rich, 0)
    expect(after.stock).toMatchObject({ shards: 70, tools: { bell: 1 } })
    expect(() => buy(after, 0)).toThrow()
  })

  it('欠片を払うと、行商人の品ぞろえが入れ替わる', () => {
    const rich = gainItems(newSave(0), [{ type: 'shard', n: 500 }])
    // 1 度も挑戦していなければ、店はまだ開いていない
    expect(canRestock(rich)).toBe(false)
    const open = buy({ ...rich, merchant: stockMerchant(rich, 1) }, 2)
    const after = restock(open, 2)
    expect(after.stock.shards).toBe(open.stock.shards - restockCost(open))
    expect(after.merchant).toHaveLength(4)
    expect(after.merchant.every((g) => !g.sold)).toBe(true)
    expect(after.merchant).not.toEqual(open.merchant)
    const poor = { ...open, stock: { ...open.stock, shards: restockCost(open) - 1 } }
    expect(() => restock(poor, 2)).toThrow()
  })

  it('深くまで進んだことがあるほど、行商人の装備は強くなる', () => {
    const at = (best: number) => {
      const save = cleared(newSave(0), 'moss', 'steel', 'garden', 'thorn')
      const visited = {
        ...save,
        stages: { ...save.stages, swamp: { tries: 1, clears: 0, best, floors: [] } },
      }
      const plus = Array.from({ length: 30 }, (_, seed) => stockMerchant(visited, seed))
        .flat()
        .flatMap((g) => ('plus' in g.item ? [g.item.plus] : []))
      return [Math.min(...plus), Math.max(...plus)]
    }
    const { power, floors } = STAGES.swamp
    expect(at(0)).toEqual([power - 2, power - 1])
    expect(at(Math.ceil(floors * 0.6))).toEqual([power - 1, power])
    expect(at(floors - 1)).toEqual([power - 1, power])
  })

  it('クリアしたステージが増えると、初期装備が強くなり、道具の枠が増える', () => {
    expect([starterPlus(newSave(0), 'flame'), toolSlots(newSave(0))]).toEqual([0, 2])
    const later = cleared(newSave(0), 'moss', 'steel', 'garden')
    expect(starterPlus(later, 'flame')).toBeGreaterThan(0)
    expect(toolSlots(later)).toBe(3)
  })
})

describe('再生', () => {
  const start = depart(newSave(0), { ...starter, target: 2 }, 0, 11).run!
  const at = (seconds: number) => seconds * 1000

  it('留守のあいだの分を早送りで見せ、追いつくと等速に戻る', () => {
    const p = new Playback(start)
    let now = at(120)
    let top = 0
    let frames = 0
    p.advance(now, 1 / 60)
    expect(p.catchingUp).toBe(true)
    while (p.catchingUp && frames < 60 * 120) {
      now += 1000 / 60
      p.advance(now, 1 / 60)
      top = Math.max(top, p.speed)
      frames++
    }
    expect(p.catchingUp).toBe(false)
    expect(p.speed).toBe(1)
    expect(top).toBeGreaterThan(5)
    expect(p.sim.tick).toBe(realTick(start, now))
  })

  it('どう区切って進めても、通しの計算と同じ結末になる', () => {
    const p = new Playback(start)
    const now = at(4 * 3600)
    let frames = 0
    while (!p.done && frames++ < 60 * 600) p.advance(now, (1 + (frames % 5)) / 120)
    const whole = runToEnd(start.cfg)
    expect(p.done).toBe(true)
    expect(p.sim.tick).toBe(whole.tick)
    expect(p.sim.loot).toEqual(whole.loot)
    expect(p.endTick).toBe(whole.tick)
  })

  it('等速のあいだは、実時間とずれない', () => {
    const p = new Playback(start)
    for (let ms = 0; ms < 5000; ms += 7) p.advance(ms, 0.007)
    expect(p.sim.tick).toBe(realTick(start, 4998))
    expect(p.catchingUp).toBe(false)
  })

  it('見終えたところから再開し、省略すれば現在まで進む', () => {
    const p = new Playback({ ...start, seenTick: 1000 })
    expect(p.sim.tick).toBe(1000)
    p.skip(at(60))
    expect(p.sim.tick).toBe(3600)
  })

  it('時計が巻き戻っても、見終えたところから続く', () => {
    const run: ActiveRun = { ...start, startedAt: at(1000), seenTick: 6000 }
    expect(realTick(healClock(run, at(10)), at(10))).toBe(6000)
    expect(healClock(run, at(2000))).toBe(run)
  })
})

describe('保存', () => {
  const memory = (): Storage => {
    const map = new Map<string, string>()
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    } as Storage
  }

  it('保存して読み直すと、同じ内容になる', () => {
    const storage = memory()
    const save = depart(stocked(), equipped, 5, 7)
    storeSave(storage, save)
    expect(loadSave(storage, 9)).toEqual({ save, recovered: 'none' })
  })

  it('初期装備を鍛える機能がなかったころのデータも読める', () => {
    const { starter: _, ...old } = stocked()
    expect(parseSave(JSON.stringify(old))).toEqual(stocked())
  })

  it('階層ごとの要約がなかったころの、挑戦の記録も読める', () => {
    // Arrange
    const run = depart(newSave(0), starter, 0, 5)
    const { save } = settle(run, runToEnd(run.run!.cfg), 1, 3)
    const { floors: _, ...old } = save.runs[0]!

    // Act
    const parsed = parseSave(JSON.stringify({ ...save, runs: [old] }))

    // Assert
    expect(parsed?.runs).toEqual([{ ...old, floors: [] }])
  })

  it('壊れていたら控えから戻し、控えもなければ新しく始める', () => {
    const storage = memory()
    storeSave(storage, stocked())
    loadSave(storage, 0)
    storage.setItem('tomoshibi.save', '{"version":1')
    expect(loadSave(storage, 0)).toEqual({ save: stocked(), recovered: 'backup' })
    storage.setItem('tomoshibi.backup', '')
    expect(loadSave(storage, 3)).toEqual({ save: newSave(3), recovered: 'reset' })
  })
})
