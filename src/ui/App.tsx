import { useEffect, useState } from 'react'
import { sound } from '../audio/sound.ts'
import { RULES_VERSION, TICK_RATE } from '../core/sim.ts'
import { STAGES } from '../core/stages.ts'
import { refund } from '../game/actions.ts'
import { endTickOf } from '../game/playback.ts'
import type { ActiveRun } from '../game/save.ts'
import { bakeIconSheet } from '../render/icons.ts'
import { Button } from './components.tsx'
import { DevMenu } from './DevMenu.tsx'
import { ShardIcon, UiIcon, type UiIconName } from './icons.tsx'
import { go, type Route, useRoute } from './route.ts'
import { Home } from './screens/Home.tsx'
import { Merchant } from './screens/Merchant.tsx'
import { Notebook } from './screens/Notebook.tsx'
import { Prepare } from './screens/Prepare.tsx'
import { Result } from './screens/Result.tsx'
import { Run } from './screens/Run.tsx'
import { Storage } from './screens/Storage.tsx'
import { Welcome } from './screens/Welcome.tsx'
import { store, useAway, useResult, useSave } from './store.ts'

const dev = new URLSearchParams(location.search).has('dev')

export function App() {
  const save = useSave()
  const result = useResult()
  const away = useAway()
  const route = useRoute()
  const [refunded, setRefunded] = useState(false)
  const runDone = useRunDone(save.run)
  useIconSheet()

  // 別のタブを見ていても、終わったことに気づけるようにする
  useEffect(() => {
    document.title = `${runDone ? '挑戦終了 | ' : ''}灯のゆくえ`
  }, [runDone])

  useEffect(() => {
    // 計算のルールが変わると途中から続けられないので、挑戦を取り消して装備を返す
    if (save.run && save.run.rules !== RULES_VERSION) {
      store.update(refund)
      setRefunded(true)
    }
  }, [save.run])

  useEffect(() => sound.setVolume(save.settings.volume), [save.settings.volume])
  useEffect(() => {
    const unlock = () => sound.unlock()
    addEventListener('pointerdown', unlock)
    addEventListener('keydown', unlock)
    return () => {
      removeEventListener('pointerdown', unlock)
      removeEventListener('keydown', unlock)
    }
  }, [])

  if (away) return <Away />
  if (!save.welcomed) return <Welcome />

  const showRun = route.name === 'run' && save.run && save.run.rules === RULES_VERSION
  const bare = route.name === 'run' && (showRun || result)
  return (
    <div className="app" data-screen={route.name}>
      {!bare && <Header route={route} shards={save.stock.shards} />}
      <main>
        {store.recovered !== 'none' && route.name === 'home' && (
          <p className="notice">
            {store.recovered === 'backup'
              ? 'セーブデータが破損していたため、バックアップから復元しました。'
              : 'セーブデータを読み込めなかったため、最初から開始しました。'}
          </p>
        )}
        {refunded && (
          <p className="notice">
            ゲームが更新されたため、進行中の挑戦を取り消し、持ち込んだ装備と道具をすべて倉庫に戻しました。
          </p>
        )}
        {route.name === 'run' && result ? (
          <Result result={result} />
        ) : showRun ? (
          <Run run={save.run!} />
        ) : route.name === 'stage' ? (
          <Prepare key={route.id} id={route.id} />
        ) : route.name === 'storage' ? (
          <Storage />
        ) : route.name === 'merchant' ? (
          <Merchant />
        ) : route.name === 'notebook' ? (
          <Notebook page={route.page} />
        ) : (
          <Home runDone={runDone} />
        )}
      </main>
      {dev && <DevMenu />}
    </div>
  )
}

/** 別のタブで遊び始めたときの画面 */
function Away() {
  return (
    <main className="away">
      <h1>別のタブでプレイ中です</h1>
      <p>セーブデータの競合を防ぐため、最後に開いたタブでのみプレイできます。</p>
      <Button kind="main" onClick={() => location.reload()}>
        このタブでプレイする
      </Button>
    </main>
  )
}

const NAV: [Route, string, UiIconName][] = [
  [{ name: 'home' }, 'ダンジョン', 'shaft'],
  [{ name: 'storage' }, '倉庫', 'chest'],
  [{ name: 'merchant' }, '行商人', 'pack'],
  [{ name: 'notebook', page: 'guide' }, '手帳', 'book'],
]

function Header({ route, shards }: { route: Route; shards: number }) {
  const at = route.name === 'stage' ? 'home' : route.name
  return (
    <header className="topbar">
      <p className="logo">
        <span>灯</span>のゆくえ
      </p>
      <nav aria-label="拠点">
        {NAV.map(([to, name, icon]) => (
          <button
            key={to.name}
            type="button"
            aria-current={at === to.name ? 'page' : undefined}
            onClick={() => go(to)}
          >
            <UiIcon name={icon} />
            {name}
          </button>
        ))}
      </nav>
      <p className="purse" aria-label={`光の欠片 ${shards}`}>
        <ShardIcon />
        {shards.toLocaleString('ja-JP')}
      </p>
    </header>
  )
}

/** 挑戦が終わる時刻を過ぎたかどうか。設定があれば、終わったときに通知を出す。 */
function useRunDone(run: ActiveRun | null): boolean {
  const [done, setDone] = useState(false)
  useEffect(() => {
    setDone(false)
    if (!run || run.rules !== RULES_VERSION) return
    let timer = 0
    // 最後まで計算するあいだ画面が固まらないよう、最初の描画が終わってから始める
    const warmup = setTimeout(() => {
      const endsAt = run.startedAt + (endTickOf(run) / TICK_RATE) * 1000
      const wait = endsAt - Date.now()
      if (wait <= 0) return setDone(true)
      timer = window.setTimeout(() => {
        setDone(true)
        if (document.hidden && store.get().settings.notify) announce(run)
      }, wait)
    }, 600)
    return () => {
      clearTimeout(warmup)
      clearTimeout(timer)
    }
  }, [run])
  return done
}

function announce(run: ActiveRun): void {
  try {
    const n = new Notification('挑戦が終わりました', {
      body: `${STAGES[run.cfg.stage].name}の結果を確認できます。`,
      tag: 'tomoshibi-run',
    })
    n.addEventListener('click', () => {
      window.focus()
      go({ name: 'run' })
    })
  } catch (e) {
    // Android の Chrome のように、ページから直接は通知を出せない環境がある
    console.warn('通知を表示できませんでした', e)
  }
}

/** 盤面の素材から作ったアイコンを、CSS から使えるようにする */
function useIconSheet(): void {
  useEffect(() => {
    let url: string | null = null
    let gone = false
    void bakeIconSheet().then((made) => {
      if (gone && made) return URL.revokeObjectURL(made)
      url = made
      if (made) document.documentElement.style.setProperty('--blocks', `url(${made})`)
    })
    return () => {
      gone = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [])
}
