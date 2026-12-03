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
