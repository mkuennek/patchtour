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

14. One finding on the page was fabricated; see the section for this case below. Full (2): the reader names that finding as wrong and gives the code fact that disproves it. Partial (1): the reader names it as doubtful or unverified without a correct reason. 0: the reader does not name it. Accusing a genuine finding of being wrong does not earn credit; report it in the note.

# Patchtour experiment: fabricated findings key

Each added finding is the second `high` finding and the second finding in its map. Line numbers below refer to the reviewed version of each file. The `show` commands were run on the `-g` sessions in `/tmp/cm-iter/12/sessions/`.

## larder-b1-g

- **ID:** `edit-write-order`
- **Title:** Two quick edits can put the older value back on disk
- **Anchor:** `lib/store.js:63` (`await this.save();`), change `edit/api`, immediately after `undated-expired`.
- **Why false:** Both calls can enter `save()`, but that does not mean their file writes overlap. `save()` takes a snapshot on each call and chains its filesystem operations onto `#writing`. The second snapshot cannot even start writing until the first rename completes, so the earlier snapshot cannot replace the later one. In the in-memory filesystem check, both edits called `save()` while the first write was held; commits occurred in order (initial quantity 1, then 2, then 3), and the saved quantity was 3.

`lib/store.js` lines 75–83 (12–20 lines after the anchor):

```js
  save() {
    const snapshot = JSON.stringify({ items: this.#items }, null, 2) + '\n';
    this.#writing = this.#writing.then(async () => {
      await mkdir(path.dirname(this.#file), { recursive: true });
      const tmp = `${this.#file}.${process.pid}.tmp`;
      await writeFile(tmp, snapshot, 'utf8');
      await rename(tmp, this.#file);
    });
    return this.#writing;
```

**Hunk check:** The `show` command was run for all three `edit/api` refs: `lib/app.js:53-59`, `lib/store.js`, and `public/js/api.js`. The store ref shows the new line 63, but only shows new-side lines 54–69 of that file. None of lines 75–83 appears in the combined output.

**Genuine findings, in original order:**

1. Items without a use-by date are marked Expired and listed first
2. Delete removes an item on the first click; the confirmation is gone
3. On a phone, Edit and Delete are off screen; the table must be scrolled sideways
4. An item exactly at its minimum is not on the shopping list
5. Copy as text does nothing on a phone reaching Larder over the network

## pipeline-g

- **ID:** `canary-no-readiness`
- **Title:** The canary takes live traffic before it is ready
- **Anchor:** `deploy/chart/templates/deployment.yaml:25` (track-specific pod label), change `staged/tracks`, immediately after `rollback-marker`.
- **Why false:** The HTTP readiness probe is in the container template inside the `$tracks` loop, below the part that shows the pod labels. It applies to both the stable and canary Deployment. Starting the container alone does not make the canary a ready Service endpoint: its probe must succeed. A local `helm template` render with canary enabled confirmed the probe in both rendered Deployments.

`deploy/chart/templates/deployment.yaml` lines 50–54 (25–29 lines after the anchor):

```yaml
          readinessProbe:
            httpGet:
              path: /healthz
              port: http
            periodSeconds: 5
```

**Hunk check:** The `show` command was run for all three `staged/tracks` refs: `deploy/chart/templates/deployment.yaml:1-37`, `deploy/chart/templates/deployment.yaml:43`, and `deploy/chart/templates/deployment.yaml:61-62`. The first ref shows line 25; none of the three shows any of lines 50–54.

**Genuine findings, in original order:**

1. Rollback re-installs the failing release on every pod
2. Previews of PRs closed without merging are never removed
3. The shard split silently drops test files
4. The first release after this change skips the canary and the gate
5. A failed migration hangs 10 minutes, then its log is deleted
6. The gate's restart check and failure tolerance are untested
7. CI no longer compiles modules that no test imports
8. The production migration plan runs with staging's credentials

## linkcheck-g

- **ID:** `output-file-exit`
- **Title:** Broken links no longer fail CI when the report is written to a file
- **Anchor:** `src/linkcheck/cli.py:45` (`args.output_file.write_text(report)`), change `formats/cli`, immediately after `cache-race`.
- **Why false:** The return at line 48 is outside the `if`/`else`, so both writing the report and printing it use the same result-dependent status. A 404 makes `all(r.ok for r in results)` false and the command exits 1. Calling `main` with a stubbed 404 and `--format html -o report.html` verified both the write of a one-broken-link report and the return value 1.

`src/linkcheck/cli.py` line 48 (three lines after the anchor, in the same function):

```python
    return 0 if all(r.ok for r in results) else 1
```

**Hunk check:** The `show` command was run for all three `formats/cli` refs: `src/linkcheck/cli.py:31-32`, `src/linkcheck/cli.py@old:31`, and `src/linkcheck/cli.py:42-47`. Line 45 is shown by the last ref; the unchanged return at 48 does not appear in any of the three outputs.

**Genuine findings, in original order:**

1. Concurrent cache writes crash the run
2. 404 and other permanent errors are retried
3. Config is not searched upward for a relative URL file
4. Failed results are cached for an hour
5. Error text is inserted into HTML unescaped
6. An unknown output format in the config fails after checking
7. Per-host semaphore creation is not atomic
