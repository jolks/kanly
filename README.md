# Kanly

Learn the 2136 jōyō kanji as sums of parts you already know (照 = 昭 + 灬), in the spirit of [Hanly](https://hanlyapp.com) for Chinese. Made for advanced learners too: it finds your level and skips what you know.

## Run

```sh
pnpm install
pnpm data      # downloads the sources, builds the data (needs uv)
pnpm dev       # http://localhost:5201
pnpm test
pnpm verify    # builds what is staged from a clean checkout, by the steps CI runs
```

## What it does

- **Learn**: one stream of new kanji and of ones to recall. A new kanji is a quiz first, its meaning among four, then its reading among four; then its card: parts, story, a line for a mnemonic of your own, readings with how often each is used, stroke order, the most used words. There are no fixed review intervals: a kanji's meaning and its reading each have a memory time, moved by their own answers, the chance of recall falls as exp(−t/s), and reviews compete with new questions as recall falls (`src/srs.ts`, `src/scheduler.ts`). A tile's border says how a kanji stands, top and left for its meaning, bottom and right for its reading; the bar says how much of the kanji in text you know by each (an idea for the meaning, a voice for the reading). A kanji remembered for a day or more is asked through one of its words (日本, 先生): you type the reading, in kana or romaji, and the meaning. A kanji answered ends on its card; a word answered stays the word's screen, each of its kanji opening its own card when clicked. Three switches under a question, new, review and words, turn each kind of question on or off.
- **Placement**: a learner who knows μ kanji knows the one ranked k with probability Φ((μ − k)/T); μ, T and the mix between a curriculum order and a frequency order are fitted after every answer. There are two such edges, one for meanings and one for readings, each fitted to its own answers: who reads Chinese knows what most kanji mean and how few are read. Choose a JLPT level, a kentei level or a kanji count at the start or under **Settings → Your level → set level again**. Each choice starts a fresh estimate, even when you pick the same level. Earlier answers, cards and notes stay saved. In mixed practice, old reviews above 90% estimated knowledge wait while new material is available. Turn off new questions to revisit those cards. Details in `src/levels.ts`.
- **Question selection** uses `sqrt(frequency) × [4p(1 − p)]²` by default. For new kanji, p is the placement estimate. Beginners start by frequency, with prerequisites first. For typed words, p estimates the chance of getting both fields right. The scheduler in `src/scheduler.ts` first picks a card by its review schedule, then scores eligible compounds on that card. It passes the selected word and its predicted probability together to the quiz. Recently asked words rest when there are alternatives. When no new kanji remain and nothing is due, practice continues with the least recently asked eligible card.
- **Tuning** lives in `src/difficulty.ts`. Raise `target` from 0.5 toward 1 for easier questions, raise `focus` for a tighter range, or lower `frequencyPower` to give common items less advantage. Keep the target strictly between 0 and 1. `restReviews` controls how many recent reviews to check for repeated words. `skipBeforeReset` sets the probability threshold for deferring old cards after a placement reset. The word prediction is `(priorAttempts × prior + correct) / (priorAttempts + attempts)`. The prior uses first-try kanji accuracy and word frequency. By default three attempts give the word’s own results as much weight as the prior. See `src/words.ts` for the fitted coefficients.
- **Reader**: paste Japanese text, get furigana only over kanji you have not learned. A word under the mouse shows its meaning and reading there (an inflected verb as its dictionary form: 住んで is 住む); a kanji clicked opens its card, with the word on top.
- **About**: what it does, in a minute's reading, and two charts of where you stand: your level, and the text you can read.
- **API**: the data as static JSON at `/kanly/api/`, written by `scripts/api.py` (`pnpm api`). `kanji.json` lists every kanji, most frequent first; `kanji/<kanji>.json` (`kanji/幕.json`) is one kanji as the site has it, with its rank, the name of every part, and its words, most used first, each with what its kanji say one by one (日本: sun-origin). `frequency.json` is every kanji with how often it is used, and nothing else: small enough for a microcontroller to draw a kanji by its frequency.
- **Frame**: an e-paper frame can show a kanji a day from the API alone: it fetches `frequency.json`, draws the day's kanji with p ∝ freq^(1/T), the same on every such frame that day, fetches that kanji's record and draws its card; a press of its button shows another. The firmware for the Inkplate 5 V2 is [kanly-inkplate](https://github.com/stared/kanly-inkplate). `scripts/inkplate.py` is that card as a reference, made for the Inkplate 5 V2 (1280×720, eight greys) and a place to start for another display: `uv run scripts/inkplate.py 幕` writes `cards/幕.png` from the kanji's record. A card has the kanji over its parts, each part over its own, and beside it the keyword, the readings and the most used words, each with its meaning and what its kanji say one by one (日本: sun-origin).

Card content (keywords, stories, example words, part trees) is written by a language model per kanji, following `data/llm/INSTRUCTIONS.md`, and checked against JMdict by `scripts/check_written.py`. Generated data (`src/data/`, `data/kanji.json`, `data/report.md`) is not committed; `pnpm data` rebuilds it. What it downloads is listed in `data/sources.json` and kept in `data/raw/`; the same sources give the same files, byte for byte.

## Sources

| | used for | license |
|---|---|---|
| [KanjiVG](https://kanjivg.tagaini.net/) | part trees, phonetic and radical marks, strokes | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [Klee One](https://github.com/fontworks-fonts/Klee) | where each stroke of a drawing lies and how wide it is (the lines are written by hand on its glyphs, scripts/hand; no outline of it is drawn) | [SIL OFL 1.1](https://openfontlicense.org/) |
| [CJKVI IDS](https://github.com/cjkvi/cjkvi-ids) (from the [CHISE](http://www.chise.org/) IDS database) | where a part sits in a kanji (left, top, frame…), for the graph | GPLv2 |
| [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) (EDRDG) | readings, meanings, stroke counts | [CC BY-SA 4.0](https://www.edrdg.org/edrdg/licence.html) |
| [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html) (EDRDG) | common words, reading usage | [CC BY-SA 4.0](https://www.edrdg.org/edrdg/licence.html) |
| [wordfreq](https://github.com/rspeer/wordfreq) (Robyn Speer) | word and kanji frequency | code Apache 2.0, data [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [kanji-data](https://github.com/davidluzgouveia/kanji-data) (David Gouveia) | JLPT and WaniKani levels, to calibrate difficulty | MIT |
| [kanji](https://github.com/fosskers/kanji) (Colin Woodbury) | kanji kentei levels | BSD-3-Clause |
| [Noto Sans JP and SC](https://fonts.google.com/noto), [Nunito Sans](https://github.com/googlefonts/NunitoSans), [Plangothic](https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project) | the letters of a frame's card (Plangothic and Noto Sans SC for parts no Japanese font has, as 𠂇) | [SIL OFL 1.1](https://openfontlicense.org) |

Code is MIT; data derived from the sources above is CC BY-SA.

## Inspirations

- [Hanly](https://hanlyapp.com) by Artur Gorokh: composition trees, one-sentence origin stories, a quiet look.
- [vibe-japanese](https://github.com/stared/vibe-japanese): my kana trainer; Kanly reuses its stack and look.
- [Outlier Linguistics](https://www.outlier-linguistics.com/outlierblog/2018/2/19/what-is-etymology-2) and [Dong Chinese](https://blog.dong-chinese.com/2019/07/07/character-origins.html) on character origins: parts carry meaning, sound or shape, and many popular stories are folk etymology.
