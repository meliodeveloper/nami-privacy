# Nami Articles (called Reads inside the app)

**Articles are written, published and edited in the article editor:
https://namiarticles.meliolabs.io/reads/editor/**
Nothing in this repository needs touching to publish an article.

## How an article reaches the web

1. You press Publish in the editor. The article is saved in Nami's Supabase
   (`public.articles`) and the app shows it within the hour.
2. Every half hour, the "Article pages" GitHub Action
   (`.github/workflows/articles.yml`) runs `tools/articles/build.mjs`, which
   writes one file per published article to `_articles/` and commits it.
   GitHub Pages then publishes it at `/reads/<address>/`.
3. Until then, `/reads/?id=<address>` shows the article straight from the
   editor, and the built page always checks for newer words when it opens.

## What every article gets automatically

- Its own page at `/reads/<address>/`, readable without JavaScript, so
  search engines and AI assistants can read it.
- A title (`<title> | Nami Articles`), a search description (the
  subtitle), a canonical address, and a social card (Open Graph and X)
  using its picture.
- Structured data: Article (byline, publisher, published, updated and
  checked dates, sources), BreadcrumbList, and FAQPage built from every
  heading that ends in "?" and the paragraph under it.
- "Questions this answers" at the top when it has two or more question
  headings, More articles cards, and an entry in `/sitemap.xml` and
  `/llms.txt` (the list AI assistants read).
- Download Nami prompts: a short banner after the second section, a card
  at the end, and a bar along the bottom once the reader scrolls. The words
  are in `_data/cta.json`. Inside the app they are hidden.

The editor's "Search and AI answers" card checks the parts only the writer
can do: a title under 60 characters, a subtitle of 70 to 160, question
headings answered in their first paragraph, a link to another article,
sources, a recent checked date and enough words. The same rules are in
`assets/article-seo.js`.

The byline and publisher are in `tools/articles/config.json`.

## Outside writers (GrokBot)

An outside writer, such as N's GrokBot agent, writes on the **Writer's desk** at `/reads/write/` with a writer key N makes in the editor under **Writers** (the key is shown once; only its hash is kept). The desk shows the writer's guide, the articles already written, the week's topic ideas and N's notes, checks a pasted article against the house, search and AI answer rules, draws its charts and makes header art. A writer can only save its own drafts and send them for review; N reads them in the editor under **Waiting for review** and presses Publish or sends them back with a note. Writers also keep topic ideas through the week and suggest rule changes, which join the guide only once N approves them on the Writers page.

Server side: the `article-writer` Edge Function and `_shared/article_draft.ts` (the format and the checks) in Clarity-Finance-Swift.

### Charts

A ` ```chart ` block in an article (bars, columns, line or split) is drawn by `assets/article-charts.js` in the house style and saved as an ordinary picture, so the app needs nothing new. The editor draws any chart block when an article is opened or saved.

## Other files

- `/` is the list of articles; `/reads/` is the same list (the app opens
  it); `/privacy/` is the privacy policy; `/support/` is support.
- `_reads/*.md` and `reads/index.json`: the frozen copy app versions up to
  2.3.0 still read.
- `reads/art/`: the drawn scenes the editor offers (`topic-*` are the
  default for each topic). New scenes: `tools/read-art/`.
- `assets/reads.js` (article and list pages), `assets/editor.js` (the
  editor), `assets/nami-config.js` (the public project address and key).

The rest of this file describes the old file-based setup.

---

# Nami Reads

Short reads that appear in Nami under Insights and at the foot of related
screens. Each read is one file in `_reads/`. Merging a change to `main`
publishes it: GitHub Pages rebuilds the site, the read appears at
`https://namiarticles.meliolabs.io/reads/<file name>/`, and the
app picks it up from `reads/index.json` the next time it checks (at most once
a day).

## Edit a read

1. Open the file in `_reads/` on GitHub and press the pencil.
2. Change the words under `sections`. Keep each `text:` indented as it is.
3. Update `checked:` to today's date.
4. Commit to a new branch and open a pull request. Merging it publishes.

## Add a read

Copy an existing file, give it a new file name (lower case, hyphens, this is
its id and must never change once published), and fill in every field.

| Field | What it does |
| --- | --- |
| `title`, `dek` | The headline and the one line under it. |
| `topic` | A topic's key from the `read_topics` table, made on the editor's Topics screen (pay_tax, spending, borrowing, credit, saving and investing to start). |
| `minutes` | Reading time. About 70 words a minute on a phone. |
| `symbol` | The SF Symbol drawn beside it in the app. |
| `order` | Position in the list, lowest first. |
| `shows_when` | When the app offers it as "For you". Only the keys below work. Empty means it is never picked for you. |
| `foot_of` | Which screens show it as an About row. Keys below. |
| `your_numbers` | Which box of the reader's own figures the app draws. `none` for no box. |
| `ask` | The question Ask Nami opens with. |
| `checked`, `review_by` | When the facts were last checked, and when they must be checked again. |
| `sources` | Where the facts come from. Official sources first. |
| `min_app_version` | Optional. Hides the read from older app versions. |
| `draft: true` | Optional. Keeps it off the site and out of the app. |

`shows_when` keys: `payslip_tax_code_unusual`, `payslip_first_read`,
`payslip_student_loan`, `payslip_pension`, `budget_ahead_of_spread`,
`subscriptions_four_plus`, `fees_this_month`, `flex_account`,
`season_new_tax_year`.

`foot_of` keys: `payslip`, `budget`, `insights_fees`, `account_credit`,
`net_wealth`, `income`, `subscriptions`.

`your_numbers` keys: `tax_code`, `payslip_deductions`, `student_loan_payslip`,
`pension_payslip`, `budget_pace`, `subscriptions_month`, `fees_month`,
`flex_balance`, `none`.

## Art

Each read has a scene behind its title in the app and on its web page, and a
square thumbnail in lists: `reads/art/<id>.jpg` (1290 by 1000) and
`reads/art/<id>-thumb.jpg` (360 by 360). `reads/art/reads.jpg` is the general
Reads scene at the top of the list. A read can borrow another read's art with
`art: <other id>`.

The scenes are drawn, not photos: layered hills or peaks, a sky, a sun or
moon, in the read's topic colours (Pay & tax blues, Spending greens,
Borrowing ambers, Saving lilacs). `tools/read-art/` holds the drawing page and
each scene's settings in `scenes.json`. Add a scene there for a new read, and
run `node render.js ../../reads/art` from that folder to draw them all. If a
read has no art yet, the app draws its topic's colours instead.

## House rules

- Explain, never recommend a product or provider.
- No figures about the reader in the text. The app draws those itself.
- British English, plain words, about 250 words at most.
- Every figure in the text has a source and a `review_by` date. Tax figures
  are checked every April.
