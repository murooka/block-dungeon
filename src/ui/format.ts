import { TICK_RATE } from '../core/sim.ts'
import type { LossCause, Outcome } from '../core/types.ts'

/** 「1時間5分」「12分」「40秒」のように、大きい方から 2 つまでの単位で表す */
export function duration(ticks: number): string {
  const s = Math.max(0, Math.round(ticks / TICK_RATE))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h > 0) return m > 0 ? `${h}時間${m}分` : `${h}時間`
  if (m >= 10) return `${m}分`
  if (m > 0) return s % 60 > 0 ? `${m}分${s % 60}秒` : `${m}分`
  return `${s}秒`
}

/** 「1:05:09」のような経過時間 */
export function clock(ticks: number): string {
  const s = Math.floor(ticks / TICK_RATE)
  const pad = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  const rest = `${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
  return h > 0 ? `${h}:${rest}` : rest
}

export const percent = (ratio: number): string => `${Math.round(ratio * 100)}%`

/** 残っている量の割合。わずかでも残っているときに「残り0%」とならないよう、1% を下限にする。 */
export const percentLeft = (ratio: number): string => percent(ratio > 0 ? Math.max(0.01, ratio) : 0)

/** 差を「+12%」「−9分」のように、符号を付けて表す */
export const signed = (diff: number, format: (abs: number) => string): string =>
  `${diff < 0 ? '−' : '+'}${format(Math.abs(diff))}`

/** 倍率を「−65%」「+10%」のような増減の割合で表す */
export const change = (ratio: number): string => signed(ratio - 1, percent)

export const CAUSE_NAME: Record<LossCause, string> = {
  time: '時間経過',
  poison: '毒',
  thorn: '茨',
  blast: '爆風',
  shade: '影',
  boss: '番人',
}

const OUTCOME_NAME: Record<Outcome, string> = {
  success: '生還',
  escape: '脱出',
  fail: '灯りが尽きた',
  retire: 'リタイア',
}

/** 挑戦の結果の呼び名。最後の層を突破したときは、生還ではなく踏破と呼ぶ。 */
export const outcomeName = (outcome: Outcome, atLastFloor: boolean): string =>
  outcome === 'success' && atLastFloor ? '踏破' : OUTCOME_NAME[outcome]

const dateFormat = new Intl.DateTimeFormat('ja-JP', {
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
export const dateTime = (ms: number): string => dateFormat.format(ms)

/** 長い文章をソースの中で折り返して書くための道具。改行と字下げを取り除いてつなげる。 */
export const ja = (text: TemplateStringsArray, ...values: unknown[]): string =>
  String.raw(text, ...values).replaceAll(/\s*\n\s*/g, '')
