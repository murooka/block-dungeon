import { useState } from 'react'
import { FLAME_IDS, LANTERN_IDS, TOOL_IDS } from '../core/gear.ts'
import type { LootItem } from '../core/loot.ts'
import { STAGE_LIST } from '../core/stages.ts'
import { gainItems } from '../game/actions.ts'
import { clearedCount, frontier } from '../game/rules.ts'
import { store, useSave } from './store.ts'

/** 待ち時間を飛ばすなど、開発と動作確認のための操作。URL に ?dev を付けると出る。 */
export function DevMenu() {
  const save = useSave()
  const [open, setOpen] = useState(false)
  const pass = (minutes: number) =>
    store.update((s) =>
      s.run ? { ...s, run: { ...s.run, startedAt: s.run.startedAt - minutes * 60_000 } } : s,
    )
  const give = () => {
    const { power } = frontier(save)
    const items: LootItem[] = [
      ...FLAME_IDS.filter((id) => id !== 'ember').map((id) => ({
        type: 'flame' as const,
        id,
        plus: power,
      })),
      ...LANTERN_IDS.filter((id) => id !== 'old').map((id) => ({
        type: 'lantern' as const,
        id,
        plus: power,
      })),
      ...TOOL_IDS.map((id) => ({ type: 'tool' as const, id })),
      { type: 'shard', n: 1000 },
    ]
    store.update((s) => gainItems(s, items))
  }
  const unlock = () => {
    const next = STAGE_LIST[clearedCount(save)]
    if (!next) return
    store.update((s) => ({
      ...s,
      stages: {
        ...s.stages,
        [next.id]: { ...(s.stages[next.id] ?? { tries: 0, best: 0, floors: [] }), clears: 1 },
      },
    }))
  }
  return (
    <div className="dev">
      <button type="button" onClick={() => setOpen(!open)}>
        dev
      </button>
      {open && (
        <div>
          {[10, 60, 480].map((m) => (
            <button key={m} type="button" disabled={!save.run} onClick={() => pass(m)}>
              {m < 60 ? `${m}分` : `${m / 60}時間`}進める
            </button>
          ))}
          <button type="button" onClick={give}>
            装備と道具を一式もらう
          </button>
          <button type="button" onClick={unlock}>
            次のステージへの道を開く
          </button>
        </div>
      )}
    </div>
  )
}
