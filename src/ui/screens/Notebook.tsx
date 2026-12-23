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
      <Section title="出発したら、あとは待つだけ">
        <p>
          {ja`目標の階層と、持っていくものを決めて出発すると、火がひとりでに跳ね回り、ブロックを壊していく。
              途中で操作することはない。ブラウザを閉じているあいだも、挑戦は同じ速さで進む。
              次に開いたときは、留守のあいだの様子を早送りで見られる。`}
        </p>
      </Section>
      <Section title="灯りが尽きる前に、目標の階層へ">
        <p>
          {ja`灯りは時間とともに減っていく。茨や毒茸に触れると、さらに灯りを失う。階層を突破すると少し回復する。
              深い階層ほど闇が濃く、灯りを多く失う。
              目標の階層を突破すれば、拾ったものを持ち帰れる。
              その前に灯りが尽きると、持っていったものも、拾ったものもすべて失う。`}
        </p>
      </Section>
      <Section title="浅い階層で集めて、深い階層に備える">
        <p>
          {ja`ブロックに混じった宝箱から、装備や道具が見つかる。目標の階層を突破したときも、装備が必ず1つ見つかる。
              深い階層ほど強い装備が見つかるが、欲張ればすべてを失う。
              まずは浅い階層を往復し、そのステージで何によって灯りを失うのかをつかむとよい。
              これまでに見た階層の記録は、ステージを選んだあとの画面で確かめられる。`}
        </p>
      </Section>
      <Section title="持っていけるもの">
        <p>
          {ja`火とランタンを1つずつ、道具を${slots}つまで。
              火はブロックの壊し方を、ランタンは灯りの保ち方を決める。
              道具は1回の挑戦で使い切る。ただし油瓶、帰還の羽、身代わり人形は、使わずに戻れば残る。
              大事な装備で深い階層に挑むときは、身代わり人形を持っていくと、失敗しても装備を失わずに済む。`}
        </p>
      </Section>
      <Section title="装備を鍛える">
        <p>
          {ja`強化値(「+3」などの数)が同じ火が2つあれば、倉庫で鍛えられる。
              片方を素材にし、光の欠片を払うと、もう片方の強化値が1つ上がる。種類は違ってもよい。ランタンも同じ。
              残り火と古びたランタンは、失敗してもなくならず、光の欠片だけで鍛えられる。
              ただし、最新のステージの目安より1つ上までしか鍛えられない。`}
        </p>
      </Section>
      <Section title="行商人から買う">
        <p>
          {ja`行商人は、最新のステージで見つかる装備と道具を売っている。
              そのステージの深くまで進んだことがあるほど、強い装備が並ぶ。
              品ぞろえは挑戦から戻るたびに入れ替わり、光の欠片を払えばその場でも入れ替えられる。
              ほしい装備がなかなか見つからないときや、光の欠片が余ったときに買うとよい。`}
        </p>
      </Section>
      <Section title="火勢">
        <p>
          火が1つだけのときにブロックを32個壊すと、火勢が高まり、しばらくのあいだ火が分裂して増える。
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
      <h3>まだ見ていない</h3>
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
          ? `合わせて${totals.runs}回、${duration(totals.ticks)}。壊したブロックは${totals.destroyed.toLocaleString('ja-JP')}個。`
          : undefined
      }
    >
      {runs.length === 0 ? (
        <p className="empty">まだ一度も挑戦していない。</p>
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
    if (!save) return setMessage('セーブデータとして読めませんでした。')
    store.update(() => save)
    setAsking(null)
    setMessage('セーブデータを読み込みました。')
  }
  return (
    <>
      <Section title="音と演出">
        <div className="setting">
          <label htmlFor="volume">効果音の大きさ</label>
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
          <label htmlFor="calm">画面の揺れと光</label>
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
            挑戦が終わったら知らせる
            <small>このページをタブで開いたままにしているあいだだけ届きます。</small>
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
        note="進み具合は、このブラウザの中にだけ保存されます。別の端末へ移すときは、コピーして読み込んでください。"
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
          <p>自動でコピーできませんでした。下の文字をすべて選んで、コピーしてください。</p>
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
          <p>コピーしたセーブデータを貼り付けてください。いまの進み具合は上書きされます。</p>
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
        <Dialog title="最初からやり直しますか" onClose={() => setAsking(null)}>
          <p>装備も道具も記録もすべて消え、元に戻せません。</p>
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
              すべて消す
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}
