import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { STAGE_LIST, type StageId } from '../core/stages.ts'

export type Route =
  | { name: 'home' }
  | { name: 'stage'; id: StageId }
  | { name: 'run' }
  | { name: 'storage' }
  | { name: 'merchant' }
  | { name: 'notebook'; page: NotebookPage }

export const NOTEBOOK_PAGES = ['guide', 'blocks', 'gear', 'runs', 'settings'] as const
export type NotebookPage = (typeof NOTEBOOK_PAGES)[number]

/** 画面は URL の # より後ろで表す。ブラウザの「戻る」がそのまま使える。 */
function parse(hash: string): Route {
  const [name, arg] = hash.replace(/^#\/?/, '').split('/')
  const stage = STAGE_LIST.find((s) => s.id === arg)
  if (name === 'stage' && stage) return { name, id: stage.id }
  if (name === 'run' || name === 'storage' || name === 'merchant') return { name }
  if (name === 'notebook') {
    return { name, page: NOTEBOOK_PAGES.find((p) => p === arg) ?? 'guide' }
  }
  return { name: 'home' }
}

const toHash = (route: Route): string => {
  if (route.name === 'stage') return `#/stage/${route.id}`
  if (route.name === 'notebook') return `#/notebook/${route.page}`
  return route.name === 'home' ? '#/' : `#/${route.name}`
}

let current = parse(location.hash)
const listeners = new Set<() => void>()

window.addEventListener('popstate', () => {
  current = parse(location.hash)
  for (const l of listeners) l()
})

function setRoute(route: Route, replace: boolean): void {
  history[replace ? 'replaceState' : 'pushState'](null, '', toHash(route))
  current = route
}

/** 最初に開く画面を決める。まだ何も描いていないので、切り替えの演出は付けない。 */
export const startAt = (route: Route): void => setRoute(route, true)

export function go(route: Route, replace = false): void {
  const apply = () => {
    setRoute(route, replace)
    flushSync(() => {
      for (const l of listeners) l()
    })
    scrollTo(0, 0)
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (still || !('startViewTransition' in document)) return apply()
  // ウィンドウの大きさが変わったときなどに、演出だけが中断されることがある。画面は切り替わるので問題ない。
  document.startViewTransition(apply).ready.catch(() => {})
}

export const useRoute = (): Route =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
