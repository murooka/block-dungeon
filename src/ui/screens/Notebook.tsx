import { useRef, useState } from 'react'
import { sound } from '../../audio/sound.ts'
import { B, BLOCKS } from '../../core/blocks.ts'
import { BOSS_IDS, BOSSES } from '../../core/bosses.ts'
import { FLAME_IDS, LANTERN_IDS, TOOL_IDS } from '../../core/gear.ts'
import type { LootItem } from '../../core/loot.ts'
import { STAGES } from '../../core/stages.ts'
import { toolSlots } from '../../game/rules.ts'
import { parseSave, type Save } from '../../game/save.ts'
import {
  BlockIcon,
  BossIcon,
  Button,
  Dialog,
  itemDesc,
  itemLabel,
  Section,
} from '../components.tsx'
import { dateTime, duration, ja, outcomeName } from '../format.ts'
import { ItemIcon } from '../icons.tsx'
import { go, type NotebookPage } from '../route.ts'
import { store, useSave } from '../store.ts'

const PAGES: [NotebookPage, string][] = [
  ['guide', '遊び方'],
  ['blocks', 'ブロック'],
  ['gear', '装備と道具'],
  ['runs', '挑戦の記録'],
  ['settings', '設定'],
]

export function Notebook({ page }: { page: NotebookPage }) {
  return (
    <div className="notebook">
      <header className="screen-head">
        <div>
          <h1>手帳</h1>
        </div>
      </header>
      <nav className="tabs" aria-label="手帳のページ">
        {PAGES.map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-current={id === page ? 'page' : undefined}
            onClick={() => go({ name: 'notebook', page: id }, true)}
          >
            {name}
          </button>
        ))}
      </nav>
      {page === 'guide' && <Guide />}
      {page === 'blocks' && <Bestiary />}
      {page === 'gear' && <GearBook />}
      {page === 'runs' && <Runs />}
      {page === 'settings' && <Settings />}
    </div>
  )
}

function Guide() {
  const slots = toolSlots(useSave())
  return (
    <div className="guide">
      <Section title="挑戦の流れ">
        <p>
          {ja`目標の階層と持ち込む装備・道具を選んで出発すると、火が自動で跳ね回り、ブロックを壊していく。
              出発後の操作は必要ない。ブラウザを閉じている間も挑戦は進み、
              次に開いたときに経過を早送りで見られる。`}
        </p>
      </Section>
      <Section title="灯りと生還">
        <p>
          {ja`灯りは時間経過で減り、茨や毒茸に触れるとさらに減る。
              深い階層ほど減少量が増えるが、階層を突破すると少し回復する。
              目標の階層を突破すれば生還となり、戦利品をすべて持ち帰れる。
              その前に灯りが尽きると失敗となり、持ち込んだ装備と道具、戦利品をすべて失う。`}
        </p>
      </Section>
      <Section title="装備と道具の集め方">
        <p>
          {ja`装備や道具は、ブロックに混じった宝箱から手に入る。目標の階層を突破したときも、装備が必ず1つ手に入る。
              深い階層ほど強力な装備を狙えるが、失敗すればすべてを失う。
              まずは浅い階層への挑戦を繰り返し、そのステージで灯りが減る原因を把握するとよい。
              訪れた階層の記録はステージの準備画面で確認できる。`}
        </p>
      </Section>
      <Section title="持ち込める装備と道具">
        <p>
          {ja`火とランタンを1つずつ、道具を${slots}つまで持ち込める。
              火は武器、ランタンは防具にあたり、種類ごとに性能が異なる。
              道具は1回の挑戦で消費するが、油瓶、帰還の羽、身代わり人形は使用せずに拠点へ戻れば残る。
              貴重な装備で深い階層に挑むときは、身代わり人形を持ち込むと失敗しても装備を失わない。`}
        </p>
      </Section>
      <Section title="装備の強化">
        <p>
          {ja`強化値（「+3」など）が同じ火が2つあれば、倉庫で強化できる。
              片方を素材として光の欠片とともに消費すると、もう片方の強化値が1上がる。
              素材にする火の種類は問わない。ランタンも同様。
              初期装備の残り火と古びたランタンは失敗しても失われず、光の欠片だけで強化できる。
              ただし、強化できるのは最新のステージの推奨強化値+1まで。`}
        </p>
      </Section>
      <Section title="行商人">
        <p>
          {ja`行商人は、最新のステージで手に入る装備と道具を販売している。
              そのステージで突破した階層が深いほど強化値の高い装備が並ぶ。
              品ぞろえは挑戦が終わるたびに入れ替わり、光の欠片を支払えばすぐに入れ替えることもできる。
              欲しい装備が手に入らないときや、光の欠片が余っているときに利用するとよい。`}
        </p>
      </Section>
      <Section title="火勢">
        <p>
          火が1つだけのときにブロックを32個壊すと火勢が強まり、しばらくの間、火が分裂して増える。
        </p>
      </Section>
    </div>
  )
}

/** これまでに見たことのあるブロックと番人 */
function seenThings(save: Save) {
  let kinds = 0
  const bosses = new Set<string>()
  for (const s of Object.values(save.stages)) {
    for (const f of s.floors) {
      kinds |= f.kinds
      if (f.boss) bosses.add(f.boss)
    }
  }
  return { kinds, bosses }
}

function Bestiary() {
  const { kinds, bosses } = seenThings(useSave())
  const blocks = BLOCKS.filter((b) => b.id !== B.empty && b.id !== B.boss && b.id !== B.wall)
  return (
    <>
      <Section title="ブロック">
        <ul className="book">
          {blocks.map((b) =>
            kinds & (1 << b.id) ? (
              <li key={b.id}>
                <BlockIcon kind={b.id} named />
                <div>
                  <h3>{b.name}</h3>
                  <p>{b.desc}</p>
                </div>
              </li>
            ) : (
              <Unknown key={b.id} />
            ),
          )}
        </ul>
      </Section>
      <Section title="番人">
        <ul className="book">
          {BOSS_IDS.map((id) =>
            bosses.has(id) ? (
              <li key={id}>
                <BossIcon id={id} named />
                <div>
                  <h3>{BOSSES[id].name}</h3>
                  <p>{BOSSES[id].desc}</p>
                </div>
              </li>
            ) : (
              <Unknown key={id} />
            ),
          )}
        </ul>
      </Section>
    </>
  )
}

const Unknown = () => (
  <li className="is-unknown">
    <span className="block-icon" aria-hidden="true">
      ？
    </span>
    <div>
      <h3>未発見</h3>
    </div>
  </li>
)

function GearBook() {
  const seen = new Set(useSave().seen)
  const groups: [string, LootItem[]][] = [
    ['火', FLAME_IDS.map((id) => ({ type: 'flame', id, plus: 0 }))],
    ['ランタン', LANTERN_IDS.map((id) => ({ type: 'lantern', id, plus: 0 }))],
    ['道具', TOOL_IDS.map((id) => ({ type: 'tool', id }))],
  ]
  return groups.map(([title, items]) => (
    <Section key={title} title={title}>
      <ul className="book">
        {items.map((item) => {
          const id = item.type === 'shard' ? '' : item.id
          const known = seen.has(`${item.type}:${id}`) || id === 'ember' || id === 'old'
          return known ? (
            <li key={id}>
              <ItemIcon item={item} />
              <div>
                <h3>{itemLabel(item).name}</h3>
                <p>{itemDesc(item)}</p>
              </div>
            </li>
          ) : (
            <Unknown key={id} />
          )
        })}
      </ul>
    </Section>
  ))
}

function Runs() {
  const { runs, totals } = useSave()
  return (
    <Section
      title="これまでの挑戦"
      note={
        totals.runs > 0
          ? `挑戦${totals.runs}回 / 累計${duration(totals.ticks)} / 壊したブロック${totals.destroyed.toLocaleString('ja-JP')}個`
          : undefined
      }
    >
      {runs.length === 0 ? (
        <p className="empty">まだ挑戦の記録がない。</p>
      ) : (
        <ol className="runs">
          {runs.map((r) => (
            <li key={r.endedAt} data-outcome={r.outcome}>
              <time>{dateTime(r.endedAt)}</time>
              <b>{STAGES[r.cfg.stage].name}</b>
              <span>
                目標{r.cfg.target}層 / 突破{r.cleared}層 / {duration(r.ticks)}
              </span>
              <span className="runs-end">
                {outcomeName(r.outcome, r.cleared === STAGES[r.cfg.stage].floors)}
              </span>
              <span className="runs-gear">
                {[
                  itemLabel({ type: 'flame', ...r.cfg.flame }),
                  itemLabel({ type: 'lantern', ...r.cfg.lantern }),
                ]
                  .map((l) => `${l.name} +${l.plus}`)
                  .concat(r.cfg.tools.map((id) => itemLabel({ type: 'tool', id }).name))
                  .join('、')}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  )
}

function Settings() {
  const { settings } = useSave()
  const [asking, setAsking] = useState<'reset' | 'import' | 'export' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const pasted = useRef<HTMLTextAreaElement>(null)
  const set = (change: Partial<Save['settings']>) =>
    store.update((s) => ({ ...s, settings: { ...s.settings, ...change } }))
  const askNotify = async (on: boolean) => {
    if (!on) return set({ notify: false })
    if (!('Notification' in window)) return setMessage('このブラウザは通知に対応していません。')
    const ok = (await Notification.requestPermission()) === 'granted'
    set({ notify: ok })
    if (!ok) setMessage('ブラウザの設定で、通知が許可されていません。')
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(store.get()))
      setMessage('セーブデータをコピーしました。')
    } catch {
      // http で開いたときなど、ページからのコピーをブラウザが許さない環境がある
      setAsking('export')
    }
  }
  const restore = () => {
    const save = parseSave(pasted.current?.value ?? '')
    if (!save) return setMessage('セーブデータの形式が正しくありません。')
    store.update(() => save)
    setAsking(null)
    setMessage('セーブデータを読み込みました。')
  }
  return (
    <>
      <Section title="音と演出">
        <div className="setting">
          <label htmlFor="volume">効果音の音量</label>
          <input
            id="volume"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.volume}
            style={{ '--fill': settings.volume } as never}
            onChange={(e) => set({ volume: Number(e.target.value) })}
            onPointerUp={() => {
              sound.unlock()
              sound.loot({ type: 'shard', n: 1 })
            }}
          />
        </div>
        <div className="setting">
          <label htmlFor="calm">画面の揺れと光の演出</label>
          <select
            id="calm"
            value={String(settings.calm)}
            onChange={(e) =>
              set({ calm: e.target.value === 'null' ? null : e.target.value === 'true' })
            }
          >
            <option value="null">OS の設定に合わせる</option>
            <option value="false">すべて表示する</option>
            <option value="true">控えめにする</option>
          </select>
        </div>
      </Section>
      <Section title="通知">
        <div className="setting">
          <label htmlFor="notify">
            挑戦の終了を通知する
            <small>通知は、このページをタブで開いている間のみ届きます。</small>
          </label>
          <input
            id="notify"
            type="checkbox"
            checked={settings.notify}
            onChange={(e) => void askNotify(e.target.checked)}
          />
        </div>
      </Section>
      <Section
        title="セーブデータ"
        note="セーブデータは、このブラウザにのみ保存されます。別の端末に移すときは、ここでコピーし、移行先の端末で読み込んでください。"
      >
        <div className="setting-actions">
          <Button onClick={() => void copy()}>コピーする</Button>
          <Button onClick={() => setAsking('import')}>読み込む</Button>
          <Button kind="danger" onClick={() => setAsking('reset')}>
            最初からやり直す
          </Button>
        </div>
      </Section>
      {message && (
        <p className="toast" role="status">
          {message}
        </p>
      )}
      {asking === 'export' && (
        <Dialog title="セーブデータをコピーする" onClose={() => setAsking(null)}>
          <p>自動でコピーできませんでした。下のテキストをすべて選択して、コピーしてください。</p>
          <textarea
            readOnly
            rows={6}
            aria-label="セーブデータ"
            defaultValue={JSON.stringify(store.get())}
            onFocus={(e) => e.target.select()}
            data-focus
          />
          <div className="dialog-actions">
            <Button onClick={() => setAsking(null)}>閉じる</Button>
          </div>
        </Dialog>
      )}
      {asking === 'import' && (
        <Dialog title="セーブデータを読み込む" onClose={() => setAsking(null)}>
          <p>コピーしたセーブデータを貼り付けてください。現在のセーブデータは上書きされます。</p>
          <textarea ref={pasted} rows={6} aria-label="セーブデータ" data-focus />
          <div className="dialog-actions">
            <Button onClick={() => setAsking(null)}>やめる</Button>
            <Button kind="main" onClick={restore}>
              読み込む
            </Button>
          </div>
        </Dialog>
      )}
      {asking === 'reset' && (
        <Dialog title="最初からやり直しますか？" onClose={() => setAsking(null)}>
          <p>装備、道具、記録がすべて削除されます。この操作は取り消せません。</p>
          <div className="dialog-actions">
            <Button data-focus onClick={() => setAsking(null)}>
              やめる
            </Button>
            <Button
              kind="danger"
              onClick={() => {
                store.reset()
                go({ name: 'home' }, true)
              }}
            >
              すべて削除する
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}
