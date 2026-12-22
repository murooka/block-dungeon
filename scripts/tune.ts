// 層の突破にかかる時間と難しさを目標に合わせて、stages.ts の調整値を求める
//
// 使い方: node scripts/tune.ts [ステージ,...|all] [--write | --check]
//   --write  求めた値を stages.ts に書き込む
//   --check  いまの値のまま、時間と難しさだけを測る
import { readFileSync, writeFileSync } from 'node:fs'
import { FLAME_IDS, type LanternId, type ToolId } from '../src/core/gear.ts'
import { STAGE_LIST, type StageDef, type StageId, type StageTuning } from '../src/core/stages.ts'
import { type Job, mean, type Result, simulate } from './pool.ts'

interface Goal {
  /** 番人のいない層をすべて突破するのにかかる時間(分) */
  minutes: number
  /** 最後の番人を倒すのにかかる時間(分)。0 なら合わせない */
  boss: number
  /** 失う灯りのうち、茨や毒など、時間以外による分の割合 */
  hazard: number
  /** 代表的な組み合わせのうち、上位の火に必要な強化値の平均と、目安との差 */
  need: number
  /** 難しさを測るのに使う、そのステージに向いたランタンと道具 */
  lanterns: LanternId[]
  tools: ToolId[][]
}

/** 時間と割合は、目安の強化値で、道具を持たないときの値 */
const GOALS: Partial<Record<StageId, Goal>> = {
  moss: {
    minutes: 40,
    boss: 10,
    hazard: 0,
    need: -0.9,
    lanterns: ['travel', 'iron', 'reaper'],
    tools: [
      ['oil', 'wind'],
      ['bomb', 'seed'],
    ],
  },
  steel: {
    minutes: 50,
    boss: 12,
    hazard: 0,
    need: -0.2,
    lanterns: ['travel', 'hearth', 'iron'],
    tools: [
      ['whet', 'oil'],
      ['bomb', 'oil'],
    ],
  },
  garden: {
    minutes: 54,
    boss: 13,
    hazard: 0,
    need: -0.4,
    lanterns: ['reaper', 'travel'],
    tools: [
      ['wine', 'bomb'],
      ['oil', 'wind'],
    ],
  },
  thorn: {
    minutes: 60,
    boss: 12,
    hazard: 0.45,
    need: -0.1,
    lanterns: ['guard', 'hearth', 'iron'],
    tools: [
      ['glove', 'bomb', 'wine'],
      ['oil', 'bomb', 'wine'],
    ],
  },
  swamp: {
    minutes: 64,
    boss: 13,
    hazard: 0.4,
    need: 0,
    lanterns: ['silver', 'travel'],
    tools: [
      ['incense', 'oil', 'bomb'],
      ['oil', 'seed', 'wind'],
    ],
  },
  frost: {
    minutes: 64,
    boss: 9,
    hazard: 0,
    need: 0.4,
    lanterns: ['travel', 'reaper'],
    tools: [
      ['oil', 'wind', 'seed'],
      ['bomb', 'seed', 'oil'],
    ],
  },
  magazine: {
    minutes: 64,
    boss: 13,
    hazard: 0.3,
    need: 0.4,
    lanterns: ['guard', 'iron', 'travel'],
    tools: [
      ['glove', 'oil', 'wind'],
      ['oil', 'bomb', 'seed'],
    ],
  },
  maze: {
    minutes: 84,
    boss: 0,
    hazard: 0.15,
    need: -0.2,
    lanterns: ['travel', 'iron', 'hearth'],
    tools: [
      ['whistle', 'whet', 'oil'],
      ['whet', 'bomb', 'seed'],
    ],
  },
  guardians: {
    minutes: 76,
    boss: 0,
    hazard: 0.3,
    need: 0.1,
    lanterns: ['guard', 'iron', 'silver'],
    tools: [
      ['oil', 'wind', 'glove'],
      ['oil', 'wind', 'wine'],
    ],
  },
  abyss: {
    minutes: 88,
    boss: 20,
    hazard: 0.3,
    need: 0,
    lanterns: ['iron', 'guard', 'silver'],
    tools: [
      ['oil', 'wine', 'wind'],
      ['oil', 'glove', 'bomb'],
    ],
  },
}
/** 遅い火は比べる対象にならないので、1 つの層がこれより長くかかったら打ち切る(分) */
const LIMIT = 30
/** 平均を取る、上位の火の数 */
const TOP_FLAMES = 4
/** 難しさの平均を取る、上位の火の数 */
const TOP_NEEDS = 5
const NO_TOOLS: ToolId[] = []

const round = (n: number) => Number(n.toPrecision(3))
const byStage = <T>(list: readonly T[], jobs: readonly Job[], id: StageId): T[] =>
  list.filter((_, i) => jobs[i]!.cfg.stage === id)

/** 灯りを無限にして、上位の火の所要時間と、灯りを失った原因を測る */
async function measurePace(stages: StageDef[], tuning: Map<StageId, StageTuning>, seeds: number) {
  const jobs: Job[] = stages.flatMap((s) =>
    FLAME_IDS.flatMap((id) =>
      Array.from({ length: seeds }, (_, n) => ({
        cfg: {
          stage: s.id,
          target: s.floors,
          flame: { id, plus: s.power },
          lantern: { id: 'old' as const, plus: s.power },
          tools: NO_TOOLS,
          seed: n + 1,
        },
        immortal: true,
        limit: LIMIT,
        tuning: tuning.get(s.id)!,
      })),
    ),
  )
  const results = await simulate(jobs)
  return new Map(
    stages.map((s) => {
      const mine = byStage(results, jobs, s.id)
      const goal = GOALS[s.id]!
      const flames = FLAME_IDS.map((_, at) => {
        const runs = mine.slice(at * seeds, (at + 1) * seeds)
        // 打ち切って記録がない層は、打ち切りまでの時間がかかったとみなす
        const spent = (r: Result, f: number) => r.floors[f]?.minutes ?? LIMIT
        const boss = goal.boss > 0 ? mean(runs.map((r) => spent(r, s.floors - 1))) : 0
        const all = mean(
          runs.map((r) =>
            Array.from({ length: s.floors }, (__, i) => spent(r, i)).reduce((a, b) => a + b),
          ),
        )
        const lost = (from: number, to: number) =>
          mean(
            runs.map((r) =>
              r.floors.reduce((n, x) => n + x.lost.slice(from, to).reduce((a, b) => a + b, 0), 0),
            ),
          )
        return { minutes: all - boss, boss, time: lost(0, 1), hazard: lost(1, 6) }
      })
      const top = flames
        .toSorted((a, b) => a.minutes + a.boss - b.minutes - b.boss)
        .slice(0, TOP_FLAMES)
      return [
        s.id,
        {
          minutes: mean(top.map((f) => f.minutes)),
          boss: mean(top.map((f) => f.boss)),
          hazard: mean(top.map((f) => f.hazard / (f.hazard + f.time))),
        },
      ] as const
    }),
  )
}

/** 火ごとに、代表的なランタンと道具のうち最良の組み合わせで、突破に必要な強化値を測る */
async function measureNeed(stages: StageDef[], tuning: Map<StageId, StageTuning>, seeds: number) {
  const kits = (id: StageId) => {
    const goal = GOALS[id]!
    return goal.lanterns.flatMap((lantern) => goal.tools.map((tools) => ({ lantern, tools })))
  }
  const jobs: Job[] = stages.flatMap((s) =>
    FLAME_IDS.flatMap((flame) =>
      kits(s.id).flatMap(({ lantern, tools }) =>
        Array.from({ length: seeds }, (_, n) => ({
          cfg: {
            stage: s.id,
            target: s.floors,
            flame: { id: flame, plus: 0 },
            lantern: { id: lantern, plus: 0 },
            tools,
            seed: n + 1,
          },
          threshold: true,
          tuning: tuning.get(s.id)!,
        })),
      ),
    ),
  )
  const results = await simulate(jobs)
  return new Map(
    stages.map((s) => {
      const mine = byStage(results, jobs, s.id)
      const size = kits(s.id).length
      const flames = FLAME_IDS.map((flame, f) => {
        const needs = Array.from({ length: size }, (_, k) =>
          mean(mine.slice((f * size + k) * seeds, (f * size + k + 1) * seeds).map((r) => r.need)),
        )
        return { flame, need: Math.min(...needs) }
      }).toSorted((a, b) => a.need - b.need)
      return [s.id, { need: mean(flames.slice(0, TOP_NEEDS).map((f) => f.need)), flames }] as const
    }),
  )
}

const args = process.argv.slice(2)
const only = args.find((a) => !a.startsWith('--')) ?? 'all'
const stages = STAGE_LIST.filter(
  (s) => GOALS[s.id] && (only === 'all' || only.split(',').includes(s.id)),
)
const tuning = new Map(stages.map((s) => [s.id, { ...s.tuning }]))
const change = (id: StageId, by: Partial<StageTuning>) =>
  tuning.set(id, { ...tuning.get(id)!, ...by })

/** 所要時間と、灯りを失う原因の割合を目標に近づける */
async function fitPace(rounds: number, seeds: number) {
  for (let n = 0; n < rounds; n++) {
    const pace = await measurePace(stages, tuning, seeds)
    for (const s of stages) {
      const goal = GOALS[s.id]!
      const now = pace.get(s.id)!
      const t = tuning.get(s.id)!
      const hp = t.hp * (goal.minutes / now.minutes) ** 0.85
      // 番人の耐久には hp もかかるので、その分を打ち消す
      const boss = goal.boss > 0 ? t.boss * (goal.boss / now.boss) ** 0.85 * (t.hp / hp) : t.boss
      const odds = (x: number) => x / (1 - x)
      const hazard =
        goal.hazard > 0
          ? t.hazard * (odds(goal.hazard) / odds(Math.max(0.01, now.hazard))) ** 0.8
          : t.hazard
      change(s.id, { hp, boss, hazard })
    }
  }
}

if (!args.includes('--check')) {
  await fitPace(3, 4)
  for (const seeds of [2, 3]) {
    const need = await measureNeed(stages, tuning, seeds)
    for (const s of stages) {
      const t = tuning.get(s.id)!
      // 強化値 1 段階で、灯りのもちはおよそ 1.3 倍になる
      const by = 1.3 ** (GOALS[s.id]!.need - need.get(s.id)!.need)
      change(s.id, {
        drain: t.drain * by,
        hazard: GOALS[s.id]!.hazard > 0 ? t.hazard * by : t.hazard,
      })
    }
  }
}
const pace = await measurePace(stages, tuning, 6)
const need = await measureNeed(stages, tuning, 4)

let source = readFileSync(new URL('../src/core/stages.ts', import.meta.url), 'utf8')
for (const s of stages) {
  const t = tuning.get(s.id)!
  const p = pace.get(s.id)!
  const text = `tuning: { hp: ${round(t.hp)}, boss: ${round(t.boss)}, drain: ${round(t.drain)}, hazard: ${round(t.hazard)}, growth: ${t.growth}, rest: ${t.rest} }`
  console.log(
    `${s.name.padEnd(8, '　')} ${p.minutes.toFixed(0)}分+番人${p.boss.toFixed(0)}分 時間以外${(p.hazard * 100).toFixed(0)}% 必要な強化値${need.get(s.id)!.need.toFixed(2)}  ${text}
    ${need
      .get(s.id)!
      .flames.map((f) => `${f.flame}${f.need.toFixed(1)}`)
      .join('  ')}`,
  )
  const at = source.indexOf(`id: '${s.id}'`)
  source = source.slice(0, at) + source.slice(at).replace(/tuning: \{[^}]*\}/, text)
}
if (args.includes('--write')) {
  writeFileSync(new URL('../src/core/stages.ts', import.meta.url), source)
  console.log('stages.ts に書き込みました')
}
