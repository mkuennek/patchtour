#!/usr/bin/env node
import { reconcileMap } from '../src/delta.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBrief, formatBrief } from '../src/brief.js';
import { captureCode } from '../src/code.js';
import { attachShots, captureRun, ensureTrees, importDemo } from '../src/evidence.js';
import { liveManager, liveTrees, readLive, validateLive } from '../src/live.js';
import { analyze, buildView, resolveRef } from '../src/model.js';
import { buildExportPage } from '../src/page.js';
import { startServer } from '../src/server.js';
import { authoritativeMap, clearStatus, createSession, updateSession, loadReview, loadSession, loadStatus, paths, withOfflineReview, readServerInfo, saveReview, updateStatus, updateVerdicts, writeJson } from '../src/session.js';
import { applyReviewOp, finishedFeedback, formatFeedback, markDelivered, outlineOf, pendingDelivery } from '../src/shared.js';
import { claimHash, claimsOf, emptySecondReading, VERDICTS } from '../src/verdicts.js';

// A reader that closes the pipe early (`patchtour … | head`) is not an error.
process.stdout.on('error', (err) => { if (err.code === 'EPIPE') process.exit(0); throw err; });

const SELF = fileURLToPath(import.meta.url);
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const HELP = `patchtour ${pkg.version}: review a code change goal by goal, down to the diff

Usage:
  patchtour update <session> [--base <ref>] [--head <ref>] [--repo <dir>] [--json]
        Advance the existing review after applying fixes.
  patchtour new [--base <ref>] [--head <ref>] [--repo <dir>] [--dir <session>]
        Capture the change and create a session. Without --head, the working tree
        (including uncommitted and untracked files) is compared with the base. Also stores
        the full text of changed files (up to 256 KiB per side).
  patchtour guide                 Print the map.json reference for the authoring agent
  patchtour check <session> [--json]
        Validate map.json against the diff (exit 1 on errors); report optional verdicts
        and live recipe availability; warn about jargon, stale verdicts or missing code.
  patchtour code <session>
        (Re)build surrounding code from the recorded commits and worktree patch.
        Writes only the session's code.json; reports files that must use diff hunks.
  patchtour brief <session> [--json]
        Print just the claims, linked code and captures for an independent second reader.
  patchtour verdict <session> <ref> <confirmed|disputed|unclear> "<note>" [--by "<name>"] [--claim-hash <hash>]
        The second reader records or replaces a verdict in verdicts.json, not map.json.
        Refs: finding:<id> or row:<intent-id>/<number> (first row is 1). --claim-hash
        checks that the claim still matches the brief. Default --by is "second reader".
  patchtour verdict <session> --clear
        Remove all second-reader verdicts.
  patchtour show <session> <ref>  Print the diff lines a ref resolves to
  patchtour open <session> [--port <n>] [--depth plain|code] [--no-open] [--no-wait] [--enriching <phases>] [--timeout <seconds>] [--force]
        Start the review server in the background, open the browser, then listen for
        feedback (same as wait). The reviewer's page shows whether an agent is listening.
        Pass --enriching captures,second-agent to open early while those stream in live.
        Set PATCHTOUR_NO_OPEN=1 to keep the browser closed (remote shells, tests).
  patchtour status <session> [start <phase> [message] | done <phase> | clear]
        Show or update non-blocking live enrichment status (e.g. captures, second-agent)
        while the review is already open in the browser.
  patchtour wait <session> [--timeout <seconds>] [--follow-up]
        Block until the reviewer sends feedback; print it. Exit 3 if nothing arrived yet:
        run it again to keep listening. With --follow-up, stay connected after a finish
        until the reviewer replies, continues reviewing, ends follow-up, or closes the page.
  patchtour reply <session> <comment-id> [text | -]
        Answer a reviewer comment (markdown; "-" or no text reads stdin)
  patchtour trees <session> [--fresh]
        Materialise the code before and after the change under the session directory
        (base commit from git archive, then the captured patch applied). Prints their paths.
  patchtour live <session> --start "<command>" [--before-start "<command>"] [--cwd <subdir>]
        [--data <seed file>] [--ready <path>] [--label <text>] [--no-test]
        Register a local app for both trees. Use {port} and, with --data, {data}.
        Tests both apps once, then stops them. The review starts them on demand.
  patchtour run <session> <id> [--cwd <dir>] [--timeout <s>] [--env K=V ...] [--only before|after] -- <command...>
        Run the same command in both trees and store what each printed, its exit code and
        duration as evidence (media/<id>.json). One argument after -- runs through sh.
  patchtour attach <session> <id> [--before <image>] [--after <image>] [--label <text>] [--look x,y,w,h]
        Store screenshots you took of the old and the new code (png, jpeg, webp). Ids such
        as list@desktop and list@phone are one screen at two widths.
  patchtour demo <session> <id> --from <dir> [--label <text>]
        Import or replace a step-by-step capture (steps.json): image frames with optional
        recordings, or a text trace with optional before.log and after.log transcripts.
        Image ids like invoice@phone group with invoice for switching viewport sizes.
  patchtour export <session> [-o <file.html>]
        Write a self-contained HTML file with stored code, verdicts, demo frames and traces.
        Includes recordings only if the HTML fits in 8 MiB. Feedback uses the clipboard.
  patchtour stop <session>        Stop the review server
`;

function parseArgs(argv, valueFlags) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-' || !arg.startsWith('-')) { rest.push(arg); continue; }
    const name = arg.replace(/^--?/, '');
    if (valueFlags.includes(name)) {
      if (i + 1 >= argv.length) fail(`${arg} needs a value`);
      flags[name] = argv[++i];
    } else flags[name] = true;
  }
  return { flags, rest };
}

function fail(message, code = 1) {
  process.stderr.write(`patchtour: ${message}\n`);
  process.exit(code);
}

function need(value, what) {
  if (!value) fail(`missing ${what}\n\n${HELP}`, 2);
  return value;
}

function request(info, method, route, body, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    // Older review servers remain reachable when the CLI is upgraded mid-session.
    const headers = { 'x-patchtour-generation': info.generation, 'x-changemap-generation': info.generation };
    if (data) Object.assign(headers, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) });
    const req = http.request(
      { host: '127.0.0.1', port: info.port, path: route, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            if (res.statusCode >= 400) reject(new Error(parsed.error ?? `HTTP ${res.statusCode}`)); else resolve(parsed);
          } catch (err) { reject(err); }
        });
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timed out')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function printProblems(a, stream = process.stdout) {
  for (const e of a.errors) stream.write(`error    ${e.where}: ${e.message}\n`);
  for (const n of a.info ?? []) stream.write(`info     ${n.where}: ${n.message}\n`);
  for (const w of a.warnings) stream.write(`warning  ${w.where}: ${w.message}\n`);
}

function checkSession(dir) {
  const session = loadSession(dir);
  if (session.mapError) return { session, a: { errors: [{ where: 'map.json', message: session.mapError }], warnings: session.codeProblems, elements: [], intents: [], findings: [], secondReading: emptySecondReading() } };
  return { session, a: analyze(session.map, session.files, session) };
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* the URL is printed anyway */ }
}

// Block until the reviewer sends something. Returns the exit code: 0 delivered, 3 nothing yet.
async function listen(session, timeoutFlag, { followUp = false } = {}) {
  const timeout = Math.max(1, Number(timeoutFlag ?? 540));
  const again = `patchtour wait ${session.paths.dir}${followUp ? ' --follow-up' : ''}`;
  const info = await readServerInfo(session.paths);
  if (info) {
    const res = await request(info, 'GET', `/api/wait?timeout=${timeout}${followUp ? '&followUp=1' : ''}`, undefined, (timeout + 30) * 1000);
    if (res.status === 'delivered') {
      const msg = res.reason === 'closed'
        ? 'The review is finished and the reviewer ended follow-up.\n'
        : res.reason === 'page-closed'
          ? 'The review is finished and the page closed with no further follow-ups.\n'
          : 'The review is finished and all feedback was already delivered.\n';
      process.stdout.write(msg);
      return 0;
    }
    if (res.status === 'pending') {
      process.stdout.write(`Nothing yet: the reviewer is still reading${followUp ? ' your answers' : ''}. Keep listening: run \`${again}\` now, and repeat until the review is finished${followUp ? ' or closed' : ''}.\n`);
      return 3;
    }
    process.stdout.write(`${res.text}\n`);
    return 0;
  }
  // No server: deliver whatever was sent before it stopped.
  return withOfflineReview(session.paths, () => {
    const review = loadReview(session.paths);
    const delivery = pendingDelivery(review);
    if (!delivery) {
      process.stdout.write(review.finishedAt
        ? 'The review is finished and all feedback was already delivered.\n'
        : `The review server is not running and nothing is waiting. Start it with \`patchtour open ${session.paths.dir}\`.\n`);
      return review.finishedAt ? 0 : 3;
    }
    let text = finishedFeedback(delivery, JSON.parse(fs.readFileSync(session.paths.skeleton)).round ?? 1);
    if (text == null) {
      const current = loadSession(session.paths.dir);
      const analysis = analyze(current.map, current.files, current);
      if (!review.finishedAt && authoritativeMap(current, analysis)) reconcileMap(review, analysis, current.files, current.skeleton.round ?? 1);
      text = formatFeedback(review, delivery, outlineOf(buildView(current, 'serve', analysis)), current.paths.dir);
    }
    markDelivered(review, delivery);
    saveReview(session.paths, review);
    process.stdout.write(`${text}\n`);
    return 0;
  });
}

const commands = {
  new(argv) {
    const { flags } = parseArgs(argv, ['base', 'head', 'repo', 'dir']);
    const { paths: p, skeleton, code } = createSession({ repo: flags.repo ?? process.cwd(), base: flags.base, head: flags.head, dir: flags.dir });
    const out = {
      session: p.dir,
      write: p.map,
      read: { diff: p.patch, skeleton: p.skeleton },
      base: skeleton.base,
      head: skeleton.head ?? `${skeleton.branch} + working tree`,
      commits: skeleton.commits.length,
      code,
      files: skeleton.files.map((f) => ({ path: f.path, status: f.status, additions: f.additions, deletions: f.deletions, hunks: f.hunks.length })),
      next: 'Read the diff and the code, write map.json (format: `patchtour guide`), then run `patchtour check <session>`.',
    };
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  },

  update(argv) {
    const { flags, rest } = parseArgs(argv, ['base', 'head', 'repo']);
    const { paths: p, round, delta, previousCaptures } = updateSession(need(rest[0], 'session directory'), flags);
    const review = loadReview(p);
    const kept = Object.keys(review.understood).length;
    const recheck = Object.values(review.recheck).filter(r => r === round).length;
    const { files, goals } = delta;
    if (flags.json) return console.log(JSON.stringify({ session: p.dir, round, delta, kept, recheck, previousCaptures }, null, 2));
    if (previousCaptures.length) console.log(`Recorded proof from an earlier round: ${previousCaptures.join(', ')}. Recheck or recapture it against round ${round}.`);
    console.log(`Round ${round} captured. Files: ${files.changed.length} changed, ${files.added.length} added, ${files.removed.length} removed, ${files.unchanged.length} unchanged, ${delta.uncomparedFiles.length} could not be compared.
Goals: ${goals.updated.length} updated, ${goals.added.length} added, ${goals.unchanged.length} unchanged, ${delta.uncomparedGoals.length} not compared.
Problems: ${delta.changedFindings.length} changed, ${delta.findings.added.length} added, ${delta.findings.resolved.length} resolved, ${delta.uncomparedFindings.length} not compared.
Checked steps: ${kept} kept, ${recheck} marked for re-check.
Update map.json, run patchtour check "${p.dir}", then resume patchtour wait "${p.dir}".`);
  },

  guide() {
    process.stdout.write(fs.readFileSync(new URL('../docs/guide.md', import.meta.url), 'utf8'));
  },

  check(argv) {
    const { flags, rest } = parseArgs(argv, []);
    const { session, a } = checkSession(need(rest[0], 'session directory'));
    const liveFile = readLive(session.paths.live);
    const live = Boolean(liveFile.recipe || liveFile.error);
    if (liveFile.error) a.warnings.push({ where: 'live.json', message: liveFile.error });
    if (flags.json) process.stdout.write(`${JSON.stringify({ ok: !a.errors.length, errors: a.errors, warnings: a.warnings, info: a.info ?? [], secondReading: a.secondReading, live }, null, 2)}\n`);
    else {
      printProblems(a);
      const components = a.elements.filter((e) => e.type === 'component');
      const numbered = a.intents.filter((x) => !x.housekeeping).length;
      const changes = a.intents.reduce((n, x) => n + x.changes.length, 0);
      const housekeeping = a.intents.length > numbered ? ' + housekeeping' : '';
      const stops = a.tour?.length ? `, ${a.tour.length} tour stops` : '';
      process.stdout.write(`${a.errors.length ? 'FAILED' : 'ok'}: ${numbered} intents${housekeeping}, ${changes} changes, ${components.length} components, ${a.findings.length} findings${stops}; ${a.errors.length} error(s), ${a.warnings.length} warning(s)\n`);
      for (const [kind, c] of Object.entries(a.secondReading)) {
        process.stdout.write(`Second reader (${kind}): ${c.confirmed} confirmed, ${c.disputed} disputed, ${c.unclear} unclear, ${c.stale} stale, ${c.unchecked} unchecked\n`);
      }
    }
    if (!flags.json) process.stdout.write(`Live recipe: ${liveFile.recipe ? 'registered' : live ? 'invalid' : 'not registered'}\n`);
    process.exitCode = a.errors.length ? 1 : 0;
  },

  brief(argv) {
    const { flags, rest } = parseArgs(argv, []);
    const { session, a } = checkSession(need(rest[0], 'session directory'));
    if (rest.length !== 1 || Object.keys(flags).some((flag) => flag !== 'json')) fail('usage: patchtour brief <session> [--json]', 2);
    if (!session.map || typeof session.map !== 'object' || Array.isArray(session.map)) fail(session.mapError || 'map.json must be a JSON object');
    // The author writes the summary after this step. Only the claims need to exist now.
    const brief = buildBrief(session, a);
    process.stdout.write(flags.json ? `${JSON.stringify(brief, null, 2)}\n` : formatBrief(brief));
  },

  verdict(argv) {
    const { flags, rest } = parseArgs(argv, ['by', 'claim-hash']);
    const dir = need(rest[0], 'session directory');
    const [ref, verdict, note] = rest.slice(1);
    if (flags.clear) {
      if (rest.length !== 1 || Object.keys(flags).length !== 1) fail('--clear cannot be combined with a verdict or other options', 2);
      const session = loadSession(dir);
      fs.rmSync(session.paths.verdicts, { force: true });
      process.stdout.write('Cleared second-reader verdicts.\n');
      return;
    }
    if (rest.length !== 4 || Object.keys(flags).some((flag) => !['by', 'claim-hash'].includes(flag))) {
      fail('usage: patchtour verdict <session> <ref> <confirmed|disputed|unclear> "<note>" [--by "<name>"] [--claim-hash <hash>]', 2);
    }
    if (!VERDICTS.includes(verdict)) fail(`verdict must be ${VERDICTS.join(', ')}`, 2);
    if (!note.trim()) fail('the verdict note is empty', 2);
    const by = (flags.by ?? 'second reader').trim();
    if (!by) fail('the --by label is empty', 2);
    const { session, a } = checkSession(dir);
    if (session.mapError) fail(session.mapError);
    if (session.verdictProblem) fail(session.verdictProblem);
    const claim = claimsOf(a).get(ref);
    if (!claim) fail(`unknown claim ref "${ref}"; see \`patchtour brief <session>\``, 2);
    const hash = claimHash(claim);
    if (flags['claim-hash'] !== undefined && flags['claim-hash'] !== hash) fail(`the claim ${ref} does not match the brief; read a fresh brief before recording a verdict`);
    updateVerdicts(session.paths, (current) => ({ ...current, [ref]: { verdict, note: note.trim(), by, at: new Date().toISOString(), hash } }));
    process.stdout.write(`Recorded ${verdict} for ${ref}.\n`);
  },

  show(argv) {
    const { rest } = parseArgs(argv, []);
    const session = loadSession(need(rest[0], 'session directory'));
    const res = resolveRef(need(rest[1], 'ref'), session.files);
    if (res.error) fail(res.error);
    const file = session.files[res.file];
    if (!res.runs.length) process.stdout.write(`${file.path}: ${file.binary ? 'binary file' : file.status}, no text diff\n`);
    for (const run of res.runs) {
      process.stdout.write(`--- ${file.path} #${run.hunk + 1}\n`);
      for (let r = run.from; r <= run.to; r++) {
        const [type, oldNo, newNo, text] = file.hunks[run.hunk].rows[r];
        const sign = type === 'add' ? '+' : type === 'del' ? '-' : ' ';
        process.stdout.write(`${String(oldNo ?? '').padStart(5)} ${String(newNo ?? '').padStart(5)} ${sign} ${text}\n`);
      }
    }
  },

  async open(argv) {
    const { flags, rest } = parseArgs(argv, ['port', 'timeout', 'depth', 'enriching']);
    const dir = need(rest[0], 'session directory');
    const { session, a } = checkSession(dir);
    if (a.errors.length && !flags.force) {
      printProblems(a, process.stderr);
      fail('map.json has errors; fix them (or pass --force to open anyway)');
    }
    if (flags.enriching) {
      const phases = flags.enriching.split(',').map((s) => s.trim()).filter(Boolean);
      if (!phases.length) fail('--enriching needs at least one phase (e.g. captures,second-agent)', 2);
      const startedAt = new Date().toISOString();
      updateStatus(session.paths, (current) => {
        const next = { ...current };
        for (const phase of phases) next[phase] = { ...(next[phase] ?? {}), startedAt: next[phase]?.startedAt ?? startedAt };
        return next;
      });
    }
    let info = await readServerInfo(session.paths);
    if (!info) {
      const log = fs.openSync(session.paths.log, 'a');
      const child = spawn(process.execPath, [SELF, 'serve', session.paths.dir, '--port', String(flags.port ?? 0)], { detached: true, stdio: ['ignore', log, log] });
      child.unref();
      for (let i = 0; i < 50 && !info; i++) {
        await new Promise((r) => setTimeout(r, 100));
        info = await readServerInfo(session.paths);
      }
      if (!info) fail(`the review server did not start; see ${session.paths.log}`);
    }
    if (flags.depth && !['plain', 'code'].includes(flags.depth)) fail('--depth is plain or code');
    if (!flags['no-open'] && !process.env.PATCHTOUR_NO_OPEN) openBrowser(flags.depth ? `${info.url}#/?depth=${flags.depth}` : info.url);
    process.stdout.write(`Review open at ${info.url}\n`);
    if (flags['no-wait']) {
      process.stdout.write(`Nobody is listening yet. Run \`patchtour wait ${session.paths.dir}\` to receive the reviewer's feedback.\n`);
      return;
    }
    // Listening is part of opening: the reviewer's comments have nowhere to go otherwise.
    process.exitCode = await listen(session, flags.timeout);
  },

  status(argv) {
    const { flags, rest } = parseArgs(argv, []);
    const dir = need(rest[0], 'session directory');
    const session = loadSession(dir);
    const [action, phase, ...msgParts] = rest.slice(1);
    let active;
    if (!action) {
      active = loadStatus(session.paths);
    } else if (action === 'clear') {
      active = clearStatus(session.paths);
    } else if (action === 'start') {
      const id = need(phase, 'phase name').trim();
      const message = msgParts.join(' ').trim();
      active = updateStatus(session.paths, (current) => ({
        ...current,
        [id]: { startedAt: new Date().toISOString(), ...(message ? { message } : {}) },
      }));
    } else if (action === 'done') {
      const id = need(phase, 'phase name').trim();
      active = updateStatus(session.paths, (current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    } else {
      fail('usage: patchtour status <session> [start <phase> [message] | done <phase> | clear]', 2);
    }
    if (flags.json) process.stdout.write(`${JSON.stringify({ enriching: active }, null, 2)}\n`);
    else if (!active.length) process.stdout.write('No active enrichment.\n');
    else process.stdout.write(`${active.map((e) => `${e.phase}${e.message ? `: ${e.message}` : ''}`).join('\n')}\n`);
  },

  // Foreground server; `open` runs this detached.
  async serve(argv) {
    const { flags, rest } = parseArgs(argv, ['port']);
    const dir = need(rest[0], 'session directory');
    loadSession(dir);
    const log = (m) => process.stdout.write(`${new Date().toISOString()} ${m}\n`);
    const { shutdown } = await startServer(dir, { port: Number(flags.port ?? 0), log,
      ...(process.env.PATCHTOUR_LIVE_IDLE_MS ? { liveIdleMs: Number(process.env.PATCHTOUR_LIVE_IDLE_MS) } : {}) });
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.once(signal, () => { void shutdown(); });
  },

  async wait(argv) {
    const { flags, rest } = parseArgs(argv, ['timeout']);
    const session = loadSession(need(rest[0], 'session directory'));
    process.exitCode = await listen(session, flags.timeout, { followUp: Boolean(flags['follow-up']) });
  },

  async reply(argv) {
    const { rest } = parseArgs(argv, []);
    const dir = need(rest[0], 'session directory');
    const id = need(rest[1], 'comment id');
    let text = rest.slice(2).join(' ');
    if (!text || text === '-') text = fs.readFileSync(0, 'utf8');
    if (!text.trim()) fail('the reply is empty');
    const p = paths(dir);
    const info = await readServerInfo(p);
    if (info) await request(info, 'POST', '/api/reply', { id, text });
    else withOfflineReview(p, () => {
      const review = loadReview(p);
      applyReviewOp(review, { type: 'reply', id, text });
      saveReview(p, review);
    });
    process.stdout.write(`replied to ${id}\n`);
  },

  code(argv) {
    if (argv.length !== 1 || argv[0].startsWith('-')) fail('usage: patchtour code <session>', 2);
    const result = captureCode(argv[0]);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  },

  trees(argv) {
    const { flags, rest } = parseArgs(argv, []);
    const trees = ensureTrees(need(rest[0], 'session directory'), { fresh: Boolean(flags.fresh) });
    process.stdout.write(`${JSON.stringify({ before: trees.before, after: trees.after }, null, 2)}\n`);
  },

  async live(argv) {
    const values = ['start', 'before-start', 'cwd', 'data', 'ready', 'label'];
    const { flags, rest } = parseArgs(argv, values);
    const dir = need(rest[0], 'session directory');
    if (rest.length !== 1 || Object.keys(flags).some((flag) => !values.includes(flag) && flag !== 'no-test')) fail('see `patchtour help` for live recipe options', 2);
    const recipe = validateLive({ version: 1, start: flags.start, beforeStart: flags['before-start'], cwd: flags.cwd, data: flags.data, ready: flags.ready, label: flags.label });
    if (flags['no-test']) liveTrees(dir, recipe);
    else {
      const apps = liveManager({ dir, recipe: () => recipe, proxies: false });
      const result = await apps.start();
      await apps.stop();
      if (result.state !== 'running') throw new Error([result.error, ...Object.entries(result.output ?? {}).filter(([, text]) => text).map(([side, text]) => `${side}:\n${text}`)].join('\n') || 'live self-test did not start');
      process.stdout.write(`Before: ${result.urls.before}${recipe.ready} answered\nNow: ${result.urls.after}${recipe.ready} answered\nBoth stopped after the self-test.\n`);
    }
    writeJson(paths(dir).live, recipe);
    process.stdout.write(`Registered ${paths(dir).live}\n`);
  },

  async run(argv) {
    const cut = argv.indexOf('--');
    if (cut < 0) fail('give the command after --, for example: patchtour run <session> tests -- npm test', 2);
    const own = argv.slice(0, cut);
    const command = argv.slice(cut + 1);
    const env = {};
    const keep = [];
    for (let i = 0; i < own.length; i++) {
      if (own[i] !== '--env') { keep.push(own[i]); continue; }
      const pair = own[++i];
      const at = pair ? pair.indexOf('=') : -1;
      if (at < 1) fail('--env takes NAME=value', 2);
      env[pair.slice(0, at)] = pair.slice(at + 1);
    }
    const { flags, rest } = parseArgs(keep, ['cwd', 'timeout', 'only']);
    const dir = need(rest[0], 'session directory');
    const id = need(rest[1], 'run id');
    const { file, capture } = await captureRun(dir, id, {
      argv: command, cwd: flags.cwd ?? '.', timeout: flags.timeout ?? 60, env, only: flags.only ?? null, fresh: Boolean(flags.fresh),
      log: (m) => process.stderr.write(`patchtour: ${m}\n`),
    });
    const side = (x) => (x ? { exit: x.exit, ...(x.signal ? { signal: x.signal } : {}), ...(x.timedOut ? { timedOut: true } : {}), seconds: Math.round(x.ms / 100) / 10, lines: x.lines } : null);
    process.stdout.write(`${JSON.stringify({ id, file, before: side(capture.before), after: side(capture.after) }, null, 2)}\n`);
  },

  attach(argv) {
    const { flags, rest } = parseArgs(argv, ['before', 'after', 'label', 'look']);
    const dir = need(rest[0], 'session directory');
    const id = need(rest[1], 'screenshot id');
    const { file, shot } = attachShots(dir, id, { before: flags.before ?? null, after: flags.after ?? null, label: flags.label ?? null, look: flags.look ?? null });
    const side = (x) => (x ? `${x.width}x${x.height} ${x.type}` : null);
    process.stdout.write(`${JSON.stringify({ id, file, group: shot.group, before: side(shot.before), after: side(shot.after) }, null, 2)}\n`);
  },

  demo(argv) {
    const { flags, rest } = parseArgs(argv, ['from', 'label']);
    if (rest.length !== 2 || !flags.from || Object.keys(flags).some((flag) => !['from', 'label'].includes(flag))) {
      fail('usage: patchtour demo <session> <id> --from <dir> [--label <text>]', 2);
    }
    const [dir, id] = rest;
    const { file, demo, warnings = [] } = importDemo(dir, id, { from: flags.from, label: flags.label });
    for (const { where, message } of warnings) process.stderr.write(`note     ${where}: ${message}\n`);
    process.stdout.write(`${JSON.stringify({ id, file, group: demo.group, steps: demo.steps.length }, null, 2)}\n`);
  },

  export(argv) {
    const { flags, rest } = parseArgs(argv, ['o', 'output']);
    const session = loadSession(need(rest[0], 'session directory'));
    const review = loadReview(session.paths);
    const analysis = analyze(session.map, session.files, session);
    reconcileMap(review, analysis, session.files, session.skeleton.round ?? 1);
    const view = buildView({ ...session, review }, 'static', analysis);
    if (view.problems.errors.length && !flags.force) {
      printProblems(view.problems, process.stderr);
      fail('map.json has errors; fix them (or pass --force to export anyway)');
    }
    const out = path.resolve(flags.o ?? flags.output ?? path.join(session.paths.dir, 'patchtour.html'));
    fs.writeFileSync(out, buildExportPage({ data: { data: view, review }, title: `${view.meta.title} · patchtour` }));
    process.stdout.write(`${out}\n`);
  },

  async stop(argv) {
    const { rest } = parseArgs(argv, []);
    const p = paths(need(rest[0], 'session directory'));
    const info = await readServerInfo(p);
    if (!info) { process.stdout.write('no review server is running for this session\n'); return; }
    await request(info, 'POST', '/api/stop', { generation: info.generation });
    process.stdout.write('stopped\n');
  },
};

const [command, ...argv] = process.argv.slice(2);
if (!command || command === 'help' || command === '--help' || command === '-h') {
  process.stdout.write(HELP);
} else if (command === '--version' || command === '-V') {
  process.stdout.write(`${pkg.version}\n`);
} else if (!Object.hasOwn(commands, command)) {
  fail(`unknown command "${command}"\n\n${HELP}`, 2);
} else {
  try {
    await commands[command](argv);
  } catch (err) {
    fail(err.message);
  }
}
