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

export function go(route: Route, replace = false): void {
  const apply = () => {
    history[replace ? 'replaceState' : 'pushState'](null, '', toHash(route))
    current = route
    flushSync(() => {
      for (const l of listeners) l()
    })
    scrollTo(0, 0)
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!still && 'startViewTransition' in document) document.startViewTransition(apply)
  else apply()
}

export const useRoute = (): Route =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
