import type { Box, Card, Link, Part } from '../model'
import { elseFrame, endsFor, FRAME_KINDS, FRAME_NAMES, framesAt, readFrames, SPLITS, swapMessages, writeFrames, type Frame, type FrameKind } from '../frames'
import { parse } from '../text'
import { activeId, addSheet, allSheets, applyTextTo, editSheet, MAX_SHEETS, partInfo, partOf, PARTS, scenarioCheck } from '../sheets'
import { useEffect, useRef, useState } from 'react'
import { align, arrange, asText, duplicate, fit, groupSelected, importReply, removeSelected, ungroupSelected, useUi } from '../actions'
import { embedded } from '../mode'
import { ARCHITECTURE, categoryOf, kindOf } from '../categories'
import { isGroup } from '../geometry'
import { instructions, agentRequest, kindLine, viewsRequest } from '../guide'
import * as ops from '../ops'
import { useStore } from '../store'
import { type Problem } from '../text'
import { Icon } from './Icon'

const COLORS = ['#7c3aed', '#2563eb', '#0d9488', '#16a34a', '#d97706', '#dc2626', '#db2777', '#475569']

export function Side() {
  const key = useStore(s => `${s.id}:${activeId(s.doc)}`)
  const { tab, set } = useUi()
  return (
    <aside className="side" aria-label="Details">
      <div className="tabs" role="tablist">
        {(['properties', 'text', 'ai'] as const).map(t => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => set({ tab: t })}>
            {t === 'properties' ? 'Properties' : t === 'text' ? 'Text' : 'Draw with AI'}
          </button>
        ))}
        <button className="close" aria-label="Close panel" onClick={() => set({ panel: false })}><Icon name="close" /></button>
      </div>
      <div className="panel">{tab === 'properties' ? <Properties /> : tab === 'text' ? <TextPanel key={key} /> : <AiPanel />}</div>
    </aside>
  )
}

function Segmented<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="segmented">
        {options.map(([v, name]) => <button key={v} aria-pressed={v === value} onClick={() => onPick(v)}>{name}</button>)}
      </div>
    </div>
  )
}

/** The columns of a table, one per line: name, type, and pk or fk. */
function Columns({ box }: { box: Box }) {
  const { doc, commit } = useStore()
  const write = (b: Box) => (b.columns ?? []).map(c => [c.name, c.type, c.pk && 'pk', c.fk && 'fk'].filter(Boolean).join(' ')).join('\n')
  const [text, setText] = useState(() => write(box))
  // After an undo, or an edit in the text tab, show the columns as they now are.
  const same = (a: string, b: string) => parse(`table: x {\n${a}\n}`, doc.category).boxes[0]?.columns?.length === (box.columns?.length ?? 0) && write({ ...box, columns: parse(`table: x {\n${a}\n}`, doc.category).boxes[0]?.columns }) === b
  const now = write(box)
  if (!same(text, now)) setText(now)
  return (
    <label className="field"><span>Columns, one per line</span>
      <textarea className="code columns" spellCheck={false} rows={Math.min(12, Math.max(3, text.split('\n').length + 1))} value={text}
        placeholder={'id uuid pk\ncustomer_id uuid fk\ntotal numeric'}
        onChange={e => {
          setText(e.target.value)
          const parsed = parse(`table: x {\n${e.target.value}\n}`, doc.category).boxes[0]?.columns ?? []
          commit(ops.updateBox(doc, box.id, { columns: parsed.length ? parsed : undefined }), `columns:${box.id}`)
        }} />
    </label>
  )
}

/** The frames a message sits in, such as alt or loop, and buttons to add or change them. */
function MessageFrames({ link }: { link: Link }) {
  const { doc, commit } = useStore()
  const i = doc.links.findIndex(l => l.id === link.id)
  const frames = readFrames(doc.links)
  const inside = framesAt(frames, i)
  const name = (id: string) => doc.boxes.find(b => b.id === id)?.label ?? ''
  const title = (k: number) => { const l = doc.links[k]; return `${k + 1}. ${l.label || `${name(l.from)} to ${name(l.to)}`}`.slice(0, 48) }
  const save = (change: (f: Frame[]) => void, tag?: string) => { change(frames); commit({ ...doc, links: writeFrames(doc.links, frames) }, tag) }
  const splitting = elseFrame(frames, i)
  const canSplit = splitting && SPLITS.includes(splitting.kind) && !splitting.elses.some(e => e.at === i)
  return (
    <div className="field frames">
      <span>Frames around this message</span>
      {!inside.length && <p className="hint">A frame puts messages in a box: <b>alt</b> for if / else, <b>opt</b> for only if, <b>loop</b> for repeat.</p>}
      {inside.map(f => {
        const n = frames.indexOf(f)
        return (
          <div key={`${f.start}-${f.depth}`} className="frame-card">
            <div className="ends">
              <label className="field"><span>Kind</span>
                <select value={f.kind} onChange={e => save(fs => { fs[n].kind = e.target.value as FrameKind; if (!SPLITS.includes(fs[n].kind)) fs[n].elses = [] })}>
                  {FRAME_KINDS.map(k => <option key={k} value={k}>{FRAME_NAMES[k]}</option>)}
                </select>
              </label>
              <label className="field"><span>Condition</span>
                <input value={f.label} maxLength={80} placeholder={f.kind === 'loop' ? 'for each item' : 'if paid'} onChange={e => save(fs => { fs[n].label = e.target.value }, `frame:${f.start}:${f.depth}`)} />
              </label>
            </div>
            <label className="field"><span>From {title(f.start)} until</span>
              <select value={f.end} onChange={e => save(fs => { fs[n].end = Number(e.target.value) })}>
                {endsFor(frames, f, doc.links.length).map(k => <option key={k} value={k}>{title(k)}</option>)}
              </select>
            </label>
            {f.elses.map((e, m) => (
              <div key={e.at} className="frame-else">
                <label className="field"><span>{f.kind === 'par' ? 'Branch' : 'Else'} from {title(e.at)}</span>
                  <input value={e.label} maxLength={80} placeholder={f.kind === 'par' ? 'optional name' : 'otherwise, or a condition'} onChange={ev => save(fs => { fs[n].elses[m].label = ev.target.value }, `else:${f.start}:${e.at}`)} />
                </label>
                <button aria-label={`Remove this ${f.kind === 'par' ? 'branch' : 'else'}`} title="Remove" onClick={() => save(fs => { fs[n].elses.splice(m, 1) })}><Icon name="close" /></button>
              </div>
            ))}
            <div className="row">
              {canSplit && splitting === f && <button onClick={() => save(fs => { fs[n].elses.push({ at: i, label: '' }); fs[n].elses.sort((p, q) => p.at - q.at) })}>{f.kind === 'par' ? 'New branch from here' : 'Else from here'}</button>}
              <button onClick={() => save(fs => { fs.splice(n, 1) })}>Remove frame</button>
            </div>
          </div>
        )
      })}
      <div className="row">
        <button onClick={() => save(fs => { fs.push({ kind: 'alt', label: '', start: i, end: i, elses: [], depth: 0 }) })}>{inside.length ? 'Add a frame inside' : 'Put in a frame'}</button>
      </div>
    </div>
  )
}

function Properties() {
  const { doc, selected, commit } = useStore()
  const category = categoryOf(doc.category)
  const boxes = doc.boxes.filter(b => selected.includes(b.id))
  const box = selected.length === 1 ? boxes[0] : undefined
  const link = selected.length === 1 ? doc.links.find(l => l.id === selected[0]) : undefined

  if (box) {
    const group = isGroup(doc, box)
    const kind = kindOf(category, box.kind)
    const sections = [...new Set(category.kinds.map(k => k.section))]
    return (
      <>
        <label className="field"><span>Name</span>
          <input value={box.label} maxLength={200} onChange={e => commit(ops.updateBox(doc, box.id, { label: e.target.value }), `label:${box.id}`)} />
        </label>
        {kind.table && <Columns key={box.id} box={box} />}
        {!group && !kind.table && (
          <label className="field"><span>Technology or note</span>
            <input value={box.tech ?? ''} maxLength={200} placeholder="for example PostgreSQL" onChange={e => commit(ops.updateBox(doc, box.id, { tech: e.target.value || undefined }), `tech:${box.id}`)} />
          </label>
        )}
        {!group && !kind.shape && !kind.table && (
          <label className="field"><span>Copies running</span>
            <input type="number" min={1} max={999} placeholder="1" value={box.count ?? ''} onChange={e => {
              const n = Math.floor(Number(e.target.value))
              commit(ops.updateBox(doc, box.id, { count: n > 1 ? Math.min(999, n) : undefined }), `count:${box.id}`)
            }} />
          </label>
        )}
        {scenarioCheck(doc)?.kind === 'names' && scenarioCheck(doc)!.missing.some(m => m.id === box.id) && (
          <p className="hint warn">No other view has “{box.label}”. Add it to the logical or process view, or rename it to match.</p>
        )}
        <label className="field"><span>Type</span>
          <select value={box.kind} onChange={e => commit(ops.updateBox(doc, box.id, { kind: e.target.value }))}>
            {sections.map(s => {
              // A group holding boxes can only become another kind of group.
              const list = category.kinds.filter(k => k.section === s && (!group || !doc.boxes.some(b => b.parent === box.id) || k.group))
              return list.length ? <optgroup key={s} label={s}>{list.map(k => <option key={k.kind} value={k.kind}>{k.name}</option>)}</optgroup> : null
            })}
          </select>
        </label>
        <div className="field"><span>Colour</span>
          <div className="swatches">
            <button className="auto" aria-pressed={!box.color} onClick={() => commit(ops.updateBox(doc, box.id, { color: undefined }))} style={{ background: kind.color }} title="Colour of the type" aria-label="Colour of the type">A</button>
            {COLORS.map(c => <button key={c} aria-label={`Colour ${c}`} aria-pressed={box.color === c} style={{ background: c }} onClick={() => commit(ops.updateBox(doc, box.id, { color: c }))} />)}
          </div>
        </div>
        <div className="row">
          <button onClick={duplicate}><Icon name="duplicate" /> Duplicate</button>
          {doc.category === 'sequence' && <button onClick={() => { const r = ops.connect(doc, box.id, box.id); commit(r.doc); if (r.id) useStore.setState({ selected: [r.id] }) }}>Call to itself</button>}
          {group && <button onClick={ungroupSelected}><Icon name="group" /> Ungroup</button>}
          <button className="danger" onClick={removeSelected}><Icon name="trash" /> Delete</button>
        </div>
      </>
    )
  }

  if (link?.ref && doc.category === 'sequence') return <RefPanel link={link} />
  if (link) {
    const name = (id: string) => doc.boxes.find(b => b.id === id)?.label
    return (
      <>
        <p className="hint"><b>{name(link.from)}</b> to <b>{name(link.to)}</b></p>
        <label className="field"><span>Label</span>
          <input value={link.label} maxLength={200} placeholder="for example HTTPS" onChange={e => commit(ops.updateLink(doc, link.id, { label: e.target.value }), `link:${link.id}`)} />
        </label>
        {category.cardinality && (
          <div className="ends">
            {(['from', 'to'] as const).map(end => (
              <label key={end} className="field"><span>How many {name(link[end])}</span>
                <select value={link.ends?.[end] ?? ''} onChange={e => {
                  const value = e.target.value as Card | ''
                  const other = link.ends?.[end === 'from' ? 'to' : 'from'] ?? 'one'
                  commit(ops.updateLink(doc, link.id, { ends: value ? (end === 'from' ? { from: value, to: other } : { from: other, to: value }) : undefined }))
                }}>
                  <option value="">Not shown</option>
                  <option value="one">Exactly one</option>
                  <option value="many">One or many</option>
                  <option value="zeroone">Zero or one</option>
                  <option value="zeromany">Zero or many</option>
                </select>
              </label>
            ))}
          </div>
        )}
        {category.chips.length > 0 && <div className="chips" role="group" aria-label="Common labels">
          {categoryOf(doc.category).chips.map(word => (
            <button key={word} aria-pressed={link.label === word} onClick={() => commit(ops.updateLink(doc, link.id, { label: word }))}>{word}</button>
          ))}
        </div>}
        <Segmented label={categoryOf(doc.category).lines.name} value={link.style} options={[['solid', categoryOf(doc.category).lines.solid], ['dashed', categoryOf(doc.category).lines.dashed]]} onPick={style => commit(ops.updateLink(doc, link.id, { style }))} />
        {!category.cardinality && <Segmented label="Arrowheads" value={link.arrows} options={[['forward', 'One way'], ['both', 'Both'], ['none', 'None']]} onPick={arrows => commit(ops.updateLink(doc, link.id, { arrows }))} />}
        <div className="row">
          <button onClick={() => commit(ops.updateLink(doc, link.id, { from: link.to, to: link.from }))}><Icon name="swap" /> Reverse</button>
          {doc.category === 'sequence' && ([['up', -1], ['down', 1]] as const).map(([word, step]) => {
            const i = doc.links.findIndex(l => l.id === link.id)
            const j = i + step
            return <button key={word} disabled={j < 0 || j >= doc.links.length} onClick={() => commit({ ...doc, links: swapMessages(doc.links, i, j) })}>Move {word}</button>
          })}
          <button className="danger" onClick={removeSelected}><Icon name="trash" /> Delete</button>
        </div>
        {doc.category === 'sequence' && (
          <button className="make-ref" title="Draw a ref box that stands for another scenario, instead of this message" onClick={() => commit(ops.updateLink(doc, link.id, { ref: true, arrows: 'none', style: 'solid' }))}>
            <Icon name="examples" /> Make it a ref to another scenario
          </button>
        )}
        {doc.category === 'sequence' && (
          <label className="field"><span>Note under this message</span>
            <textarea rows={2} value={link.note ?? ''} maxLength={300} placeholder="for example: retries 3 times, then gives up" onChange={e => commit(ops.updateLink(doc, link.id, { note: e.target.value || undefined }), `note:${link.id}`)} />
          </label>
        )}
        {doc.category === 'sequence' && <MessageFrames link={link} />}
      </>
    )
  }

  if (selected.length > 1) {
    return (
      <>
        <p className="hint">{boxes.length} boxes and {selected.length - boxes.length} arrows selected.</p>
        {boxes.length > 1 && (
          <div className="field"><span>Line up</span>
            <div className="row">
              <button onClick={() => align('left')}>Left</button><button onClick={() => align('centre')}>Centre</button>
              <button onClick={() => align('top')}>Top</button><button onClick={() => align('middle')}>Middle</button>
              <button onClick={() => align('across')}>Space across</button><button onClick={() => align('down')}>Space down</button>
            </div>
          </div>
        )}
        <div className="row">
          {boxes.length > 0 && <button onClick={groupSelected}><Icon name="group" /> Group</button>}
          <button onClick={duplicate}><Icon name="duplicate" /> Duplicate</button>
          <button className="danger" onClick={removeSelected}><Icon name="trash" /> Delete</button>
        </div>
      </>
    )
  }

  return (
    <>
      <label className="field"><span>{doc.sheets ? 'Name of the project' : 'Title of the diagram'}</span>
        <input value={doc.title} maxLength={200} onChange={e => commit({ ...doc, title: e.target.value }, 'title')} />
      </label>
      {doc.sheets && <ThisDiagram />}
      {doc.category !== 'sequence' && <Segmented label="Flow" value={doc.direction} options={[['right', 'Left to right'], ['down', 'Top to bottom']]} onPick={d => arrange(d)} />}
      <div className="row">
        <button onClick={() => arrange()}><Icon name="layout" /> Arrange neatly</button>
        <button onClick={fit}><Icon name="fit" /> Fit to screen</button>
      </div>
      {doc.category === 'sequence' && (
        <label className="check"><input type="checkbox" checked={!!doc.numbered} onChange={e => commit({ ...doc, numbered: e.target.checked || undefined })} /> Number the messages 1, 2, 3</label>
      )}
      {doc.category === 'sequence' ? <ul className="tips">
        <li>Hover a dashed lifeline and drag its <b>+</b> to another lifeline to add a message at that spot.</li>
        <li>Drag it back down the same lifeline for a call to itself, or to empty space for a new participant.</li>
        <li>Select a message to make it a reply, move it, or put it in a frame such as alt or loop.</li>
        <li>Drag a participant sideways to change the order.</li>
        <li>To stand for another scenario, such as Log in, select a message and make it a <b>ref</b>.</li>
      </ul> : <ul className="tips">
        <li>Double-click the drawing to add a box.</li>
        <li>Pull a <b>+</b> to empty space to add a connected box.</li>
        <li>While naming, press <kbd>Tab</kbd> for the next box.</li>
        <li>Drag on the background to select several.</li>
      </ul>}
    </>
  )
}

/** The diagram on screen, in a project with views: its name and the view it belongs to. */
function ThisDiagram() {
  const doc = useStore(s => s.doc)
  const commit = useStore(s => s.commit)
  const sheet = allSheets(doc).find(s => s.id === activeId(doc))
  if (!sheet) return null
  return (
    <>
      <label className="field"><span>Name of this diagram</span>
        <input value={sheet.name} maxLength={60} onChange={e => commit(editSheet(doc, sheet.id, { name: e.target.value }), `sheet:${sheet.id}`)} />
      </label>
      {sheet.category === ARCHITECTURE
        ? <p className="hint">In the {partInfo(partOf(sheet)).name.toLowerCase().replace(' (+1)', '')}, because of its kind.</p>
        : <label className="field"><span>In the view</span>
            <select value={partOf(sheet)} onChange={e => commit(editSheet(doc, sheet.id, { part: e.target.value as Part }))}>
              {PARTS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>}
      <ScenarioCheck />
    </>
  )
}

/** A ref box in a sequence diagram: the scenario it stands for and the lifelines it covers. */
function RefPanel({ link }: { link: Link }) {
  const doc = useStore(s => s.doc)
  const commit = useStore(s => s.commit)
  const i = doc.links.findIndex(l => l.id === link.id)
  const others = doc.sheets ? allSheets(doc).filter(s => s.id !== activeId(doc) && (s.category === 'sequence' || partOf(s) === 'scenarios')) : []
  const target = others.find(s => s.name.trim().toLowerCase() === link.label.trim().toLowerCase())
  const add = () => {
    const st = useStore.getState()
    const added = addSheet(st.doc, 'sequence', false, 'scenarios')
    if (added === st.doc) return st.say(`This project has the most diagrams it can hold (${MAX_SHEETS}).`)
    st.commit(editSheet(added, activeId(added), { name: link.label.trim().slice(0, 60) }))
    fit()
  }
  return (
    <>
      <p className="hint">A <b>ref</b> box stands for another scenario, so its steps are not drawn again here.</p>
      <label className="field"><span>Scenario it stands for</span>
        <input value={link.label} maxLength={80} list="ref-names" placeholder="for example Log in" onChange={e => commit(ops.updateLink(doc, link.id, { label: e.target.value }), `link:${link.id}`)} />
        <datalist id="ref-names">{others.map(s => <option key={s.id} value={s.name} />)}</datalist>
      </label>
      <div className="ends">
        {(['from', 'to'] as const).map(end => (
          <label key={end} className="field"><span>{end === 'from' ? 'Over the lifelines from' : 'to'}</span>
            <select value={link[end]} onChange={e => commit(ops.updateLink(doc, link.id, { [end]: e.target.value }))}>
              {doc.boxes.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
          </label>
        ))}
      </div>
      {target
        ? <button onClick={() => { useStore.getState().showSheet(target.id); fit() }}><Icon name="open" /> Open “{target.name}”</button>
        : doc.sheets && link.label.trim()
          ? <><p className="hint warn">No diagram is called “{link.label.trim()}” yet.</p><button onClick={add}><Icon name="plus" /> Add a sequence diagram for it</button></>
          : null}
      <label className="field"><span>Note under it</span>
        <textarea rows={2} value={link.note ?? ''} maxLength={300} onChange={e => commit(ops.updateLink(doc, link.id, { note: e.target.value || undefined }), `note:${link.id}`)} />
      </label>
      <div className="row">
        {([['up', -1], ['down', 1]] as const).map(([word, step]) => (
          <button key={word} disabled={i + step < 0 || i + step >= doc.links.length} onClick={() => commit({ ...doc, links: swapMessages(doc.links, i, i + step) })}>Move {word}</button>
        ))}
        <button onClick={() => commit(ops.updateLink(doc, link.id, { ref: undefined, arrows: 'forward' }))}>Make it a message again</button>
        <button className="danger" onClick={removeSelected}><Icon name="trash" /> Delete</button>
      </div>
      <MessageFrames link={link} />
    </>
  )
}

/** In the scenarios: what does not yet match the other views. */
function ScenarioCheck() {
  const doc = useStore(s => s.doc)
  const check = scenarioCheck(doc)
  if (!check) return null
  const pick = (id: string) => useStore.setState({ selected: [id] })
  const diagramFor = (label: string) => {
    const st = useStore.getState()
    const added = addSheet(st.doc, 'sequence', false, 'scenarios')
    if (added === st.doc) return st.say(`This project has the most diagrams it can hold (${MAX_SHEETS}).`)
    st.commit(editSheet(added, activeId(added), { name: label.slice(0, 60) }))
    fit()
  }
  return (
    <section className="scenario-check" aria-label="Check against the other views">
      <h3>Check against the other views</h3>
      {!check.missing.length
        ? <p className="ok">{check.kind === 'names' ? 'Everything in this scenario is in another view.' : 'Each use case has a scenario diagram of its own.'}</p>
        : check.kind === 'names' ? <>
            <p className="hint">Not in any other view yet. Add {check.missing.length > 1 ? 'them' : 'it'} to the logical or process view, or rename to match:</p>
            <div className="row">{check.missing.map(m => <button key={m.id} className="missing" onClick={() => pick(m.id)}>{m.label}</button>)}</div>
          </> : <>
            <p className="hint">No scenario diagram for {check.missing.length > 1 ? 'these use cases' : 'this use case'} yet. Click one to add a sequence diagram for it:</p>
            <div className="row">{check.missing.map(m => <button key={m.id} className="missing" onClick={() => diagramFor(m.label)}><Icon name="plus" /> {m.label}</button>)}</div>
          </>}
    </section>
  )
}

/** The diagram as text, kept in step with the drawing. */
function TextPanel() {
  const doc = useStore(s => s.doc)
  const [draft, setDraft] = useState<string>()
  const [problems, setProblems] = useState<Problem[]>([])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pending = useRef<() => void>(undefined)
  const run = useRef(0)

  // Leaving the panel or the view draws what was just typed, into the view it was typed in.
  useEffect(() => () => { clearTimeout(timer.current); pending.current?.() }, [])

  const change = (text: string) => {
    setDraft(text)
    clearTimeout(timer.current)
    const n = ++run.current
    const { id, doc: typedOn } = useStore.getState()
    const view = activeId(typedOn)
    pending.current = async () => {
      pending.current = undefined
      const before = useStore.getState().doc
      if (useStore.getState().id !== id) return
      try {
        // A half-typed line never wipes the drawing.
        const { doc: next, problems } = await applyTextTo(before, view, text)
        setProblems(problems)
        const st = useStore.getState()
        if (!problems.length && next !== before && n === run.current && st.doc === before) st.commit(next, 'text')
      } catch { setProblems([{ line: 0, message: 'The drawing could not be arranged. Check your connection.' }]) }
    }
    timer.current = setTimeout(() => pending.current?.(), 500)
  }

  return (
    <>
      <p className="hint">Type here and the drawing follows. <code>service: Orders</code> adds a box, <code>A -&gt; B: label</code> joins two.</p>
      <textarea className="code" spellCheck={false} aria-label="Diagram as text" value={draft ?? asText()} data-doc={doc.boxes.length}
        onChange={e => change(e.target.value)} onBlur={() => { if (!pending.current && !problems.length) setDraft(undefined) }} />
      {problems.length > 0 && (
        <div className="problems" role="status">
          {problems.slice(0, 4).map(p => <p key={p.line}>{p.line ? `Line ${p.line}: ` : ''}{p.message}</p>)}
          <button onClick={() => { run.current++; pending.current = undefined; setDraft(undefined); setProblems([]) }}>Go back to the drawing</button>
        </div>
      )}
    </>
  )
}

function AiPanel() {
  const doc = useStore(s => s.doc)
  const say = useStore(s => s.say)
  const [about, setAbout] = useState('')
  const [reply, setReply] = useState('')
  const [error, setError] = useState<string>()
  const filled = doc.boxes.length > 0

  const prompt = () => {
    let text = instructions(doc.category) + kindLine(doc.category)
    if (filled) text += `\nMY CURRENT DIAGRAM (change this one, and keep the names that stay)\n\`\`\`\n${asText()}\`\`\`\n`
    return text + `\nDRAW THIS\n${about.trim() || (filled ? 'Improve my current diagram.' : '(describe your system here)')}\n`
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt())
      say('Copied. Paste it into your AI tool, then bring the reply back here.')
    } catch { say(embedded ? 'Copying was not allowed.' : 'The browser did not allow copying. Open ai-guide.txt and copy it from there.') }
  }
  const request = agentRequest(new URL('ai-guide.txt', document.baseURI).href, doc.category)
  const copyRequest = async () => {
    try { await navigator.clipboard.writeText(request); say('Copied. Paste it into your coding agent.') } catch { say('The browser did not allow copying. Select the text and copy it.') }
  }
  const copyViews = async () => {
    try { await navigator.clipboard.writeText(viewsRequest(new URL('ai-guide.txt', document.baseURI).href)); say('Copied. It asks for the 4+1 views: logical, process, development, physical and key scenarios.') } catch { say('The browser did not allow copying.') }
  }
  const draw = async (mode: 'update' | 'add') => {
    const problem = await importReply(reply, mode)
    setError(problem)
    if (!problem) setReply('')
  }

  return (
    <>
      <ol className="steps">
        <li>
          <label className="field"><span>Describe your system</span>
            <textarea rows={4} value={about} onChange={e => setAbout(e.target.value)} placeholder="A booking app: phone app and website, an API, Postgres, and email reminders sent from a queue." />
          </label>
          <button className="primary" onClick={copy}><Icon name="copy" /> Copy the request for AI</button>
        </li>
        <li>Paste it into ChatGPT, Claude, Gemini or any AI tool.</li>
        <li>
          <label className="field"><span>Paste the reply here</span>
            <textarea className="code" rows={6} spellCheck={false} value={reply} onChange={e => { setReply(e.target.value); setError(undefined) }} />
          </label>
          {error && <div className="problems" role="status"><p>{error}</p></div>}
          <div className="row">
            <button className="primary" disabled={!reply.trim()} onClick={() => draw('update')}><Icon name="ai" /> {filled ? 'Update diagram' : 'Draw it'}</button>
            {filled && <button disabled={!reply.trim()} onClick={() => draw('add')}>Add alongside</button>}
          </div>
        </li>
      </ol>
      {embedded ? <p className="hint">To have Claude Code read the project and draw it, use <b>Draw with Claude Code</b> or <b>Update with Claude Code</b> above the diagram.</p> : <div className="field">
        <span>Claude Code, Codex or another coding agent</span>
        <p className="hint">Run it in your project with this request. It writes <code>architecture.chizmo.txt</code>; open that here, or drag it onto the page.</p>
        <pre className="ask">{request}</pre>
        <button onClick={copyRequest}><Icon name="copy" /> Copy the request</button>
        <button onClick={copyViews}><Icon name="copy" /> Copy a request for the 4+1 views</button>
        <p className="hint">The agent reads <a href="ai-guide.txt" target="_blank" rel="noopener">ai-guide.txt</a>. Your diagrams are never sent anywhere by Chizmo.</p>
      </div>}
    </>
  )
}
