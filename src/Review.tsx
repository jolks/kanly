import { useEffect, useState } from 'react'
import { KANJI } from './data'
import { answer, weakest } from './srs'
import { Card, Glyph } from './Card'
import { Quiz, type Result } from './Quiz'
import { track } from './track'
import type { Item } from './Learn'

/** Review a single kanji or part, then reveal the full card. */
export function Review({ id, store, open, autoSpeak, done }: Item & { id: string }) {
  const [res, setRes] = useState<Result | null>(null)
  const [shown, setShown] = useState(false)
  const k = KANJI[id]
  const passed = !!res?.meaning && !!res.reading
  /** A part has a meaning only: one answer. */
  const grade = (meaning: boolean, reading = meaning) => {
    if (!k) track('grade', { el: id, ok: meaning })
    done(answer(store, id, meaning, reading, Date.now()))
  }
  const next = () => grade(!!res?.meaning, !!res?.reading)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return
      if (k) { if (res && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); next() } return }
      if (!shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); setShown(true) }
      else if (shown && (e.key === '1' || e.key === 'ArrowLeft')) grade(false)
      else if (shown && (e.key === '2' || e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); grade(true) }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })
  const card = store.cards[id]
  if (k && !res) return <div className="review"><Quiz el={id} unknown="forgot" onDone={r => { track('quiz', { in: 'review', el: id, ...r, card, p: weakest(card, Date.now()) }); setRes(r) }} /></div>
  if (!k && !shown) return (
    <div className="review">
      <div className="prompt"><Glyph el={id} /></div>
      <button className="next" onClick={() => setShown(true)}>show <span className="key">space</span></button>
    </div>
  )
  return (
    <>
      <div className="revealed"><Card el={id} store={store} open={open} autoSpeak={autoSpeak} got={res ?? undefined} /></div>
      <div className="actions">
        {k ? <button className={'next ' + (passed ? 'good' : 'bad')} onClick={next}>next <span className="key">↵</span></button> : <>
          <button className="next bad" onClick={() => grade(false)}>again <span className="key">1</span></button>
          <button className="next good" onClick={() => grade(true)}>knew it <span className="key">2</span></button>
        </>}
      </div>
    </>
  )
}
