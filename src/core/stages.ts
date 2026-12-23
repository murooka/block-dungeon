import { B } from './blocks.ts'
import { BOSS_IDS, type BossId } from './bosses.ts'
import { FloorBuilder } from './builder.ts'
import type { FlameId, LanternId, ToolId } from './gear.ts'
import { mixSeed, Rng } from './rng.ts'

export type StageId =
  | 'moss'
  | 'steel'
  | 'garden'
  | 'thorn'
  | 'swamp'
  | 'frost'
  | 'magazine'
  | 'maze'
  | 'guardians'
  | 'abyss'
  | 'endless'

export interface DropTable {
  flames: readonly (readonly [FlameId, number])[]
  lanterns: readonly (readonly [LanternId, number])[]
  tools: readonly (readonly [ToolId, number])[]
}

/** 難しさの調整値。測定スクリプトの結果をもとに決める。 */
export interface StageTuning {
  /** ブロックの耐久の倍率。番人の耐久にもかかる。 */
  hp: number
  /** 番人の耐久に、さらにかける倍率 */
  boss: number
  /** 1 秒あたりに減る灯り(容量 100 を基準にした値) */
  drain: number
  /** 茨や毒などで失う灯りの倍率 */
  hazard: number
  /** 1 層進むごとの耐久の増え方 */
  growth: number
  /** 層を突破したときに戻る灯りの割合 */
  rest: number
}

export interface StageDef {
  id: StageId
  no: number
  name: string
  lead: string
  floors: number
  w: number
  h: number
  /** 挑むのにちょうどよい装備の強化値 */
  power: number
  tuning: StageTuning
  /** 突破に必要な、壊すブロックの割合 */
  clear: number
  goal: 'ratio' | 'seals'
  /** この層から先は休憩の回復が半分になる。0 なら呪いはない。 */
  curseFrom: number
  layout(b: FloorBuilder, floor: number): void
  drops: DropTable
}

/**
 * 目安の強化値がちょうどよくなる層。
 * 果てなき縦穴は、どこまで降りられるかを試すところなので、12 層をほかのステージの最後の層とみなす。
 */
export const powerFloor = (stage: StageDef): number => (stage.id === 'endless' ? 12 : stage.floors)

/** ステージの中での深さ。最初の層が 0、目安の強化値がちょうどよくなる層が 1 で、その先も増える。 */
export const depthOf = (stage: StageDef, floor: number): number =>
  (floor - 1) / (powerFloor(stage) - 1)

const isSoil = (k: number) => k === B.dirt || k === B.stone

/** 番人の間。周りを岩で囲み、柱と結晶を置く。 */
function bossRoom(b: FloorBuilder, id: BossId, soil: 2 | 3 | 5 | 17 = B.dirt): void {
  const { w, h } = b
  b.fill(soil)
  b.disc(w / 2, h / 2, Math.min(w, h) * 0.52, B.empty)
  b.rect(2, 5, w - 4, h - 9, B.empty)
  for (const [x, y] of [
    [3, h - 9],
    [4, 6],
    [2, (h >> 1) + 1],
  ] as const) {
    b.rect(x, y, 2, 2, B.stone)
  }
  b.set(4, h - 11, B.crystal)
  b.set(3, 4, B.crystal)
  b.mirror()
  const bw = 6
  const bh = 5
  b.placeBoss(id, (w - bw) >> 1, (h >> 1) - 5, bw, bh)
  b.start = { x: w / 2, y: h - 3.5 }
  b.disc(w / 2, h - 3.5, 2, B.empty)
}

const stages: StageDef[] = [
  {
    id: 'moss',
    no: 1,
    name: '苔むす洞窟',
    lead: '土と岩ばかりの浅い洞窟。初めての挑戦に向いている。',
    floors: 6,
    w: 22,
    h: 30,
    power: 0,
    tuning: { hp: 1.32, boss: 0.494, drain: 0.0873, hazard: 1, growth: 0.4, rest: 0.35 },
    clear: 0.85,
    goal: 'ratio',
    curseFrom: 0,
    layout(b, f) {
      if (f === 6) return bossRoom(b, 'rock')
      b.fill(B.dirt)
      b.caves(0.43)
      b.blobs(B.stone, 3 + f * 2, 4, 9, isSoil)
      b.blobs(B.powder, 3 + (f >> 1), 1, 3, isSoil)
      b.scatter(B.crystal, 4, isSoil)
      b.scatter(B.moss, 3, isSoil)
      b.openStart(b.w / 2, f % 2 === 1 ? 3 : b.h / 2)
    },
    drops: {
      flames: [
        ['split', 5],
        ['gale', 4],
        ['lance', 4],
        ['hammer', 3],
        ['burst', 3],
      ],
      lanterns: [
        ['iron', 4],
        ['travel', 3],
        ['reaper', 3],
      ],
      tools: [
        ['oil', 5],
        ['bomb', 4],
        ['seed', 4],
        ['wind', 3],
        ['whistle', 2],
        ['feather', 1],
      ],
    },
  },
  {
    id: 'steel',
    no: 2,
    name: '鋼の坑道',
    lead: '岩の奥に鋼の鉱脈が走る坑道。威力の低い攻撃は装甲に弾かれる。',
    floors: 8,
    w: 22,
    h: 30,
    power: 2,
    tuning: { hp: 0.601, boss: 0.768, drain: 0.135, hazard: 1, growth: 0.28, rest: 0.35 },
    clear: 0.85,
    goal: 'ratio',
    curseFrom: 0,
    layout(b, f) {
      if (f === 8) return bossRoom(b, 'steel', B.stone)
      b.fill(B.dirt)
      b.blobs(B.stone, 9 + f, 10, 22, isSoil)
      b.tunnels(6, 22, 1.15)
      const veins = f <= 1 ? 1 : 2 + Math.floor(f * 1.3)
      b.blobs(B.steel, veins, 8, 15, isSoil)
      b.blobs(B.powder, 4, 1, 3, isSoil)
      b.scatter(B.crystal, 3, isSoil)
      b.scatter(B.moss, 2, isSoil)
      b.openStart(b.rng.chance(0.5) ? 4 : b.w - 4, 4)
    },
    drops: {
      flames: [
        ['hammer', 6],
        ['bolt', 5],
        ['lance', 3],
        ['burst', 3],
        ['gale', 2],
      ],
      lanterns: [
        ['iron', 4],
        ['hearth', 4],
        ['travel', 3],
        ['fortune', 2],
      ],
      tools: [
        ['whet', 6],
        ['oil', 4],
        ['bomb', 4],
        ['wine', 3],
        ['wind', 2],
        ['bell', 2],
        ['feather', 1],
      ],
    },
  },
  {
    id: 'garden',
    no: 3,
    name: '蔦の庭園',
    lead: '忘れられた地下庭園。壊した蔦は、目を離した隙に再び生えてくる。',
    floors: 9,
    w: 22,
    h: 30,
    power: 4,
    tuning: { hp: 1.53, boss: 0.311, drain: 0.132, hazard: 1, growth: 0.25, rest: 0.35 },
    clear: 0.85,
    goal: 'ratio',
    curseFrom: 0,
    layout(b, f) {
      if (f === 9) return bossRoom(b, 'root', B.vine)
      const { rng } = b
      const cols = 3
      const rows = 4
      const cw = Math.floor((b.w + 1) / cols)
      const ch = Math.floor((b.h + 1) / rows)
      const wild = 0.35 + f * 0.07
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * cw + rng.int(2)
          const y = r * ch + rng.int(2)
          const w = cw - 1 - rng.int(2)
          const h = ch - 1 - rng.int(2)
          const kind = rng.chance(wild) ? B.vine : rng.chance(0.7) ? B.dirt : B.stone
          b.rect(x, y, w, h, kind)
          if (w > 4 && h > 4 && rng.chance(0.5)) b.rect(x + 2, y + 2, w - 4, h - 4, B.stone)
        }
      }
      b.mirror()
      b.blobs(B.vine, 2 + f, 5, 12, isSoil)
      b.scatter(B.crystal, 4, isSoil)
      b.blobs(B.powder, 2, 1, 2, isSoil)
      b.scatter(B.moss, 2, isSoil)
      b.openStart(b.w / 2, b.h / 2, 1.8)
    },
    drops: {
      flames: [
        ['wildfire', 6],
        ['burst', 5],
        ['split', 4],
        ['gale', 3],
      ],
      lanterns: [
        ['reaper', 5],
        ['travel', 3],
        ['hearth', 3],
        ['iron', 2],
      ],
      tools: [
        ['bomb', 5],
        ['seed', 5],
        ['oil', 4],
        ['wind', 3],
        ['bell', 2],
        ['feather', 1],
        ['doll', 1],
      ],
    },
  },
  {
    id: 'thorn',
    no: 4,
    name: '茨の回廊',
    lead: '細い回廊に茨が生い茂る。触れるたびに灯りが減る。',
    floors: 10,
    w: 22,
    h: 30,
    power: 6,
    tuning: { hp: 2.06, boss: 0.273, drain: 0.103, hazard: 0.0484, growth: 0.22, rest: 0.35 },
    clear: 0.85,
    goal: 'ratio',
    curseFrom: 0,
    layout(b, f) {
      if (f === 10) return bossRoom(b, 'thorn')
      const { rng } = b
      b.fill(B.dirt)
      b.blobs(B.stone, 6 + (f >> 1), 5, 11, isSoil)
      let y = 1 + rng.int(2)
      while (y < b.h - 2) {
        const tall = rng.between(2, 3)
        b.rect(1, y, b.w - 2, tall, B.empty)
        const next = y + tall + rng.between(2, 4)
        for (let n = 0; n < 2; n++) b.rect(rng.between(1, b.w - 4), y, 2, next - y + 1, B.empty)
        y = next
      }
      b.scatter(B.thorn, 34 + f * 6, b.facingOpen([B.dirt, B.stone]))
      b.scatter(B.crystal, 3, isSoil)
      b.blobs(B.powder, 4, 1, 2, isSoil)
      b.scatter(B.moss, 3, isSoil)
      b.openStart(b.w / 2, 3)
    },
    drops: {
      flames: [
        ['lance', 5],
        ['bolt', 5],
        ['hammer', 4],
        ['seeker', 3],
        ['burst', 2],
      ],
      lanterns: [
        ['guard', 6],
        ['iron', 4],
        ['reaper', 2],
        ['fortune', 2],
      ],
      tools: [
        ['glove', 6],
        ['oil', 4],
        ['bomb', 3],
        ['whistle', 3],
        ['wine', 2],
        ['doll', 1],
        ['feather', 1],
      ],
    },
  },
  {
    id: 'swamp',
    no: 5,
    name: '胞子の沼',
    lead: '毒の胞子が漂う沼。6層以降は、休憩時の灯りの回復量が半減する。',
    floors: 10,
    w: 22,
    h: 30,
    power: 8,
    tuning: { hp: 1.69, boss: 0.393, drain: 0.0863, hazard: 0.393, growth: 0.22, rest: 0.35 },
    clear: 0.85,
    goal: 'ratio',
    curseFrom: 6,
    layout(b, f) {
      if (f === 10) return bossRoom(b, 'mire')
      const { rng } = b
      const islands = 9 + (f >> 2)
      for (let n = 0; n < islands; n++) {
        const x = rng.range(2, b.w - 2)
        const y = rng.range(2, b.h - 2)
        const r = rng.range(2, 3.8)
        b.disc(x, y, r + 0.9, B.spore)
        b.disc(x, y, r, B.dirt)
      }
      b.blobs(B.stone, 5 + (f >> 1), 4, 10, isSoil)
      b.blobs(B.steel, f >> 1, 3, 6, isSoil)
      b.blobs(B.spore, 3 + f, 3, 7, isSoil)
      b.scatter(B.crystal, 4, isSoil)
      b.blobs(B.powder, 3, 1, 2, isSoil)
      b.scatter(B.moss, 3, isSoil)
      b.openStart(b.w / 2, b.h - 4)
    },
    drops: {
      flames: [
        ['seeker', 4],
        ['bolt', 4],
        ['burst', 4],
        ['wildfire', 4],
        ['split', 2],
      ],
      lanterns: [
        ['silver', 6],
        ['travel', 3],
        ['iron', 3],
        ['reaper', 2],
      ],
      tools: [
        ['incense', 6],
        ['oil', 4],
        ['seed', 3],
        ['wind', 3],
        ['whet', 2],
        ['doll', 1],
        ['feather', 1],
      ],
    },
  },
  {
    id: 'frost',
    no: 6,
    name: '凍てつく縦穴',
    lead: '氷に閉ざされた縦穴。休める場所がなく、階層を突破しても灯りは回復しない。',
    floors: 18,
    w: 16,
    h: 24,
    power: 10,
    tuning: { hp: 1.46, boss: 0.5, drain: 0.171, hazard: 1, growth: 0.11, rest: 0 },
    clear: 0.85,
    goal: 'ratio',
    curseFrom: 0,
    layout(b, f) {
      if (f === 18) return bossRoom(b, 'frost', B.ice)
      const { rng } = b
      let y = 5
      while (y < b.h) {
        const thick = rng.between(1, 3)
        const kind = rng.chance(0.35 + f * 0.02) ? B.ice : rng.chance(0.75) ? B.dirt : B.stone
        const gap = rng.int(b.w - 3)
        for (let x = 0; x < b.w; x++) {
          if (x >= gap && x < gap + 3) continue
          b.rect(x, y, 1, thick, kind)
        }
        y += thick + rng.between(1, 2)
      }
      b.blobs(B.ice, 3, 4, 8, isSoil)
      b.scatter(B.moss, 4, (k) => k === B.ice || isSoil(k))
      b.scatter(B.crystal, 2, (k) => k === B.ice || isSoil(k))
      if (f % 3 === 0) b.blobs(B.powder, 3, 1, 2, isSoil)
      b.openStart(b.w / 2, 2.5, 2)
    },
    drops: {
      flames: [
        ['wildfire', 5],
        ['gale', 5],
        ['split', 4],
        ['hammer', 3],
      ],
      lanterns: [
        ['reaper', 6],
        ['travel', 5],
        ['iron', 3],
        ['fortune', 2],
      ],
      tools: [
        ['oil', 6],
        ['wind', 5],
        ['seed', 3],
        ['bomb', 3],
        ['bell', 2],
        ['feather', 1],
        ['doll', 1],
      ],
    },
  },
  {
    id: 'magazine',
    no: 7,
    name: '業火の火薬庫',
    lead: '業火樽が山積みになった地下倉庫。1つ爆発すると、近くの樽も次々と連鎖して爆発する。',
    floors: 10,
    w: 22,
    h: 30,
    power: 12,
    tuning: { hp: 2.06, boss: 0.345, drain: 0.1, hazard: 0.382, growth: 0.4, rest: 0.35 },
    clear: 0.85,
    goal: 'ratio',
    curseFrom: 0,
    layout(b, f) {
      if (f === 10) return bossRoom(b, 'blaze', B.stone)
      const { rng } = b
      for (let y = 1; y < b.h - 1; y += 4) {
        const inset = rng.int(3)
        b.rect(inset, y, b.w / 2 - inset - rng.int(2), 3, rng.chance(0.5) ? B.stone : B.dirt)
      }
      b.rect(0, 0, 1, b.h, B.stone)
      b.mirror()
      b.blobs(B.steel, f >> 1, 3, 6, isSoil)
      b.scatter(B.hellpowder, 18 + f * 3, isSoil)
      b.scatter(B.powder, 10, isSoil)
      b.scatter(B.crystal, 3, isSoil)
      b.scatter(B.moss, 3, isSoil)
      b.openStart(b.w / 2, b.h / 2, 2)
    },
    drops: {
      flames: [
        ['hammer', 5],
        ['lance', 5],
        ['bolt', 4],
        ['wildfire', 3],
        ['burst', 3],
      ],
      lanterns: [
        ['guard', 6],
        ['iron', 5],
        ['hearth', 4],
        ['fortune', 2],
      ],
      tools: [
        ['glove', 6],
        ['whet', 3],
        ['oil', 4],
        ['bomb', 4],
        ['wine', 3],
        ['feather', 1],
        ['doll', 1],
      ],
    },
  },
  {
    id: 'maze',
    no: 8,
    name: '封印の迷宮',
    lead: '壊せない壁に囲まれた迷宮。散らばった封印石をすべて壊すと、次の階層への扉が開く。',
    floors: 9,
    w: 25,
    h: 33,
    power: 14,
    tuning: { hp: 1.24, boss: 1, drain: 0.0821, hazard: 0.0832, growth: 0.3, rest: 0.35 },
    clear: 0.85,
    goal: 'seals',
    curseFrom: 0,
    layout(b, f) {
      const { rng } = b
      const cols = 3
      const rows = 4
      const size = 8
      b.fill(B.empty)
      for (let c = 0; c <= cols; c++) b.rect(Math.min(c * size, b.w - 1), 0, 1, b.h, B.wall)
      for (let r = 0; r <= rows; r++) b.rect(0, Math.min(r * size, b.h - 1), b.w, 1, B.wall)
      // 部屋どうしをつなぐ。まず全部屋を木でつなぎ、いくつか余分に開ける。
      const linked = new Set([0])
      const doors: (readonly [number, number])[] = []
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (c + 1 < cols) doors.push([r * cols + c, r * cols + c + 1])
          if (r + 1 < rows) doors.push([r * cols + c, (r + 1) * cols + c])
        }
      }
      const open = ([p, q]: readonly [number, number]) => {
        const r = Math.floor(p / cols)
        const c = p % cols
        const at = rng.between(2, 4)
        const wide = rng.between(2, 3)
        if (q === p + 1) b.rect((c + 1) * size, r * size + at, 1, wide, B.empty)
        else b.rect(c * size + at, (r + 1) * size, wide, 1, B.empty)
      }
      while (linked.size < cols * rows) {
        const next = rng.pick(doors.filter(([p, q]) => linked.has(p) !== linked.has(q)))
        linked.add(next[0])
        linked.add(next[1])
        open(next)
      }
      for (let n = 0; n < 3; n++) open(rng.pick(doors))
      // 部屋ごとに中身を変える
      const startRoom = 1
      const rooms = Array.from({ length: cols * rows }, (_, i) => i).filter((i) => i !== startRoom)
      for (const i of rooms) {
        const x = (i % cols) * size + 1
        const y = Math.floor(i / cols) * size + 1
        const kind = rng.weighted([
          [B.dirt, 5],
          [B.stone, 4],
          [B.vine, 1 + f * 0.2],
          [B.thorn, f * 0.18],
          [B.spore, f * 0.18],
        ] as const)
        const pad = rng.int(2)
        b.rect(x + pad, y + pad, 7 - pad * 2, 7 - pad * 2, kind)
        if (rng.chance(0.5)) b.disc(x + 3.5, y + 3.5, 1.6, B.empty)
      }
      const seals = Math.min(8, 3 + (f >> 1))
      for (let n = 0; n < seals; n++) {
        const i = rooms.splice(rng.int(rooms.length), 1)[0]!
        const x = (i % cols) * size + rng.between(2, 6)
        const y = Math.floor(i / cols) * size + rng.between(2, 6)
        if (f >= 4) b.rect(x - 1, y - 1, 3, 3, rng.chance(0.4) ? B.steel : B.stone)
        b.set(x, y, B.seal)
      }
      b.scatter(B.crystal, 4, isSoil)
      b.blobs(B.powder, 3, 1, 2, isSoil)
      b.scatter(B.moss, 3, isSoil)
      b.openStart(startRoom * size + 4.5, 4.5, 2)
      if (f >= 3) {
        // 扉のそばに置くと、くぐろうとした火がよそへ飛ばされ続けるので、部屋の内側に限る
        const inner = (n: number) => n % size >= 2 && n % size <= 6
        b.scatter(B.portal, 2, (k, x, y) => {
          const first = Math.floor(x / size) === startRoom && y < size
          return k === B.empty && inner(x) && inner(y) && !first
        })
      }
    },
    drops: {
      flames: [
        ['seeker', 7],
        ['gale', 5],
        ['bolt', 4],
        ['split', 3],
      ],
      lanterns: [
        ['travel', 6],
        ['hearth', 4],
        ['silver', 3],
        ['fortune', 3],
      ],
      tools: [
        ['whistle', 6],
        ['wind', 4],
        ['oil', 4],
        ['seed', 3],
        ['bell', 3],
        ['feather', 1],
        ['doll', 1],
      ],
    },
  },
  {
    id: 'guardians',
    no: 9,
    name: '番人の間',
    lead: '階層ごとに異なる力を持つ番人が待ち受ける。すべての番人に、同じ装備で挑む。',
    floors: 7,
    w: 22,
    h: 28,
    power: 16,
    tuning: { hp: 1.07, boss: 1, drain: 0.0728, hazard: 0.0572, growth: 0.4, rest: 0.4 },
    clear: 0.85,
    goal: 'ratio',
    curseFrom: 0,
    layout(b, f) {
      const order: [BossId, 2 | 3 | 5 | 17][] = [
        ['steel', B.stone],
        ['root', B.vine],
        ['mire', B.dirt],
        ['frost', B.ice],
        ['thorn', B.dirt],
        ['blaze', B.stone],
        ['shadow', B.dirt],
      ]
      const [id, soil] = order[f - 1]!
      bossRoom(b, id, soil)
    },
    drops: {
      flames: [
        ['seeker', 4],
        ['hammer', 4],
        ['burst', 3],
        ['bolt', 3],
        ['lance', 3],
      ],
      lanterns: [
        ['guard', 4],
        ['silver', 4],
        ['hearth', 4],
        ['iron', 4],
      ],
      tools: [
        ['wine', 6],
        ['oil', 5],
        ['incense', 3],
        ['glove', 3],
        ['whet', 3],
        ['whistle', 2],
        ['doll', 2],
        ['feather', 1],
      ],
    },
  },
  {
    id: 'abyss',
    no: 10,
    name: '光の届かぬ底',
    lead: 'ダンジョンの最深部。これまでのあらゆる危険が待ち受け、奥には光を喰らうものが潜む。',
    floors: 12,
    w: 22,
    h: 30,
    power: 18,
    tuning: { hp: 1.1, boss: 0.376, drain: 0.0789, hazard: 0.132, growth: 0.17, rest: 0.35 },
    clear: 0.85,
    goal: 'ratio',
    curseFrom: 9,
    layout(b, f) {
      if (f === 12) return bossRoom(b, 'eater', B.stone)
      chaos(b, f)
    },
    drops: {
      flames: [
        ['hammer', 3],
        ['gale', 3],
        ['lance', 3],
        ['split', 3],
        ['burst', 3],
        ['bolt', 3],
        ['seeker', 3],
        ['wildfire', 3],
      ],
      lanterns: [
        ['iron', 3],
        ['travel', 3],
        ['silver', 3],
        ['guard', 3],
        ['hearth', 3],
        ['reaper', 3],
      ],
      tools: [
        ['oil', 4],
        ['bomb', 3],
        ['seed', 3],
        ['whet', 3],
        ['incense', 3],
        ['glove', 3],
        ['wind', 3],
        ['wine', 3],
        ['whistle', 2],
        ['doll', 2],
        ['feather', 1],
      ],
    },
  },
]

stages.push({
  id: 'endless',
  no: 11,
  name: '果てなき縦穴',
  lead: '最深部のさらに下へ続く、果ての見えない縦穴。どこまで降りられるかは灯り次第。',
  floors: 99,
  w: 22,
  h: 30,
  power: 18,
  tuning: { hp: 1.1, boss: 0.45, drain: 0.075, hazard: 0.09, growth: 0.18, rest: 0.3 },
  clear: 0.85,
  goal: 'ratio',
  curseFrom: 0,
  layout(b, f) {
    if (f % 5 === 0) return bossRoom(b, BOSS_IDS[(f / 5 - 1) % BOSS_IDS.length]!, B.stone)
    chaos(b, Math.min(f, 24))
  },
  drops: stages[stages.length - 1]!.drops,
})

/** いくつかの脅威を混ぜた層。光の届かぬ底と、果てなき縦穴で使う。 */
function chaos(b: FloorBuilder, f: number): void {
  const { rng } = b
  b.fill(B.dirt)
  if (rng.chance(0.5)) b.caves(0.45)
  else b.tunnels(7, 24, 1.2)
  b.blobs(B.stone, 7, 6, 14, isSoil)
  const threats = [B.steel, B.vine, B.thorn, B.spore, B.ice, B.hellpowder] as const
  const first = rng.pick(threats)
  const second = rng.pick(threats.filter((t) => t !== first))
  for (const t of [first, second]) {
    if (t === B.thorn) b.scatter(t, 24 + f, b.facingOpen([B.dirt, B.stone]))
    else if (t === B.hellpowder) b.scatter(t, 10 + (f >> 1), isSoil)
    else b.blobs(t, 6 + (f >> 2), 6, 12, isSoil)
  }
  b.scatter(B.shade, 2 + (f >> 2), (k) => k === B.empty)
  b.scatter(B.crystal, 4, isSoil)
  b.blobs(B.powder, 4, 1, 3, isSoil)
  b.scatter(B.moss, 3, isSoil)
  b.mirror()
  b.openStart(b.w / 2, b.h / 2, 2)
}

export const STAGES = Object.fromEntries(stages.map((s) => [s.id, s])) as Record<StageId, StageDef>
export const STAGE_LIST: readonly StageDef[] = stages

/** 層の地形を作る。同じシードと層からは、必ず同じ地形ができる。 */
export function buildFloor(stage: StageDef, floor: number, seed: number): FloorBuilder {
  const rng = new Rng(mixSeed(seed, stage.no, floor, 1))
  const b = new FloorBuilder(stage.w, stage.h, rng)
  stage.layout(b, floor)
  // 迷宮では封印石だけを壊せば先へ進めるので、見つからずに終わる分だけ宝箱を増やす
  const spare = stage.goal === 'seals' ? 2 : floor === stage.floors ? 1 : 0
  const chests = 1 + (rng.chance(0.45) ? 1 : 0) + spare
  b.scatter(B.chest, chests, (k, x, y) => {
    const dx = x - b.start.x
    const dy = y - b.start.y
    return (isSoil(k) || k === B.vine || k === B.ice) && dx * dx + dy * dy > 36
  })
  b.sealUnreachable()
  return b
}
