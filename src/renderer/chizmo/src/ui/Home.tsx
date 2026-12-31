/** The front page: start a diagram, return to one, look at examples, get help. */
import { useEffect, useMemo, useState } from 'react'
import { loadExample, openFile, useUi } from '../actions'
import { apply } from '../apply'
import { EXAMPLES, exampleDoc } from '../examples'
import { agentRequest, AI_SAMPLE, instructions } from '../guide'
import { discardKept, keptList, type Kept } from '../library'
import { emptyDoc, type Doc } from '../model'
import { parse } from '../text'
import { THEMES } from '../render'
import { useStore } from '../store'
import { allSheets, only, PARTS } from '../sheets'

const FOUR_PLUS_ONE = 'One system in 4+1 views'
const DIAGRAM_NAMES: Record<string, string> = {
  logical: 'architecture', execution: 'architecture', development: 'architecture', deployment: 'architecture', scenario: 'numbered architecture flow',
  context: 'context', datamodel: 'data model', sequence: 'sequence', flowchart: 'flowchart', network: 'network', usecase: 'use case',
}
import { Drawing } from './Drawing'
import { Features } from './Features'
import { Icon } from './Icon'
import { Modal, SHORTCUTS } from './Popups'
import { VIEW_ICON } from './Sheets'
import type { IconName } from '../icons'

/** Scrolls to a part of this page. (A #link would be read as a route.) */
const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })

function Head({ eyebrow, id, title, children }: { eyebrow: string; id: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="section-head">
      <p className="eyebrow">{eyebrow}</p>
      <h2 id={id}>{title}</h2>
      {children && <p className="lead">{children}</p>}
    </div>
  )
}

/** Who Chizmo helps, and with what. */
const AUDIENCES: { icon: IconName; who: string; points: [string, string][] }[] = [
  { icon: 'repository', who: 'Developers and architects', points: [
    ['Document a system', 'once, in the 4+1 views, saved as one file next to the code.'],
    ['Review a design', 'with the scenario check, which points out parts no view shows.'],
    ['Start from your code:', 'a coding agent reads the project and draws it in minutes.'],
  ] },
  { icon: 'users', who: 'Team leads and new joiners', points: [
    ['Onboard faster:', 'a new person presses Present and watches the system explain itself.'],
    ['Share one language:', 'the same names for the same parts in every diagram.'],
  ] },
  { icon: 'play', who: 'Presenters and teachers', points: [
    ['Give talks without slides:', 'the diagram plays step by step, full screen, with a caption for each arrow.'],
    ['Teach architecture', 'with the 4+1 cards that say what goes in each view and why.'],
  ] },
  { icon: 'fdecision', who: 'Business analysts', points: [
    ['Map how work flows', 'with swimlanes, decisions, loops, delays and manual steps.'],
    ['Write use cases', 'that show who uses the system, each with its own sequence.'],
  ] },
  { icon: 'server', who: 'Operations and IT', points: [
    ['Draw the network:', 'routers, firewalls, servers and how they are wired.'],
    ['Plan capacity', 'with copies of each service and a server sizing sheet for Excel.'],
  ] },
  { icon: 'table', who: 'Data people', points: [
    ['Model the data:', 'tables, keys and how they relate, with crow’s foot lines.'],
    ['Keep it with the design,', 'in the logical view of the same project.'],
  ] },
]

const STEPS: [string, string][] = [
  ['Start a 4+1 project.', 'It opens on the logical view. The tabs above the drawing switch views, and + adds diagrams to any of them.'],
  ['Choose two or three key scenarios:', 'the things the system must do well, such as placing an order.'],
  ['Draw the logical view:', 'the main parts and what each one does. Add a data model for what the system stores.'],
  ['Draw the process and development views:', 'what runs at the same time and how the parts talk, then how the code is organised and released.'],
  ['Draw the physical view:', 'where everything runs and how many copies of each.'],
  ['Draw each scenario', 'as a sequence diagram through those parts, with the same names. Chizmo points out any part that no view shows.'],
]

const when = (time: number) => new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

function Picture({ doc }: { doc: Doc }) {
  const theme = THEMES[useUi(s => s.theme)]
  // With views, the one on screen may still be blank.
  const drawn = doc.boxes.length ? doc : allSheets(doc).filter(s => s.boxes.length).map(s => only(doc, s))[0] ?? doc
  return <div className="picture"><Drawing doc={drawn} theme={theme} thumbnail /></div>
}

async function copy(text: string, done: string) {
  const say = useStore.getState().say
  try { await navigator.clipboard.writeText(text); say(done) } catch { say('The browser did not allow copying.') }
}

const present = async (name: string) => {
  await loadExample(name)
  useUi.getState().set({ present: true })
}

export function Home() {
  const { theme, set } = useUi()
  const [list, setList] = useState(keptList)
  const [doomed, setDoomed] = useState<Kept>()
  const examples = useMemo(() => EXAMPLES.map(e => ({ ...e, doc: exampleDoc(e.name) })), [])
  // Drawn from the very text shown beside it.
  const [sample, setSample] = useState<Doc>()
  useEffect(() => { apply(emptyDoc(), { ...parse(AI_SAMPLE), direction: 'right' }).then(setSample, () => {}) }, [])
  const request = agentRequest(new URL('ai-guide.txt', document.baseURI).href)

  return (
    <div className="home">
      <header className="home-head">
        <div className="home-bar">
          <span className="brand"><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={30} height={30} /><b>Chizmo</b></span>
          <nav aria-label="On this page">
            <button className="nav-link" onClick={() => go('who')}>Who it helps</button>
            <button className="nav-link" onClick={() => go('views41')}>4+1 views</button>
            <button className="nav-link" onClick={() => go('draw-ai')}>Draw with AI</button>
            <button className="nav-link" onClick={() => go('examples')}>Examples</button>
            <button className="nav-link" onClick={() => go('help')}>Help</button>
          </nav>
          <button className="icon-button" aria-label={theme === 'dark' ? 'Light theme' : 'Dark theme'} onClick={() => {
            const next = theme === 'dark' ? 'light' : 'dark'
            try { localStorage.setItem('boxweave-theme', next) } catch { /* Kept for this visit only. */ }
            set({ theme: next })
          }}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>
        </div>
      </header>
      <div className="home-in">
        <section className="hero">
          <p className="pill"><i>Chizma</i> is Uzbek for “a drawing”</p>
          <h1>Draw your architecture.<br />Then present it.</h1>
          <p className="lead">Drag and connect boxes, or let an AI assistant draw your system for you. Then play it step by step for your team.</p>
          <div className="actions">
            <a className="button big light" href="#new/4plus1"><Icon name="plus" /> New 4+1 project</a>
            <a className="button big" href="#new"><Icon name="plus" /> Single diagram</a>
          </div>
          <div className="actions minor">
            <button onClick={() => go('draw-ai')}><Icon name="ai" /> Draw with AI</button>
            <button onClick={() => present('Inside an AI agent')}><Icon name="play" /> Watch an example</button>
            <button onClick={openFile}><Icon name="open" /> Open a file</button>
          </div>
          <p className="starts">Or start a single <a href="#new/flowchart">flowchart</a>, <a href="#new/network">network diagram</a>, <a href="#new/datamodel">data model</a>, <a href="#new/sequence">sequence diagram</a> or <a href="#new/usecase">use case diagram</a>.</p>
          <ul className="trust">
            <li>No login</li>
            <li>Runs in your browser</li>
            <li>Your diagrams stay on your computer</li>
          </ul>
        </section>

        {list.length > 0 && (
          <section aria-labelledby="mine" className="mine">
            <div className="section-row">
              <h2 id="mine">Your diagrams</h2>
              <p className="hint">Kept in this browser only. Save a diagram as a file to keep it safe.</p>
            </div>
            <ul className="gallery">
              {list.map(k => (
                <li key={k.id} data-title={k.doc.title}>
                  <a href={`#d/${k.id}`} aria-label={`Open ${k.doc.title}`}><Picture doc={k.doc} /></a>
                  <h3>{k.doc.title}</h3>
                  <p className="hint">{when(k.changed)}{k.doc.sheets ? ` · ${k.doc.sheets.length} diagrams` : ''}{k.fileName ? ` · ${k.fileName}` : ''}</p>
                  <div className="card-actions">
                    <a className="button" href={`#d/${k.id}`}>Open</a>
                    <button aria-label={`Delete ${k.doc.title}`} onClick={() => setDoomed(k)}><Icon name="trash" /></button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="who" className="who">
          <Head eyebrow="Who it helps" id="who" title="Explain how a system works">
            Chizmo turns “let me draw it on a whiteboard and talk you through it” into a file you can keep, check and play back.
          </Head>
          <ul className="audiences">
            {AUDIENCES.map(a => (
              <li key={a.who}>
                <span className="part-icon"><Icon name={a.icon} /></span>
                <h3>{a.who}</h3>
                <ul>{a.points.map(([lead, rest]) => <li key={lead}><b>{lead}</b> {rest}</li>)}</ul>
              </li>
            ))}
          </ul>
          <ul className="adopt" aria-label="Why it is easy to start">
            <li><b>Nothing to install</b> and no login</li>
            <li><b>Use the AI you have:</b> ChatGPT, Claude or Gemini</li>
            <li><b>No lock-in:</b> PNG, SVG, draw.io and text</li>
            <li><b>Works on a phone</b> for viewing and presenting</li>
          </ul>
        </section>

        <section aria-labelledby="views41" className="views41">
          <Head eyebrow="The 4+1 view model" id="views41" title="Describe a whole system with the 4+1 views">
            In 1995 Philippe Kruchten proposed describing a software architecture from four sides, each written for different readers,
            tied together by a few scenarios: the “+1”. In Chizmo a project is built from these views. Each view holds as many diagrams
            as it needs, and the whole project is saved as one <code>.chizmo</code> file.
          </Head>
          <div className="parts home-parts">
            {PARTS.map(p => (
              <section key={p.id} className={`part-card${p.id === 'scenarios' ? ' plus' : ''}`}>
                <div className="part-top">
                  <span className="part-icon"><Icon name={VIEW_ICON[p.id]} /></span>
                  <h3>{p.name}</h3>
                </div>
                <p className="question">{p.question}</p>
                <div className="part-body">
                  <p><b>Put here:</b> {p.put}</p>
                  <div>
                    <p className="hint"><b>Leave out:</b> {p.leave}</p>
                    <p className="hint"><b>For:</b> {p.readers}</p>
                  </div>
                </div>
                <ul className="tags" aria-label="Diagrams">{[...new Set(p.types.map(t => DIAGRAM_NAMES[t]))].map(t => <li key={t}>{t}</li>)}</ul>
              </section>
            ))}
          </div>
          <h3 className="sub">How to use it</h3>
          <ol className="steps">
            {STEPS.map(([lead, rest]) => <li key={lead}><b>{lead}</b> {rest}</li>)}
          </ol>
          <div className="views-foot">
            <div className="card-actions">
              <a className="button primary big" href="#new/4plus1"><Icon name="plus" /> Start a 4+1 project</a>
              <button className="big" onClick={() => loadExample(FOUR_PLUS_ONE)}><Icon name="examples" /> Open the 4+1 example</button>
              <button className="big" onClick={() => present(FOUR_PLUS_ONE)}><Icon name="play" /> Present it</button>
            </div>
            <p className="hint">A small system can skip a view that adds nothing, and an overview (a C4 context diagram) can sit in front of the four views.
              Source: P. Kruchten, “Architectural Blueprints: The 4+1 View Model of Software Architecture”, IEEE Software 12(6), November 1995. <a href="https://arxiv.org/abs/2006.04975" target="_blank" rel="noopener">Read the paper</a>.</p>
          </div>
        </section>

        <Features sample={<div className="picture">{sample && <Picture doc={sample} />}</div>} onPresent={present} />

        <section aria-labelledby="ai">
          <Head eyebrow="Step by step" id="ai" title="How to draw with AI">Use the AI you already have. Chizmo never sends your diagrams anywhere.</Head>
          <div className="ways">
            <div className="way">
              <h3>With a coding agent</h3>
              <p>Claude Code, Codex and others can read your project and draw it.</p>
              <ol><li>Give the agent this request in your project.</li><li>It writes <code>architecture.chizmo.txt</code>.</li><li>Open that file here, or drag it onto this page.</li></ol>
              <pre className="ask">{request}</pre>
              <div className="card-actions">
                <button className="primary" onClick={() => copy(request, 'Copied. Paste it into your coding agent.')}><Icon name="copy" /> Copy the request</button>
                <button onClick={openFile}><Icon name="open" /> Open the file</button>
              </div>
            </div>
            <div className="way">
              <h3>With a chat assistant</h3>
              <p>ChatGPT, Claude, Gemini and others can draw from your description.</p>
              <ol><li>Copy the guide, paste it into the assistant and describe your system.</li><li>Copy its reply.</li><li>Paste the reply into Chizmo.</li></ol>
              <p className="hint">The assistant can also read <a href="ai-guide.txt" target="_blank" rel="noopener">ai-guide.txt</a>. Chizmo never sends your diagrams anywhere.</p>
              <div className="card-actions">
                <button className="primary" onClick={() => copy(instructions(), 'Copied. Paste it into your assistant.')}><Icon name="copy" /> Copy the guide</button>
                <a className="button" href="#new" onClick={() => set({ tab: 'ai', panel: true })}><Icon name="paste" /> Paste a reply</a>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="examples">
          <Head eyebrow="Examples" id="examples" title="Start from an example">Open one to edit it, or press Present to watch it explain itself.</Head>
          <ul className="gallery">
            {examples.map(e => (
              <li key={e.name} data-title={e.name}>
                <button className="picture-button" aria-label={`Open ${e.name}`} onClick={() => loadExample(e.name)}><Picture doc={e.doc} /></button>
                <h3>{e.name}</h3>
                <p className="hint">{e.about}</p>
                <div className="card-actions">
                  <button onClick={() => loadExample(e.name)}>Open</button>
                  <button onClick={() => present(e.name)}><Icon name="play" /> Present</button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="help">
          <Head eyebrow="Help" id="help" title="Getting around" />
          <div className="ways">
            <div className="way">
              <h3>Draw</h3>
              <ul>
                <li>Drag a shape from the left, or double-click the drawing.</li>
                <li>Pull the + beside a box to another box, or to empty space for a new one.</li>
                <li>While naming a box, press Tab for the next one.</li>
                <li>Press <b>Arrange</b> to tidy the diagram.</li>
              </ul>
            </div>
            <div className="way">
              <h3>Save, present and share</h3>
              <ul>
                <li><b>Save</b> writes a .chizmo file on your computer. Files saved as .boxweave still open.</li>
                <li><b>Present</b> plays the diagram step by step. Number arrow labels 1, 2, 3 to choose the order.</li>
                <li><b>Export</b> gives a PNG, SVG, draw.io or text file, and an Excel sheet to estimate servers.</li>
                <li><b>Views</b>: the tabs above the drawing group the diagrams by 4+1 view, and + adds new ones, all in one file.</li>
              </ul>
            </div>
          </div>
          <details className="way">
            <summary>Keyboard shortcuts</summary>
            <dl className="shortcuts">{SHORTCUTS.map(([what, keys]) => <div key={what}><dt>{what}</dt><dd>{keys}</dd></div>)}</dl>
          </details>
        </section>
      </div>
      <footer className="home-foot">
        <div className="home-bar">
          <span className="brand"><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={24} height={24} /><b>Chizmo</b><span className="hint">by Leadows</span></span>
          <nav aria-label="About">
            <a href="/">Leadows</a>
            <a href="https://www.leadows.com/privacy-policy.html" target="_blank" rel="noopener">Privacy</a>
            <a href="licenses.txt" target="_blank" rel="noopener">Open-source licences</a>
          </nav>
        </div>
      </footer>
      {doomed && (
        <Modal title="Delete this diagram?" onClose={() => setDoomed(undefined)}>
          <p>“{doomed.doc.title}” will be removed from this browser. Files you saved are not touched.</p>
          <div className="row end">
            <button onClick={() => setDoomed(undefined)}>Keep it</button>
            <button className="danger" onClick={() => {
              discardKept(doomed.id)
              const st = useStore.getState()
              if (st.id === doomed.id) useStore.setState({ saved: st.doc })
              setList(keptList())
              setDoomed(undefined)
            }}>Delete</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
