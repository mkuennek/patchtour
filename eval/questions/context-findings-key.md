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
