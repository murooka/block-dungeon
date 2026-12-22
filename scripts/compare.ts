// 火ごとに、灯りを無限にして全層を計算し、層の平均所要時間を比べる
import { FLAME_IDS, type ToolId } from '../src/core/gear.ts'
import { Sim, TICK_RATE } from '../src/core/sim.ts'
import { STAGE_LIST } from '../src/core/stages.ts'

const only = process.argv[2]?.split(',')
const tools = (process.argv[3]?.split(',').filter(Boolean) ?? []) as ToolId[]
const seeds = 6
for (const stage of STAGE_LIST) {
  if (only && only[0] !== 'all' && !only.includes(stage.id)) continue
  console.log(`\n${stage.no}. ${stage.name} 目安+${stage.power}`)
  for (const flame of FLAME_IDS) {
    const per: number[] = Array.from({ length: stage.floors }, () => 0)
    let balls = 0
    let ticks = 0
    for (let seed = 1; seed <= seeds; seed++) {
      const sim = new Sim({
        stage: stage.id,
        target: stage.floors,
        flame: { id: flame, plus: stage.power },
        lantern: { id: 'old', plus: stage.power },
        tools,
        seed,
      })
      const limit = 90 * 60 * TICK_RATE
      let floorStart = 0
      let floor = 1
      while (!sim.outcome) {
        sim.light = sim.stats.capacity
        sim.step()
        balls += sim.balls
        ticks++
        if (sim.floor !== floor) {
          floor = sim.floor
          floorStart = sim.tick
        }
        if (sim.tick - floorStart > limit) break
      }
      for (const h of sim.history) per[h.floor - 1]! += h.ticks / TICK_RATE / 60 / seeds
      if (!sim.outcome) per[sim.floor - 1]! += 90 / seeds
    }
    const total = per.reduce((a, b) => a + b, 0)
    console.log(
      `${flame.padEnd(9)} 計${total.toFixed(0).padStart(4)}分  火${(balls / ticks).toFixed(1).padStart(5)}  ${per
        .map((m) => m.toFixed(1).padStart(5))
        .join('')}`,
    )
  }
}
