import { useSyncExternalStore } from 'react'
import type { Sim } from '../core/sim.ts'
import { type Settlement, settle } from '../game/actions.ts'
import { type Review, reviewOf } from '../game/review.ts'
import { type LoadResult, loadSave, newSave, type Save, storeSave } from '../game/save.ts'

/** 見終えた挑戦の結果。画面を閉じると消える。 */
export interface RunResult {
  sim: Sim
  settlement: Settlement
  review: Review
}

type Listener = () => void

/** 乱数のシード。挑戦の結果を予測できないように、出発のたびに作る。 */
export const freshSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!

/** セーブデータの置き場所。変更はすべてここを通り、そのたびにブラウザへ保存する。 */
class GameStore {
  private save: Save
  private result: RunResult | null = null
  private readonly listeners = new Set<Listener>()
  readonly recovered: LoadResult['recovered']
  /** あとから開いた別のタブに、遊ぶ場所を譲ったか。譲ったあとは保存しない。 */
  private away = false

  constructor() {
    const loaded = loadSave(localStorage, Date.now())
    this.save = loaded.save
    this.recovered = loaded.recovered
  }

  readonly get = (): Save => this.save
  readonly getResult = (): RunResult | null => this.result
  readonly isAway = (): boolean => this.away

  readonly subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify(): void {
    for (const l of this.listeners) l()
  }

  update(change: (save: Save) => Save): void {
    this.save = change(this.save)
    this.persist()
    this.notify()
  }

  /** 画面を描き直さずに、どこまで見たかだけを保存する */
  markSeen(tick: number): void {
    if (!this.save.run || this.save.run.seenTick === tick) return
    this.save = { ...this.save, run: { ...this.save.run, seenTick: tick } }
    this.persist()
  }

  finish(sim: Sim): void {
    const review = reviewOf(this.save.runs, sim)
    const { save, result } = settle(this.save, sim, Date.now(), freshSeed())
    this.result = { sim, settlement: result, review }
    this.save = save
    this.persist()
    this.notify()
  }

  clearResult(): void {
    this.result = null
    this.notify()
  }

  reset(): void {
    this.result = null
    this.update(() => newSave(Date.now()))
  }

  /**
   * セーブデータを書き換えるタブを 1 つに絞る。いちばん新しく開いたタブを優先する。
   * 2 つのタブが同時に書き込むと、片方の進み具合が消えてしまう。
   */
  claim(): void {
    // http で配信したときなど、Web Locks を使えない環境では何もしない
    if (!('locks' in navigator)) return
    navigator.locks
      .request('tomoshibi.play', { steal: true }, () => new Promise<never>(() => {}))
      .catch(() => {
        this.away = true
        this.notify()
      })
  }

  private persist(): void {
    if (this.away) return
    try {
      storeSave(localStorage, this.save)
    } catch (e) {
      console.error('セーブデータを保存できませんでした', e)
    }
  }
}

export const store = new GameStore()
export const useSave = (): Save => useSyncExternalStore(store.subscribe, store.get)
export const useResult = (): RunResult | null =>
  useSyncExternalStore(store.subscribe, store.getResult)
export const useAway = (): boolean => useSyncExternalStore(store.subscribe, store.isAway)

/** 演出を控えめにするか。設定がなければ OS の設定に従う。 */
export const isCalm = (save: Save): boolean =>
  save.settings.calm ?? matchMedia('(prefers-reduced-motion: reduce)').matches
