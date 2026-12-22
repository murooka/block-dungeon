import { B } from '../core/blocks.ts'
import type { LootItem } from '../core/loot.ts'
import { NO_EVENTS, type Outcome, type SimEvents } from '../core/types.ts'

/** 続けて鳴っても濁らない音階(ニ短調の五音音階) */
const SCALE = [0, 3, 5, 7, 10]
const pitch = (step: number) => {
  const octave = Math.floor(step / SCALE.length)
  const semitone = SCALE[((step % SCALE.length) + SCALE.length) % SCALE.length]!
  return 146.83 * 2 ** (octave + semitone / 12)
}

interface Tone {
  type?: OscillatorType
  freq: number
  to?: number
  gain: number
  /** 鳴り終わるまでの秒数 */
  decay: number
  delay?: number
}

/**
 * 効果音をその場で合成する。音声ファイルは使わない。
 * 早送り中は出来事が桁違いに増えるので、音ごとに間隔をあけて鳴らす。
 */
export class Sound implements SimEvents {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private noise: AudioBuffer | null = null
  private volume = 0
  private readonly last = new Map<string, number>()
  private step = 0
  /** 早送り中か。細かい音を間引く。 */
  rush = false

  // 音を付けない出来事
  readonly ignite = NO_EVENTS.ignite
  readonly regrow = NO_EVENTS.regrow
  readonly shadeMove = NO_EVENTS.shadeMove
  readonly floorStart = NO_EVENTS.floorStart

  /** ブラウザは、操作があるまで音を出せない。最初の操作のときに呼ぶ。 */
  unlock(): void {
    if (this.volume <= 0) return
    if (!this.ctx) {
      const ctx = new AudioContext()
      const master = ctx.createGain()
      const squeeze = ctx.createDynamicsCompressor()
      squeeze.threshold.value = -20
      squeeze.ratio.value = 6
      master.gain.value = this.volume * 0.5
      master.connect(squeeze).connect(ctx.destination)
      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      this.ctx = ctx
      this.master = master
      this.noise = noise
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  setVolume(volume: number): void {
    this.volume = volume
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(volume * 0.5, this.ctx.currentTime, 0.05)
    }
  }

  /** 画面が隠れたら止める */
  pause(): void {
    if (this.ctx?.state === 'running') void this.ctx.suspend()
  }

  resume(): void {
    if (this.ctx?.state === 'suspended' && this.volume > 0) void this.ctx.resume()
  }

  private ready(key: string, gap: number): boolean {
    const { ctx } = this
    if (!ctx || ctx.state !== 'running' || this.volume <= 0) return false
    const wait = this.rush ? gap * 2.4 : gap
    if (ctx.currentTime - (this.last.get(key) ?? -9) < wait) return false
    this.last.set(key, ctx.currentTime)
    return true
  }

  private tone(t: Tone): void {
    const ctx = this.ctx!
    const at = ctx.currentTime + (t.delay ?? 0)
    const osc = ctx.createOscillator()
    const env = ctx.createGain()
    osc.type = t.type ?? 'sine'
    osc.frequency.setValueAtTime(t.freq, at)
    if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to, at + t.decay)
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(t.gain, at + 0.006)
    env.gain.exponentialRampToValueAtTime(0.0001, at + t.decay)
    osc.connect(env).connect(this.master!)
    osc.start(at)
    osc.stop(at + t.decay + 0.02)
  }

  private hiss(freq: number, q: number, gain: number, decay: number, to = freq): void {
    const ctx = this.ctx!
    const at = ctx.currentTime
    const src = ctx.createBufferSource()
    const filter = ctx.createBiquadFilter()
    const env = ctx.createGain()
    src.buffer = this.noise
    src.loop = true
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(freq, at)
    filter.frequency.exponentialRampToValueAtTime(to, at + decay)
    filter.Q.value = q
    env.gain.setValueAtTime(gain, at)
    env.gain.exponentialRampToValueAtTime(0.0001, at + decay)
    src.connect(filter).connect(env).connect(this.master!)
    src.start(at, Math.random() * 0.8)
    src.stop(at + decay + 0.02)
  }

  hit(_cell: number, _x: number, _y: number, kind: number): void {
    if (!this.ready('hit', 0.05)) return
    // 当たるたびに音階を行き来して、放っておいても旋律らしく聞こえるようにする
    this.step = Math.max(0, Math.min(11, this.step + (Math.random() < 0.5 ? -1 : 1)))
    const low = kind === B.stone || kind === B.boss ? 0.5 : 1
    this.tone({ type: 'triangle', freq: pitch(this.step + 5) * low, gain: 0.17, decay: 0.18 })
    this.hiss(kind === B.boss ? 260 : 900, 1.2, 0.08, 0.05)
  }

  deflect(): void {
    if (!this.ready('deflect', 0.07)) return
    this.tone({ freq: 2350 + Math.random() * 300, gain: 0.05, decay: 0.22 })
    this.tone({ freq: 3720, gain: 0.025, decay: 0.12 })
  }

  bounce(): void {
    if (!this.ready('bounce', 0.09)) return
    this.tone({ freq: 190, to: 120, gain: 0.05, decay: 0.07 })
  }

  destroy(_cell: number, kind: number): void {
    if (kind === B.crystal || kind === B.seal) {
      if (!this.ready('glass', 0.12)) return
      for (let i = 0; i < 4; i++) {
        this.tone({ freq: pitch(13 + i * 2), gain: 0.07, decay: 0.7, delay: i * 0.045 })
      }
    } else if (this.ready('crumble', 0.05)) {
      this.hiss(520 + Math.random() * 300, 0.8, 0.18, 0.13, 180)
    }
  }

  explode(_x: number, _y: number, radius: number, kind: number): void {
    if (!this.ready('explode', 0.1)) return
    const big = kind === B.empty ? 0.5 : 1
    this.tone({ freq: 120, to: 32, gain: 0.4 * big, decay: 0.5 })
    this.hiss(700, 0.5, 0.28 * big, 0.2 + radius * 0.1, 90)
  }

  bolt(): void {
    if (!this.ready('bolt', 0.09)) return
    this.hiss(3800, 2.5, 0.09, 0.09, 1200)
  }

  split(_x: number, _y: number, count: number): void {
    if (!this.ready('split', 0.12)) return
    this.tone({ freq: pitch(10), to: pitch(15), gain: 0.07, decay: 0.24 })
    if (count > 2)
      this.tone({ freq: pitch(12), to: pitch(17), gain: 0.06, decay: 0.3, delay: 0.06 })
  }

  teleport(): void {
    if (this.ready('teleport', 0.15)) this.tone({ freq: 300, to: 1200, gain: 0.07, decay: 0.22 })
  }

  hurt(): void {
    if (this.ready('hurt', 0.16)) {
      this.tone({ type: 'sawtooth', freq: 170, to: 85, gain: 0.07, decay: 0.16 })
    }
  }

  heal(amount: number): void {
    if (amount < 1 || !this.ready('heal', 0.3)) return
    this.tone({ freq: pitch(7), gain: 0.08, decay: 0.5 })
    this.tone({ freq: pitch(9), gain: 0.08, decay: 0.6, delay: 0.09 })
  }

  loot(item: LootItem): void {
    if (!this.ready('loot', 0.2)) return
    const top = item.type === 'shard' ? 12 : 14
    for (const [i, s] of [top - 4, top - 2, top].entries()) {
      this.tone({ type: 'triangle', freq: pitch(s), gain: 0.12, decay: 0.45, delay: i * 0.075 })
    }
  }

  tool(): void {
    if (!this.ready('tool', 0.3)) return
    this.tone({ type: 'triangle', freq: pitch(5), to: pitch(10), gain: 0.12, decay: 0.4 })
  }

  floorClear(): void {
    if (!this.ready('clear', 0.4)) return
    this.hiss(400, 0.5, 0.25, 0.7, 70)
    for (const [i, s] of [5, 7, 9, 10].entries()) {
      this.tone({ type: 'triangle', freq: pitch(s), gain: 0.13, decay: 0.6, delay: i * 0.09 })
    }
  }

  bossAct(): void {
    if (!this.ready('roar', 0.5)) return
    this.tone({ type: 'sawtooth', freq: 74, to: 46, gain: 0.18, decay: 0.8 })
    this.hiss(180, 1.2, 0.2, 0.7, 90)
  }

  bossDown(): void {
    if (!this.ready('bossDown', 1)) return
    this.tone({ freq: 90, to: 24, gain: 0.6, decay: 1.4 })
    this.hiss(900, 0.4, 0.4, 1.3, 60)
  }

  end(outcome: Outcome): void {
    if (!this.ready('end', 1)) return
    const won = outcome === 'success' || outcome === 'escape'
    for (const [i, s] of (won ? [5, 8, 10, 13, 15] : [7, 5, 3, 0]).entries()) {
      this.tone({
        type: 'triangle',
        freq: pitch(s),
        gain: 0.16,
        decay: won ? 0.9 : 1.3,
        delay: i * (won ? 0.13 : 0.24),
      })
    }
  }
}

export const sound = new Sound()
