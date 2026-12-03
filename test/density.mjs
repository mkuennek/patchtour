// Browser regression check. Deliberately not part of npm test.
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify, parseArgs } from 'node:util';
import { reviewSections } from '../src/shared.js';
import { startServer } from '../src/server.js';

const exec = promisify(execFile);
const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  all: { type: 'boolean' }, session: { type: 'string', default: `patchtour-density-${process.pid}` },
  scratch: { type: 'string', default: tmpdir() }, port: { type: 'string', default: '0' }, 'keep-browser': { type: 'boolean' },
} });
const root = positionals.length ? path.resolve(positionals[0]) : fileURLToPath(new URL('../eval/blind-study/', import.meta.url));
// Both bundled cases have a goal and a finding to exercise in each view.
const defaultSamples = ['06', '09'];
// Words and controls a first screen may show. Plain is goals first: the summary is one column of
// goals with Before and Now (no problem card, no sizes); a goal page carries its own problems,
// so it holds more words than a problem's focused view, which adds one link back to its goal.
// Layer 3 is two panes, a unified file sidebar (with a part filter) and the Diff by default:
// most of its words are the removed and added code lines and most of its controls the line-number
// links. A problem's code (`code`) and a goal's, its remaining code's or the routine edits'
// (`codeGoal`) each have a budget of their own.
const budget = { overview: [360, 18], problem: [220, 18], goal: [300, 20], code: [520, 60], codeGoal: [600, 78] };
const categories = Object.keys(budget);
const browser = async (...args) => (await exec('agent-browser', ['--session', values.session, ...args], { timeout: 35_000 })).stdout.trim();

// Same counting rules as words.js: count each text node with a visible rectangle,
// accounting for clipping ancestors, and each rendered viewport-intersecting control.
// Intra-line <mark class="diff-word"> wrappers highlight changed sub-tokens inside an
// existing word without adding visible words, so do not double-count across their edges.
const measure = `(() => {
  const vh = innerHeight, vw = innerWidth; let words = 0;
  let prevLine = null, prevMark = false, prevEndWs = true;
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const raw = n.nodeValue, t = raw.trim();
    if (!t) { if (raw.length) { prevLine = null; prevMark = false; prevEndWs = true; } continue; }
    const el = n.parentElement; if (!el || el.closest('[hidden], script, style')) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    const r = document.createRange(); r.selectNodeContents(n); let vis = false;
    for (const b of r.getClientRects()) if (b.width > 1 && b.height > 1 && b.bottom > 0 && b.top < vh && b.right > 0 && b.left < vw) { vis = true; break; }
    if (!vis) { prevLine = null; prevMark = false; prevEndWs = true; continue; }
    let a = el, clipped = false; const rr = r.getBoundingClientRect();
    for (; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (/(auto|scroll|hidden)/.test(s.overflowY + s.overflowX)) { const p = a.getBoundingClientRect(); if (rr.bottom <= p.top || rr.top >= p.bottom || rr.right <= p.left || rr.left >= p.right) { clipped = true; break; } } }
    if (!clipped) {
      const line = el.closest('td.code');
      const isMark = !!el.closest('mark.diff-word');
      const glued = line && line === prevLine && (isMark || prevMark) && !prevEndWs && !/^\\s/.test(raw);
      words += t.split(/\\s+/).length - (glued ? 1 : 0);
      prevLine = line; prevMark = isMark; prevEndWs = /\\s$/.test(raw);
    } else { prevLine = null; prevMark = false; prevEndWs = true; }
  }
  const controls = [...document.querySelectorAll('a, button, select, [role=button]')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.bottom > 0 && b.top < vh && getComputedStyle(e).visibility !== 'hidden'; }).length;
  if (vw !== 1440 || vh !== 900) throw new Error('Wrong viewport: ' + vw + ' × ' + vh);
  return { words, controls };
})()`;
const encoded = Buffer.from(measure).toString('base64');

async function screen(url, depth, step) {
  const hash = `#/${step ? `review/${encodeURIComponent(step.id)}` : ''}?depth=${depth}`;
  await browser('open', url + hash);
  await browser('wait', '--fn', `location.hash === ${JSON.stringify(hash)} && document.querySelector('#app')?.dataset.depth === '${depth}' && document.querySelector('main')?.dataset.step === ${JSON.stringify(step?.id ?? 'overview')} && document.fonts.status === 'loaded'`);
  return JSON.parse(await browser('eval', '-b', encoded));
}

async function copySample(source, destination) {
  // Copy what the review server reads, without importing prior feedback or server state.
  await mkdir(destination);
  for (const file of ['skeleton.json', 'diff.patch', 'map.json', 'rounds.json', 'code.json', 'verdicts.json', 'media']) {
    try { await cp(path.join(source, file), path.join(destination, file), { recursive: true }); }
    catch (error) { if (error.code !== 'ENOENT' || file === 'map.json') throw error; }
  }
}

const samples = [];
for (const entry of await readdir(root, { withFileTypes: true })) {
  if (!positionals.length && !defaultSamples.includes(entry.name)) continue;
  if (entry.isDirectory() && await stat(path.join(root, entry.name, 'map.json')).then((s) => s.isFile(), () => false)) samples.push(entry.name);
}
if (!positionals.length && samples.length !== defaultSamples.length) throw new Error(`Expected the bundled review samples in ${root}`);
if (await stat(path.join(root, 'map.json')).then((s) => s.isFile(), () => false)) samples.push('');
if (!samples.length) throw new Error(`No review samples found in ${root}`);

const work = await mkdtemp(path.join(path.resolve(values.scratch), 'density-'));
const rows = [], failures = [], walks = [];
const format = ({ words, controls }) => `${words} / ${controls}`;
try {
  await browser('set', 'viewport', '1440', '900');
  await browser('set', 'media', 'light');
  for (const sample of samples.sort()) {
    const name = sample || path.basename(root), dir = path.join(work, name);
    await copySample(path.join(root, sample), dir);
    const { info, shutdown } = await startServer(dir, { port: Number(values.port) });
    try {
      const { data, review } = await (await fetch(info.url + 'api/data')).json();
      // Code's queue lists every goal and problem as a step. Plain's queue walks the goals only:
      // a problem opens from its goal's page into its own focused view, at the same address.
      const { essential, optional } = reviewSections(data, review.dismissed, 'code');
      const plainGoals = reviewSections(data, review.dismissed, 'plain').essential.filter((s) => s.kind === 'behaviour');
      const problems = essential.filter((s) => s.kind === 'finding');
      const firstProblem = problems[0];
      const firstGoal = plainGoals[0];
      if (!firstProblem || !firstGoal) throw new Error(`${name}: a sample needs a problem and a goal step`);
      const check = async (kind, depth, step) => {
        const result = await screen(info.url, depth, step);
        if (kind && (result.words > budget[kind][0] || result.controls > budget[kind][1])) {
          failures.push(`${name}, ${depth} ${step?.id ?? 'overview'}: ${format(result)} (limit ${budget[kind].join(' / ')})`);
        }
        return result;
      };
      // A caller can supply an existing browser session; start from the default disclosures.
      await screen(info.url, 'plain');
      await browser('eval', 'sessionStorage.clear()');
      await browser('reload');
      const first = {
        overview: await check('overview', 'plain'),
        problem: await check('problem', 'plain', firstProblem),
        goal: await check('goal', 'plain', firstGoal),
        code: await check('code', 'code', firstProblem),
        codeOverview: await check(null, 'code'),
        codeGoal: await check('codeGoal', 'code', firstGoal),
        goalStep: firstGoal, problemStep: firstProblem,
      };
      rows.push([name, ...['overview', 'problem', 'goal', 'code', 'codeOverview', 'codeGoal'].map((kind) => format(first[kind]))]);
      if (values.all) {
        const codeSteps = [...essential, ...optional];
        const max = {};
        const record = (kind, { words, controls }) => {
          if (kind) max[kind] = { words: Math.max(words, max[kind]?.words ?? 0), controls: Math.max(controls, max[kind]?.controls ?? 0) };
        };
        record('overview', first.overview);
        for (const [kind, steps] of [['goal', plainGoals], ['problem', problems]]) {
          for (const step of steps) record(kind, step === first[kind + 'Step'] ? first[kind] : await check(kind, 'plain', step));
        }
        for (const step of codeSteps) {
          const kind = step.kind === 'finding' ? 'code' : 'codeGoal';
          record(kind, step === firstProblem ? first.code : step.id === firstGoal.id ? first.codeGoal : await check(kind, 'code', step));
        }
        walks.push([name, `${plainGoals.length} + ${problems.length}`, codeSteps.length, ...categories.map((kind) => format(max[kind]))]);
      }
    } finally { await shutdown(); }
  }
} finally {
  try { if (!values['keep-browser']) await browser('close'); }
  finally { await rm(work, { recursive: true }); }
}
const print = (head, body) => console.log([head, head.map(() => '---'), ...body].map((r) => `| ${r.join(' | ')} |`).join('\n'));
const header = ['Plain overview', 'Plain problem', 'Plain goal', 'Code problem'];
console.log('First screens (words / controls):');
print(['Sample', ...header, 'Code overview', 'Code goal'], rows);
header.push('Code goal, code or routine edits');
if (walks.length) {
  console.log('\nWalked every Plain goal and problem view and every Code step; maximum words / controls (not necessarily on the same step):');
  print(['Sample', 'Plain goals + problems', 'Code steps', ...header], walks);
}
if (failures.length) {
  console.error(`\nOver budget:\n${failures.join('\n')}`);
  process.exitCode = 1;
}
