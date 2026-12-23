// 装備と道具の組み合わせごとに、最後の層を突破するのに必要な強化値を比べる
// 数値は目安の強化値との差。小さいほど、そのステージに向いている。
//
// 使い方:
//   node scripts/builds.ts <ステージ,...|all> matrix [道具,...] [シード数]  火 × ランタン
//   node scripts/builds.ts <ステージ,...|all> tools [道具,...]           道具ごとの効果(先に持たせる道具を指定できる)
//   node scripts/builds.ts <ステージ,...|all> best                      火ごとに、いちばんよい組み合わせ
import {
  FLAME_IDS,
  type FlameId,
  LANTERN_IDS,
  type LanternId,
  TOOL_IDS,
  type ToolId,
} from '../src/core/gear.ts'
import { STAGE_LIST, type StageDef, type StageId } from '../src/core/stages.ts'
import { type Job, mean, simulate } from './pool.ts'

export interface Build {
  stage: StageId
  flame: FlameId
  lantern: LanternId
  tools: ToolId[]
}

export interface Score extends Build {
  need: number
  minutes: number
}

/** 突破に影響しない道具 */
const PASSIVE: ToolId[] = ['feather', 'bell', 'doll']
export const COMBAT_TOOLS = TOOL_IDS.filter((t) => !PASSIVE.includes(t))
export const slotsAt = (stage: StageDef) => (stage.no > 3 ? 3 : 2)

export async function score(builds: readonly Build[], seeds: number): Promise<Score[]> {
  const jobs: Job[] = builds.flatMap((b) =>
    Array.from({ length: seeds }, (_, seed) => ({
      cfg: {
        stage: b.stage,
        target: STAGE_LIST.find((s) => s.id === b.stage)!.floors,
        flame: { id: b.flame, plus: 0 },
        lantern: { id: b.lantern, plus: 0 },
        tools: b.tools,
        seed: seed + 1,
      },
      threshold: true,
    })),
  )
  const results = await simulate(jobs)
  return builds.map((b, i) => {
    const mine = results.slice(i * seeds, (i + 1) * seeds)
    return { ...b, need: mean(mine.map((r) => r.need)), minutes: mean(mine.map((r) => r.minutes)) }
  })
}

const signed = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}`.padStart(6)

if (process.argv[1]?.endsWith('builds.ts')) {
  const [only = 'all', mode = 'matrix', ...rest] = process.argv.slice(2)
  const stages = STAGE_LIST.filter((s) =>
    only === 'all' ? s.id !== 'endless' : only.split(',').includes(s.id),
  )
  if (mode === 'tools') {
    await printTools(stages, (rest[0]?.split(',').filter(Boolean) ?? []) as ToolId[])
    process.exit()
  }
  for (const s of stages) {
    console.log(`\n${s.no}. ${s.name} 推奨強化値+${s.power}`)
    if (mode === 'matrix') {
      const tools = (rest[0]?.split(',').filter(Boolean) ?? []) as ToolId[]
      const builds = FLAME_IDS.flatMap((flame) =>
        LANTERN_IDS.map((lantern) => ({ stage: s.id, flame, lantern, tools })),
      )
      const list = await score(builds, Number(rest[1] ?? 6))
      console.log(`          ${LANTERN_IDS.map((l) => l.slice(0, 6).padStart(7)).join('')}`)
      for (const flame of FLAME_IDS) {
        const row = list.filter((b) => b.flame === flame)
        console.log(
          `${flame.padEnd(9)}${row.map((b) => ` ${signed(b.need)}`).join('')}   ${mean(row.map((b) => b.minutes)).toFixed(0)}分`,
        )
      }
    } else {
      const found = await search(s)
      const line = (b: Score) =>
        `${signed(b.need)} ${b.minutes.toFixed(0).padStart(4)}分  ${b.flame.padEnd(9)}${b.lantern.padEnd(8)}${b.tools.join('+')}`
      for (const flame of FLAME_IDS) {
        console.log(line(found.find((b) => b.flame === flame)!))
      }
      const least = (test: (b: Score) => boolean) => signed(found.find(test)?.need ?? Number.NaN)
      console.log(LANTERN_IDS.map((l) => `${l}${least((b) => b.lantern === l)}`).join('  '))
      console.log(COMBAT_TOOLS.map((t) => `${t}${least((b) => b.tools.includes(t))}`).join('  '))
    }
  }
}

/** 上位 3 つの火とランタンの組み合わせについて、道具を 1 つ足したときに必要な強化値がどれだけ下がるか */
async function printTools(stages: readonly StageDef[], held: ToolId[]): Promise<void> {
  const seeds = 6
  const pairs = await score(
    stages.flatMap((s) =>
      FLAME_IDS.flatMap((flame) =>
        LANTERN_IDS.map((lantern) => ({ stage: s.id, flame, lantern, tools: held })),
      ),
    ),
    2,
  )
  const added = COMBAT_TOOLS.filter((t) => !held.includes(t))
  const tops = stages.map((s) =>
    pairs
      .filter((p) => p.stage === s.id)
      .toSorted((a, b) => a.need - b.need)
      .slice(0, 3),
  )
  const builds = tops.flatMap((top) =>
    [[], ...added.map((t) => [t])].flatMap((more) =>
      top.map((p) => ({ ...p, tools: [...held, ...more] })),
    ),
  )
  const scores = await score(builds, seeds)
  const cell = (stage: number, tool: number) =>
    mean(
      scores
        .slice((stage * (added.length + 1) + tool) * 3)
        .slice(0, 3)
        .map((b) => b.need),
    )
  console.log(`          なし ${added.map((t) => t.padStart(8)).join('')}`)
  for (const [i, s] of stages.entries()) {
    const plain = cell(i, 0)
    const row = added.map((_, t) => signed(cell(i, t + 1) - plain).padStart(8)).join('')
    console.log(
      `${s.id.padEnd(9)}${signed(plain)}${row}   ${tops[i]!.map((p) => `${p.flame}/${p.lantern}`).join(' ')}`,
    )
  }
}

/**
 * 火ごとに、よい組み合わせを探す。ランタンと道具 1 つの組み合わせをすべて比べ、
 * 上位に道具を 1 つずつ足していく。残ったものだけを、シードを増やして測り直す。
 */
export async function search(s: StageDef): Promise<Score[]> {
  const KEEP = 4
  const byNeed = (a: Score, b: Score) => a.need - b.need
  const top = (list: Score[]) =>
    FLAME_IDS.flatMap((f) =>
      list
        .filter((b) => b.flame === f)
        .toSorted(byNeed)
        .slice(0, KEEP),
    )
  const extend = (list: readonly Build[]): Build[] => {
    const known = new Set<string>()
    return list.flatMap((b) =>
      COMBAT_TOOLS.filter((t) => !b.tools.includes(t)).flatMap((t) => {
        const tools = [...b.tools, t].toSorted()
        const key = [b.flame, b.lantern, ...tools].join()
        if (known.has(key)) return []
        known.add(key)
        return [{ ...b, tools }]
      }),
    )
  }
  const pairs = FLAME_IDS.flatMap((flame) =>
    LANTERN_IDS.map((lantern) => ({ stage: s.id, flame, lantern, tools: [] as ToolId[] })),
  )
  let best = top(await score(extend(pairs), 2))
  for (let n = 1; n < slotsAt(s); n++) best = top(await score(extend(best), 3))
  return (await score(best, 10)).toSorted(byNeed)
}
