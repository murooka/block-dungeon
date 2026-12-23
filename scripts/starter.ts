// 初期装備だけで、どの層まで進めるかを測る
// 使い方: node scripts/starter.ts [強化値の差,...]
import { STAGE_LIST } from '../src/core/stages.ts'
import { mean, simulate } from './pool.ts'

const SEEDS = 24
const shifts = (process.argv[2] ?? '-2,-1,0').split(',').map(Number)
for (const s of STAGE_LIST.filter((t) => t.id !== 'endless')) {
  const parts: string[] = []
  for (const shift of s.no === 1 ? [0] : shifts) {
    const gear = Math.max(0, s.power + shift)
    const runs = await simulate(
      Array.from({ length: SEEDS }, (_, seed) => ({
        cfg: {
          stage: s.id,
          target: s.floors,
          flame: { id: 'ember' as const, plus: gear },
          lantern: { id: 'old' as const, plus: gear },
          tools: [],
          seed: seed + 1,
        },
      })),
    )
    const reach = Array.from({ length: Math.min(s.floors, 8) }, (_, f) =>
      Math.round((runs.filter((r) => r.cleared > f).length / SEEDS) * 100),
    )
    parts.push(`+${gear}: ${reach.join(' ')} (${mean(runs.map((r) => r.minutes)).toFixed(0)}分)`)
  }
  console.log(`${s.name.padEnd(8, '　')} 推奨強化値+${s.power}  ${parts.join('  |  ')}`)
}
