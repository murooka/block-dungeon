import { availableParallelism, constants, setPriority } from 'node:os'
import { parentPort, Worker, workerData } from 'node:worker_threads'
import { Sim, TICK_RATE } from '../src/core/sim.ts'
import { STAGES, type StageTuning } from '../src/core/stages.ts'
import { LOSS_CAUSES, type RunConfig } from '../src/core/types.ts'

/** 測定のための挑戦を、複数のスレッドで並列に計算する */

export interface Job {
  cfg: RunConfig
  /** 灯りを減らさず、最後の層まで必ず進ませる */
  immortal?: boolean
  /** 難しさの調整値を、この挑戦だけ置き換える */
  tuning?: Partial<StageTuning>
  /** 目標の層を突破できる最小の強化値を、二分探索で求める */
  threshold?: boolean
  /** 1 つの層にこれより長くかかったら打ち切る(分) */
  limit?: number
}

export interface FloorResult {
  minutes: number
  /** 失った灯りを、容量に対する割合で表す。並びは LOSS_CAUSES と同じ */
  lost: number[]
  deflected: number
  peak: number
}

export interface Result {
  success: boolean
  cleared: number
  minutes: number
  /** 計算を打ち切ったか。終わらない層があると真になる。 */
  stuck: boolean
  floors: FloorResult[]
  /** 突破できた最小の強化値と、ステージの目安との差 */
  need: number
}

/** 突破に必要な強化値を探す範囲。目安との差で表す。 */
const NEED_MIN = -5
const NEED_MAX = 7

/** 1 つの層にこれより長くかかったら、終わらない層とみなして打ち切る(分) */
const FLOOR_LIMIT = 90

function run(job: Job): Result {
  const stage = STAGES[job.cfg.stage]
  const original = stage.tuning
  stage.tuning = { ...original, ...job.tuning }
  const sim = new Sim(job.cfg)
  const limit = (job.limit ?? FLOOR_LIMIT) * 60 * TICK_RATE
  let stuck = false
  while (!sim.outcome) {
    if (job.immortal) sim.light = sim.stats.capacity
    sim.step()
    if (sim.floorTick > limit) {
      stuck = true
      sim.retire()
    }
  }
  stage.tuning = original
  const cap = sim.stats.capacity
  return {
    success: sim.outcome === 'success',
    cleared: sim.outcome === 'success' ? sim.floor : sim.floor - 1,
    minutes: sim.tick / TICK_RATE / 60,
    stuck,
    need: Number.NaN,
    floors: sim.history.map((f) => ({
      minutes: f.ticks / TICK_RATE / 60,
      lost: LOSS_CAUSES.map((c) => f.lost[c] / cap),
      deflected: f.deflected / Math.max(1, f.hits),
      peak: f.peakBalls,
    })),
  }
}

/** 強化値が高いほど突破しやすいとみなして、突破できる最小の強化値を探す */
function findNeed(job: Job): Result {
  const { power } = STAGES[job.cfg.stage]
  let lo = NEED_MIN
  let hi = NEED_MAX + 1
  let best: Result | null = null
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    const cfg = {
      ...job.cfg,
      flame: { ...job.cfg.flame, plus: power + mid },
      lantern: { ...job.cfg.lantern, plus: power + mid },
    }
    const r = run({ ...job, cfg })
    if (r.success) {
      hi = mid
      best = r
    } else lo = mid + 1
  }
  return { ...(best ?? run(job)), need: lo }
}

// ほかのスクリプトのスレッドから読み込まれたときに、メッセージを横取りしないようにする
if (workerData?.pool) {
  const port = parentPort!
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL)
  port.on('message', ({ id, jobs }: { id: number; jobs: Job[] }) => {
    port.postMessage({ id, results: jobs.map((j) => (j.threshold ? findNeed(j) : run(j))) })
  })
}

const CHUNK = 8

/** jobs をすべて計算し、同じ並びで結果を返す */
export async function simulate(jobs: readonly Job[]): Promise<Result[]> {
  const results: Result[] = Array.from({ length: jobs.length })
  const size = Math.max(1, availableParallelism() - 2)
  let next = 0
  const work = () =>
    new Promise<void>((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { pool: true } })
      const feed = () => {
        if (next >= jobs.length) {
          resolve(worker.terminate().then(() => undefined))
          return
        }
        worker.postMessage({ id: next, jobs: jobs.slice(next, next + CHUNK) })
        next += CHUNK
      }
      worker.on('error', reject)
      worker.on('message', ({ id, results: part }: { id: number; results: Result[] }) => {
        for (const [i, r] of part.entries()) results[id + i] = r
        feed()
      })
      feed()
    })
  await Promise.all(Array.from({ length: Math.min(size, Math.ceil(jobs.length / CHUNK)) }, work))
  return results
}

export const mean = (list: readonly number[]): number =>
  list.reduce((a, b) => a + b, 0) / Math.max(1, list.length)
