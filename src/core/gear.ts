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
    desc: '特別な効果を持たない、標準的な火。挑戦に失敗しても失われない。',
    color: [1.0, 0.72, 0.42],
    atk: 11.5,
    speed: 15,
    radius: 0.26,
  },
  {
    id: 'hammer',
    name: '鉄槌の火',
    desc: '大きく、移動速度は遅いが、一撃の威力が非常に高い。装甲を持つブロックや番人にも有効。',
    color: [1.0, 0.5, 0.2],
    atk: 25.5,
    speed: 9.5,
    radius: 0.4,
  },
  {
    id: 'gale',
    name: '疾風の火',
    desc: '小さく、移動速度が速いため、広い階層に向いている。一撃の威力は低い。',
    color: [0.45, 0.95, 0.9],
    atk: 9.5,
    speed: 26,
    radius: 0.2,
  },
  {
    id: 'lance',
    name: '貫きの火',
    desc: '攻撃が後ろの2マスまで貫通する。ブロックを壊したときは反射せずそのまま進む。番人へのダメージが35%増える。',
    color: [0.72, 0.62, 1.0],
    atk: 9.5,
    speed: 15.5,
    radius: 0.24,
    pierce: [0.6, 0.35],
  },
  {
    id: 'split',
    name: '分裂の火',
    desc: 'ブロックを壊すと一定確率で分裂する。一撃の威力は低い。',
    color: [1.0, 0.92, 0.45],
    atk: 9.2,
    speed: 15,
    radius: 0.22,
    split: { chance: 0.33, life: 7 },
  },
  {
    id: 'burst',
    name: '爆発の火',
    desc: '6回当たるごとに爆発し、周囲のブロックや番人にまとめてダメージを与える。',
    color: [1.0, 0.36, 0.3],
    atk: 8,
    speed: 14.5,
    radius: 0.27,
    burst: { every: 6, radius: 2.1, power: 1.8 },
  },
  {
    id: 'bolt',
    name: '稲妻の火',
    desc: '当たるたびに近くのブロックや番人へ稲妻を放つ。稲妻は装甲を無視し、茨や毒茸を優先して狙う。',
    color: [0.55, 0.72, 1.0],
    atk: 7,
    speed: 15,
    radius: 0.23,
    bolt: { targets: 2, range: 3.2, power: 0.72, cooldown: 0.2 },
  },
  {
    id: 'seeker',
    name: '導きの火',
    desc: '近くのブロックや番人に向かって軌道が曲がる。',
    color: [1.0, 0.55, 0.85],
    atk: 8.5,
    speed: 15,
    radius: 0.24,
    homing: 0.07,
  },
  {
    id: 'wildfire',
    name: '燎原の火',
    desc: '当たったブロックや番人を燃やし、しばらくの間ダメージを与え続ける。炎は隣のブロックにも燃え広がる。蔦はよく燃えるが、鋼は燃えない。',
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
    desc: '特別な効果を持たない、標準的なランタン。挑戦に失敗しても失われない。',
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
    desc: '容量が非常に大きいが、灯りの減少速度がやや速い。',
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
    desc: '灯りの減少速度が遅く、長時間の挑戦に向いている。容量は小さい。',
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
    desc: '毒による灯りの減少を大幅に抑える。',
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
    desc: '茨や番人との接触、爆風による灯りの減少を大幅に抑える。',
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
    desc: '階層を突破したときの灯りの回復量が大幅に増える。',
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
    desc: 'ブロックを壊すたびに、灯りがわずかに回復する。',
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
    desc: '宝箱や番人から手に入る戦利品が50%の確率で1つ増える。灯りに関する効果はない。',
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
    desc: '灯りが30%を下回ると、一度だけ容量の50%分の灯りを回復する。',
    oneshot: true,
  },
  {
    id: 'feather',
    name: '帰還の羽',
    desc: '灯りが8%を下回ると、自動で拠点へ脱出する。装備は失わないが、戦利品は半分になる。',
    oneshot: true,
  },
  {
    id: 'bomb',
    name: '火薬玉',
    desc: '階層に入るたびに、ブロックが密集した場所で2回爆発する。番人がいる階層では、番人を狙う。',
    oneshot: false,
  },
  {
    id: 'seed',
    name: '分裂の種',
    desc: '階層に入るたびに、50秒間、火が5つに分裂する。',
    oneshot: false,
  },
  {
    id: 'whet',
    name: '砥石',
    desc: 'ブロックや番人の装甲を60%下げる。',
    oneshot: false,
  },
  {
    id: 'incense',
    name: '解毒の香',
    desc: '毒による灯りの減少を70%抑える。',
    oneshot: false,
  },
  {
    id: 'glove',
    name: '革の手甲',
    desc: '茨や番人との接触、爆風による灯りの減少を50%抑える。',
    oneshot: false,
  },
  {
    id: 'wind',
    name: '追い風の札',
    desc: '火の移動速度が15%上がる。',
    oneshot: false,
  },
  {
    id: 'whistle',
    name: '導きの笛',
    desc: '壁に当たって反射した火が、残っているブロックや番人、封印石の方向へ進みやすくなる。',
    oneshot: false,
  },
  {
    id: 'wine',
    name: '狂い酒',
    desc: '目標の階層でのみ、攻撃力が2倍になる。ただし、その階層では灯りの減少速度も1.5倍になる。',
    oneshot: false,
  },
  {
    id: 'bell',
    name: '福招きの鈴',
    desc: '宝箱や番人から手に入る戦利品が60%の確率で1つ増える。',
    oneshot: false,
  },
  {
    id: 'doll',
    name: '身代わり人形',
    desc: '挑戦に失敗しても装備を失わない。道具と戦利品は失う。',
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
