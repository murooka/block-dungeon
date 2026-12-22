// 1 つの装備で挑戦を何回か計算し、層ごとの所要時間と灯りの減り方を表示する
import {
  FLAME_IDS,
  LANTERN_IDS,
  type FlameId,
  type LanternId,
  type ToolId,
} from '../src/core/gear.ts'
import { Sim, TICK_RATE } from '../src/core/sim.ts'
import { STAGES, type StageId } from '../src/core/stages.ts'

const [stageId = 'moss', flame = 'ember', lantern = 'old', tools = '', plus = '0', seeds = '5'] =
  process.argv.slice(2)
const stage = STAGES[stageId as StageId]
if (!FLAME_IDS.includes(flame as FlameId) || !LANTERN_IDS.includes(lantern as LanternId)) {
  throw new Error('火かランタンの ID が違います')
}
const immortal = process.env.IMMORTAL === '1'
const rows: string[][] = []
let ticks = 0
const t0 = performance.now()
for (let seed = 1; seed <= Number(seeds); seed++) {
  const sim = new Sim({
    stage: stage.id,
    target: stage.floors,
    flame: { id: flame as FlameId, plus: Number(plus) },
    lantern: { id: lantern as LanternId, plus: Number(plus) },
    tools: tools ? (tools.split(',') as ToolId[]) : [],
    seed,
  })
  while (!sim.outcome && sim.tick < 12 * 3600 * TICK_RATE) {
    if (immortal) sim.light = sim.stats.capacity
    sim.step()
  }
  ticks += sim.tick
  rows.push([
    `seed ${seed}`,
    sim.outcome ?? '打ち切り',
    `${(sim.tick / TICK_RATE / 60).toFixed(0)}分`,
    ...sim.history.map((f) => {
      const min = (f.ticks / TICK_RATE / 60).toFixed(1)
      const lost = Object.values(f.lost).reduce((a, b) => a + b, 0)
      const haz = lost - f.lost.time
      return `${min}分(${(f.lightLeft * 100).toFixed(0)}% 害${haz.toFixed(0)} 球${f.peakBalls})`
    }),
  ])
}
for (const r of rows) console.log(r.join('  '))
const ms = performance.now() - t0
console.log(
  `計算 ${ms.toFixed(0)}ms / ${(ticks / 1e6).toFixed(2)}M tick (${((ms / ticks) * 1e6).toFixed(0)} ns/tick)`,
)
