import { useEffect, useRef } from 'react'
import { sound } from '../../audio/sound.ts'
import { Sim } from '../../core/sim.ts'
import { MARGIN, Renderer } from '../../render/renderer.ts'
import { Button } from '../components.tsx'
import { go } from '../route.ts'
import { isCalm, store, useSave } from '../store.ts'

/** はじめて開いたときの画面。後ろでは、本物の盤面が動いている。 */
export function Welcome() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const calm = isCalm(useSave())
  useEffect(() => {
    const el = canvas.current!
    let renderer: Renderer
    try {
      renderer = new Renderer(el)
    } catch {
      return // 描けなくても、文字だけで始められる
    }
    let seed = 3
    const next = () => {
      const sim = new Sim({
        stage: 'moss',
        target: 1,
        flame: { id: 'split', plus: 1 },
        lantern: { id: 'old', plus: 0 },
        tools: ['seed'],
        seed: seed++,
      })
      sim.events = renderer.fx
      renderer.attach(sim)
      return sim
    }
    let sim = next()
    renderer.fx.calm = calm
    let cell = 0
    const fit = () => {
      const w = sim.w + MARGIN * 2
      const h = sim.h + MARGIN * 2
      // 横長の画面では左に文字を置くので、盤面は右側だけを覆う
      const cover = innerWidth >= 900 ? innerWidth * 0.68 : innerWidth
      cell = Math.max(cover / w, innerHeight / h)
      el.style.width = `${w * cell}px`
      el.style.height = `${h * cell}px`
      renderer.resize(w * cell, h * cell, Math.min(1.5, devicePixelRatio))
    }
    fit()
    let raf = 0
    let last = performance.now()
    let carry = 0
    let camera = 0
    /** 火が見える位置まで、盤面を縦にゆっくり動かす */
    const follow = (dt: number) => {
      const eye = innerHeight * (innerWidth >= 900 ? 0.5 : 0.3)
      const bottom = (sim.h + MARGIN * 2) * cell - innerHeight
      const to = Math.max(0, Math.min(bottom, (sim.by[0]! + MARGIN) * cell - eye))
      camera += (to - camera) * Math.min(1, dt * 0.8)
      el.style.transform = `translateY(${-camera}px)`
    }
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000))
      last = t
      carry += dt * 60
      renderer.fx.begin(1)
      let ticks = 0
      for (; carry >= 1; carry--) {
        sim.light = sim.stats.capacity
        sim.step()
        renderer.record(sim, ticks++, 1)
      }
      renderer.draw(carry, dt, ticks)
      follow(dt)
      if (sim.outcome) sim = next()
    }
    raf = requestAnimationFrame(frame)
    addEventListener('resize', fit)
    return () => {
      cancelAnimationFrame(raf)
      removeEventListener('resize', fit)
    }
  }, [calm])

  const start = () => {
    sound.unlock()
    store.update((s) => ({ ...s, welcomed: true }))
    go({ name: 'stage', id: 'moss' }, true)
  }
  return (
    <div className="welcome">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="welcome-body">
        <p className="welcome-kind">放置型ブロック崩しダンジョン</p>
        <h1>
          <span data-yomi="ひ">灯</span>のゆくえ
        </h1>
        <p>
          火を放てば、あとは見守るだけ。
          <br />
          ブラウザを閉じているあいだも、
          <br />
          火は暗いダンジョンを降りていく。
        </p>
        <Button kind="main" onClick={start}>
          ダンジョンへ向かう
        </Button>
      </div>
    </div>
  )
}
