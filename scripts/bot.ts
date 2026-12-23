// プレイヤーの進み方をまねて最初から遊び、ステージごとの挑戦回数と時間を測る。
// 倉庫、鍛冶、行商人、精算には、ゲームと同じ src/game の関数を使う。
//
// 使い方: node scripts/bot.ts [wise|plain] [人数] [最後のステージの番号] [--from=番号 [--broke]] [--log]
//   wise    装備とステージの相性を知っている
//   plain   相性を知らず、強化値の高い装備と、持っている道具を適当に選ぶ
//   --from  前に通しで遊んだときの、そのステージに着いた時点のセーブから始める
//   --broke --from と一緒に使う。ステージに着いたところで、手持ちをすべて失った状態から始める
//   --log   「人数」番目の 1 人だけを遊ばせ、挑戦ごとの記録を表示する
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { availableParallelism, constants, setPriority } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import {
  FLAME_IDS,
  type FlameId,
  LANTERN_IDS,
  type LanternId,
  type ToolId,
} from '../src/core/gear.ts'
import { mixSeed, Rng } from '../src/core/rng.ts'
import { runToEnd, TICK_RATE } from '../src/core/sim.ts'
import { depthOf, STAGE_LIST, type StageDef, type StageId } from '../src/core/stages.ts'
import type { Gear } from '../src/core/types.ts'
import {
  bestPlus,
  buy,
  canRestock,
  canTrain,
  depart,
  forge,
  forgeMaterials,
  type GearKind,
  restock,
  scrapGear,
  settle,
  train,
} from '../src/game/actions.ts'
import {
  forgeCost,
  frontier,
  gearPrice,
  isCleared,
  STARTER_FLAME,
  STARTER_LANTERN,
  starterPlus,
  toolPrice,
  toolSlots,
} from '../src/game/rules.ts'
import { newSave, type Save } from '../src/game/save.ts'
import { mean, simulate } from './pool.ts'

type Needs = Record<string, number>
type Mode = 'wise' | 'plain'
const needKey = (stage: StageId, flame: FlameId, lantern: LanternId) =>
  `${stage}/${flame}/${lantern}`

/** ステージごとに役立つ道具。前にあるほど優先する。 */
const GOOD_TOOLS: Partial<Record<StageId, ToolId[]>> = {
  moss: ['oil', 'wind', 'seed', 'bomb', 'wine'],
  steel: ['bomb', 'whet', 'oil', 'wind', 'seed'],
  garden: ['wine', 'bomb', 'wind', 'seed', 'oil'],
  thorn: ['glove', 'bomb', 'wine', 'oil', 'seed'],
  swamp: ['incense', 'bomb', 'oil', 'seed', 'wind'],
  frost: ['seed', 'bomb', 'wind', 'oil', 'wine'],
  magazine: ['glove', 'oil', 'bomb', 'wind', 'seed'],
  maze: ['whistle', 'whet', 'bomb', 'seed', 'oil'],
  guardians: ['wind', 'oil', 'glove', 'bomb', 'seed'],
  abyss: ['oil', 'wine', 'wind', 'glove', 'bomb'],
}

interface Loadout {
  flame: Gear<FlameId>
  lantern: Gear<LanternId>
  tools: ToolId[]
  margin: number
  cost: number
}

export interface StageLog {
  /** 何番目の人か */
  who: number
  stage: StageId
  tries: number
  fails: number
  hours: number
  /** 最後に使った組み合わせ。クリアしていれば、クリアした組み合わせになる。 */
  build: string
  cleared: boolean
}

/** 遊ばせるステージの範囲。番号は 1 から数える。 */
interface Range {
  from: number
  last: number
  /** 始めるときに、手持ちをすべて失っているか */
  broke: boolean
}

/** 強化値の差が、火とランタンのどちらで効くか */
const FLAME_WEIGHT = 0.6
const GIVE_UP = 60

class Player {
  save: Save = { ...newSave(0), welcomed: true }
  readonly rng: Rng
  readonly needs: Needs
  readonly mode: Mode
  readonly seed: number
  /** 相性を知らない人にとっての、装備の好み。ステージごとに変わる。 */
  private readonly taste = new Map<string, number>()
  /** ステージと目標の層ごとの、挑んだ回数。同じ目標を繰り返すほど飽きて、別の目標を選びやすくなる。 */
  private readonly visits = new Map<string, number>()
  /** 組み合わせごとに、これまでの見込みで到達した層。同じ組み合わせを考えるたびに増え、見込みが正確になる。 */
  private readonly tested = new Map<string, number[]>()

  constructor(seed: number, mode: Mode, needs: Needs) {
    this.seed = seed
    this.rng = new Rng(mixSeed(seed, 5))
    this.mode = mode
    this.needs = needs
  }

  /** 組み合わせが、ステージの最後まで進むのに足りている度合い。0 なら半々くらい。 */
  private margin(stage: StageDef, flame: Gear<FlameId>, lantern: Gear<LanternId>): number {
    const plus = flame.plus * FLAME_WEIGHT + lantern.plus * (1 - FLAME_WEIGHT) - stage.power
    if (this.mode === 'wise') return plus - this.needs[needKey(stage.id, flame.id, lantern.id)]!
    const key = `${stage.id}/${flame.id}/${lantern.id}`
    const taste = this.taste.get(key) ?? this.rng.range(0.5, 2)
    this.taste.set(key, taste)
    const plain = flame.id === STARTER_FLAME || lantern.id === STARTER_LANTERN ? 1.5 : 0
    return plus - taste - plain
  }

  /** 相性を知らない人も、使ってみた装備がステージに合っていたかどうかは覚える */
  private learn(stage: StageDef, { flame, lantern }: Loadout, won: boolean): void {
    const key = `${stage.id}/${flame.id}/${lantern.id}`
    const taste = this.taste.get(key)
    if (taste !== undefined) this.taste.set(key, taste + (won ? -0.2 : 0.7))
  }

  private loadouts(stage: StageDef): Loadout[] {
    const { stock } = this.save
    const flames = [{ id: STARTER_FLAME, plus: starterPlus(this.save, 'flame') }, ...stock.flames]
    const lanterns = [
      { id: STARTER_LANTERN, plus: starterPlus(this.save, 'lantern') },
      ...stock.lanterns,
    ]
    const price = (g: Gear<string>) =>
      g.id === STARTER_FLAME || g.id === STARTER_LANTERN ? 0 : gearPrice(g.plus)
    const all = flames.flatMap((f) =>
      lanterns.map((l) => {
        const flame = { id: f.id, plus: f.plus }
        const lantern = { id: l.id, plus: l.plus }
        return {
          flame,
          lantern,
          tools: [] as ToolId[],
          margin: this.margin(stage, flame, lantern),
          cost: price(f) + price(l),
        }
      }),
    )
    const ranked = all.toSorted((a, b) => b.margin - a.margin)
    const best = ranked[0]!
    const tools = this.pickTools(stage)
    const cheap = ranked.find((l) => l.cost <= best.cost * 0.5)!
    const starter = ranked.find((l) => l.cost === 0)!
    const list = [{ ...best, tools }, best, { ...(ranked[1] ?? best), tools }, cheap, starter]
    // 身代わり人形があれば、装備を失わずに深い層を試せる
    if ((stock.tools.doll ?? 0) > 0) {
      const rest = tools.slice(0, toolSlots(this.save) - 1)
      list.push({ ...best, tools: ['doll', ...rest], cost: 0 })
    }
    // 相性を知らない人は、使ったことのない組み合わせも気まぐれに試す
    if (this.mode === 'plain') list.push({ ...this.rng.pick(ranked.slice(0, 12)), tools })
    return list
  }

  private pickTools(stage: StageDef): ToolId[] {
    const has = (t: ToolId) => (this.save.stock.tools[t] ?? 0) > 0
    const good = (GOOD_TOOLS[stage.id] ?? []).filter(has)
    if (this.mode === 'plain') {
      const any = (Object.keys(this.save.stock.tools) as ToolId[]).filter(
        (t) => has(t) && t !== 'bell' && t !== 'feather' && t !== 'doll',
      )
      return any.toSorted(() => this.rng.next() - 0.5).slice(0, toolSlots(this.save))
    }
    return good.slice(0, toolSlots(this.save))
  }

  /** 拾えるものの値打ち。目標の層まで進んだときの合計を欠片に換算する。 */
  private gain(stage: StageDef, target: number): number {
    const best = (bestPlus(this.save, 'flame') + bestPlus(this.save, 'lantern')) / 2
    // 手持ちより強ければそのまま使え、1 段階下なら鍛える材料になる。それより弱ければ、分解するしかない。
    const gear = (f: number) => {
      const plus = Math.max(0, stage.power - 2 + depthOf(stage, f) * 2)
      const use = plus >= best ? 1 : plus >= best - 1 ? 0.6 : 0.2
      return gearPrice(Math.round(plus)) * use
    }
    let sum = gear(target)
    for (let f = 1; f <= target; f++) {
      const chests = 1.2 + (f === stage.floors ? 3 : 0)
      sum += chests * (0.46 * toolPrice(stage.power) + 0.44 * gear(f))
    }
    return sum * 0.7
  }

  /** 組み合わせで最後の層を目指したときに、突破できる層の数の見込み */
  private reach(stage: StageDef, { flame, lantern, tools }: Loadout): readonly number[] {
    const key = [stage.id, flame.id, flame.plus, lantern.id, lantern.plus, ...tools].join('/')
    const reached = this.tested.get(key) ?? []
    const more = reached.length === 0 ? 6 : reached.length < 12 ? 2 : 0
    for (let n = 0; n < more; n++) {
      const seed = this.rng.int(2 ** 31)
      const sim = runToEnd({ stage: stage.id, target: stage.floors, flame, lantern, tools, seed })
      reached.push(sim.outcome === 'success' ? sim.floor : sim.floor - 1)
    }
    this.tested.set(key, reached)
    return reached
  }

  /** 持ち物、目標の層、見込みを比べて、次の挑戦を決める */
  private decide(
    stage: StageDef,
    tries: number,
  ): { loadout: Loadout; target: number; odds: number } {
    // 新しいステージが開くことの値打ち
    // 足踏みが続くほど、危ない橋を渡るようになる
    const prize = this.gain(stage, stage.floors) * (2 + tries / 10)
    let best = { loadout: null as Loadout | null, target: 1, odds: 0, value: -Infinity }
    for (const loadout of this.loadouts(stage)) {
      const reached = this.reach(stage, loadout)
      const toolCost = loadout.tools.length * toolPrice(stage.power) * 0.7
      for (let target = 1; target <= stage.floors; target++) {
        // 少ない見込みだけでは決めつけない
        const wins = reached.filter((r) => r >= target).length
        const odds = wins === 0 ? 0 : (wins + 0.3) / (reached.length + 0.6)
        const fresh = 0.88 ** (this.visits.get(`${stage.id}/${target}`) ?? 0)
        const win = this.gain(stage, target) * fresh + (target === stage.floors ? prize : 0)
        const value = odds * win - (1 - odds) * loadout.cost * 1.2 - toolCost
        if (value > best.value) best = { loadout, target, odds, value }
      }
    }
    return { loadout: best.loadout!, target: best.target, odds: best.odds }
  }

  /** 種類ごとの、ステージとの相性。小さいほど向いている。 */
  private affinity(stage: StageDef, kind: GearKind, id: string): number {
    const with0 = (other: string) =>
      kind === 'flame'
        ? -this.margin(stage, { id: id as FlameId, plus: 0 }, { id: other as LanternId, plus: 0 })
        : -this.margin(stage, { id: other as FlameId, plus: 0 }, { id: id as LanternId, plus: 0 })
    return mean((kind === 'flame' ? LANTERN_IDS : FLAME_IDS).map(with0))
  }

  /** 強化値の高いものから順に、向いているものを残し、向いていないものを素材にして鍛える */
  private smith(stage: StageDef): void {
    for (const kind of ['flame', 'lantern'] as const) {
      for (;;) {
        const list = kind === 'flame' ? this.save.stock.flames : this.save.stock.lanterns
        const best = bestPlus(this.save, kind)
        const levels = [...new Set(list.map((g) => g.plus))].toSorted((x, y) => y - x)
        const level = levels.find((plus) => {
          // 手持ちの最高に届かない鍛冶は、欠片に余裕があるときだけにする
          const spare = plus + 1 >= best ? 1 : plus + 1 >= best - 1 ? 3 : Infinity
          const pieces = list.filter((g) => g.plus === plus).reduce((n, g) => n + g.n, 0)
          return pieces >= 2 && this.save.stock.shards >= forgeCost(plus) * spare
        })
        if (level === undefined) break
        const keep = list
          .filter((g) => g.plus === level)
          .toSorted(
            (x, y) => this.affinity(stage, kind, x.id) - this.affinity(stage, kind, y.id),
          )[0]!
        const waste = forgeMaterials(this.save, kind, keep.id, level).toSorted(
          (x, y) => this.affinity(stage, kind, y.id) - this.affinity(stage, kind, x.id),
        )[0]!
        this.save = forge(this.save, kind, keep.id, level, waste.id)
      }
    }
  }

  /** 鍛冶と買い物 */
  private town(stage: StageDef): void {
    this.smith(stage)
    // 手持ちの最高より 3 段階以上低い装備は、もう使わない
    for (const kind of ['flame', 'lantern'] as const) {
      const best = bestPlus(this.save, kind)
      const list = kind === 'flame' ? this.save.stock.flames : this.save.stock.lanterns
      for (const g of list) {
        if (g.plus > best - 3) continue
        for (let n = 0; n < g.n; n++) this.save = scrapGear(this.save, kind, g.id, g.plus)
      }
    }
    // 欠片に余裕があるあいだは、品ぞろえを入れ替えてもらいながら買い進める
    const rich = gearPrice(stage.power) * 1.8
    for (let visit = 0; visit < 20; visit++) {
      this.smith(stage)
      this.shop(stage)
      this.smith(stage)
      if (!canRestock(this.save) || this.save.stock.shards < rich) return
      this.save = restock(this.save, this.rng.int(2 ** 31))
    }
  }

  private shop(stage: StageDef): void {
    const good = GOOD_TOOLS[stage.id] ?? []
    for (const [i, g] of this.save.merchant.entries()) {
      // 鍛冶に使う分は残しておく
      const reserve = g.item.type === 'tool' ? forgeCost(stage.power) * 2 : 0
      if (g.sold || g.price + reserve > this.save.stock.shards) continue
      if (g.item.type === 'tool') {
        const wanted = this.mode === 'plain' || good.slice(0, 3).includes(g.item.id)
        if (wanted && (this.save.stock.tools[g.item.id] ?? 0) < 2) this.save = buy(this.save, i)
      } else if (g.item.type !== 'shard') {
        // 手持ちの最高に近ければ、そのまま使えなくても、鍛えるときの素材になる
        const material = g.item.plus >= bestPlus(this.save, g.item.type) - 2
        if (material && this.save.stock.shards >= g.price * 1.5) {
          this.save = buy(this.save, i)
          continue
        }
        const now = Math.max(...this.loadouts(stage).map((l) => l.margin))
        const before = this.save
        this.save = buy(this.save, i)
        const then = Math.max(...this.loadouts(stage).map((l) => l.margin))
        if (then < now + 0.3) this.save = before
      }
    }
  }

  /** 余った欠片で、なくならない初期装備を鍛える */
  private practice(): void {
    for (;;) {
      const [low, high] = (['flame', 'lantern'] as const).toSorted(
        (a, b) => starterPlus(this.save, a) - starterPlus(this.save, b),
      )
      const kind = canTrain(this.save, low!) ? low! : high!
      if (!canTrain(this.save, kind)) return
      this.save = train(this.save, kind)
    }
  }

  /** そのステージに着いた時点のセーブの保存先 */
  private arrival(no: number): URL {
    return new URL(`saves/${this.mode}-${this.seed}-${no}.json`, OUT)
  }

  play({ from, last, broke }: Range, log: boolean): StageLog[] {
    const out: StageLog[] = []
    let clock = 0
    if (from > 1) {
      if (!existsSync(this.arrival(from))) return out
      this.save = JSON.parse(readFileSync(this.arrival(from), 'utf8'))
      if (broke) {
        this.save = { ...this.save, stock: { flames: [], lanterns: [], tools: {}, shards: 0 } }
      }
    }
    for (const stage of STAGE_LIST.slice(from - 1, last)) {
      const entry: StageLog = {
        who: this.seed,
        stage: stage.id,
        tries: 0,
        fails: 0,
        hours: 0,
        build: '-',
        cleared: false,
      }
      if (stage.no > from) {
        mkdirSync(new URL('saves/', OUT), { recursive: true })
        writeFileSync(this.arrival(stage.no), JSON.stringify(this.save))
      }
      while (!isCleared(this.save, stage.id) && entry.tries < GIVE_UP) {
        if (frontier(this.save) !== stage) throw new Error('開いていないステージです')
        this.town(stage)
        this.practice()
        const { loadout, target, odds } = this.decide(stage, entry.tries)
        const goal = `${stage.id}/${target}`
        this.visits.set(goal, (this.visits.get(goal) ?? 0) + 1)
        const plan = {
          stage: stage.id,
          target,
          flame: loadout.flame,
          lantern: loadout.lantern,
          tools: loadout.tools,
        }
        const seed = this.rng.int(2 ** 31)
        this.save = depart(this.save, plan, clock, seed)
        const sim = runToEnd(this.save.run!.cfg)
        clock += (sim.tick / TICK_RATE) * 1000
        this.save = settle(this.save, sim, clock, seed).save
        entry.tries++
        entry.hours += sim.tick / TICK_RATE / 3600
        if (sim.outcome === 'fail') entry.fails++
        this.learn(stage, loadout, sim.outcome === 'success')
        const build = `${loadout.flame.id}+${loadout.flame.plus}/${loadout.lantern.id}+${loadout.lantern.plus} ${loadout.tools.join('+')}`
        entry.build = build
        if (log) {
          console.log(
            `${stage.id.padEnd(9)} ${String(entry.tries).padStart(2)}回目 目標${String(target).padStart(2)}/${stage.floors} 見込み${(odds * 100).toFixed(0).padStart(3)}% → ${sim.outcome!.padEnd(7)} ${String(sim.outcome === 'success' ? sim.floor : sim.floor - 1).padStart(2)}層 ${(sim.tick / TICK_RATE / 60).toFixed(0).padStart(3)}分 欠片${String(this.save.stock.shards).padStart(4)}  ${build}`,
          )
        }
      }
      entry.cleared = isCleared(this.save, stage.id)
      out.push(entry)
      if (!entry.cleared) break
    }
    return out
  }
}

const OUT = new URL('./out/', import.meta.url)
const NEEDS = new URL('needs.json', OUT)

/** 装備とステージの相性。計算のルールが変わっていなければ、前に測ったものを使う。 */
async function loadNeeds(): Promise<Needs> {
  const core = new URL('../src/core/', import.meta.url)
  const sources = readdirSync(core).filter((f) => !f.endsWith('.test.ts'))
  const changed = Math.max(...sources.map((f) => statSync(new URL(f, core)).mtimeMs))
  if (existsSync(NEEDS) && statSync(NEEDS).mtimeMs > changed) {
    return JSON.parse(readFileSync(NEEDS, 'utf8'))
  }
  const seeds = 2
  const keys = STAGE_LIST.filter((s) => s.id !== 'endless').flatMap((s) =>
    FLAME_IDS.flatMap((flame) => LANTERN_IDS.map((lantern) => ({ s, flame, lantern }))),
  )
  const results = await simulate(
    keys.flatMap(({ s, flame, lantern }) =>
      Array.from({ length: seeds }, (_, n) => ({
        cfg: {
          stage: s.id,
          target: s.floors,
          flame: { id: flame, plus: 0 },
          lantern: { id: lantern, plus: 0 },
          tools: [],
          seed: 100 + n,
        },
        threshold: true,
      })),
    ),
  )
  const needs = Object.fromEntries(
    keys.map(({ s, flame, lantern }, i) => [
      needKey(s.id, flame, lantern),
      mean(results.slice(i * seeds, (i + 1) * seeds).map((r) => r.need)),
    ]),
  )
  mkdirSync(OUT, { recursive: true })
  writeFileSync(NEEDS, JSON.stringify(needs))
  return needs
}

if (!isMainThread && workerData?.bot) {
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL)
  const { needs, mode, range } = workerData as { needs: Needs; mode: Mode; range: Range }
  parentPort!.on('message', (seed: number) => {
    parentPort!.postMessage(new Player(seed, mode, needs).play(range, false))
  })
} else if (isMainThread && process.argv[1]?.endsWith('bot.ts')) {
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
  const mode = (args[0] ?? 'wise') as Mode
  const people = Number(args[1] ?? 16)
  const last = Number(args[2] ?? 10)
  const from = Number(process.argv.find((a) => a.startsWith('--from='))?.slice(7) ?? 1)
  const range = { from, last, broke: process.argv.includes('--broke') }
  const needs = await loadNeeds()
  if (process.argv.includes('--log')) {
    new Player(people, mode, needs).play(range, true)
    process.exit()
  }
  const logs: StageLog[][] = []
  let next = 1
  await Promise.all(
    Array.from(
      { length: Math.min(people, availableParallelism() - 2) },
      () =>
        new Promise<void>((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), {
            workerData: { bot: true, needs, mode, range },
          })
          const feed = () => {
            if (next > people) return resolve(worker.terminate().then(() => undefined))
            worker.postMessage(next++)
          }
          worker.on('error', reject)
          worker.on('message', (log: StageLog[]) => {
            logs.push(log)
            feed()
          })
          feed()
        }),
    ),
  )
  console.log(`相性を考慮${mode === 'wise' ? 'する' : 'しない'} Bot、${people}回`)
  for (const [i, s] of STAGE_LIST.slice(from - 1, last).entries()) {
    const mine = logs.map((l) => l[i]).filter((l) => l !== undefined)
    if (mine.length === 0) break
    const tries = mine.map((l) => l.tries).toSorted((a, b) => a - b)
    const at = (q: number) => tries[Math.min(tries.length - 1, Math.floor(q * tries.length))]!
    const builds = new Map<string, number>()
    for (const l of mine) {
      const key = l.build.replace(/\+\d+/g, '').split(' ')[0]!
      builds.set(key, (builds.get(key) ?? 0) + 1)
    }
    const top = [...builds].toSorted((a, b) => b[1] - a[1]).slice(0, 4)
    const quit = mine.filter((l) => !l.cleared).length
    const worst = mine.toSorted((a, b) => b.tries - a.tries)[0]!
    console.log(
      `${s.name.padEnd(8, '　')} 挑戦${mean(tries).toFixed(1).padStart(5)}回 (P10 ${at(0.1)}、中央値 ${at(0.5)}、P90 ${at(0.9)}、最多は${worst.who}番の${worst.tries}回) 失敗${mean(mine.map((l) => l.fails)).toFixed(1)}回 ${mean(
        mine.map((l) => l.hours),
      )
        .toFixed(1)
        .padStart(
          5,
        )}時間 ${quit > 0 ? `${GIVE_UP}回挑戦しても踏破できず: ${quit}回` : ''} ${top.map(([k, n]) => `${k}×${n}`).join(' ')}`,
    )
  }
}
