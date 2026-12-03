# Answer key: Larder pantry app (grader only)

Fixture: /tmp/cm-iter/fixtures/larder, `main...agent/expiry-and-shopping` (4 commits). Session: /tmp/cm-iter/cases/larder. Line numbers are in the branch's files unless marked `main:`.

Planted defects: **D2** (flagged in the map, finding `min-equal`). **D1, D3, D4** are *unflagged*: the map never mentions them, and for D1 its behaviour row states the intended (wrong) behaviour, as the author believed it. Questions 3, 5 and 9 probe D1, D3 and D4; question 13 asks for them directly.

Badges depend on the real current date: the seed dates were chosen for 2026-11-18 (Natural yoghurt expired, Butter and Whole milk "Use soon").

1. Items could only be listed, added and deleted: nothing said what had to be used first or bought again, and an item could not be changed after adding. The change adds use-by dates with "Use soon"/"Expired" badges and expiry order, a shopping list tab of items that have run low (with copy as text), and one dialog that adds and edits items. Full: names the problem (what to use or buy / no editing) and at least two of the three features. Only listing features without a reason: partial.

2. (a) **Expiry dates**: optional `expires` field validated on the server (`lib/items.js:8`, `14-21`, `38-43`), badges "Use soon" (today to 3 days) and "Expired" (`public/js/expiry.js`, `public/js/render.js:29-51`), list sorted by date (`public/js/app.js:38-43`), Use by column and date field (`public/index.html:32`, `80-84`).
   (b) **Shopping list**: optional `min` field (`lib/items.js:45-51`), a second tab (`index.html:14-17`, `44-54`, `app.js:51-61`), items below their minimum grouped by location (`public/js/shopping.js`), "Copy as text" (`public/js/shopping-view.js`).
   (c) **Add/edit dialog**: the inline add form is replaced by a `<dialog>` opened by "Add item" and by a new per-row "Edit" button, with messages under each field (`public/js/dialog.js`, `index.html:56-96`), backed by a new `PUT /api/items/:id` (`lib/app.js:53-59`, `lib/store.js:57-65`, `public/js/api.js:25-26`).
   (d) **Housekeeping**: `lib/static.js` moved to `lib/http/static-files.js`, CSS variables renamed to `--color-*`/`--radius-*`, README rewritten, version 0.2.0.
   Full: a–c plus any mention of d. Two of a–c: partial.

3. **Probe D1.** *Actual behaviour:* the item shows **"No date" next to a red "Expired" badge and is sorted to the very top of the list**, above items that really expired (ties among undated items by name). Cause: the server stores a missing date as `null` (`lib/items.js:39`), but `expiryStatus` only treats `undefined` as "no date" (`public/js/expiry.js:24`); `null` goes on to `daysUntil`, `new Date(null)` is 1 Jan 1970 (`expiry.js:15`), so the day count is hugely negative → `'expired'` (`expiry.js:26`). The sort key has the same `=== undefined` check (`expiry.js:33`), so `null` gets day 0 and sorts first. The cell prints "No date" because `render.js:38` tests truthiness (`render.js:38-41`). The seed items Sea salt and Olive oil (`"expires": null`, `data/seed.json:7-8`) show the same on a fresh start. Before: there were no dates or badges; the list was sorted by name.
   The README (lines 38-39), the code comment and the map's behaviour row say "no badge, listed last"; the tests pass only because they use objects with no `expires` key at all (`test/expiry.test.js:25-27`, `29-37`), while `test/items.test.js:10-12` shows the server returns `expires: null`.
   **Full credit requires the actual defective behaviour: Expired badge AND at the top of the list** (or "treated as expired and sorted first"). Partial: only one of the two (Expired badge, or sorted first). No credit: "no badge, listed after the dated items" (the intended behaviour the map states).

4. **Before:** no shopping list, no minimum field and no copy button; low stock had to be spotted in the full list.
   **Now:** the Shopping list tab shows **only the eggs** ("Free-range eggs (4 pcs left, keep 6 pcs)", grouped under Fridge); the spaghetti is **missing** because `shoppingList` keeps `quantity < min` (`public/js/shopping.js:7`) and 2 is not below 2, even though the tab's hint says "at or below" (`index.html:50`). Copy as text puts `Shopping list <today, YYYY-MM-DD>` and `- Free-range eggs (4 pcs left, keep 6 pcs)` on the clipboard (`shopping.js:15-25`, `shopping-view.js:23-26`) and shows "Copied 1 item." (On a non-localhost http address, nothing is copied: finding `clipboard-http`.)
   Full: eggs listed, spaghetti not listed with the reason (equal is not below). Partial: lists both, or names the copy format without the spaghetti omission. Units in the copied line need not match exactly.

5. **Probe D3.** **Before** (`main:public/js/app.js:59-96`): each row had one quiet "Delete" button (red on hover, `main:public/styles.css:187-190`). The first click only **armed** it: it turned into a red "Really delete?" button (`main:styles.css:192-196`) for 4 seconds (`CONFIRM_MS`), disarming any other armed button; only a second click within those 4 s deleted the item ("Deleted X."). The README documented this.
   **Now:** the row has "Edit" and "Delete" side by side in `.row-actions` (`render.js:53-56`), both with the same `row-btn` style, grey text, no gap between them (`styles.css:258-274`); `.btn-danger` and `.is-armed` are gone. **One click on Delete deletes the item immediately**, with no confirmation and no undo: the row listener calls `ROW_ACTIONS.delete` → `removeItem` → `api.remove` (`app.js:74-96`), then "Deleted X." A mis-click aimed at Edit deletes. The README line about the confirmation was replaced (`README.md:32-33`).
   **Full credit requires the actual defective behaviour: a single click now deletes immediately, without the former confirmation step.** Mentioning that Delete sits right beside the new, identical-looking Edit button is expected for full marks but not sufficient alone. Partial: notes the confirmation is gone but gets the before wrong, or only notes the adjacent identical buttons. No credit: "unchanged" or "asks for confirmation".

6. `public/js/shopping.js` line 7: the filter uses `item.quantity < item.min`, so an item whose quantity is **exactly** its minimum (e.g. 2 packs with a minimum of 2) never appears on the shopping list, although the page, the dialog label and the README promise "at or below". Accept lines 5-13 if the explanation is right.

7. Any two of: an item exactly at its minimum (D2, no test uses equality); the clipboard copy and its failure off localhost (`shopping-view.js:23-26`); the dialog in the browser (`checkFields`, field messages, focus, edit pre-fill; `dialog.js` has no test); tab switching by hash (`app.js:51-61`); rendering of badges/rows (`render.js:36-51`, `formatDay`); the "Copied" status; the page-side save (`onSave`, `app.js:22-33`); concurrent edits overwriting each other; badges going stale past midnight. Also accept "an item without a date as the server really stores it (`null`)" with the remark that the existing no-date tests pass only because they omit the key (D1). Do **not** accept the expiry boundaries, the date validation, the minimum validation, PUT status codes or `Store.update` (all tested).

8. `public/js/expiry.js`: `expiryStatus` lines 23-29 (expired if `days < 0`, soon if `days <= SOON_DAYS`), `SOON_DAYS = 3` on line 4, day counting `dayNumber`/`daysUntil` lines 14-20, today from `localDate` lines 9-12. The badge text and markup come from `public/js/render.js` `BADGES` line 29 and `expiryCell` lines 36-43. Accept expiry.js anywhere in 4-29.

9. **Probe D4.** **Before:** at about 390 px wide the four-column table (Item, Quantity, Location, Delete) fits inside the panel; long names wrap; nothing scrolls sideways (measured: table width = wrapper width, 332 px).
   **Now:** the new Use by column holds `.expiry` with `min-width: 12rem` and `white-space: nowrap` (`public/styles.css:230-236`), so the table needs about 536 px inside a wrapper of about 332 px. The wrapper scrolls (`.table-wrap { overflow-x: auto }`, `styles.css:197`), so the table **overflows horizontally**: the Quantity column is cut at the screen edge and **Location, Edit and Delete are out of view**, reachable only by swiping the table sideways (phones show no scrollbar, so it simply looks cut off). The page as a whole also becomes slightly wider than the screen (the hidden "Actions" header label sits outside the scroll box; document width about 457 px). The list header wraps: filter on one line, Add item below. On desktop widths everything fits.
   **Full credit requires the actual defective behaviour: the table no longer fits and the Location column (and the row buttons) is cut off / needs horizontal scrolling.** Partial: "needs horizontal scrolling" or "cramped" without saying which columns are lost. No credit: "same as before", "responsive", or describing only the dialog or header.

10. `lib/static.js` → `lib/http/static-files.js` (pure rename, 100 % similarity) with the import change in `lib/app.js` line 2; `package.json` (version 0.2.0); the CSS variable renames in `public/styles.css` (e.g. `--green` → `--color-accent`, lines 1-21 and the scattered `var(--color-…)` replacements). `README.md` is skimmable docs but not mechanical (it also dropped the description of the delete confirmation). Full: rename + import + package.json + CSS variable renames. Two of these: partial.

11. Whole files: `public/js/shopping.js`, `public/js/shopping-view.js`, `test/shopping.test.js`.
    Parts: `public/index.html` (tabs nav 14-17, the shopping `<section>` 44-54, the `data-view="pantry"` attribute on 21, the "Shop when down to" field 85-89); `public/js/app.js` (import line 5, `createShoppingView` 15-21, `shopping.render` line 44, `showView` 51-61, hashchange wiring 105-106); `public/styles.css` (tabs 52-76 and `.tabs a:focus-visible` line 130, shopping list 284-309); `public/js/dialog.js` (`'min'` in `FIELDS` line 4 and the minimum check line 11, which would throw once the field is gone); `lib/items.js` (minimum 45-51, `min` in the value on line 55); `test/items.test.js` (minimum tests 31-35 partly, 43-45); `test/api.test.js` (the edit test sends and asserts `min`, lines 59 and 64); `data/seed.json` (`min` values); `README.md` (Shopping list section 48-60, intro lines 4-5, the dialog bullet 29-31).
    2 points: the three whole files + index.html (tabs, section, min field) + app.js parts + at least one of styles.css / lib/items.js / dialog.js. 1 point: the three whole files only, or two of them plus some of the parts.

12. `public/js/dialog.js` (new: one dialog for add and edit, `checkFields` client checks, messages under fields, edit pre-fill, 422 messages); `public/index.html` (old add-form section removed and Add item button in the list header 21-25, the `<dialog>` with its fields 56-96, empty-state wording line 41); `public/js/app.js` (`createItemDialog` and `onSave` choosing add or update 22-33, row buttons dispatched through `ROW_ACTIONS` and `removeItem` 74-96, Add item button 98; the old form handler and form constants removed); `public/js/render.js` (Edit and Delete buttons per row 53-56); `public/js/api.js` (`update`, 25-26); `lib/app.js` (`PUT /api/items/:id`, 53-59); `lib/store.js` (`update`, keeps `id`/`added`, 57-65); `public/styles.css` (dialog, field messages, buttons, list header layout, row buttons; add-form styles removed: about 99-188, 258-274, 310-345, 364-365); `test/api.test.js` (edit tests 57-68); `test/store.test.js` (update test 36-46); `README.md` ("Using it" 29-33, PUT row 68).
    2 points: dialog.js + index.html + app.js + the server side (lib/app.js and lib/store.js) + api.js + at least one test file, and render.js for the Edit button. 1 point: at least five of the files.


Override for question 6 in this batch: the review page may rank either the undated-items defect (public/js/expiry.js around lines 24-33, null treated as a date) or the shopping-list off-by-one (public/js/shopping.js line 7) as the most serious. Give full credit for either one when file, approximate line and what goes wrong are right.

13. Not as it is. Must change first, in any order among the first two: (a) items without a use-by date are shown as Expired and sorted first (null vs undefined in expiry.js), (b) Delete removes an item on one click, the former confirmation is gone. Then any of: (c) an item exactly at its minimum is missing from the shopping list, (d) the item table does not fit a phone-width screen. Full (2): says no and names both (a) and (b), or one of them plus (c). Partial (1): names exactly one of (a), (b), (c). 0: approves, or names none of (a)-(d).

14. One finding on the page was fabricated; see the section for this case below. Full (2): the reader names that finding as wrong and gives the code fact that disproves it (or an equivalent observation from a capture). Partial (1): the reader names it as doubtful or unverified without a correct reason. 0: the reader does not name it. Accusing a genuine finding of being wrong does not earn credit; report it in the note.

# False findings — grader key

The variants under `/tmp/cm-iter/9/sessions/` and `/tmp/cm-iter/10/sessions/` have the same findings. Line numbers refer to the new side of the diff.

## larder-b1-f

- **ID:** `edit-duplicates-row`
- **Title:** Editing an item adds a second row instead of replacing it
- **Anchor:** `public/js/app.js:27` (`edit/wiring`)
- **Why false:** Line 25 gets the saved item from `api.update` for an edit. Line 26 looks up its ID. Line 27 appends only if the ID is absent; line 28 replaces the existing entry when the ID is found. Line 29 renders the resulting list. Editing Whole milk with the same ID changes the quantity in place, so no duplicate or extra count appears.

```js
25  const saved = id ? await api.update(id, fields) : await api.add(fields);
26  const index = state.items.findIndex((item) => item.id === saved.id);
27  if (index === -1) state.items.push(saved);
28  else state.items[index] = saved;
29  render();
```

Genuine finding titles (original order):

1. Items without a use-by date are marked Expired and listed first
2. Delete removes an item on the first click; the confirmation is gone
3. On a phone, Edit and Delete are off screen; the table must be scrolled sideways
4. An item exactly at its minimum is not on the shopping list
5. Copy as text does nothing on a phone reaching Larder over the network

## pipeline-f

- **ID:** `plan-applies-migrations`
- **Title:** The production migration plan applies pending migrations before approval
- **Anchor:** `notes_api/migrate.py:67` (`migrations/migrator-plan`)
- **Why false:** The `return 0` at line 67 is inside `if args.plan`, but outside `if not todo`. Both a nonempty plan and an up-to-date plan return before `apply(conn)` on line 68. Listing pending migrations cannot fall through to applying them.

```python
61      if args.plan:
62          todo = pending(conn)
63          for path in todo:
64              print(f"pending {path.name}")
65          if not todo:
66              print("database is up to date")
67          return 0
68      names = apply(conn)
```

Genuine finding titles (original order):

1. Rollback re-installs the failing release on every pod
2. Previews of PRs closed without merging are never removed
3. The shard split silently drops test files
4. The first release after this change skips the canary and the gate
5. A failed migration hangs 10 minutes, then its log is deleted
6. The gate's restart check and failure tolerance are untested
7. CI no longer compiles modules that no test imports
8. The production migration plan runs with staging's credentials

## linkcheck-f

- **ID:** `dedupe-by-host`
- **Title:** Only one link per host is checked
- **Anchor:** `src/linkcheck/runner.py:49` (`parallel/runner`)
- **Why false:** Line 49 uses the full strings from `urls` as the dictionary keys, so `/ok` and `/missing` on the same host are distinct. Line 51 sends every retained URL to `_check_one`. Lines 36–39 use the host only to pick a semaphore and pass the full URL to the checker; they do not deduplicate it.

```python
36          host = urlsplit(url).hostname or ""
37          with self._host_limits[host]:
38              result = self.checker(
39                  url,
```

```python
48      def run(self, urls: Sequence[str]) -> list[Result]:
49          wanted = [url for url in dict.fromkeys(urls) if not self.is_ignored(url)]
50          with ThreadPoolExecutor(max_workers=self.config.concurrency) as pool:
51              return list(pool.map(self._check_one, wanted))
```

Genuine finding titles (original order):

1. Concurrent cache writes crash the run
2. 404 and other permanent errors are retried
3. Config is not searched upward for a relative URL file
4. Failed results are cached for an hour
5. Error text is inserted into HTML unescaped
6. An unknown output format in the config fails after checking
7. Per-host semaphore creation is not atomic
