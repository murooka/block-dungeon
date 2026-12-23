export type BossId =
  | 'rock'
  | 'steel'
  | 'root'
  | 'thorn'
  | 'mire'
  | 'frost'
  | 'blaze'
  | 'shadow'
  | 'eater'

export interface BossDef {
  id: BossId
  name: string
  desc: string
  /** 強さの補正をかける前の耐久 */
  hp: number
  armor: number
  /** 触れたときに失う灯り */
  contact: number
  /** 力を使う間隔(秒) */
  period: number
}

const list: BossDef[] = [
  {
    id: 'rock',
    name: '岩面の番人',
    desc: '天井を崩し、周りを岩で埋めていく。',
    hp: 2600,
    armor: 0,
    contact: 0,
    period: 13,
  },
  {
    id: 'steel',
    name: '鋼面の番人',
    desc: '口を閉じているあいだは装甲がとても厚い。口を開けたときだけ攻撃がよく効く。',
    hp: 2300,
    armor: 7,
    contact: 0,
    period: 9,
  },
  {
    id: 'root',
    name: '樹面の番人',
    desc: '周りの蔦から力を吸い、傷を癒やす。蔦が多いほど癒える。',
    hp: 2100,
    armor: 0,
    contact: 0,
    period: 11,
  },
  {
    id: 'thorn',
    name: '茨面の番人',
    desc: '触れるたびに灯りを奪い、茨を撒き散らす。',
    hp: 2600,
    armor: 0,
    contact: 0.9,
    period: 11,
  },
  {
    id: 'mire',
    name: '沼面の番人',
    desc: '毒の霧を吐き、毒茸を生やす。',
    hp: 2500,
    armor: 0,
    contact: 0,
    period: 10,
  },
  {
    id: 'frost',
    name: '氷面の番人',
    desc: '冷気ですべての火を遅くし、氷で身を固める。',
    hp: 1750,
    armor: 0,
    contact: 0,
    period: 12,
  },
  {
    id: 'blaze',
    name: '炎面の番人',
    desc: '業火樽を次々に投げ込む。爆発は番人自身も傷つける。',
    hp: 3900,
    armor: 0,
    contact: 0,
    period: 11,
  },
  {
    id: 'shadow',
    name: '影面の番人',
    desc: '影を呼び出し、灯りを奪わせる。ときどき居場所を変える。',
    hp: 2300,
    armor: 0,
    contact: 0,
    period: 12,
  },
  {
    id: 'eater',
    name: '光喰い',
    desc: 'そこにいるだけで、灯りを奪い続ける。傷つくほど、番人たちの力を次々に使う。',
    hp: 4200,
    armor: 3,
    contact: 0.4,
    period: 10,
  },
]

export const BOSSES = Object.fromEntries(list.map((b) => [b.id, b])) as Record<BossId, BossDef>
export const BOSS_IDS = list.map((b) => b.id)
