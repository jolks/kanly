import { KANJI } from './data'
import { LEVELS, T } from './levels'

/** The same free choice at onboarding and on every later placement. */
export function KanjiCount({ choose, initial }: { choose: (level: { mu: number; T: number; label?: string }) => void; initial?: number }) {
  return (
    <form className="kanji-count" onSubmit={e => {
      e.preventDefault()
      const mu = Number(new FormData(e.currentTarget).get('count'))
      choose(mu === 0 ? LEVELS[0] : { mu, T })
    }}>
      <label>About <input className="num" name="count" type="number" inputMode="numeric" min={0} required
        max={Object.keys(KANJI).length} defaultValue={initial} placeholder="1200" /> kanji</label>
      <button className="lk" type="submit">use count</button>
    </form>
  )
}
