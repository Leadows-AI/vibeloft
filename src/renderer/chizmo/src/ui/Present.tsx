/** Full-screen, read-only telling of the diagram, one step at a time. */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useUi } from '../actions'
import { bounds, depthOf, isGroup, labelSize, routes, shownLabel } from '../geometry'
import { BoxShape, Frames, Lifelines, LinkLabel, LinkLine, Markers, Stack, THEMES } from '../render'
import { onScreen, story } from '../story'
import { useStore } from '../store'
import { Icon } from './Icon'

interface View { x: number; y: number; k: number }
interface Rect { x: number; y: number; w: number; h: number }

const around = (xs: number[], ys: number[], pad: number): Rect => ({
  x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2,
})

export function Present() {
  // The diagram as it was when the presentation started; nothing here changes it.
  const [doc] = useState(() => useStore.getState().doc)
  const theme = THEMES[useUi(s => s.theme)]
  const close = () => useUi.getState().set({ present: false })
  const steps = useMemo(() => story(doc), [doc])
  const paths = useMemo(() => routes(doc), [doc])
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View>()
  const dialog = useRef<HTMLDialogElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)

  const last = steps.length - 1
  const step = steps[at]
  const ended = at === last
  const go = (n: number) => { setPlaying(false); setAt(Math.max(0, Math.min(last, n))) }
  const toggle = () => { if (ended) setAt(0); setPlaying(ended || !playing) }

  useEffect(() => {
    dialog.current!.showModal()
    let full = false
    const changed = () => { if (document.fullscreenElement) full = true; else if (full) close() }
    document.addEventListener('fullscreenchange', changed)
    // Where full screen is not allowed, the presentation fills the window.
    inner.current!.requestFullscreen?.().catch(() => {})
    const watch = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    watch.observe(stage.current!)
    return () => {
      useUi.getState().set({ present: false })
      watch.disconnect()
      document.removeEventListener('fullscreenchange', changed)
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (!playing || ended) return
    const time = (step.kind === 'intro' ? 2200 : 1900 + Math.min(4000, (step.caption.length + step.note.length) * 30)) / speed
    const timer = setTimeout(() => setAt(at + 1), time)
    return () => clearTimeout(timer)
  }, [at, playing, speed, ended, step])

  // The camera follows the step, and stays put while the step is already well in view.
  useEffect(() => {
    if (!size.w || !size.h) return
    const whole = step.kind === 'intro' || step.kind === 'end'
    let target: Rect
    if (whole) {
      const b = bounds(doc)
      target = around([b.x, b.x + b.w], [b.y, b.y + b.h], 32)
    } else {
      const boxes = doc.boxes.filter(b => step.focus.includes(b.id))
      const lines = step.links.flatMap(id => {
        const r = paths.get(id)
        if (!r) return []
        const label = labelSize(shownLabel(doc.links.find(l => l.id === id)!, r))
        return [...r.points, { x: r.mid.x - label.w / 2, y: r.mid.y - label.h / 2 }, { x: r.mid.x + label.w / 2, y: r.mid.y + label.h / 2 }]
      })
      target = around(
        [...boxes.flatMap(b => [b.x, b.x + b.w]), ...lines.map(p => p.x)],
        [...boxes.flatMap(b => [b.y, b.y + b.h]), ...lines.map(p => p.y)], 80)
    }
    const k = Math.min(size.w / target.w, size.h / target.h, 1.4)
    const next = { k, x: size.w / 2 - (target.x + target.w / 2) * k, y: size.h / 2 - (target.y + target.h / 2) * k }
    setView(now => {
      if (!now || whole) return next
      const inside = target.x * now.k + now.x >= 0 && target.y * now.k + now.y >= 0
        && (target.x + target.w) * now.k + now.x <= size.w && (target.y + target.h) * now.k + now.y <= size.h
      return inside && now.k >= Math.min(k, 1) * 0.8 ? now : next
    })
  }, [doc, paths, size, step])

  const key = (e: KeyboardEvent) => {
    if ((e.target as Element).tagName === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return
    const to = ({ ArrowRight: at + 1, PageDown: at + 1, ArrowLeft: at - 1, PageUp: at - 1, Home: 0, End: last } as Record<string, number>)[e.key]
    if (to !== undefined) { e.preventDefault(); go(to) }
    else if (e.key === ' ') { e.preventDefault(); toggle() }
  }

  const latest = useRef(key)
  latest.current = key
  useEffect(() => {
    const down = (e: KeyboardEvent) => latest.current(e)
    const up = (e: KeyboardEvent) => { if (e.key === ' ') e.preventDefault() }
    addEventListener('keydown', down)
    addEventListener('keyup', up)
    return () => { removeEventListener('keydown', down); removeEventListener('keyup', up) }
  }, [])

  const seen = onScreen(doc, steps, at)
  const told = new Set(steps.slice(0, at + 1).flatMap(s => s.links))
  const whole = step.kind === 'intro' || step.kind === 'end'
  const current = new Set(step.links)
  const fresh = new Set(step.boxes)
  const sources = new Set(doc.links.filter(l => current.has(l.id)).map(l => l.from))
  const entrance = (id: string) => (!fresh.has(id) ? '' : sources.has(id) ? ' appear' : ' arrive')
  const groups = doc.boxes.filter(b => isGroup(doc, b)).sort((a, b) => depthOf(doc, a) - depthOf(doc, b))
  const plain = doc.boxes.filter(b => !isGroup(doc, b))
  const area = bounds(doc)
  // A new key restarts the entrance of a box that appears at this step.
  const boxProps = (id: string) => ({
    key: fresh.has(id) ? `${id}-${at}` : id, 'data-label': doc.boxes.find(b => b.id === id)!.label,
    'data-state': seen.has(id) ? 'on' : 'off', className: `pbox${seen.has(id) ? '' : ' faint'}${entrance(id)}`,
  })

  return (
    <dialog ref={dialog} className="present" aria-label="Presentation" onClose={close}>
      <div ref={inner} className="present-in" style={{ background: theme.bg, '--speed': speed } as CSSProperties}>
        <div ref={stage} className="present-stage" onClick={() => go(at + 1)}>
          <svg width="100%" height="100%" role="img" aria-label={`${doc.title}: ${step.caption}`}>
            <defs><Markers theme={theme} /></defs>
            {view && (
              <g className="camera" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
                {groups.map(b => <g {...boxProps(b.id)} key={boxProps(b.id).key}><BoxShape doc={doc} box={b} theme={theme} /></g>)}
                <Lifelines doc={doc} theme={theme} />
                <Frames doc={doc} theme={theme} />
                {plain.map(b => <g key={boxProps(b.id).key} className={boxProps(b.id).className}><Stack doc={doc} box={b} theme={theme} /></g>)}
                {step.kind === 'flow' && doc.boxes.filter(b => step.focus.includes(b.id)).map(b => (
                  <rect key={b.id} className="halo" x={b.x - 6} y={b.y - 6} width={b.w + 12} height={b.h + 12} rx={17} fill="none" stroke={theme.accent} strokeWidth={9} strokeOpacity={0.3} />
                ))}
                {doc.links.map(l => {
                  const route = paths.get(l.id)
                  if (!route) return null
                  const now = current.has(l.id)
                  return (
                    <g key={now ? `${l.id}-${at}` : l.id} data-link={l.id} data-state={now ? 'now' : whole || told.has(l.id) ? 'on' : 'off'}
                      className={now ? undefined : whole ? 'pline' : told.has(l.id) ? 'pline told' : 'pline faint'}>
                      {now && !l.ref && (
                        // Uncovers the arrow from its start (a ref box simply appears), so a dashed one stays dashed.
                        <mask id={`bw-reveal-${l.id}`} maskUnits="userSpaceOnUse" x={area.x - 200} y={area.y - 200} width={area.w + 400} height={area.h + 400}>
                          <path className="draw" d={route.d} fill="none" stroke="#fff" strokeWidth={26} pathLength={1} />
                        </mask>
                      )}
                      <g mask={now && !l.ref ? `url(#bw-reveal-${l.id})` : undefined}>
                        <LinkLine link={l} route={route} theme={theme} selected={now} />
                        {now && l.arrows !== 'none' && (
                          <circle className="runner" r={5} fill={theme.accent}>
                            <animateMotion dur={`${1.8 / speed}s`} repeatCount="indefinite" path={route.d} />
                          </circle>
                        )}
                      </g>
                    </g>
                  )
                })}
                {plain.map(b => <g {...boxProps(b.id)} key={boxProps(b.id).key}><BoxShape doc={doc} box={b} theme={theme} /></g>)}
                {doc.links.map(l => paths.has(l.id) && (whole || told.has(l.id)) && (
                  <g key={l.id} className={current.has(l.id) ? 'arrive' : whole ? undefined : 'pline told'}>
                    <LinkLabel link={l} route={paths.get(l.id)!} theme={theme} selected={current.has(l.id)} />
                  </g>
                ))}
              </g>
            )}
          </svg>
        </div>
        <div className="present-bar">
          <div className="present-words" role="status" style={{ color: theme.ink }}>
            <p key={at}>{step.caption}</p>
            <small style={{ color: theme.muted }}>{step.note || '\u00a0'}</small>
          </div>
          <div className="present-controls">
            <button aria-label="Back" title="Back (←)" disabled={!at} onClick={() => go(at - 1)}><Icon name="prev" /></button>
            <button className="primary" autoFocus aria-label={ended ? 'Play again' : playing ? 'Pause' : 'Play'} title="Space" onClick={toggle}><Icon name={playing && !ended ? 'pause' : 'play'} /></button>
            <button aria-label="Next" title="Next (→)" disabled={ended} onClick={() => go(at + 1)}><Icon name="next" /></button>
            <input type="range" min={0} max={last} value={at} aria-label="Step" onChange={e => go(Number(e.target.value))} />
            <output>{at + 1} / {steps.length}</output>
            <select aria-label="Speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
              <option value={0.6}>Slow</option><option value={1}>Normal</option><option value={1.7}>Fast</option>
            </select>
            <button onClick={close} title="Esc"><Icon name="close" /> Exit</button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
