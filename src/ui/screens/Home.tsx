import { STAGE_LIST, type StageDef, STAGES } from '../../core/stages.ts'
import type { ActiveRun } from '../../game/save.ts'
import { frontier, isCleared, isOpen, stageRecord } from '../../game/rules.ts'
import { realTick } from '../../game/playback.ts'
import { Button, Strata } from '../components.tsx'
import { duration } from '../format.ts'
import { UiIcon } from '../icons.tsx'
import { go } from '../route.ts'
import { useSave } from '../store.ts'

/** 縦穴の断面図に見立てた、ステージの一覧 */
export function Home({ runDone }: { runDone: boolean }) {
  const save = useSave()
  const last = frontier(save)
  const shown = STAGE_LIST.filter(
    (s) => s.no <= last.no + 1 && (s.id !== 'endless' || isOpen(save, s.id)),
  )
  return (
    <div className="home">
      {save.run && <RunCard run={save.run} done={runDone} />}
      <div className="shaft">
        <ol aria-label="ステージ">
          {shown.map((s) => (
            <StageBand key={s.id} stage={s} current={s.id === last.id} />
          ))}
        </ol>
        {last.no < 9 && <p>穴は、まだ下へ続いている。</p>}
      </div>
    </div>
  )
}

function RunCard({ run, done }: { run: ActiveRun; done: boolean }) {
  const stage = STAGES[run.cfg.stage]
  return (
    <section className="run-card" aria-label="進行中の挑戦">
      <div>
        <h2>{done ? '挑戦が終わった' : '挑戦中'}</h2>
        <p>
          {stage.name}の{run.cfg.target}層を目指して、出発から
          {duration(realTick(run, Date.now()))}
        </p>
      </div>
      <Button kind="main" onClick={() => go({ name: 'run' })}>
        {done ? '結果を見届ける' : '様子を見る'}
      </Button>
    </section>
  )
}

function StageBand({ stage, current }: { stage: StageDef; current: boolean }) {
  const save = useSave()
  const open = isOpen(save, stage.id)
  const record = stageRecord(save, stage.id)
  const cleared = isCleared(save, stage.id)
  if (!open) {
    return (
      <li className="band is-locked">
        <div className="band-body">
          <span className="band-no">{stage.no}</span>
          <div className="band-text">
            <h3>
              <UiIcon name="lock" />
              まだ見えない
            </h3>
            <p>上のステージをいちばん奥まで突破すると、道が開く。</p>
          </div>
        </div>
      </li>
    )
  }
  return (
    <li className={`band ${current ? 'is-current' : ''}`}>
      <button
        type="button"
        className="band-body"
        onClick={() => go({ name: 'stage', id: stage.id })}
      >
        <Strata stage={stage} />
        <span className="band-no">{stage.no}</span>
        <span className="band-text">
          <span className="band-name">{stage.name}</span>
          <span className="band-lead">{stage.lead}</span>
        </span>
        <span className="band-state">
          {cleared ? (
            <span className="stamp">踏破</span>
          ) : (
            <span className="band-depth">
              {record.best}
              <small> / {stage.id === 'endless' ? '∞' : stage.floors} 層</small>
            </span>
          )}
          {record.tries > 0 && <small>挑戦 {record.tries} 回</small>}
        </span>
      </button>
    </li>
  )
}
