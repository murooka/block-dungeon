// 火ごとに、灯りを無限にして最後の層まで進ませ、層の突破にかかる時間を比べる
// 使い方: node scripts/flames.ts [ステージ,...|all] [道具,...] [シード数]
import { FLAME_IDS, type ToolId } from '../src/core/gear.ts'
import { STAGE_LIST } from '../src/core/stages.ts'
import { type Job, mean, simulate } from './pool.ts'

const [only = 'all', toolList = '', seedCount = '8'] = process.argv.slice(2)
const tools = toolList.split(',').filter(Boolean) as ToolId[]
const stages = STAGE_LIST.filter((s) =>
  only === 'all' ? s.id !== 'endless' : only.split(',').includes(s.id),
)
const jobs: Job[] = stages.flatMap((s) =>
  FLAME_IDS.flatMap((id) =>
    Array.from({ length: Number(seedCount) }, (_, seed) => ({
      cfg: {
        stage: s.id,
        target: Math.min(s.floors, 25),
        flame: { id, plus: s.power },
        lantern: { id: 'old' as const, plus: s.power },
        tools,
        seed: seed + 1,
      },
      immortal: true,
    })),
  ),
)
const results = await simulate(jobs)
for (const s of stages) {
  console.log(`\n${s.no}. ${s.name} 推奨強化値+${s.power}`)
  const rows = FLAME_IDS.map((id) => {
    const mine = results.filter(
      (_, i) => jobs[i]!.cfg.stage === s.id && jobs[i]!.cfg.flame.id === id,
    )
    const floors = Array.from({ length: Math.min(s.floors, 25) }, (_, f) =>
      mean(mine.map((r) => r.floors[f]?.minutes ?? 90)),
    )
    return {
      id,
      floors,
      total: floors.reduce((a, b) => a + b, 0),
      stuck: mine.filter((r) => r.stuck).length,
    }
  })
  for (const r of rows.toSorted((a, b) => a.total - b.total)) {
    console.log(
      `${r.id.padEnd(9)}${r.total.toFixed(0).padStart(4)}分 ${r.floors.map((m) => m.toFixed(1).padStart(5)).join('')}${r.stuck ? ` 途中で停滞した試行 ${r.stuck}回` : ''}`,
    )
  }
}
