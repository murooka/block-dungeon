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
  /** 壊したブロックを通り抜ける。値は、当たったブロックの後ろに並ぶマスへ届くダメージの割合。 */
  pierce?: readonly number[]
  /** ブロックを壊したとき、火が分かれる確率と、分かれた火の寿命(秒) */
  split?: { chance: number; life: number }
  /** 何回当たるごとに爆発するか */
  burst?: { every: number; radius: number; power: number }
  /** 当たるたびに、近くのブロックへ装甲を無視した稲妻が飛ぶ。触れると危ないブロックを先に狙う。 */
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
    desc: '特別な力のない、ふつうの火。失敗してもなくならない。',
    color: [1.0, 0.72, 0.42],
    atk: 11.5,
    speed: 15,
    radius: 0.26,
  },
  {
    id: 'hammer',
    name: '鉄槌の火',
    desc: '大きく、遅い。攻撃がとても重く、装甲の上からでも壊せる。',
    color: [1.0, 0.5, 0.2],
    atk: 25.5,
    speed: 9.5,
    radius: 0.4,
  },
  {
    id: 'gale',
    name: '疾風の火',
    desc: '小さく、とても速い。広い場所を跳ね回るのが得意で、攻撃は軽い。',
    color: [0.45, 0.95, 0.9],
    atk: 9.5,
    speed: 26,
    radius: 0.2,
  },
  {
    id: 'lance',
    name: '貫きの火',
    desc: '攻撃が後ろの2マスまで貫く。ブロックを壊したときは、跳ね返らずに通り抜ける。番人への攻撃は35%重くなる。',
    color: [0.72, 0.62, 1.0],
    atk: 9.5,
    speed: 15.5,
    radius: 0.24,
    pierce: [0.6, 0.35],
  },
  {
    id: 'split',
    name: '分裂の火',
    desc: 'ブロックを壊すと、ときどき火が分裂する。1つ1つの攻撃は軽い。',
    color: [1.0, 0.92, 0.45],
    atk: 9.2,
    speed: 15,
    radius: 0.22,
    split: { chance: 0.33, life: 7 },
  },
  {
    id: 'burst',
    name: '爆発の火',
    desc: '6回当たるごとに爆発し、周りのブロックをまとめて壊す。番人にも効く。',
    color: [1.0, 0.36, 0.3],
    atk: 8,
    speed: 14.5,
    radius: 0.27,
    burst: { every: 6, radius: 2.1, power: 1.8 },
  },
  {
    id: 'bolt',
    name: '稲妻の火',
    desc: '当たるたびに、近くのブロックや番人へ稲妻が走る。稲妻は装甲を抜け、茨や毒茸を先に狙う。',
    color: [0.55, 0.72, 1.0],
    atk: 7,
    speed: 15,
    radius: 0.23,
    bolt: { targets: 2, range: 3.2, power: 0.72, cooldown: 0.2 },
  },
  {
    id: 'seeker',
    name: '導きの火',
    desc: '近くのブロックや番人へ、吸い寄せられるように曲がる。',
    color: [1.0, 0.55, 0.85],
    atk: 8.5,
    speed: 15,
    radius: 0.24,
    homing: 0.07,
  },
  {
    id: 'wildfire',
    name: '燎原の火',
    desc: '当たったブロックが燃え、隣のブロックへ燃え広がる。蔦はよく燃え、鋼は燃えない。番人も燃える。',
    color: [1.0, 0.62, 0.15],
    atk: 6.5,
    speed: 14,
    radius: 0.26,
    burn: { power: 0.48, seconds: 4, spread: 0.048 },
  },
]

const lanterns: LanternDef[] = [
  {
    id: 'old',
    name: '古びたランタン',
    desc: '使い込まれた、ふつうのランタン。失敗してもなくならない。',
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
    desc: '容量がとても大きい。そのぶん、灯りの減りは少し速い。',
    capacity: 140,
    drain: 1.1,
    contact: 1,
    poison: 1,
    rest: 0,
    harvest: 0,
    luck: 0,
  },
  {
    id: 'travel',
    name: '旅人のランタン',
    desc: '灯りの減りが遅く、長い挑戦に向く。容量は小さい。',
    capacity: 85,
    drain: 0.6,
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
    desc: '茨、番人、爆風に触れて失う灯りを大きく減らす。',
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
    desc: '階層を突破したときの休憩で、灯りが大きく回復する。',
    capacity: 100,
    drain: 1,
    contact: 1,
    poison: 1,
    rest: 0.5,
    harvest: 0,
    luck: 0,
  },
  {
    id: 'reaper',
    name: '糧のランタン',
    desc: 'ブロックを壊すたびに、灯りが少しずつ回復する。',
    capacity: 90,
    drain: 1,
    contact: 1,
    poison: 1,
    rest: 0,
    harvest: 0.07,
    luck: 0,
  },
  {
    id: 'fortune',
    name: '福のランタン',
    desc: '宝箱や番人から見つかるものが、50%の確率で1つ増える。身を守る力はない。',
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
    desc: '灯りが30%を切ると油が注がれ、容量の50%ぶんの灯りが回復する。',
    oneshot: true,
  },
  {
    id: 'feather',
    name: '帰還の羽',
    desc: '灯りが8%を切ると、拠点へ脱出する。装備は残り、拾ったものは半分になる。',
    oneshot: true,
  },
  {
    id: 'bomb',
    name: '火薬玉',
    desc: '階層に入るたびに、ブロックが密集した場所で2回爆発する。番人がいれば、番人を狙う。',
    oneshot: false,
  },
  {
    id: 'seed',
    name: '分裂の種',
    desc: '階層に入るたびに、50秒のあいだ火が5つに分裂する。',
    oneshot: false,
  },
  {
    id: 'whet',
    name: '砥石',
    desc: '装甲の効き目を60%減らす。',
    oneshot: false,
  },
  {
    id: 'incense',
    name: '解毒の香',
    desc: '毒で失う灯りを70%減らす。',
    oneshot: false,
  },
  {
    id: 'glove',
    name: '革の手甲',
    desc: '茨、番人、爆風に触れて失う灯りを50%減らす。',
    oneshot: false,
  },
  {
    id: 'wind',
    name: '追い風の札',
    desc: '火の速さが15%上がる。',
    oneshot: false,
  },
  {
    id: 'whistle',
    name: '導きの笛',
    desc: '壁で跳ね返った火が、残っているブロックや番人、封印石の方へ飛びやすくなる。',
    oneshot: false,
  },
  {
    id: 'wine',
    name: '狂い酒',
    desc: '目標の階層でだけ攻撃が2倍になる。その階層では灯りの減りも1.5倍になる。',
    oneshot: false,
  },
  {
    id: 'bell',
    name: '福招きの鈴',
    desc: '宝箱や番人から見つかるものが、60%の確率で1つ増える。',
    oneshot: false,
  },
  {
    id: 'doll',
    name: '身代わり人形',
    desc: '失敗しても、装備を失わずに済む。道具と拾ったものは失う。',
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
