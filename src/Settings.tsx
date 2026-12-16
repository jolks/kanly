import { MEANING, empty, type Store } from './srs'
import { read } from './past'
import { events, setEvents, track } from './track'
import { notes, setNotes } from './notes'
import { useEffect, useRef, useState } from 'react'
import { applyTheme, loadTheme, type Theme } from './theme'
import { BREADTH } from './difficulty'
import { LEVELS, known, startAt } from './levels'
import { KanjiCount } from './KanjiCount'
import { applyKana, loadKana, loadPace, savePace } from './prefs'

const r10 = (x: number) => Math.max(0, Math.round(x / 10) * 10)
/** The level now: how many kanji are known, each card by its chance of recall and the rest by the chance it was known
 * before the first card (known, in levels.ts); by meaning and by reading where the two are ten kanji or more apart. */
const level = (s: Store) => {
  const { meaning: m, reading: r } = known(s)
  return Math.abs(m - r) < 10 ? `about ${r10((m + r) / 2)} kanji` : `about ${r10(m)} kanji by meaning, ${r10(r)} by reading`
}

/** A thing on or off, drawn as the kinds of question are on the learn tab. */
const Switch = ({ on, flip, label }: { on: boolean; flip: (on: boolean) => void; label: string }) =>
  <button className="sw" role="switch" aria-checked={on} aria-label={label} onClick={() => flip(!on)} />

/** A window to set the level in: the official lists as a table, from the fewest kanji to the most, the one set marked,
 * and under them a number of one's own. A click on a row, or Enter on a number, sets it and closes the window; Escape
 * or a click outside closes it with nothing changed. */
function Levels({ set, count, close, begin }: { set: number; count?: number; close: () => void; begin: (l: { mu: number; T: number; label?: string }) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  const take = (l: { mu: number; T: number; label?: string }) => { begin(l); close() }
  return (
    <dialog className="levels" ref={ref} onClose={close} onClick={e => { if (e.target === ref.current) close() }}>
      <h3>Set your level</h3>
      <p className="said">Choose a starting point again. Only new answers will adjust your level. Your cards, notes and history stay saved.</p>
      <table>
        <tbody>
          {LEVELS.map((l, i) => { const [name, n] = l.label.split(', '); return (
            <tr key={l.label} className={i === set ? 'on' : ''} onClick={() => take(l)}>
              <td><button>{name}</button></td><td>{n ?? 'none yet'}</td><td>{i === set && 'set'}</td>
            </tr>
          ) })}
        </tbody>
      </table>
      <KanjiCount choose={take} initial={count} />
      <button className="lk" onClick={close}>cancel</button>
    </dialog>
  )
}

/** One grid: what is set, in a column of grey labels that end where the controls begin; the controls, all starting on
 * one line and the dropdowns and sliders of one width; and after a control, in grey, what it is set to in words.
 * Three groups with space between: how the app looks and sounds, what is asked, and the progress kept. */
export function Settings({ store, onReplace, autoSpeak, setAutoSpeak }: { store: Store; onReplace: (s: Store) => void; autoSpeak: boolean; setAutoSpeak: (on: boolean) => void }) {
  const exportIt = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...store, events: events(), notes: notes() })], { type: 'application/json' }))
    a.download = `kanly-progress-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
  }
  const importIt = (f?: File) => f?.text().then(t => {
    const { events: evs, notes: own, ...s } = JSON.parse(t)
    if (s?.cards && s?.log) { onReplace(read(s, evs ?? [])); if (evs) setEvents(evs); if (own) setNotes(own) }
  })
  const [theme, setTheme] = useState<Theme>(loadTheme)
  const [pace, setPace] = useState(loadPace)
  const [kana, setKana] = useState(loadKana)
  /** Re-selecting the same level also resets the fit. */
  const begin = (l: { mu: number; T: number; label?: string }) => {
    track('start', { reset: true, mu: l.mu, ...(l.label && { level: l.label.split(', ')[0] }), in: 'settings' })
    onReplace(startAt(store, l))
  }
  const care = store.care ?? MEANING
  const listed = LEVELS.findIndex(l => l.mu === store.start?.mu)
  // the level is shown as it is now, with what it was set to; the table to set it from opens in a window of its own
  const [pick, setPick] = useState(false)
  // the slider's middle is the speed the app came with; each end three times slower or faster, in steps of equal ratio
  const at = -Math.log(pace) / Math.log(3)
  return (
    <div className="settings">
      <span className="l">Colours</span>
      <span className="c">
        <select value={theme} aria-label="colours" onChange={e => { const t = e.target.value as Theme; setTheme(t); applyTheme(t) }}>
          <option value="system">as the system</option>
          <option value="light">light</option>
          <option value="dark">dark</option>
        </select>
      </span>
      <span className="l">Drawing speed</span>
      <span className="c">
        <input type="range" min={-1} max={1} step={0.1} value={at} aria-label="how fast a kanji is drawn"
          onChange={e => { const slow = +e.target.value === 0 ? 1 : 3 ** -e.target.value; setPace(slow); savePace(slow) }} onPointerUp={() => track('pace', { slow: +pace.toFixed(2) })} />
        <span className="said">{Math.abs(at) < 0.05 ? 'normal' : `${(pace < 1 ? 1 / pace : pace).toFixed(1)}× ${pace < 1 ? 'faster' : 'slower'}`}</span>
      </span>
      <span className="l">Word readings</span>
      <span className="c">
        <Switch on={kana} label="the reading above each word of a card" flip={on => { setKana(on); applyKana(on); track('kana', { on }) }} />
        <span className="said">{kana ? 'shown above each word' : 'hidden until the word is hovered or tapped'}</span>
      </span>
      <span className="l">Read aloud</span>
      <span className="c">
        <Switch on={autoSpeak} label="read each new kanji aloud" flip={setAutoSpeak} />
        <span className="said">{autoSpeak ? 'each new kanji' : 'only when clicked'}</span>
      </span>

      <span className="l gap">Your level</span>
      <span className="c gap">
        {/* one run of text, so that the three stand on one line whatever their sizes */}
        <span className="run">{level(store)}{store.start && <span className="said">set to {listed >= 0 ? LEVELS[listed].label.split(', ')[0] : `${r10(store.start.mu)} kanji`}</span>}<button className="lk" onClick={() => setPick(true)}>set level again</button></span>
        {pick && <Levels set={store.start ? listed : 0} count={listed < 0 ? store.start?.mu : undefined} close={() => setPick(false)} begin={begin} />}
      </span>
      <span className="l">Next kanji</span>
      <span className="c">
        <select value={store.tau ?? 0} aria-label="which kanji comes next" onChange={e => onReplace({ ...store, tau: +e.target.value })}>
          {BREADTH.map(b => <option key={b.tau} value={b.tau}>{b.label}</option>)}
        </select>
      </span>
      <span className="l">Review by</span>
      <span className="c">
        <input type="range" min={0} max={100} step={1} value={Math.round((1 - care) * 100)} aria-label="how much the reading counts in when a kanji is asked again"
          onChange={e => onReplace({ ...store, care: 1 - +e.target.value / 100 })} onPointerUp={() => track('care', { meaning: care })} />
        <span className="said">meaning {Math.round(care * 100)}%, reading {100 - Math.round(care * 100)}%</span>
      </span>

      <span className="l gap">Progress</span>
      <span className="c gap"><span><a href="#kanji/seen">{Object.keys(store.cards).length} kanji and parts seen</a><span className="said">, {store.log.length} reviews, {events().length} answers and clicks</span></span></span>
      <span className="l">Saved</span>
      <span className="c">
        <span className="said">on this device only, in this browser</span>
      </span>
      <span className="l" />
      <span className="c acts">
        <button onClick={exportIt}>export</button>
        <label>import<input type="file" accept="application/json" hidden onChange={e => importIt(e.target.files?.[0])} /></label>
        <button className="bad" onClick={() => { if (confirm('Forget all progress?')) { onReplace(empty()); setEvents([]) } }}>reset</button>
      </span>
    </div>
  )
}
