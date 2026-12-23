/** ブロックの種類。盤面の配列にはこの数値が入る。 */
export const B = {
  empty: 0,
  wall: 1,
  dirt: 2,
  stone: 3,
  steel: 4,
  vine: 5,
  thorn: 6,
  spore: 7,
  powder: 8,
  hellpowder: 9,
  crystal: 10,
  chest: 11,
  moss: 12,
  shade: 13,
  seal: 14,
  portal: 15,
  boss: 16,
  ice: 17,
} as const

export type BlockId = (typeof B)[keyof typeof B]

export interface BlockDef {
  id: BlockId
  name: string
  /** 図鑑とステージの記録に出す説明 */
  desc: string
  /** 強さの補正をかける前の耐久の範囲 */
  hp: readonly [number, number]
  /** 1 回の攻撃から差し引かれる量 */
  armor: number
  /** 燃えやすさ。0 なら燃えない */
  burn: number
  /** 触れたときに失う灯り */
  contact: number
  /** 触れたときに毒が続く秒数 */
  poison: number
  /** 壊れたときの爆発 */
  blast: { radius: number; power: number; hurt: number } | null
  /** 層の突破に必要な数に数えるか */
  counted: boolean
}

const base = {
  hp: [1, 1] as const,
  armor: 0,
  burn: 0,
  contact: 0,
  poison: 0,
  blast: null,
  counted: true,
}

const defs: BlockDef[] = [
  { ...base, id: B.empty, name: '空洞', desc: '', counted: false },
  {
    ...base,
    id: B.wall,
    name: '壁',
    desc: '壊せない壁。',
    counted: false,
  },
  {
    ...base,
    id: B.dirt,
    name: '土',
    desc: '柔らかく、どの火でも簡単に壊せる。',
    hp: [8, 16],
    burn: 0.35,
  },
  {
    ...base,
    id: B.stone,
    name: '岩',
    desc: '土より硬く、約3倍の耐久値を持つ。',
    hp: [26, 40],
    burn: 0.1,
  },
  {
    ...base,
    id: B.steel,
    name: '鋼',
    desc: '装甲を持ち、受けるダメージを一定量軽減する。威力の低い攻撃はほとんど効かない。稲妻と爆発は装甲を無視する。',
    hp: [20, 32],
    armor: 8,
  },
  {
    ...base,
    id: B.vine,
    name: '蔦',
    desc: '隣に蔦が残っていると、壊しても2回まで再生する。よく燃える。',
    hp: [9, 15],
    burn: 1.1,
  },
  {
    ...base,
    id: B.thorn,
    name: '茨',
    desc: '火が触れるたびに灯りが減る。爆発や稲妻を使えば、触れずに壊せる。',
    hp: [16, 26],
    burn: 0.9,
    contact: 1.5,
  },
  {
    ...base,
    id: B.spore,
    name: '毒茸',
    desc: '火が触れると毒を受け、しばらくの間、灯りが減り続ける。',
    hp: [8, 14],
    burn: 1,
    poison: 5,
  },
  {
    ...base,
    id: B.powder,
    name: '火薬',
    desc: '壊れると爆発し、周囲のブロックにまとめてダメージを与える。近くの火薬も連鎖して爆発する。',
    hp: [5, 9],
    burn: 3,
    blast: { radius: 2.3, power: 46, hurt: 0 },
  },
  {
    ...base,
    id: B.hellpowder,
    name: '業火樽',
    desc: '壊れると火薬より広い範囲で爆発する。火が爆風に巻き込まれると、灯りが大きく減る。',
    hp: [7, 12],
    burn: 3,
    blast: { radius: 2.7, power: 60, hurt: 3.2 },
  },
  {
    ...base,
    id: B.crystal,
    name: '分光の結晶',
    desc: '壊すと火が複数に分裂する。',
    hp: [10, 16],
    counted: false,
  },
  {
    ...base,
    id: B.chest,
    name: '宝箱',
    desc: '壊すと装備、道具、光の欠片のいずれかが手に入る。',
    hp: [24, 24],
    burn: 0,
    counted: false,
  },
  {
    ...base,
    id: B.moss,
    name: '灯り苔',
    desc: '壊すと灯りが少し回復する。',
    hp: [8, 12],
    counted: false,
  },
  {
    ...base,
    id: B.shade,
    name: '影',
    desc: '空洞をさまよい、壊されるまで灯りを奪い続ける。',
    hp: [24, 34],
    counted: false,
  },
  {
    ...base,
    id: B.seal,
    name: '封印石',
    desc: 'すべて壊すと、次の階層への扉が開く。長時間壊されずにいると、火を呼び寄せる力が強まる。',
    hp: [140, 140],
    counted: false,
  },
  {
    ...base,
    id: B.portal,
    name: '抜け穴',
    desc: '火が入ると、対になるもう一方の抜け穴から出てくる。',
    counted: false,
  },
  {
    ...base,
    id: B.boss,
    name: '番人',
    desc: '階層を守る巨大な石の面。それぞれ異なる力を持つ。',
    counted: false,
  },
  {
    ...base,
    id: B.ice,
    name: '氷',
    desc: '火が触れると、しばらくの間移動速度が下がる。燃やすと溶けやすい。',
    hp: [12, 20],
    burn: 1.3,
  },
]

export const BLOCKS: readonly BlockDef[] = defs.toSorted((a, b) => a.id - b.id)
