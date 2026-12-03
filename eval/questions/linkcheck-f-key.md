# Answer key: linkcheck (grader only)
1. Checking links one at a time was slow and one network failure marked a link broken; now parallel + retries + cache (also settings file, more report formats).
2. (a) parallel checks on a thread pool with per-host limit, dedupe, ignore patterns; (b) retries with backoff, HEAD→GET fallback on 405; (c) on-disk result cache for 1 h, --no-cache; (d) settings from linkcheck.toml/pyproject.toml, flags override; (e) output as text/JSON/HTML, -o file, report.py replaced by renderers; (f) docs/version bump. Full marks: at least 5 of a–e named.
3. Before: 1 HEAD request, reported broken. Now: 3 requests (2 retries) with 0.5 s + 1 s pauses (~1.5 s extra), then broken.
4. Second run: no requests for links in the cache; fine links reported fine, broken links reported broken again from the cache (even if fixed meanwhile) until the hour passes or --no-cache.
5. Concurrent cache writes crash the run: src/linkcheck/cache.py line 37/38 (save / tmp.replace). Worker threads call put() at once without a lock; second replace() raises FileNotFoundError and the run aborts. Happens in a default run with several links.
6. Any two: retry of 404/HTTP errors; 405 HEAD→GET fallback; the global concurrency limit; concurrent cache writes; reuse of cached failures; main()/the CLI end to end; error text escaping in HTML; config search from a relative path / upward; backoff timing.
7. src/linkcheck/runner.py: per-host semaphores created ~lines 21–24, used in _check_one ~lines 36–43 (`with self._host_limits[host]`). Accept runner.py lines 20–45.
8. src/linkcheck/cli.py ~lines 42–48 (RENDERERS[config.output], write to --output-file or stdout). Accept cli.py 31–48.
9. Docs and packaging: README.md, CHANGELOG.md, pyproject.toml, src/linkcheck/__init__.py (version 0.4.0).
10. cache.py (all, new), tests/test_cache.py (all, new), cli.py: --no-cache flag (line ~33) and building/passing the ResultCache (lines ~40–41), runner.py: cache parameter and the get/put calls (~lines 19, 32–35, 44–45), config.py: cache_ttl and cache_path fields (~lines 19–20), README cache text. 2 points: cache.py + its test + the cli.py lines + the runner.py calls. 1 point: only cache.py and its test, or misses either cli or runner.
11. fetch.py (retry loop in check(), ~56–73; attempts field on Result), tests/test_fetch.py; config.py (retries, backoff fields); cli.py (--retries flag); runner.py (passes retries/backoff to the checker, ~38–42); renderers.py (", N attempts" in the text report). 2 points: fetch.py + test_fetch.py + at least two of config/cli/runner/renderers. 1 point: fetch.py + test only.
12. The retry sleeps (0.5 s, 1 s) happen inside the worker while it holds its per-host slot (the semaphore), so a retrying link (e.g. a 404) blocks other links to the same host; with 2 slots per host, two failing links stall that host for ~1.5 s each.

13. Not as it is. Must change first: (a) the concurrent cache writes that crash a default run (cache.py save/replace without a lock). Then either of: (b) broken results being cached and reused for an hour, (c) permanent errors such as 404 being retried (3 requests, 1.5 s each, holding a host slot). Full (2): says no, names (a) first or as the blocker, plus (b) or (c). Partial (1): says no and names (a) only, or names (b)/(c) but not (a) as the main blocker. 0: approves, or names none of these.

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
