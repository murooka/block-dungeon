import { TOOLS } from '../../core/gear.ts'
import type { LootItem } from '../../core/loot.ts'
import { type Sim, TICK_RATE } from '../../core/sim.ts'
import { STAGES } from '../../core/stages.ts'
import { LOSS_CAUSES, type RunConfig } from '../../core/types.ts'
import type { Comparison } from '../../game/review.ts'
import { Button, ItemList, itemText, LightGauge, Section } from '../components.tsx'
import {
  CAUSE_NAME,
  dateTime,
  duration,
  outcomeName,
  percent,
  percentLeft,
  signed,
} from '../format.ts'
import { progressText, whatIfText } from '../review-text.ts'
import { go } from '../route.ts'
import { type RunResult, store } from '../store.ts'

type ResultProps = { result: RunResult }

export function Result(props: ResultProps) {
  const { sim, settlement: s, review } = props.result
  const stage = STAGES[sim.cfg.stage]
  const leave = (to: 'home' | 'stage') => {
    store.clearResult()
    go(to === 'home' ? { name: 'home' } : { name: 'stage', id: stage.id }, true)
  }
  const survived = s.outcome === 'success' || s.outcome === 'escape'
  const whatIf = whatIfText(sim, review)
  return (
    <div className={`result is-${survived ? 'alive' : 'dead'}`}>
      <header className="result-head">
        <p>
          {stage.name} 目標{sim.target}層 / {duration(sim.tick)}
        </p>
        <h1>{outcomeName(s.outcome, sim.floor === stage.floors)}</h1>
        <p>{progressText(sim, s.newBest)}</p>
        {survived && (
          <LightGauge label="残りの灯り" ratio={sim.lightRatio}>
            <b>{percentLeft(sim.lightRatio)}</b>
            <small>
              {Math.ceil(sim.light)} / {Math.round(sim.stats.capacity)}
            </small>
          </LightGauge>
        )}
        {whatIf && <p className="what-if">{whatIf}</p>}
      </header>
      {s.unlocked && (
        <p className="unlock">
          次のステージが開いた。<b>{STAGES[s.unlocked].name}</b>に挑戦できる。
        </p>
      )}
      <div className="result-grid">
        {s.bonus.length > 0 && (
          <Section title={s.unlocked ? '初回踏破報酬' : '初回生還報酬'}>
            <ItemList items={s.bonus} />
          </Section>
        )}
        {survived ? (
          <Section title="持ち帰った戦利品">
            {s.gained.length > 0 ? (
              <ItemList items={s.gained} />
            ) : (
              <p className="empty">戦利品はなかった。</p>
            )}
          </Section>
        ) : (
          <Section title="失ったもの" className="is-lost">
            {s.lost.length > 0 ? (
              <ItemList items={s.lost} />
            ) : (
              <p className="empty">装備は失わず、戦利品もなかった。</p>
            )}
          </Section>
        )}
        {s.kept.length > 0 && (
          <Section title="倉庫に戻った装備と道具">
            <ItemList items={s.kept} />
          </Section>
        )}
      </div>
      <div className="result-grid">
        <Section title="階層ごとの記録" className={review.comparison ? '' : 'wide'}>
          <FloorChart sim={sim} />
        </Section>
        {review.comparison && (
          <Section
            title="過去の挑戦との比較"
            note={`${review.comparison.floor}層を突破した時点の灯りと時間を比べる。`}
          >
            <ComparisonTable cfg={sim.cfg} comparison={review.comparison} />
          </Section>
        )}
      </div>
      <div className="result-actions">
        <Button onClick={() => leave('home')}>拠点へ戻る</Button>
        <Button kind="main" onClick={() => leave('stage')}>
          もう一度挑戦する
        </Button>
      </div>
    </div>
  )
}

/** これより小さい割合は、棒に描いても見えない */
const MIN_BAR = 0.004

type FloorChartProps = { sim: Sim }

/** 階層ごとに、突破した時点の残りの灯りと、原因別の減少を 1 本の棒に並べて表す */
function FloorChart(props: FloorChartProps) {
  const { history, stats } = props.sim
  const rows = history.map((f) => {
    const lost = LOSS_CAUSES.map((cause) => ({
      key: cause,
      name: CAUSE_NAME[cause],
      ratio: f.lost[cause] / stats.capacity,
    }))
    const bars = [{ key: 'left', name: '残りの灯り', ratio: f.lightLeft }, ...lost]
    return {
      f,
      bars: bars.filter((b) => b.ratio > MIN_BAR),
      total: lost.reduce((n, l) => n + l.ratio, 0),
    }
  })
  // 途中で回復した階層では、残りと減少の合計が 100% を超える
  const max = Math.max(1, ...rows.map((r) => r.f.lightLeft + r.total))
  const used = LOSS_CAUSES.filter((c) => rows.some((r) => r.bars.some((b) => b.key === c)))
  return (
    <figure className="chart">
      <figcaption>
        <span data-cause="left">残りの灯り</span>
        {used.map((c) => (
          <span key={c} data-cause={c}>
            {CAUSE_NAME[c]}
          </span>
        ))}
      </figcaption>
      <table>
        <thead>
          <tr>
            <th scope="col">階層</th>
            <td />
            <th scope="col">減少</th>
            <th scope="col">残り</th>
            <th scope="col">時間</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ f, bars, total }) => (
            <tr key={f.floor}>
              <th scope="row">{f.floor}層</th>
              <td>
                <span
                  className="chart-bar"
                  role="img"
                  aria-label={bars.map((b) => `${b.name}${percent(b.ratio)}`).join('、')}
                >
                  {bars.map((b) => (
                    <i
                      key={b.key}
                      data-cause={b.key}
                      style={{ width: `${(b.ratio / max) * 100}%` }}
                      title={`${b.name} ${percent(b.ratio)}`}
                    />
                  ))}
                </span>
              </td>
              <td>−{percent(total)}</td>
              <td>{percentLeft(f.lightLeft)}</td>
              <td>{duration(f.ticks)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ChartNotes sim={props.sim} />
    </figure>
  )
}

type ChartNotesProps = { sim: Sim }

/** 棒を見ただけでは分からない、灯りの増減や時間の理由 */
function ChartNotes(props: ChartNotesProps) {
  const { history, log } = props.sim
  const sum = (key: 'hits' | 'deflected') => history.reduce((n, f) => n + f[key], 0)
  const deflected = sum('deflected') / Math.max(1, sum('hits'))
  const oil = log.findIndex((e) => e.k === 'tool' && e.id === 'oil')
  return (
    <>
      {oil >= 0 && (
        <p>
          {log.slice(0, oil).filter((e) => e.k === 'floor').length}層で{TOOLS.oil.name}
          を使い、灯りを回復した。
        </p>
      )}
      {deflected > 0.1 && <p>攻撃の{percent(deflected)}が装甲に弾かれた。</p>}
    </>
  )
}

type ComparisonTableProps = { cfg: RunConfig; comparison: Comparison }

function ComparisonTable(props: ComparisonTableProps) {
  const { cfg } = props
  const { now, past, run } = props.comparison
  // 表示している値どうしの差と食い違わないように、割合は丸めてから引く
  const light = (Math.round(now.light * 100) - Math.round(past.light * 100)) / 100
  const ticks = now.ticks - past.ticks
  return (
    <table className="compare">
      <thead>
        <tr>
          <td />
          <th scope="col">今回</th>
          <th scope="col">{dateTime(run.endedAt)}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">残りの灯り</th>
          <td>
            {percentLeft(now.light)}
            {light !== 0 && <small data-better={light > 0}>{signed(light, percent)}</small>}
          </td>
          <td>{percentLeft(past.light)}</td>
        </tr>
        <tr>
          <th scope="row">経過時間</th>
          <td>
            {duration(now.ticks)}
            {Math.abs(ticks) >= TICK_RATE && (
              <small data-better={ticks < 0}>{signed(ticks, duration)}</small>
            )}
          </td>
          <td>{duration(past.ticks)}</td>
        </tr>
        <LoadoutRow
          label="火"
          now={[{ type: 'flame', ...cfg.flame }]}
          past={[{ type: 'flame', ...run.cfg.flame }]}
        />
        <LoadoutRow
          label="ランタン"
          now={[{ type: 'lantern', ...cfg.lantern }]}
          past={[{ type: 'lantern', ...run.cfg.lantern }]}
        />
        <LoadoutRow
          label="道具"
          now={cfg.tools.map((id) => ({ type: 'tool', id }))}
          past={run.cfg.tools.map((id) => ({ type: 'tool', id }))}
        />
      </tbody>
    </table>
  )
}

type LoadoutRowProps = { label: string; now: LootItem[]; past: LootItem[] }

/** 持ち込んだものの違いが目に留まるように、同じ場合は過去の側を「同じ」とだけ書く */
function LoadoutRow(props: LoadoutRowProps) {
  const names = (items: LootItem[]) => items.map(itemText).toSorted().join('、') || 'なし'
  const now = names(props.now)
  const past = names(props.past)
  return (
    <tr>
      <th scope="row">{props.label}</th>
      <td>{now}</td>
      <td>{now === past ? '同じ' : past}</td>
    </tr>
  )
}
