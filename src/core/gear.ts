import { powInt } from './rng.ts'

export type FlameId =
  | 'ember'
  | 'hammer'
  | 'gale'
  | 'lance'
  | 'split'
  | 'burst'
  | 'bolt'
  | 'seeker'
  | 'wildfire'

export type LanternId =
  | 'old'
  | 'iron'
  | 'travel'
  | 'silver'
  | 'guard'
  | 'hearth'
  | 'reaper'
  | 'fortune'

export type ToolId =
  | 'oil'
  | 'feather'
  | 'bomb'
  | 'seed'
  | 'whet'
  | 'incense'
  | 'bell'
  | 'wind'
  | 'whistle'
  | 'wine'
  | 'glove'
  | 'doll'

/** 火。ブロックの壊し方を決める。武器にあたる。 */
export interface FlameDef {
  id: FlameId
  name: string
  desc: string
  /** 光の色。0〜1 の RGB */
  color: readonly [number, number, number]
  atk: number
  /** 1 秒に進むマスの数 */
  speed: number
  radius: number
  /** 壊したブロックを跳ね返らずに通り抜ける */
  pierce?: boolean
  /** ブロックを壊したとき、火が分かれる確率と、分かれた火の寿命(秒) */
  split?: { chance: number; life: number }
  /** 何回当たるごとに爆ぜるか */
  burst?: { every: number; radius: number; power: number }
  /** 当たるたびに、近くのブロックへ装甲を無視した稲妻が飛ぶ */
  bolt?: { targets: number; range: number; power: number; cooldown: number }
  /** 近くの目標へ曲がる強さ */
  homing?: number
  /** 当たったブロックが燃え、隣へ燃え広がる */
  burn?: { power: number; seconds: number; spread: number }
}

/** ランタン。灯りの保ち方を決める。防具にあたる。 */
export interface LanternDef {
  id: LanternId
  name: string
  desc: string
  capacity: number
  /** 灯りの減る速さの倍率 */
  drain: number
  /** 茨、爆風、番人の攻撃で失う灯りの倍率 */
  contact: number
  /** 毒で失う灯りの倍率 */
  poison: number
  /** 層を突破したときの回復量に足す割合 */
  rest: number
  /** ブロックを 1 つ壊すごとに戻る灯り */
  harvest: number
  /** 宝箱から追加で見つかる確率 */
  luck: number
}

export interface ToolDef {
  id: ToolId
  name: string
  desc: string
  /** 条件を満たしたときに 1 度だけ使う道具か。使わずに帰れば手元に残る。 */
  oneshot: boolean
}

const flames: FlameDef[] = [
  {
    id: 'ember',
    name: '残り火',
    desc: '特別な力のない小さな火。なくなることがない。',
    color: [1.0, 0.72, 0.42],
    atk: 10,
    speed: 15,
    radius: 0.26,
  },
  {
    id: 'hammer',
    name: '鉄槌の火',
    desc: '重く、大きく、遅い。一撃がとても強く、装甲の上からでも叩き割る。',
    color: [1.0, 0.5, 0.2],
    atk: 27,
    speed: 9.5,
    radius: 0.4,
  },
  {
    id: 'gale',
    name: '疾風の火',
    desc: '小さく、とても速い。広い場所を飛び回るのが得意で、一撃は軽い。',
    color: [0.45, 0.95, 0.9],
    atk: 8.5,
    speed: 26,
    radius: 0.2,
  },
  {
    id: 'lance',
    name: '貫きの火',
    desc: '壊したブロックを通り抜けて、まっすぐ進み続ける。壊しきれないと跳ね返る。',
    color: [0.72, 0.62, 1.0],
    atk: 11,
    speed: 15.5,
    radius: 0.24,
    pierce: true,
  },
  {
    id: 'split',
    name: '分かれ火',
    desc: 'ブロックを壊すと、ときどき火が分かれて増える。1 つ 1 つの力は弱い。',
    color: [1.0, 0.92, 0.45],
    atk: 8.5,
    speed: 15,
    radius: 0.22,
    split: { chance: 0.3, life: 6 },
  },
  {
    id: 'burst',
    name: '爆ぜ火',
    desc: '6 回当たるごとに爆ぜて、周りのブロックをまとめて壊す。',
    color: [1.0, 0.36, 0.3],
    atk: 8,
    speed: 14.5,
    radius: 0.27,
    burst: { every: 6, radius: 2.1, power: 1.5 },
  },
  {
    id: 'bolt',
    name: '稲妻の火',
    desc: '当たるたびに、近くのブロックへ稲妻が走る。稲妻は装甲を無視する。',
    color: [0.55, 0.72, 1.0],
    atk: 7,
    speed: 15,
    radius: 0.23,
    bolt: { targets: 2, range: 3.2, power: 0.65, cooldown: 0.2 },
  },
  {
    id: 'seeker',
    name: '導きの火',
    desc: '近くのブロックや番人へ、吸い寄せられるように曲がる。',
    color: [1.0, 0.55, 0.85],
    atk: 9,
    speed: 15,
    radius: 0.24,
    homing: 0.07,
  },
  {
    id: 'wildfire',
    name: '燎原の火',
    desc: '当たったブロックに火がつき、隣へ燃え広がる。蔦はよく燃え、鋼は燃えない。',
    color: [1.0, 0.62, 0.15],
    atk: 6.5,
    speed: 14,
    radius: 0.26,
    burn: { power: 0.65, seconds: 4, spread: 0.055 },
  },
]

const lanterns: LanternDef[] = [
  {
    id: 'old',
    name: '古びたランタン',
    desc: '使い込まれた普通のランタン。なくなることがない。',
    capacity: 100,
    drain: 1,
    contact: 1,
    poison: 1,
    rest: 0,
    harvest: 0,
    luck: 0,
  },
  {
    id: 'iron',
    name: '鉄のランタン',
    desc: '灯りの容量がとても大きい。重いので、灯りの減りは少し速い。',
    capacity: 175,
    drain: 1.15,
    contact: 1,
    poison: 1,
    rest: 0,
    harvest: 0,
    luck: 0,
  },
  {
    id: 'travel',
    name: '旅人のランタン',
    desc: '灯りの減りが遅く、長い旅に向く。容量は小さい。',
    capacity: 85,
    drain: 0.66,
    contact: 1,
    poison: 1,
    rest: 0,
    harvest: 0,
    luck: 0,
  },
  {
    id: 'silver',
    name: '銀のランタン',
    desc: '毒で失う灯りを大きく減らす。',
    capacity: 115,
    drain: 1,
    contact: 1,
    poison: 0.12,
    rest: 0,
    harvest: 0,
    luck: 0,
  },
  {
    id: 'guard',
    name: '茨除けのランタン',
    desc: '茨、爆風、番人の攻撃で失う灯りを大きく減らす。',
    capacity: 110,
    drain: 1,
    contact: 0.35,
    poison: 1,
    rest: 0,
    harvest: 0,
    luck: 0,
  },
  {
    id: 'hearth',
    name: '焚き火のランタン',
    desc: '層を突破したときの休憩で、灯りがたくさん戻る。',
    capacity: 100,
    drain: 1,
    contact: 1,
    poison: 1,
    rest: 0.35,
    harvest: 0,
    luck: 0,
  },
  {
    id: 'reaper',
    name: '糧のランタン',
    desc: 'ブロックを壊すたびに、灯りが少しずつ戻る。',
    capacity: 90,
    drain: 1,
    contact: 1,
    poison: 1,
    rest: 0,
    harvest: 0.1,
    luck: 0,
  },
  {
    id: 'fortune',
    name: '福のランタン',
    desc: '宝箱から、もう 1 つ見つかりやすくなる。身を守る力はない。',
    capacity: 95,
    drain: 1,
    contact: 1,
    poison: 1,
    rest: 0,
    harvest: 0,
    luck: 0.5,
  },
]

const tools: ToolDef[] = [
  {
    id: 'oil',
    name: '油瓶',
    desc: '灯りが 30% を切ると注がれ、容量の 50% を取り戻す。',
    oneshot: true,
  },
  {
    id: 'feather',
    name: '帰還の羽',
    desc: '灯りが 8% を切ると拠点へ戻る。装備は残り、拾ったものは半分になる。',
    oneshot: true,
  },
  {
    id: 'bomb',
    name: '火薬玉',
    desc: '層に入るたびに、ブロックが密集した場所で 3 回爆発する。',
    oneshot: false,
  },
  {
    id: 'seed',
    name: '分け火の種',
    desc: '層に入るたびに火が 4 つに分かれ、40 秒のあいだ一緒に掘る。',
    oneshot: false,
  },
  {
    id: 'whet',
    name: '砥石',
    desc: '装甲で減らされるダメージが 6 割少なくなる。',
    oneshot: false,
  },
  {
    id: 'incense',
    name: '解毒の香',
    desc: '毒を受けなくなる。',
    oneshot: false,
  },
  {
    id: 'glove',
    name: '革の手甲',
    desc: '茨、爆風、番人の攻撃で失う灯りが半分になる。',
    oneshot: false,
  },
  {
    id: 'wind',
    name: '追い風の札',
    desc: '火の速さが 25% 上がる。',
    oneshot: false,
  },
  {
    id: 'whistle',
    name: '導きの笛',
    desc: '火が 2 秒間どこにも当たらないと、近くのブロックへ向きを変える。',
    oneshot: false,
  },
  {
    id: 'wine',
    name: '狂い酒',
    desc: '目標の層でだけ攻撃が 2 倍になる。その層では灯りの減りも 1.5 倍になる。',
    oneshot: false,
  },
  {
    id: 'bell',
    name: '福招きの鈴',
    desc: '宝箱から、もう 1 つ見つかる確率が 60% 上がる。',
    oneshot: false,
  },
  {
    id: 'doll',
    name: '身代わり人形',
    desc: '失敗しても、火とランタンを失わずに済む。拾ったものは失う。',
    oneshot: true,
  },
]

const byId = <T extends { id: string }>(list: T[]) =>
  Object.fromEntries(list.map((d) => [d.id, d])) as Record<T['id'], T>

export const FLAMES = byId(flames)
export const LANTERNS = byId(lanterns)
export const TOOLS = byId(tools)
export const FLAME_IDS = flames.map((f) => f.id)
export const LANTERN_IDS = lanterns.map((l) => l.id)
export const TOOL_IDS = tools.map((t) => t.id)

/** 強化値が 1 上がるごとの、攻撃と灯りの容量の倍率 */
export const ATK_GROWTH = 1.18
export const LIGHT_GROWTH = 1.12

export const flameAtk = (id: FlameId, plus: number) => FLAMES[id].atk * powInt(ATK_GROWTH, plus)
export const lanternCapacity = (id: LanternId, plus: number) =>
  LANTERNS[id].capacity * powInt(LIGHT_GROWTH, plus)
