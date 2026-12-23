import { useEffect, useRef, useState } from 'react'
import { BOSSES } from '../../core/bosses.ts'
import { TOOLS } from '../../core/gear.ts'
import type { LootItem } from '../../core/loot.ts'
import { TICK_RATE } from '../../core/sim.ts'
import { STAGES } from '../../core/stages.ts'
import type { LogEntry, RunConfig } from '../../core/types.ts'
import { keepsGear } from '../../game/actions.ts'
import { averageTicks, stageRecord } from '../../game/rules.ts'
import type { ActiveRun, FloorRecord } from '../../game/save.ts'
import { Button, Dialog, itemLabel, ItemLine, ItemList } from '../components.tsx'
import { CAUSE_NAME, clock, duration, percent } from '../format.ts'
import { UiIcon } from '../icons.tsx'
import { go } from '../route.ts'
import { type Hud, RunController } from '../run-controller.ts'
import { isCalm, store, useSave } from '../store.ts'

export function Run({ run }: { run: ActiveRun }) {
  const opened = useRef(run.seenTick)
  const canvas = useRef<HTMLCanvasElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const controller = useRef<RunController>(null)
  const [hud, setHud] = useState<Hud | null>(null)
  const [broken, setBroken] = useState<string | null>(null)
  const [boost, setBoost] = useState(1)
  const [asking, setAsking] = useState(false)
  const save = useSave()
  const calm = isCalm(save)
  const stage = STAGES[run.cfg.stage]

  // 挑戦が同じあいだは、作り直さない。seenTick だけが変わった場合も同じ挑戦とみなす。
  const { startedAt } = run
  const { seed } = run.cfg
  useEffect(() => {
    try {
      controller.current = new RunController({
        canvas: canvas.current!,
        frame: frame.current!,
        run: store.get().run!,
        calm,
        onHud: setHud,
        onSeen: (tick) => store.markSeen(tick),
        onEnd: (sim) => store.finish(sim),
      })
    } catch (e) {
      console.error(e)
      setBroken(e instanceof Error ? e.message : String(e))
    }
    return () => controller.current?.dispose()
  }, [startedAt, seed, calm])

  const faster = () => {
    const next = boost >= 9 ? 1 : boost * 3
    setBoost(next)
    controller.current?.setBoost(next)
  }

  return (
    <div className="run" style={{ '--light': hud?.lightRatio ?? 1 } as never}>
      <header className="run-head">
        <button
          type="button"
          className="icon-btn"
          aria-label="拠点へ戻る（挑戦は続く）"
          onClick={() => go({ name: 'home' })}
        >
          <UiIcon name="back" />
        </button>
        <div className="run-title">
          <h1>{stage.name}</h1>
          <p>
            <b>{hud?.floor ?? 1}</b> / {run.cfg.target}層
          </p>
        </div>
        <p className="run-clock" aria-label="経過時間">
          {clock(hud?.elapsed ?? run.seenTick)}
        </p>
      </header>
      <div className="run-gauges">
        <LightGauge hud={hud} />
        <Progress hud={hud} />
      </div>
      <div className="run-board" ref={frame}>
        <canvas ref={canvas} role="img" aria-label={`${stage.name} ${hud?.floor ?? 1}層の盤面`} />
        {hud && <Banner hud={hud} cfg={run.cfg} since={opened.current} />}
        {hud && <LootFeed loot={hud.loot} />}
        {broken && (
          <p className="run-broken">
            盤面を表示できませんでした。続きを見るには、手帳の「設定」でセーブデータをコピーし、別のブラウザで読み込んでください。その間も挑戦は進みます。
            <small>{broken}</small>
          </p>
        )}
      </div>
      <div className="run-pace">
        {hud?.catchingUp ? (
          <>
            <p>
              <b>
                <UiIcon name="fast" />
                {hud.speed.toFixed(hud.speed < 10 ? 1 : 0)}倍
              </b>
              <small>残り{duration(Math.max(TICK_RATE, hud.behind))}</small>
            </p>
            <Button onClick={faster}>{boost === 1 ? '速度を上げる' : `速度×${boost}`}</Button>
            <Button onClick={() => controller.current?.skip()}>
              <UiIcon name="skip" />
              スキップ
            </Button>
          </>
        ) : (
          hud && (
            <>
              <p>
                <b>等速</b>
                <small>リアルタイム</small>
              </p>
              <Eta cfg={run.cfg} hud={hud} floors={stageRecord(save, run.cfg.stage).floors} />
            </>
          )
        )}
      </div>
      <aside className="run-side">
        <div className="run-gear" aria-label="持ち込んだ装備と道具">
          <ItemLine item={{ type: 'flame', ...run.cfg.flame }} />
          <ItemLine item={{ type: 'lantern', ...run.cfg.lantern }} />
          {run.cfg.tools.map((id) => (
            <ItemLine key={id} item={{ type: 'tool', id }} />
          ))}
        </div>
        <section className="run-loot">
          <h2>
            戦利品 <small>{hud?.loot.filter((l) => l.type !== 'shard').length ?? 0}</small>
          </h2>
          {hud && hud.loot.length > 0 ? (
            <ItemList items={hud.loot} />
          ) : (
            <p className="empty">まだ戦利品はない。</p>
          )}
        </section>
        <section className="run-log">
          <h2>これまでの経過</h2>
          <ol>
            {hud?.log.toReversed().map((e, i) => (
              <li key={hud.log.length - i} data-kind={e.k}>
                <time>{clock(e.t)}</time>
                <span>{logText(e)}</span>
              </li>
            ))}
          </ol>
        </section>
        <footer className="run-foot">
          <Button
            kind="quiet"
            disabled={!hud || hud.catchingUp || hud.done}
            onClick={() => setAsking(true)}
          >
            <UiIcon name="flag" />
            リタイアする
          </Button>
        </footer>
      </aside>
      {asking && (
        <Dialog title="リタイアしますか？" onClose={() => setAsking(false)}>
          <p>
            {keepsGear(run.cfg)
              ? `失敗扱いとなり、${run.cfg.tools.length > 0 ? '道具と' : ''}戦利品をすべて失います。装備と階層ごとの記録は残ります。`
              : '失敗扱いとなり、持ち込んだ装備と道具、戦利品をすべて失います。階層ごとの記録は残ります。'}
          </p>
          <div className="dialog-actions">
            <Button data-focus onClick={() => setAsking(false)}>
              挑戦を続ける
            </Button>
            <Button
              kind="danger"
              onClick={() => {
                setAsking(false)
                controller.current?.retire()
              }}
            >
              リタイアする
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

function LightGauge({ hud }: { hud: Hud | null }) {
  const ratio = hud?.lightRatio ?? 1
  return (
    <div
      className={`light ${ratio < 0.25 ? 'is-low' : ''} ${hud?.poisoned ? 'is-poisoned' : ''}`}
      role="meter"
      aria-label="灯り"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(ratio * 100)}
    >
      <span className="light-label">灯り</span>
      <span className="light-bar">
        <span style={{ scale: `${ratio} 1` }} />
      </span>
      <span className="light-num">
        {hud ? Math.ceil(hud.light) : '—'}
        <small> / {hud ? Math.round(hud.capacity) : '—'}</small>
      </span>
    </div>
  )
}

function Progress({ hud }: { hud: Hud | null }) {
  if (!hud) return <div className="progress" />
  const left = 1 - hud.progress
  const label =
    hud.goal === 'boss'
      ? `${hud.bossName} 残り${percent(left)}`
      : hud.goal === 'seals'
        ? `封印石 残り${hud.sealsLeft}個`
        : `突破まで残り${percent(left)}`
  return (
    <div className="progress" data-goal={hud.goal}>
      <span className="progress-label">{hud.stairs ? '次の階層へ' : label}</span>
      <span className="progress-bar">
        <span style={{ scale: `${hud.progress} 1` }} />
      </span>
    </div>
  )
}

/** 層の突破と番人の登場を、盤面の上に大きく出す。早送り中も読めるように、実時間で消える。 */
function Banner({ hud, cfg, since }: { hud: Hud; cfg: RunConfig; since: number }) {
  const mark = hud.log.findLast((e) => (e.k === 'clear' || e.k === 'boss') && e.t > since)
  if (mark?.k === 'boss') {
    return (
      <div className="banner is-boss" key={mark.t}>
        <p>{BOSSES[mark.id].name}</p>
        <small>{hud.floor}層の番人が立ちはだかった</small>
      </div>
    )
  }
  if (mark?.k !== 'clear') return null
  const left = cfg.target - mark.floor
  return (
    <div className="banner" key={mark.t}>
      <p>{mark.floor}層 突破</p>
      <small>
        {left === 0
          ? '目標の階層を突破した'
          : left === 1
            ? '次が目標の階層'
            : `目標まであと${left}層`}
      </small>
    </div>
  )
}

/** 拾ったものを、盤面の隅に少しのあいだ出す */
function LootFeed({ loot }: { loot: readonly LootItem[] }) {
  const items = loot.filter((l) => l.type !== 'shard')
  // 画面を開く前に拾ったものは出さない
  const base = useRef(items.length)
  const from = Math.max(base.current, items.length - 4)
  return (
    <ol className="feed" aria-hidden="true">
      {items.slice(from).map((item, i) => (
        <li key={from + i}>
          <ItemLine item={item} />
        </li>
      ))}
    </ol>
  )
}

/** 目標まで無事に進んだ場合にかかる時間を、過去の記録と今回の速さから見積もる */
function Eta({ cfg, hud, floors }: { cfg: RunConfig; hud: Hud; floors: readonly FloorRecord[] }) {
  if (hud.done) return <p className="eta">挑戦が終わった。</p>
  const pace = hud.floor > 1 ? hud.elapsed / (hud.floor - 1 + hud.progress) : null
  let ticks = 0
  for (let f = hud.floor; f <= cfg.target; f++) {
    const t = averageTicks(floors[f - 1]) ?? pace
    if (t === null) return <p className="eta">目標の階層までの所要時間はまだ予測できない。</p>
    ticks += f === hud.floor ? t * (1 - hud.progress) : t
  }
  return <p className="eta">灯りが尽きなければ、約{duration(ticks)}後に目標の階層を突破する。</p>
}

export function logText(e: LogEntry): string {
  switch (e.k) {
    case 'floor':
      return `${e.floor}層に入った`
    case 'clear':
      return `${e.floor}層を突破した`
    case 'loot': {
      const { name, plus } = itemLabel(e.item)
      return e.item.type === 'shard'
        ? `${name}を${e.item.n}個手に入れた`
        : `${name}${plus === null ? '' : `+${plus}`}を手に入れた`
    }
    case 'tool':
      return `${TOOLS[e.id].name}を使った`
    case 'boss':
      return `${BOSSES[e.id].name}が立ちはだかった`
    case 'bossDown':
      return `${BOSSES[e.id].name}を倒した`
    case 'danger':
      return '灯りが尽きかけている'
    case 'end':
      if (e.outcome === 'success') return '目標の階層を突破し、生還した'
      if (e.outcome === 'escape') return '帰還の羽で脱出した'
      if (e.outcome === 'retire') return 'リタイアした'
      return `灯りが尽きた（主な原因：${CAUSE_NAME[e.cause ?? 'time']}）`
  }
}
