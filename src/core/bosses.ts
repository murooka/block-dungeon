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
    desc: '天井を崩し、空いた場所を土と岩で埋める。',
    hp: 2600,
    armor: 0,
    contact: 0,
    period: 13,
  },
  {
    id: 'steel',
    name: '鋼面の番人',
    desc: '口を閉じている間は装甲が非常に厚い。口を開けている間は装甲がなくなり、ダメージが通りやすくなる。',
    hp: 2300,
    armor: 7,
    contact: 0,
    period: 9,
  },
  {
    id: 'root',
    name: '樹面の番人',
    desc: '蔦を生やし、その力を吸って耐久値を回復する。残っている蔦が多いほど回復が速い。',
    hp: 2100,
    armor: 0,
    contact: 0,
    period: 11,
  },
  {
    id: 'thorn',
    name: '茨面の番人',
    desc: '火が触れるたびに灯りを奪う。定期的に茨を撒き散らす。',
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
    desc: '冷気ですべての火の移動速度を下げ、あちこちに氷を張る。',
    hp: 1750,
    armor: 0,
    contact: 0,
    period: 12,
  },
  {
    id: 'blaze',
    name: '炎面の番人',
    desc: '業火樽を次々と投げ込む。爆発は番人自身にもダメージを与える。',
    hp: 3900,
    armor: 0,
    contact: 0,
    period: 11,
  },
  {
    id: 'shadow',
    name: '影面の番人',
    desc: '影を呼び出して灯りを奪う。ときどき別の場所へ移動する。',
    hp: 2300,
    armor: 0,
    contact: 0,
    period: 12,
  },
  {
    id: 'eater',
    name: '光喰い',
    desc: 'いるだけで灯りを奪い、火が触れるとさらに奪う。ほかの番人の力も操り、耐久値が減るにつれて使う力が変わる。',
    hp: 4200,
    armor: 3,
    contact: 0.4,
    period: 10,
  },
]

export const BOSSES = Object.fromEntries(list.map((b) => [b.id, b])) as Record<BossId, BossDef>
export const BOSS_IDS = list.map((b) => b.id)
