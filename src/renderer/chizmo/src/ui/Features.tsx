/** The two things that set Chizmo apart, shown rather than only described. */
import { useEffect, useMemo, useState } from 'react'
import { useUi } from '../actions'
import { exampleDoc } from '../examples'
import { AI_SAMPLE } from '../guide'
import { THEMES } from '../render'
import { story } from '../story'
import { Drawing } from './Drawing'
import { Icon } from './Icon'

const SHOWN = 'Inside an AI agent'

/** An example being told, one step after another. It stays still for people who ask for less motion. */
function Preview() {
  const theme = THEMES[useUi(s => s.theme)]
  const doc = useMemo(() => exampleDoc(SHOWN), [])
  const steps = useMemo(() => story(doc).filter(s => s.kind === 'flow'), [doc])
  const [at, setAt] = useState(0)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = setInterval(() => setAt(n => (n + 1) % steps.length), 1500)
    return () => clearInterval(timer)
  }, [steps])
  return (
    <>
      <div className="stage-picture"><Drawing doc={doc} theme={theme} thumbnail lit={{ boxes: steps[at].focus, links: steps[at].links }} /></div>
      <p className="caption">{steps[at].caption}</p>
    </>
  )
}

export function Features({ sample, onPresent }: { sample: React.ReactNode; onPresent: (name: string) => void }) {
  const { set } = useUi()
  return (
    <>
      <section id="draw-ai" className="feature" aria-labelledby="f-ai">
        <div>
          <p className="eyebrow">Draw with AI</p>
          <h2 id="f-ai">Describe it. Get a diagram you can edit.</h2>
          <p>A coding agent reads your project, or a chat assistant listens to your description. Chizmo turns the few lines it writes into a finished drawing.</p>
          <ul>
            <li><b>Quick:</b> in our test, an agent read a small project and wrote its diagram in under two minutes.</li>
            <li><b>Use the AI you already have:</b> no API key and no login in Chizmo.</li>
            <li><b>Arranged for you,</b> and every box stays editable. It is not a flat picture.</li>
            <li><b>Keeps your layout</b> when you paste an updated reply.</li>
            <li><b>Private on our side:</b> Chizmo sends nothing. Your AI assistant sees what you give it.</li>
          </ul>
          <div className="card-actions">
            <a className="button big solid" href="#new" onClick={() => set({ tab: 'ai', panel: true })}><Icon name="ai" /> Draw with AI</a>
          </div>
        </div>
        <figure>
          <pre className="ask">{AI_SAMPLE}</pre>
          <p className="hint">The AI writes this, and Chizmo draws:</p>
          {sample}
        </figure>
      </section>

      <section className="feature flip" aria-labelledby="f-present">
        <div>
          <p className="eyebrow">Presenter</p>
          <h2 id="f-present">Your diagram explains itself.</h2>
          <p>Press Present and it plays step by step, full screen, following the arrows with a caption for each. No slides to make.</p>
          <ul>
            <li>Plays by itself, or step through it with a clicker or the arrow keys.</li>
            <li>Number the arrows 1, 2, 3 to choose the order.</li>
          </ul>
          <div className="card-actions">
            <button className="big primary" onClick={() => onPresent(SHOWN)}><Icon name="play" /> Watch it present</button>
          </div>
        </div>
        <figure><Preview /></figure>
      </section>
    </>
  )
}
