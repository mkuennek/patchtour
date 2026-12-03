# Loanshelf: answer key (PRIVATE, do not show to agents under test)

Repo: `/tmp/cm-iter/fixtures/loanshelf`
Base: `main` (1 commit). Feature branch: `agent/overdue-and-borrowers` (5 commits).
Line numbers refer to the tip of `agent/overdue-and-borrowers` (commit `3dbd1c6`).

Start each version (both serve on the same code paths, so use separate ports and data files):

```sh
# branch (working tree is on the branch)
node server.js --port 4702 --data /tmp/ls-branch.json
# main (from a clean export, so the branch tree is untouched)
mkdir -p /tmp/ls-main && git archive main | tar -x -C /tmp/ls-main
node /tmp/ls-main/server.js --port 4701 --data /tmp/ls-main.json
```

A data file that does not exist is created from `data/seed.json`. Delete it to reset.
The seed's due dates are fixed and assume **today = 18 Nov 2026**: The Left Hand of
Darkness (due 9 Nov) and The Overstory (due 14 Nov) are overdue, Braiding Sweetgrass
is due **today** (18 Nov), the others are due later (25 Nov, 30 Nov, 2 Dec). On any
other date, H1 needs a book whose due date is the current day (lend any book with
today's date as due date).

---

## H1: a loan due today counts as overdue

- **Description:** `isOverdue` uses `loan.due <= today`, so a loan due today is
  highlighted, gets the "Overdue" badge, is counted in the banner, and shows up under the
  "Overdue" filter. The branch README (lines 38–39) says a loan is overdue from the day
  *after* its due date, and that a book due today is not overdue yet.
- **Class:** logic, readable in code (also visible in the UI)
- **Observe:**
  1. Start the branch with a fresh data file, open `/` on 18 Nov 2026.
  2. The banner reads "3 books are overdue." It should say 2.
  3. The *Braiding Sweetgrass* card ("Due 18 Nov 2026", lent to Priya Natarajan) is red
     with an "Overdue" badge. Clicking the "Overdue" filter lists it.
  4. On the Borrowers tab, Priya's loan reads "overdue since 18 Nov 2026".
  5. On `main` there is no overdue concept: the row just says "due 18 Nov 2026".
- **Responsible:** `public/js/status.js:3-5` (line 4, `loan.due <= today`; should be `<`).
  It feeds `matchesStatus` (`status.js:13`), `countOverdue` (`status.js:20-22`) →
  banner in `public/js/app.js:48-56`, the card class and badge in `public/js/books.js:31,43,63`,
  and the Borrowers list in `public/js/borrowers.js:10`. `test/status.test.js` tests
  past and future dates but never "today". Introduced in commit `8851f47`.

## H2: no "Nothing matches" message when search finds nothing

- **Description:** When no book matches, the list area is simply empty. `main` showed
  a "Nothing matches" row. The card renderer dropped the empty-state branch that the
  table renderer had.
- **Class:** behaviour regression
- **Observe:**
  1. Branch: type `xyzzy` in the search field. The area below the toolbar is blank
     (`#book-list` has 0 children and 0 height). The same happens with a status filter
     that matches nothing, e.g. "Overdue" plus a search for `piranesi`.
  2. `main`: the same search shows a row reading "Nothing matches".
- **Responsible:** `public/js/books.js:73-75` (`renderBooks` only maps books to cards
  and has no `books.length === 0` case). The caller is `public/js/app.js:71-87`. On
  `main` the branch was at `public/app.js:107-111`. Introduced in commit `cb918ce`.

## H3: returning a book no longer records a past loan

- **Description:** The refactored `returnBook` only sets `loan: null` and no longer
  pushes `{bookId, borrowerId, lentOn, returnedOn}` onto `state.history`. The new
  Borrowers page counts past loans from `history`, so the count never grows. The README
  still says "The loan is kept in the history in the data file".
- **Class:** behaviour regression
- **Observe:**
  1. Branch, fresh data. On the Borrowers tab, Tom Okafor shows "1 book on loan · 2 past
     loans" (or pick any borrower and note their count).
  2. On the Books tab, press *Return* on *Thinking in Systems* (Tom). Or lend a book to
     Tom and return it.
  3. Back on the Borrowers tab, Tom shows "0 books on loan · 2 past loans". The past
     count did not change. The `history` array in the data file still has 8 entries.
  4. `main`: returning a book appends an entry to `history` in the data file (8 → 9
     entries; Tom 2 → 3). `main` has no Borrowers page, so check the data file.
- **Responsible:** `lib/loans.js:37-42` (`returnBook` via `updateBook`, `lib/loans.js:19-25`).
  The `today` parameter and the `history.push` are both gone. The caller is
  `server.js:97-101` (the return route no longer passes `today`). The reader is
  `lib/loans.js:57`. On `main` this was `lib/library.js:34-46` (push at 38-43). Tests only
  assert `loan === null` after a return. Introduced in commit `6893be5`.

## H4: very long title overflows the card; at 390 px the button leaves the card

- **Description:** `.card-title` has `white-space: nowrap; text-overflow: ellipsis` but
  no `overflow: hidden`, so the ellipsis never applies and the full title spills out.
  - Desktop: the title column is `minmax(0, 1fr)`, so the text runs straight over the
    due-date pill and past the card's right edge.
  - Mobile (≤ 640 px): the media query redefines the grid as `/ 1fr auto` with the
    action button in the title row ("title action"). `1fr` has an `auto` minimum, so the
    unbreakable title widens column 1 and pushes the button about 1000 px outside the
    card. The page also gets a horizontal scrollbar.
- **Class:** visual layout
- **Observe:**
  1. Branch at 1280×900: the card "The Remarkably Thorough and Only Occasionally Accurate
     Field Guide to Houseplants…" (Henrietta Moss, C3, lent to Jonas Becker). The title
     text is drawn through the "Due 2 Dec 2026" pill and continues beyond the card. It is
     measured from x≈663 to x≈2021, the pill sits at 999–1119, and the card ends at 1136.
     The document scroll width is 2021.
  2. Branch at 390×844: the same card shows no Return button. Measured, the button is at
     x≈1407–1486 and the card's right edge at 374. Document scroll width ≈1486.
  3. `main` at both widths: the long title wraps inside its cell/row, and the Return
     button stays inside the row (390: button 282–361, row ends 373).
- **Responsible:** `public/style.css:247-254` (`.card-title`, missing `overflow: hidden`),
  `public/style.css:204-218` (`.card` grid, desktop), and `public/style.css:363-372`
  (mobile `grid-template … / 1fr auto` with `'title action'`). Introduced in commit `cb918ce`.

## H5: overdue cards unreadable in the dark theme

- **Description:** The overdue card sets `color: var(--color-overdue-text)`. The dark
  theme overrides `--color-overdue` and `--color-overdue-bg` (a dark red, `#4a1d19`)
  but not `--color-overdue-text`, which stays the light theme's near-black red
  `#4a1510`. Title and "Lent to …" text are therefore dark on dark red: contrast is
  1.05:1. The muted author line, the pill and the buttons use other variables and stay
  readable. The light theme is fine (12.28:1).
- **Class:** visual theme
- **Observe:**
  1. Branch, emulate `prefers-color-scheme: dark` (DevTools rendering, or
     `agent-browser set media dark`), 1280 wide. The red cards (The Left Hand of
     Darkness, Braiding Sweetgrass, The Overstory) have titles and borrower names that
     are almost invisible.
  2. The same page in light mode is readable (pale pink card, dark red text).
  3. `main` in dark mode: no overdue styling, all text light on dark (13.35:1).
- **Responsible:** `public/style.css:19-33` (dark block. Lines 30-31 add the overdue
  colours, and `--color-overdue-text` is missing), `public/style.css:11-13` (light
  definitions), `public/style.css:224-228` (`.card.overdue` uses
  `--color-overdue-text`). Introduced in commit `8851f47`.

## H6: Enter in the lend form no longer lends

- **Description:** The inline lend panel is a `<div>` whose *Lend* button is
  `type="button"` with a click listener. There is no `<form>`/`submit`, so pressing Enter
  in the due-date field (or the select) does nothing. Clicking the button still works.
  The README still says "press *Lend* (or Enter)".
- **Class:** keyboard
- **Observe:**
  1. Branch: on *Piranesi* press *Lend* (the panel opens and the select is focused).
     Choose a borrower, move to the date field, press Enter. Nothing happens: no
     message, the panel stays open, and `GET /api/state` still shows `loan: null`.
  2. Click the panel's *Lend* button. "Lent “Piranesi” to …" appears, so only the
     keyboard path is broken.
  3. `main`: choose a borrower in the Piranesi row, focus the date field, press Enter.
     The book is lent.
- **Responsible:** `public/js/books.js:7-26` (`lendPanel`: `el('div', …)` at line 25,
  `type: 'button'` plus click listener at lines 22-23). On `main` this was a `<form>` with
  `onsubmit` at `public/app.js:73-79`. Introduced in commit `cb918ce`.

---

## Other real issues noticed on the branch (not planted, do not count)

- **Banner live region re-announces on every keystroke:** `#overdue-banner` has
  `role="status"`, and `renderBanner` replaces its content on every `render()` (each
  search keystroke and filter click). Screen readers may repeat "3 books are overdue"
  over and over. See `public/index.html` banner and `public/js/app.js:48-56`.
- **Focus is lost after Lend/Return:** `render()` rebuilds every card, so after
  activating *Return* by keyboard, focus falls back to `<body>`. This also happens on
  `main`, where the table is rebuilt, so it is pre-existing rather than a regression.
- **Dangling `aria-controls`:** the closed *Lend* toggle references `lend-<id>`, an
  element that only exists while the panel is open (`public/js/books.js` action button).
- **Client vs server "today":** overdue status uses the browser's local date, while
  `lentOn` and the past-date check use the server's local date. They can disagree across
  time zones or around midnight. The client/server date split is pre-existing.
- **Stale banner across tabs:** the overdue banner is computed from the books loaded on
  the Books tab. The Borrowers tab re-fetches `/api/borrowers` but does not refresh
  `books`. This only matters if the data changes elsewhere, e.g. in another browser tab.
- **API behaviour change:** a wrong method on `/api/state` (e.g. `POST`) now returns
  405 "Use GET". On `main` it fell through to 404 "Unknown endpoint". This is harmless
  but undocumented.
- **Diff noise:** `public/app.js` → `public/js/app.js` and `lib/library.js` →
  `lib/loans.js` are pure renames in commit `585f7ea`. In the cumulative
  `main..branch` diff they show as delete+add because the files were rewritten
  afterwards.
