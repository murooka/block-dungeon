import type { Sim } from '../../core/sim.ts'
import { STAGES } from '../../core/stages.ts'
import { type FloorStats, LOSS_CAUSES, type LossCause } from '../../core/types.ts'
import type { Settlement } from '../../game/actions.ts'
import { Button, ItemList, Section } from '../components.tsx'
import { CAUSE_NAME, duration, percent } from '../format.ts'
import { go } from '../route.ts'
import { type RunResult, store } from '../store.ts'

export function Result({ result }: { result: RunResult }) {
  const { sim, settlement: s } = result
  const stage = STAGES[sim.cfg.stage]
  const leave = (to: 'home' | 'stage') => {
    store.clearResult()
    go(to === 'home' ? { name: 'home' } : { name: 'stage', id: stage.id }, true)
  }
  const survived = s.outcome === 'success' || s.outcome === 'escape'
  return (
    <div className={`result is-${survived ? 'alive' : 'dead'}`}>
      <header className="result-head">
        <p>
          {stage.name} 目標{sim.target}層 / {duration(sim.tick)}
        </p>
        <h1>{headline(sim, s)}</h1>
        <p>{summary(sim, s)}</p>
      </header>
      {s.unlocked && (
        <p className="unlock">
          さらに下への道が開いた。<b>{STAGES[s.unlocked].name}</b>に挑めるようになった。
        </p>
      )}
      <div className="result-grid">
        {s.bonus.length > 0 && (
          <Section title={s.unlocked ? '踏破の報酬' : 'はじめての生還の祝い'}>
            <ItemList items={s.bonus} />
          </Section>
        )}
        {survived ? (
          <Section title="持ち帰ったもの">
            {s.gained.length > 0 ? (
              <ItemList items={s.gained} />
            ) : (
              <p className="empty">何も見つからなかった。</p>
            )}
          </Section>
        ) : (
          <Section title="失ったもの" className="is-lost">
            {s.lost.length > 0 ? (
              <ItemList items={s.lost} />
            ) : (
              <p className="empty">失うものは、何もなかった。</p>
            )}
          </Section>
        )}
        {s.kept.length > 0 && (
          <Section title="倉庫に戻ったもの">
            <ItemList items={s.kept} />
          </Section>
        )}
        <Section title="層ごとの記録" note="帯の長さは、その層で失った灯りの量。" className="wide">
          <FloorChart sim={sim} />
        </Section>
        <Section title="気づいたこと" className="wide">
          <ul className="hints">
            {findings(sim).map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </Section>
      </div>
      <div className="result-actions">
        <Button onClick={() => leave('home')}>拠点へ戻る</Button>
        <Button kind="main" onClick={() => leave('stage')}>
          もう一度準備する
        </Button>
      </div>
    </div>
  )
}

function headline(sim: Sim, s: Settlement): string {
  if (s.outcome === 'success') return sim.floor === sim.stage.floors ? '踏破' : '生還'
  if (s.outcome === 'escape') return '脱出'
  if (s.outcome === 'retire') return 'リタイア'
  return '灯りが尽きた'
}

function summary(sim: Sim, s: Settlement): string {
  if (s.outcome === 'success') {
    return sim.floor === sim.stage.floors
      ? `${sim.stage.name}を、いちばん奥まで突破した。`
      : `${sim.floor}層まで突破し、灯りを${percent(sim.lightRatio)}残して戻った。`
  }
  if (s.outcome === 'escape') return `${sim.floor}層で帰還の羽を使い、装備を守った。`
  if (s.outcome === 'retire') return `${sim.floor}層で引き返した。`
  return `${sim.floor}層目を${Math.floor(sim.progress * 99)}%まで進めたところで、闇に呑まれた。`
}

const lossOf = (f: FloorStats, cap: number) => LOSS_CAUSES.map((c) => [c, f.lost[c] / cap] as const)

function FloorChart({ sim }: { sim: Sim }) {
  const cap = sim.stats.capacity
  const rows = sim.history.map((f) => ({ f, lost: lossOf(f, cap) }))
  const max = Math.max(0.3, ...rows.map((r) => r.lost.reduce((n, [, v]) => n + v, 0)))
  const used = LOSS_CAUSES.filter((c) => rows.some((r) => r.f.lost[c] / cap > 0.004))
  return (
    <figure className="chart">
      <figcaption>
        {used.map((c) => (
          <span key={c} data-cause={c}>
            {CAUSE_NAME[c]}
          </span>
        ))}
      </figcaption>
      <ol>
        {rows.map(({ f, lost }) => {
          const total = lost.reduce((n, [, v]) => n + v, 0)
          return (
            <li key={f.floor}>
              <span className="chart-floor">{f.floor}層</span>
              <span className="chart-bar">
                {lost.map(
                  ([c, v]) =>
                    v > 0.004 && (
                      <i
                        key={c}
                        data-cause={c}
                        style={{ width: `${(v / max) * 100}%` }}
                        title={`${CAUSE_NAME[c]} ${percent(v)}`}
                      />
                    ),
                )}
              </span>
              <span className="chart-num">
                −{percent(total)}
                <small>{duration(f.ticks)}</small>
              </span>
            </li>
          )
        })}
      </ol>
    </figure>
  )
}

/** 次の準備に役立つ事実だけを書き出す。どの装備がよいかまでは言わない。 */
function findings(sim: Sim): string[] {
  const out: string[] = []
  const sum = (pick: (f: FloorStats) => number) => sim.history.reduce((n, f) => n + pick(f), 0)
  const lost = Object.fromEntries(LOSS_CAUSES.map((c) => [c, sum((f) => f.lost[c])])) as Record<
    LossCause,
    number
  >
  const total = LOSS_CAUSES.reduce((n, c) => n + lost[c], 0)
  const hits = sum((f) => f.hits)
  const deflected = sum((f) => f.deflected)
  const worst = LOSS_CAUSES.filter((c) => c !== 'time').toSorted((a, b) => lost[b] - lost[a])[0]!
  if (lost[worst] / total > 0.12) {
    out.push(
      `失った灯りの${percent(lost[worst] / total)}は、${CAUSE_NAME[worst]}によるものだった。`,
    )
  } else {
    out.push('灯りのほとんどは、時間がたつにつれて減っていった。')
  }
  if (deflected / Math.max(1, hits) > 0.1) {
    out.push(`当たった回数の${percent(deflected / hits)}が、装甲に弾かれていた。`)
  }
  const slow = sim.history.toSorted((a, b) => b.ticks - a.ticks)[0]
  if (slow && sim.history.length > 1) {
    out.push(`いちばん時間がかかったのは${slow.floor}層で、${duration(slow.ticks)}だった。`)
  }
  const peak = Math.max(...sim.history.map((f) => f.peakBalls))
  if (peak >= 8) out.push(`火は、いちばん多いときで${peak}個に増えていた。`)
  if (sim.spent.includes('oil')) out.push('油瓶が注がれ、灯りを取り戻していた。')
  return out
}
