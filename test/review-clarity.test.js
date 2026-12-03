import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { analyze, buildAtlas, intentFiles } from '../src/model.js';
import { emptyReview } from '../src/session.js';
import { liveReviewQueue, reviewSections, formatFeedback, outlineOf, reviewDecisions, applyReviewOp, changedAfterFinish, snapshotFinish, restoreReview } from '../src/shared.js';

// The page's own scripts, as serve and export load them, with just enough of a browser around
// them to render steps and switch the reading depth.
function page(data, review) {
  const names = ['shared', 'presentation', 'md', 'highlight', 'map', 'code', 'code-reader', 'demo', 'delta', 'summary-model', 'summary', 'arch-model', 'arch', 'live-sync', 'app'];
  const source = names.map((name) => fs.readFileSync(new URL(`../app/${name}.js`, import.meta.url), 'utf8').replace(/\nboot\(\);\s*$/, '')).join('\n;\n');
  const location = { hash: '' };
  const selectors = [];
  const element = { addEventListener() {}, querySelector: (selector) => { selectors.push(selector); return null; }, querySelectorAll: () => [], dataset: {} };
  const listeners = {};
  const document = { getElementById: (id) => (id === 'app' ? element : null), addEventListener(type, fn) { (listeners[type] ??= []).push(fn); }, activeElement: null, querySelector: () => null, querySelectorAll: () => [] };
  const app = new Function('document', 'window', 'matchMedia', 'location', `var CSS = { escape: String }; var history = { replaceState(_a, _b, hash) { location.hash = hash; }, pushState(_a, _b, hash) { location.hash = hash; } };
${source}
    data = arguments[4]; review = arguments[5]; const selectors = arguments[6]; const listeners = arguments[7]; ui.disclosures = disclosureState(null, 'test');
    // Routing without a browser to paint into: the route and ui state are what is checked.
    const unpainted = (fn) => { const paint = render; render = () => {}; try { return fn(); } finally { render = paint; } };
    op = operation => applyReviewOp(review, operation);
    return {
      banner: d => roundBannerHtml(d, review),
      ui: () => ui, queue: (depth) => queue(depth), setDepth,
      at(id, depth) { ui.depth = depth; ui.route = { id }; return current(); },
      claim(id, depth) { const s = this.at(id, depth); return depth === 'plain' ? plainClaim(s, plainProof(s)) : claimHtml(s, queue()); },
      proof(id, depth) { return plainProof(this.at(id, depth)); },
      contents(depth) { ui.depth = depth; ui.route = { id: queue()[0].id }; return stepsOverlay(queue()); },
      drawer(depth) { ui.depth = depth; ui.drawer = true; ui.route = {}; return drawerHtml(); },
      band(depth) { ui.depth = depth; ui.drawer = false; ui.route = {}; return bandHtml(null, queue(), true); },
      bandAt(id, depth) { const s = this.at(id, depth); ui.drawer = false; return bandHtml(s, queue(), false); },
      footer(id, depth) { const s = this.at(id, depth); return footerHtml(s, queue()); },
      near(id, depth) { const s = this.at(id, depth); const { prev, next } = neighbours(s, queue()); return [prev?.id ?? null, next?.id ?? null]; },
      overview(depth) { ui.depth = depth; ui.route = {}; return overviewHtml(queue()); },
      contentsAt(id, depth) { this.at(id, depth); return stepsOverlay(queue()); },
      recheck(id, depth) { const s = this.at(id, depth); return roundRecheckHtml(s, data.delta, review, true, movedByDismissal(s)); },
      commentHref: (c) => commentHref(c),
      check(id, depth) { this.at(id, depth); toggleChecked(id); },
      arch(scope, depth, mapFile = null) { ui.depth = depth; ui.route = { map: scope, mapFile }; return archHtml(scope); },
      box(id, depth, inside = true) { ui.depth = depth; return levelNodeHtml(elementById(id), { id, inside }, null, { nodes: [], edges: [] }); },
      run(m, depth) { ui.depth = depth; data.media = { [m.id]: m }; return runHtml({ id: 'stop-' + m.id, exhibit: { kind: 'run', id: m.id } }); },
      route(hash, depth) { ui.depth = depth; return parseRoute(hash); },
      go(hash) { location.hash = hash; unpainted(() => onRoute()); return ui; },
      // The whole page as the browser would get it, for the layout's own markup.
      paint(hash) { location.hash = hash; onRoute(); return app.innerHTML; },
      repaint() { render(); return app.innerHTML; },
      peek: (i) => filePeek(i), archWhole: (i) => archWholeStage(i),
      reader: () => evidenceState(current()).reader, selectFile: (i, group) => unpainted(() => selectFile(i, group)), selectPart: (key) => unpainted(() => selectPart(key)), stepPart: (dir) => unpainted(() => stepPart(dir)),
      shown: () => { const e = evidenceState(current()); markShown(e); return e; },
      unopened: () => unopenedFiles(), archMounted: () => archMounted(), shortcut: (key) => sourceShortcut(key), sourceUI: (i) => sourceUI(i),
      // A key pressed on a focused element (target), through the page's own handler.
      press(key, target = {}) { const el = { matches: () => false, closest: () => null, dataset: {}, ...target }; for (const fn of listeners.keydown ?? []) unpainted(() => fn({ key, target: el, preventDefault() {} })); return ui; },
      move(direction) { return unpainted(() => move(direction)); },
      focus(r) { selectors.length = 0; focusAnchor(r); return [...selectors]; },
      archState: () => archState, archPlace: () => archPlace(), archPaneOpen: (pane) => archPaneOpen(pane),
      // The pictures' parts, drawn without a browser.
      structure(d, depth) { ui.depth = depth; resetGraphs(); const html = structureHtml(d); return { html, specs: graphs.slice() }; },
      listed(spec, depth) { ui.depth = depth; const el = { nextElementSibling: {} }; graphList(el, spec); return el.innerHTML; },
      drawnBox(id, mode, depth) { ui.depth = depth; return nodeHtml(elementById(id), { id, inside: true }, mode, null, {}); },
      lanes(id, depth) { ui.depth = depth; return lanesTable(intentById(id).picture); },
      lanesNative(id, depth) { ui.depth = depth; return lanesHtml(intentById(id).picture); },
      hit(stage, id, depth) { this.at(id, depth); return stepHit(stage, 1, 'A stage'); },
      evidence(id, depth) { return evidenceState(this.at(id, depth)); },
      keys: () => keysOverlay(), checkTarget: (id) => checkTarget(current() ?? reviewStep(id)).id,
      toggle: (id) => toggleChecked(id), code(id, depth) { return codeEvidence(evidenceState(this.at(id, depth))); },
      choose(el) { return unpainted(() => chooseClaim(el)); }, routed() { return codeEvidence(evidenceState(current())); }, routedEvidence: () => evidenceState(current()),
    };`);
  const window = { addEventListener() {} };
  return { location, window, element, document, ...app(document, window, () => ({ matches: false }), location, data, review, selectors, listeners) };
}

const flow = { type: 'flow', caption: 'Before and now', before: [{ id: 'one', label: 'First' }], now: [{ id: 'one', label: 'First' }, { id: 'two', label: 'Second', changes: ['main'] }] };
const sample = {
  title: 'A sample change', why: 'Make the sample work.', picture: flow,
  system: { name: 'Sample', containers: [{ id: 'cli', name: 'CLI', components: [{ id: 'main', name: 'Main', status: 'changed', files: ['sample.js', 'other.js', 'config.txt'] }] }] },
  intents: [
    { id: 'main', title: 'Releases try one copy first', before: 'All copies at once', after: 'One copy first',
      changes: [{ id: 'core', title: 'Core logic', refs: ['sample.js:1'] }, { id: 'extra', title: 'Other logic', refs: ['sample.js:2'] }],
      behaviour: [
        { when: 'A staging deploy', before: 'Ran `helm upgrade`', after: 'Runs `kubectl wait`', tested: 'no' },
        { when: 'python -m tool --plan', before: 'No `--plan` flag', after: 'Prints `pending <name>`', tested: 'yes' },
        { when: 'The trial copy fails its checks', before: 'No trial copy', after: 'All copies get the failing version; the job exits 1', tested: 'no', finding: 'one' },
      ] },
    { id: 'solo', title: 'One small fix', before: 'Broken', after: 'Fixed',
      changes: [{ id: 'only', title: 'The fix', refs: ['other.js:1'] }],
      behaviour: [{ when: 'Someone runs it', before: 'It failed', after: 'It works', tested: 'yes' }] },
    { id: 'tidy', title: 'Renamed settings', housekeeping: true,
      changes: [{ id: 'cfg', title: 'Settings file', mechanical: true, refs: ['config.txt'] }],
      behaviour: [{ when: 'An old setting name is used', before: 'It was read', after: 'It is ignored', tested: 'no' }] },
  ],
  findings: [{ id: 'one', title: 'The failing version reaches every copy', severity: 'high', detail: 'The rollback upgrades every copy.', file: 'sample.js', line: 1,
    impact: 'All copies get the failing version.' }],
};
const files = [
  { path: 'sample.js', status: 'added', additions: 2, deletions: 0, lang: 'slash',
    hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 2, rows: [['add', null, 1, 'first();'], ['add', null, 2, 'second();']] }] },
  { path: 'other.js', status: 'added', additions: 1, deletions: 0, lang: 'slash', hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, rows: [['add', null, 1, 'fix();']] }] },
  { path: 'config.txt', status: 'added', additions: 1, deletions: 0, hunks: [{ rows: [['add', null, 1, 'name=value']] }] },
];
function view(map = sample, list = files) {
  const a = analyze(map, list);
  const stepFileRanges = Object.fromEntries(a.intents.flatMap((x) => x.changes.map((c) => [c.key, intentFiles([c], list)])));
  return { ...a, files: list, media: {}, stepFileRanges, meta: { title: sample.title, split: {}, sessionDir: '/sample' }, atlas: buildAtlas(a.intents, a.inventory, a.findings), problems: { errors: [] } };
}

test('a goal\'s code step leaves the queue only when its goal step already shows every remaining change', () => {
  const row = { intent: 'one', row: 0 };
  const goal = { id: 'behaviour-one', kind: 'behaviour', intent: 'one', unpinned: [row], tested: [], opens: [] };
  const code = { id: 'code-one', kind: 'code', intent: 'one', changes: ['one/core'], opens: [] };
  // Dropped: the goal step opens on its one change.
  assert.deepEqual(liveReviewQueue([goal, code], {}, { one: ['one/core'] }).map((s) => s.id), ['behaviour-one']);
  // Kept: a second change is shown nowhere else.
  assert.deepEqual(liveReviewQueue([goal, { ...code, changes: ['one/core', 'one/extra'] }], {}, { one: ['one/core'] }).map((s) => s.id), ['behaviour-one', 'code-one']);
  // Kept: the plan has no goal step to show the code.
  const finding = { id: 'finding-a', kind: 'finding', finding: 'a', rows: [row], opens: [] };
  assert.deepEqual(liveReviewQueue([finding, code], {}, { one: ['one/core'] }).map((s) => s.id), ['finding-a', 'code-one']);
  // A goal whose every case a live problem holds keeps its step: its page lists that problem.
  assert.deepEqual(liveReviewQueue([finding, goal, code], {}, { one: ['one/core'] }).map((s) => s.id), ['finding-a', 'behaviour-one']);
  // Once the problem is dismissed, the case returns to the goal step.
  assert.deepEqual(liveReviewQueue([finding, goal, code], { a: true }, { one: ['one/core'] }).map((s) => s.id), ['behaviour-one']);
  // Kept: without knowing what the goal step shows (the server's queue), nothing is dropped.
  assert.deepEqual(liveReviewQueue([goal, code]).map((s) => s.id), ['behaviour-one', 'code-one']);
  assert.deepEqual(reviewSections([goal, code], {}, 'code', { one: ['one/core'] }).optional, []);
});

test('the housekeeping goal\'s situations and its routine edits are one step', () => {
  const row = { intent: 'tidy', row: 0 };
  const rows = { id: 'behaviour-tidy', kind: 'behaviour', intent: 'tidy', housekeeping: true, unpinned: [row], tested: [], captures: [], opens: [] };
  const house = { id: 'housekeeping', kind: 'housekeeping', intent: 'tidy', groups: [{ intent: 'tidy', changes: ['tidy/cfg'] }], opens: [] };
  assert.deepEqual(liveReviewQueue([rows, house]), [{ ...house, unpinned: [row], tested: [], captures: [], merged: 'behaviour-tidy' }]);
  // Without routine edits the situations keep their own step.
  assert.deepEqual(liveReviewQueue([rows]), [rows]);
});

test('the real queue drops a repeated code step, keeps a needed one and lists housekeeping once', () => {
  const p = page(view(), emptyReview());
  const code = p.queue('code').map((s) => s.id);
  assert.deepEqual(code, ['behaviour-main', 'finding-one', 'behaviour-solo', 'code-main', 'housekeeping']);
  const contents = p.contents('code');
  assert.doesNotMatch(contents, /What else changed ·|The rest of its code ·|Code \d/);
  assert.match(contents, /<span class="step-index">Goal 1<\/span>  <span data-words>Releases try one copy first<\/span>/);
  assert.equal(contents.match(/House&shy;keeping/g)?.length, 1);
  const house = p.claim('housekeeping', 'code');
  assert.match(house, /An old setting name is used/);
  assert.doesNotMatch(house, /safe to skim/, 'not when it has situations');
});

test('the density walk uses the visible queue', () => {
  const data = view();
  const { essential, optional } = reviewSections(data, {}, 'code');
  assert.deepEqual([...essential, ...optional], page(data, emptyReview()).queue('code'));
  assert.deepEqual(optional.map(s => s.id), ['code-main', 'housekeeping']);
});

test('folded decisions retain their original coverage in the page, finish and feedback', () => {
  const data = view(), review = emptyReview(), p = page(data, review);
  review.understood = { 'code-solo': true, 'behaviour-tidy': true };
  assert.match(p.claim('behaviour-solo', 'code'), /Code checked/);
  assert.match(p.claim('housekeeping', 'code'), /Cases checked/);
  const feedback = () => formatFeedback(review, { comments: [], finished: true }, outlineOf(data));
  assert.match(feedback(), /Code checked: "One small fix"/);
  assert.match(feedback(), /Cases checked: "Renamed settings"/);
  assert.match(feedback(), /Review steps visited: 0 of 5/);
  assert.doesNotMatch(feedback(), /Goals the reviewer marked as checked/);
  assert.deepEqual(reviewDecisions(data, review), { fixes: 0, questions: 0, dismissed: 0, checked: 0, goals: 2, more: 0 });
  for (const s of p.queue('code').filter(s => s.merged)) applyReviewOp(review, { type: 'understood', key: s.id, merged: s.merged, value: true });
  assert.deepEqual(reviewDecisions(data, review), { fixes: 0, questions: 0, dismissed: 0, checked: 1, goals: 2, more: 1 });
  assert.match(feedback(), /Goals the reviewer marked as checked: 2 "One small fix"/);
});

test('round banner counts a folded goal at the current depth', () => {
  const review = emptyReview(), p = page(view(), review);
  const d = { round: 2, previousRound: 1, goals: { unchanged: ['solo'], added: [], updated: [] },
    findings: { resolved: [], added: [] }, files: { changed: [], added: [], removed: [] } };
  p.check('behaviour-solo', 'plain');
  assert.match(p.banner(d), /1 checked goal unchanged/);
  p.at('behaviour-solo', 'code');
  assert.doesNotMatch(p.banner(d), /checked goal/);
  p.check('behaviour-solo', 'code');
  assert.match(p.banner(d), /1 checked goal unchanged/);
});

test('a dismissal changes the scope of an existing goal check', () => {
  const data = view(), review = emptyReview(), p = page(data, review);
  p.check('behaviour-main', 'plain');
  const dismiss = value => applyReviewOp(review, { type: 'dismiss', id: 'one', value }, undefined, data.reviewPlan);
  dismiss(true);
  assert.equal(reviewDecisions(data, review).checked, 0);
  dismiss(false);
  assert.equal(reviewDecisions(data, review).checked, 1);
  p.check('behaviour-main', 'plain'); // Undo the narrow approval.
  dismiss(true);
  p.check('behaviour-main', 'plain');
  dismiss(false);
  assert.equal(reviewDecisions(data, review).checked, 0);
  assert.equal(review.scopeReason['behaviour-main'], 'undone');
  dismiss(true);
  assert.equal(reviewDecisions(data, review).checked, 1);
});

test('a case moved into its goal by a dismissal says where it came from, and Plain opens it', () => {
  const data = view(), review = emptyReview(), p = page(data, review);
  p.check('behaviour-main', 'plain');
  const dismiss = value => applyReviewOp(review, { type: 'dismiss', id: 'one', value }, undefined, data.reviewPlan);
  dismiss(true);
  const plain = p.claim('behaviour-main', 'plain');
  assert.match(plain, /data-disclosure="dismissed-case"[^>]*aria-expanded="true"[^>]*><span><span class="when-label">When<\/span> <span data-words>The trial copy fails its checks<\/span> <span class="case-origin">From a dismissed problem<\/span>/);
  assert.match(plain, /<a class="seen-link dismissed-link" href="#\/review\/finding-one\?depth=plain">Read the dismissed problem ›<\/a>/);
  assert.ok(plain.indexOf('dismissed-case') < plain.indexOf('data-disclosure="goal-cases"'), 'it stays in the open, above the folded cases');
  assert.match(plain, /<span>Compare before &amp; after \(2 cases\)<\/span>/, 'every other case waits, whole, behind one disclosure');
  assert.doesNotMatch(plain, /goal-comparison-/, 'no case is folded twice');
  assert.equal(plain.match(/case-origin/g).length, 1, 'only the moved case carries the label');
  const code = p.claim('behaviour-main', 'code');
  assert.match(code, /<a class="seen-link dismissed-link" href="#\/review\/finding-one\?depth=code">From a dismissed problem ›<\/a>/);
  assert.doesNotMatch(code, /High problem ›/, 'no live severity link to a dismissed problem');
  for (const depth of ['plain', 'code']) {
    assert.equal(p.recheck('behaviour-main', depth), '<p class="round-banner">This goal now includes a case from a dismissed problem. Please check the goal again.</p>', depth);
  }
  // Checked only with the dismissed problem's case in it, then the dismissal is undone.
  const later = emptyReview(), q = page(data, later);
  applyReviewOp(later, { type: 'dismiss', id: 'one', value: true }, undefined, data.reviewPlan);
  q.check('behaviour-main', 'plain');
  applyReviewOp(later, { type: 'dismiss', id: 'one', value: false }, undefined, data.reviewPlan);
  assert.equal(q.recheck('behaviour-main', 'plain'), '<p class="round-banner">Restoring a dismissed problem moved its case out of this goal. Please check the goal again.</p>');
  assert.doesNotMatch(q.claim('behaviour-main', 'plain'), /case-origin|dismissed-case/);
  assert.doesNotMatch(q.claim('behaviour-main', 'code'), /The trial copy fails its checks|dismissed-link/, 'restored: the case is its problem\'s again');
});

test('an earlier file owned by another goal preserves the checked code', async () => {
  const { decisionClaims } = await import('../src/delta.js');
  const changed = structuredClone(sample);
  changed.intents[0].changes[0].refs.push('a.txt');
  const list = [{ ...files[2], path: 'a.txt' }, ...files];
  assert.equal(decisionClaims(view(changed, list), list).understood['code-solo'], decisionClaims(view(), files).understood['code-solo']);
});

test('saved file-index approvals migrate from active and set-aside checks', async () => {
  const { decisionClaims, reconcileClaims } = await import('../src/delta.js');
  const claims = decisionClaims(view(), files), id = 'code-solo';
  for (const active of [true, false]) {
    const old = claims.indexedCode[id];
    const review = active ? { understood: { [id]: true }, claims: { understood: { [id]: old } } }
      : { understood: {}, dormant: { understood: { [JSON.stringify([id, old])]: true } } };
    reconcileClaims(review, claims, 2);
    assert.equal(review.understood[id], true);
    assert.equal(review.claims.understood[id], claims.understood[id]);
  }
});

test('a goal whose cases all belong to problems keeps its own step and lists every problem on it', () => {
  const changed = structuredClone(sample);
  changed.intents[0].behaviour = changed.intents[0].behaviour.filter(row => row.finding);
  changed.findings.push({ ...changed.findings[0], id: 'two', title: 'The trial also stops too soon' });
  changed.intents[0].behaviour.push({ ...changed.intents[0].behaviour[0], finding: 'two' });
  const review = emptyReview(), p = page(view(changed), review);
  assert.deepEqual(p.queue('plain').map((s) => s.id), ['behaviour-main', 'behaviour-solo']);
  const html = p.claim('behaviour-main', 'plain');
  assert.match(html, /href="#.review.finding-two/);
  assert.match(html, /href="#.review.finding-one/);
  assert.match(html, /class="goal-problems-panel"/);
  assert.doesNotMatch(html, /class="claim-rows"/, 'no empty list of cases');
  assert.match(html, /Looks good/);
  p.check('behaviour-main', 'plain');
  assert.deepEqual(review.understood, { 'behaviour-main': true });
});

for (const part of ['code', 'behaviour']) test('changing only ' + part + ' preserves the other folded approval', async () => {
  const { decisionClaims, reconcileClaims, snapshotRound, computeDelta, reconcileReviewForRound } = await import('../src/delta.js');
  const changed = structuredClone(sample), list = structuredClone(files);
  if (part === 'code') list[1].hunks[0].rows[0][3] = 'replace();';
  else changed.intents[1].behaviour[0].after = 'Another outcome';
  const review = { understood: { 'behaviour-solo': true, 'code-solo': true }, claims: decisionClaims(view(), files) };
  const archive = snapshotRound(1, { map: sample, files, skeleton: {} });
  const delta = computeDelta(archive, list, changed, review);
  assert.deepEqual(delta.recheckSteps, [part + '-solo']);
  assert.deepEqual(reconcileReviewForRound(review, delta, view().reviewPlan, 2).understood,
    { [(part === 'code' ? 'behaviour' : 'code') + '-solo']: true });
  reconcileClaims(review, decisionClaims(view(changed, list), list), 2);
  assert.deepEqual(review.understood, { [(part === 'code' ? 'behaviour' : 'code') + '-solo']: true });
});

test('a standalone code step\'s approval covers the Before and Now it shows; a folded one stays independent', async () => {
  const { decisionClaims, reconcileClaims } = await import('../src/delta.js');
  // Without cases the goal opens on its own Code step, which shows Before and Now beside Looks good.
  const solo = structuredClone(sample);
  solo.intents[1].behaviour = [];
  assert.ok(page(view(solo), emptyReview()).queue('code').some(s => s.id === 'code-solo' && !s.merged), 'code-solo is a step of its own');
  const changed = structuredClone(solo);
  changed.intents[1].after = 'Fixed differently';
  const claims = decisionClaims(view(solo), files), next = decisionClaims(view(changed), files);
  assert.notEqual(next.understood['code-solo'], claims.understood['code-solo']);
  assert.notEqual(next.indexedCode['code-solo'], claims.indexedCode['code-solo'], 'the file-index form too');
  const review = { understood: { 'code-solo': true }, claims };
  reconcileClaims(review, next, 2);
  assert.deepEqual(review.understood, {});
  assert.equal(review.recheck['code-solo'], 2);
  // Folded beside a behaviour step, the code approval leaves Before and Now to that step.
  const folded = structuredClone(sample);
  folded.intents[1].after = 'Fixed differently';
  const was = decisionClaims(view(), files), now = decisionClaims(view(folded), files);
  assert.equal(now.understood['code-solo'], was.understood['code-solo']);
  assert.notEqual(now.understood['behaviour-solo'], was.understood['behaviour-solo']);
  const kept = { understood: { 'behaviour-solo': true, 'code-solo': true }, claims: was };
  reconcileClaims(kept, now, 2);
  assert.deepEqual(kept.understood, { 'code-solo': true });
});

test('a Plain check covers the situations and a Code check can cover the combined step', () => {
  const data = view(), review = emptyReview(), p = page(data, review);
  p.check('behaviour-solo', 'plain');
  assert.deepEqual(review.understood, { 'behaviour-solo': true });
  assert.equal(reviewDecisions(data, review).checked, 0);
  assert.equal(reviewDecisions(data, review, 'plain').checked, 1);
  assert.match(p.claim('behaviour-solo', 'plain'), /Checked <span/);
  assert.match(p.claim('behaviour-solo', 'code'), /Cases checked/);
  assert.doesNotMatch(p.contents('plain'), /Cases checked/);
  assert.match(p.contents('code'), /Cases checked/);
  p.check('behaviour-solo', 'code');
  assert.deepEqual(review.understood, { 'behaviour-solo': true, 'code-solo': true });
  assert.equal(reviewDecisions(data, review).checked, 1);
  p.check('behaviour-solo', 'plain');
  assert.deepEqual(review.understood, { 'code-solo': true });
});

test('a finished review says so in the band, however much was left unread', () => {
  const review = emptyReview(), p = page(view(), review);
  p.at(p.queue('plain')[0].id, 'plain');
  review.visited = { [p.queue('plain')[0].id]: true };
  assert.match(p.band('code'), /of \d+ steps left<\/span><span class="area-count-short">\d+\/\d+ left</);
  review.finishedAt = '2026-11-20T12:00:00.000Z';
  for (const depth of ['plain', 'code']) {
    const band = p.band(depth);
    assert.match(band, /<span class="area-count done" aria-hidden="true"><span class="area-check">✓<\/span> Finished<\/span>/, depth);
    assert.match(band, /aria-label="Review: The review has [^"]*; you finished this review\./, depth);
    assert.doesNotMatch(band, /to read/, depth);
  }
});

test('unplaceable line comment retains its snippet in the drawer', () => {
  const review = emptyReview();
  review.comments.push({ id: 'c1', kind: 'note', text: 'Why?', replies: [], target: { type: 'line', key: 'line:0:0:1', path: 'sample.js', line: 2, snippet: 'old text' } });
  const drawer = page(view(), review).drawer('plain');
  assert.match(drawer, /<pre>old text<\/pre>/);
  assert.doesNotMatch(drawer, /opens in (?:the c|C)ode/);
});

test('Plain shows the author\'s words, marked technical, instead of blanking a case', () => {
  const p = page(view(), emptyReview());
  const goal = p.claim('behaviour-main', 'plain');
  assert.doesNotMatch(goal, /No plain description was provided|this happens|When a staging/);
  assert.match(goal, /<span class="when-label">When<\/span> <span data-words>A staging deploy<\/span>/);
  assert.match(goal, /<span data-words>Ran helm upgrade<\/span> <span class="technical-note">\(technical wording\)<\/span>/);
  assert.match(goal, /<span class="when-label">When<\/span> <span data-words>python -m tool --plan<\/span> <span class="technical-note">/);
  // Each case says how well it is covered, as Code does.
  assert.match(goal, /<p class="row-trust"><span data-words>No test and no recording: only the agent's word\.<\/span><\/p>/);
  assert.match(goal, /<p class="row-trust"><span data-words>A test covers this\.<\/span><\/p>/);
});

test('a Plain case never shows a fragment: what the author wrote shows whole', () => {
  // The delivery pipeline's staging row, where Plain showed "No health check)".
  const map = structuredClone(sample);
  map.intents[0].behaviour[0] = { when: 'A staging deploy', before: 'Helm upgrade, migrations in a pod, check of the public `/healthz`',
    after: 'Helm upgrade only (migrations ran earlier; no health check)', tested: 'yes' };
  map.intents[0].behaviour[1] = { when: 'The repo\'s 9 test files over 4 shards', before: 'One job ran every test file',
    after: '2 files per shard; `tests/test_store.py` (4 tests) runs in no shard', tested: 'no' };
  const goal = page(view(map), emptyReview()).claim('behaviour-main', 'plain');
  assert.doesNotMatch(goal, /<span data-words>No health check\)|<span data-words>2 files per shard\.</);
  assert.match(goal, /<dt>Now<\/dt><dd><span data-words>Helm upgrade only \(migrations ran earlier; no health check\)<\/span> <span class="technical-note">\(technical wording\)<\/span>/);
  assert.match(goal, /<dt>Before<\/dt><dd><span data-words>Helm upgrade, migrations in a pod, check of the public \/healthz<\/span> <span class="technical-note">/);
  assert.match(goal, /<dt>Now<\/dt><dd><span data-words>2 files per shard; tests\/test_store\.py \(4 tests\) runs in no shard<\/span> <span class="technical-note">/);
});

test('a Plain case leaves out only a pointer to a line: the rest shows whole, marked when technical', () => {
  // The delivery pipeline's rows: a line pointer in brackets goes; a file name and "does not run" stay.
  const map = structuredClone(sample);
  map.intents[0].behaviour[0] = { when: 'A syntax error in a module no test imports (notes_api/server.py)', before: 'The run failed (line 72)',
    after: 'deploy-production does not run; the old pods keep serving', tested: 'yes' };
  map.intents[0].behaviour[1] = { when: 'A deploy to staging (only when `CANARY` is set)', before: 'Up to 8 requests at once (`concurrency`)',
    after: 'Reads `IMAGE_REGISTRY` and `RELEASE_TAG`; the old names are ignored', tested: 'no' };
  // The code review's finding: the bracket is the access prerequisite that makes the claim true.
  map.intents[0].behaviour[2] = { when: 'A customer opens the reports page', before: 'Only admins could download it',
    after: 'Every customer can download the monthly report (requires `reports_admin`).', tested: 'no' };
  const goal = page(view(map), emptyReview()).claim('behaviour-main', 'plain');
  assert.match(goal, /<span class="when-label">When<\/span> <span data-words>A syntax error in a module no test imports \(notes_api\/server\.py\)<\/span> <span class="technical-note">/);
  assert.match(goal, /<dt>Before<\/dt><dd><span data-words>The run failed<\/span><\/dd>/);
  assert.match(goal, /<dt>Now<\/dt><dd><span data-words>deploy-production does not run; the old pods keep serving<\/span> <span class="technical-note">\(technical wording\)<\/span>/);
  assert.doesNotMatch(goal, /<span data-words>The old pods keep serving<\/span>/);
  // Code marks around a plain word do not make the sentence technical.
  assert.match(goal, /<span class="when-label">When<\/span> <span data-words>A deploy to staging \(only when CANARY is set\)<\/span><\/h3>/);
  assert.match(goal, /<dt>Before<\/dt><dd><span data-words>Up to 8 requests at once \(concurrency\)<\/span>/);
  assert.match(goal, /<dt>Now<\/dt><dd><span data-words>Reads IMAGE_REGISTRY and RELEASE_TAG; the old names are ignored<\/span> <span class="technical-note">/);
  assert.match(goal, /<dt>Now<\/dt><dd><span data-words>Every customer can download the monthly report \(requires reports_admin\)\.<\/span> <span class="technical-note">\(technical wording\)<\/span>/);
  assert.doesNotMatch(goal, /monthly report\.<\/span>/);
  // A second agent's note follows the same rule.
  const disputed = (note) => {
    const v = view();
    v.findings.find((f) => f.id === 'one').verdict = { verdict: 'disputed', note };
    return page(v, emptyReview()).claim('finding-one', 'plain');
  };
  assert.match(disputed('Every copy got the failing version. See `deploy.sh` line 40.'),
    /disagrees\.<\/strong> <span data-words>Every copy got the failing version\. See deploy\.sh line 40\.<\/span> <span class="technical-note">\(technical wording\)<\/span><\/div>/);
  assert.match(disputed('Every copy got the failing version (`deploy.sh` line 40).'), /disagrees\.<\/strong> <span data-words>Every copy got the failing version\.<\/span><\/div>/);
  assert.match(disputed('Nothing is rolled back. `rollback()` runs only when `--force` is given.'),
    /disagrees\.<\/strong> <span data-words>Nothing is rolled back\. rollback\(\) runs only when --force is given\.<\/span> <span class="technical-note">\(technical wording\)<\/span><\/div>/);
});

test('an agent reply is never filtered: in full at both depths, its code shown as code', () => {
  const review = emptyReview();
  // The reviewer's finding: Plain turned this into an unconditional promise by dropping the bracket.
  const exception = 'The service will deliver every queued letter this evening (unless `--dry-run` is set).';
  review.comments.push({ id: 'q', kind: 'question', text: 'Why?', target: { type: 'finding', key: 'finding:one' },
    replies: [{ id: 'r', author: 'agent', text: exception }, { id: 'r2', author: 'agent', text: 'Saving an empty list returns status 500 and the list is lost.' }] });
  const p = page(view(), review);
  for (const depth of ['plain', 'code']) {
    const drawer = p.drawer(depth);
    assert.match(drawer, /<p>The service will deliver every queued letter this evening \(unless <code>--dry-run<\/code> is set\)\.<\/p>/, depth);
    assert.match(drawer, /<p>Saving an empty list returns status 500 and the list is lost\.<\/p>/, depth);
    assert.doesNotMatch(drawer, /technical-note/, depth);
  }
  assert.match(p.drawer('plain'), /<span class="who">Agent<\/span><div data-words><p>The service/, 'Plain still explains its listed words in a reply');
});

test('Plain shows a name or a title as written, never a placeholder for it, and marks only prose', () => {
  // The design review's finding: the diagram called "notes-api service" "Part of the system".
  const map = structuredClone(sample);
  map.system.containers[0].name = 'notes-api service';
  map.intents[0].changes[0].note = 'Keep every receipt. Run `--verify` first.';
  map.intents[0].changes[1] = { ...map.intents[0].changes[1], title: '`staged_deploy` writes the marker', note: 'Run `--verify` first. Then keep every receipt.' };
  const list = files.map((f) => ({ ...f, component: 'main' }));
  const p = page(view(map, list), emptyReview());
  for (const inside of [true, false]) {
    const box = p.box('cli', 'plain', inside);
    assert.match(box, /<span class="lv-name"><span data-words>notes-api service<\/span><\/span>/);
    assert.doesNotMatch(box, /Part of the system|technical-note/, 'a name is a name');
  }
  // The code review's note: a short plain first sentence shows unmarked; a technical one, marked.
  const file = p.arch('main', 'plain', 0);
  assert.match(file, /<p><span data-words>Keep every receipt\.<\/span><\/p>/);
  assert.match(file, /<p><span data-words>Run --verify first\.<\/span> <span class="technical-note">\(technical wording\)<\/span><\/p>/);
  assert.match(file, /<h3 id="arch-change-\d+"><span data-words>staged_deploy writes the marker<\/span><\/h3>/);
  assert.doesNotMatch(file, /A technical change/);
});

test('an affected case does not repeat its problem\'s explanation, and never hides what it says of its own', () => {
  // The case adds what the explanation does not say ("the job exits 1"): it shows whole, marked,
  // never the explanation again under the name of a repeat.
  const p = page(view(), emptyReview());
  const problem = p.claim('finding-one', 'plain');
  assert.match(problem, /<dt>Now<\/dt><dd><span data-words>All copies get the failing version; the job exits 1<\/span> <span class="technical-note">\(technical wording\)<\/span>/);
  assert.doesNotMatch(problem, /As described above/);
  // The code review's case: the pipeline's rollback row says more than its problem's impact.
  const map = structuredClone(sample);
  map.findings[0].impact = 'The rollback message says "rolled back" while all four copies run the failing version.';
  map.intents[0].behaviour[2].after = 'Canary removed, but all 4 stable pods are upgraded to the failing new tag; the job exits 1 saying "rolled back"';
  const rollback = page(view(map), emptyReview()).claim('finding-one', 'plain');
  assert.match(rollback, /<dt>Now<\/dt><dd><span data-words>Canary removed, but all 4 stable pods are upgraded to the failing new tag; the job exits 1 saying &quot;rolled back&quot;<\/span> <span class="technical-note">/);
  assert.doesNotMatch(rollback, /As described above/);
  // A Now that only says the explanation again, in other code marks, is not printed twice.
  map.intents[0].behaviour[2].after = 'The rollback message says "rolled back" while all four copies run the failing version (`deploy.py` line 93).';
  assert.match(page(view(map), emptyReview()).claim('finding-one', 'plain'), /<dt>Now<\/dt><dd><span class="muted">As described above\.<\/span>/);
  // Without an impact, a technical Now does not borrow the headline: that would repeat it and hide
  // what the author wrote for this case (the delivery pipeline's preview-leak problem).
  map.findings[0] = { id: 'one', title: 'Previews stay up when a proposed change is closed without accepting it', severity: 'medium', detail: 'The close event is skipped.', file: 'sample.js', line: 1 };
  map.intents[0].behaviour[2] = { when: 'A PR is closed without merging', before: 'No previews', after: '`plan_action` returns `skip`: release, namespace and pod keep running', tested: 'no', finding: 'one' };
  const leak = page(view(map), emptyReview()).claim('finding-one', 'plain');
  assert.equal(leak.match(/Previews stay up when a proposed change is closed without accepting it/g).length, 1);
  assert.match(leak, /<dt>Now<\/dt><dd><span data-words>plan_action returns skip: release, namespace and pod keep running<\/span> <span class="technical-note">\(technical wording\)<\/span>/);
  assert.doesNotMatch(leak, /As described above/);
  // A Now that itself says the headline again is still not printed twice.
  map.intents[0].behaviour[2].after = 'Previews stay up when a proposed change is closed without accepting it';
  assert.match(page(view(map), emptyReview()).claim('finding-one', 'plain'), /<dt>Now<\/dt><dd><span class="muted">As described above\.<\/span>/);
});

test('a finished review is told it changed only by a token computed the same way', () => {
  const review = emptyReview();
  review.finishedAt = '2026-11-21T10:00:00.000Z';
  snapshotFinish(review, null, '/sample', 1, 'token-a');
  assert.equal(changedAfterFinish(review, 'token-a'), false);
  assert.equal(changedAfterFinish(review, 'token-b'), true, 'the map or its proof changed after Finish');
  assert.equal(changedAfterFinish(review, undefined), false, 'a page without a token cannot tell');
  // A snapshot saved by a version that computed the token differently, or saved none, proves nothing.
  delete review.finishes.at(-1).tokenFormat;
  assert.equal(changedAfterFinish(review, 'token-b'), false);
  review.finishes = [];
  assert.equal(changedAfterFinish(review, 'token-b'), false);
  assert.equal(changedAfterFinish(emptyReview(), 'token-b'), false, 'an open review');
});

test('checking a step counts it as read, also after a re-check cleared its visit', () => {
  const review = emptyReview();
  applyReviewOp(review, { type: 'understood', key: 'behaviour-main', value: true });
  assert.equal(review.visited['behaviour-main'], true);
  applyReviewOp(review, { type: 'understood', key: 'behaviour-main', value: false });
  assert.equal(review.visited['behaviour-main'], true, 'unchecking does not unread it');
});

test('a case that differs from its problem only in a quoted value is not called a repeat', () => {
  const map = structuredClone(sample);
  map.findings[0].impact = 'The printed label reads "us".';
  map.intents[0].behaviour[2].after = 'The printed label reads "US".';
  const problem = page(view(map), emptyReview()).claim('finding-one', 'plain');
  assert.match(problem, /<dt>Now<\/dt><dd><span data-words>The printed label reads &quot;US&quot;\.<\/span>/);
  assert.doesNotMatch(problem, /As described above/);
});

test('a problem\'s impact shows as the author wrote it, without the technical mark', () => {
  const map = structuredClone(sample);
  map.findings[0].impact = 'A problem like "saving returns status 500" shows only the word Finding.';
  const problem = page(view(map), emptyReview()).claim('finding-one', 'plain');
  assert.match(problem, /class="finding-impact"><span data-words>A problem like &quot;saving returns status 500&quot; shows only the word Finding\.<\/span><\/p>/);
  assert.doesNotMatch(problem.match(/class="finding-impact">[^]*?<\/p>/)[0], /technical-note/);
});

test('a Plain run proof shows what was printed, blanks visible, and never hides a printed side', () => {
  const p = page(view(), emptyReview());
  const side = (output) => ({ exit: 0, signal: null, timedOut: false, ms: 13, output, lines: output.split('\n').length, cut: 0 });
  // The packing-slip proof: the old heading was three spaces, and they are the point.
  const blank = p.run({ kind: 'run', id: 'blank', command: "node manifest.js '   ' packed", before: side('   : 1'), after: side('Unnamed route: 1') }, 'plain');
  assert.match(blank, /<h3>Before<\/h3><p class="printed-line"><span class="printed-blank" role="img" aria-label="Blank: 3 spaces" title="Blank: 3 spaces">   <\/span>: 1<\/p>/);
  assert.match(blank, /<h3>Now<\/h3><p class="printed-line">Unnamed route: 1<\/p>/);
  assert.doesNotMatch(blank, /No additional readable lines|Show what was printed/, 'everything printed is on screen');
  // A side with nothing of its own says so, and what it printed is one click away.
  const subset = p.run({ kind: 'run', id: 'east', command: 'node manifest.js East', before: side('East: 2'), after: side('East: 2\nWaiting: 1') }, 'plain');
  assert.match(subset, /<h3>Before<\/h3><p class="muted">Nothing different from Now\.<\/p>/);
  assert.match(subset, /Show what was printed/);
  assert.match(subset, /<pre tabindex="0" aria-label="What the old version printed">East: 2<\/pre>/);
  // Long technical output, a traceback and identical output keep their sentence and the disclosure.
  const paths = Array.from({ length: 6 }, (_, i) => `src/file${i}.js`).join('\n');
  assert.match(p.run({ kind: 'run', id: 'lint', command: 'lint', before: side('Done'), after: side(paths) }, 'plain'), /Only technical lines were printed\.<\/p><\/section><\/div><div class="reading-details plain-printed-details">/);
  assert.match(p.run({ kind: 'run', id: 'same', command: 'same', before: side('Saved'), after: side('Saved') }, 'plain'), /Both versions printed the same thing\.<\/p><div class="reading-details plain-printed-details">/);
  // A side that printed only blanks printed something: the reviewer's tab, then an empty line and spaces.
  const tab = p.run({ kind: 'run', id: 'tab', command: 'node slip.js', before: side('East: 2'), after: side('\t') }, 'plain');
  assert.match(tab, /<h3>Now<\/h3><p class="printed-line"><span class="printed-blank" role="img" aria-label="A tab" title="A tab">\t<\/span><\/p>/);
  assert.doesNotMatch(tab, /Nothing was printed|space/);
  const lines = p.run({ kind: 'run', id: 'lines', command: 'node slip.js', before: side('East: 2'), after: side('\n  \t') }, 'plain');
  assert.match(lines, /<h3>Now<\/h3><p class="printed-line"><span class="printed-blank is-empty" role="img" aria-label="An empty line" title="An empty line"><\/span><\/p><p class="printed-line"><span class="printed-blank" role="img" aria-label="Blank: 2 spaces and 1 tab"/);
  // Truly empty output, and blanks the other side printed too, keep their sentences.
  assert.match(p.run({ kind: 'run', id: 'none', command: 'quiet', before: side('Saved'), after: side('') }, 'plain'), /<h3>Now<\/h3><p class="muted">Nothing was printed\.<\/p>/);
  assert.match(p.run({ kind: 'run', id: 'shared', command: 'tabs', before: side('\t'), after: side('\t\nSaved') }, 'plain'), /<h3>Before<\/h3><p class="muted">Nothing different from Now\.<\/p>/);
});

test('a single recording aligns numeric measurements and keeps the original indentation in the disclosure', () => {
  const p = page(view(), emptyReview());
  const run = (output) => p.run({ kind: 'run', id: 'profile', before: null, after: { exit: 0, output } }, 'plain');
  const output = '  total: 9\n  failed: 0\n  succeeded: 9\n  skipped: 0\n  duration: 998ms';
  const html = run(output);
  assert.match(html, /class="run-unrecorded"><h3>Before<\/h3>/);
  assert.match(html, /<dt>duration<\/dt><dd>998ms<\/dd>/);
  assert.ok(html.includes(output + '</pre>'));
  assert.doesNotMatch(run('  total: 9\n    nested: 1'), /run-measurements/);
});

test('the outline shows the folder of files that share a name with a sibling, and only theirs', () => {
  // The 66-file sample: the word-count script is committed as eval/density.mjs and test/density.mjs.
  const map = structuredClone(sample);
  map.system.containers[0].components[0].files = ['eval/density.mjs', 'test/density.mjs', 'sample.js'];
  map.intents[0].changes[1].refs = ['eval/density.mjs', 'test/density.mjs'];
  const add = (path) => ({ path, status: 'added', additions: 1, deletions: 0, hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, rows: [['add', null, 1, 'count();']] }] });
  // The server assigns each file its component.
  const list = [...files, add('eval/density.mjs'), add('test/density.mjs')].map((f) => ({ ...f, component: 'main' }));
  const outline = page(view(map, list), emptyReview()).arch('main', 'code');
  const rows = [...outline.matchAll(/<li class="ol-item is-file([^"]*)"[\s\S]*?<span class="ol-base">([^<]+)<\/span>(?:<span class="ol-dir">([^<]+)<\/span>)?/g)]
    .map(([, css, name, dir]) => [name, dir, css.includes('is-twin')]);
  assert.deepEqual(rows.filter(([name]) => name === 'density.mjs').sort(), [['density.mjs', 'eval/', true], ['density.mjs', 'test/', true]]);
  assert.ok(rows.some(([name, , twin]) => name === 'sample.js' && !twin), 'other rows stay as they are');
});

test('a goal step lists every live problem attached to it: on its Plain page before Looks good, folded below its changes in Code', () => {
  const changed = structuredClone(sample);
  changed.findings.push({ id: 'low', title: 'The trial waits a little long', severity: 'low', intent: 'main', detail: 'It waits.', impact: 'Releases take a minute longer.' });
  const review = emptyReview();
  const p = page(view(changed), review);
  for (const depth of ['plain']) {
    const goal = p.claim('behaviour-main', depth);
    const panel = /<section class="goal-problems-panel" aria-labelledby="goal-problems-h">([\s\S]*?)<\/section>/.exec(goal)?.[1] ?? '';
    assert.match(panel, /Problems in this goal <span class="sum-subcount">2<\/span>/);
    const links = [...panel.matchAll(/class="goal-problem-title" href="#\/review\/(finding-[\w-]+)\?depth=(\w+)"/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(links, [['finding-one', depth], ['finding-low', depth]], 'worst first, each opens its own page');
    assert.match(panel, /class="severity severity-high">High<\/span><a class="goal-problem-title" href="[^"]+" data-fk="goal-problem-one" data-card-link><span data-words>The failing version reaches every copy<\/span><\/a>/);
    assert.match(panel, /class="goal-problem-impact"><span data-words>All copies get the failing version\.<\/span>/);
    assert.match(panel, /<span class="goal-problem-go" aria-hidden="true">Open →<\/span><\/li>/);
    assert.equal([...panel.matchAll(/href="#\/review\/finding-one/g)].length, 1, 'one link per problem: the card follows its title');
    assert.ok(goal.indexOf('goal-problems-panel') < goal.indexOf('Looks good'), 'Plain decides after reading the goal\'s problems');
    assert.doesNotMatch(p.claim('behaviour-solo', depth), /goal-problems-panel/);
  }
  // Layer 3 folds them below the goal's changes, worst first, each opening its own code; the
  // decision comes last there too.
  const code = p.claim('behaviour-main', 'code');
  assert.match(code, /data-disclosure="code-goal-problems"[^>]*aria-expanded="false"[^>]*><span>Problems in this goal \(2\)/);
  assert.deepEqual([...code.matchAll(/class="code-problem" href="#\/review\/(finding-[\w-]+)\?depth=code"/g)].map((m) => m[1]), ['finding-one', 'finding-low']);
  assert.ok(code.indexOf('class="code-changes"') < code.indexOf('code-problems') && code.indexOf('code-problems') < code.indexOf('class="code-decision"'));
  assert.doesNotMatch(p.claim('behaviour-solo', 'code'), /code-problems|goal-problems-panel/);
  // Plain states a goal's review status before its decision: no open problem is not the same as
  // an independent check, so the two stand apart.
  const clean = p.claim('behaviour-solo', 'plain');
  assert.match(clean, /<dl class="goal-status" aria-label="Review status of this goal"><div class="tone-quiet"><dt>Open problems<\/dt><dd>None reported by the coding agent<\/dd><\/div><div class="tone-caution"><dt>Second agent<\/dt><dd>Not done: only the coding agent’s own account<\/dd><\/div><\/dl>/);
  assert.doesNotMatch(clean, /No problems found/);
  assert.ok(clean.indexOf('goal-status') < clean.indexOf('Looks good'));
  assert.match(p.claim('behaviour-main', 'plain'), /goal-problems-panel[\s\S]*<dt>Open problems<\/dt><dd>2<\/dd>/, 'with problems, the status follows them');
  assert.doesNotMatch(p.claim('behaviour-solo', 'code'), /goal-status/, 'Code leaves it out');
  // A decision shows on the problem's row; a dismissed problem folds into a quiet line on its goal.
  review.comments.push({ id: 'c1', kind: 'change', target: { type: 'finding', id: 'low', key: 'finding:low' }, text: 'Fix it', replies: [] });
  assert.match(p.claim('behaviour-main', 'plain'), /href="#\/review\/finding-low[^"]*"[\s\S]*?class="decision-tag decision-fix"/);
  review.dismissed.one = true;
  const after = p.claim('behaviour-main', 'plain');
  assert.match(after, /A problem in this goal/);
  assert.match(after, /data-disclosure="goal-dismissed"[^>]*aria-expanded="false"[^>]*><span>1 dismissed problem<\/span>[\s\S]*href="#\/review\/finding-one\?depth=plain"/);
  review.dismissed.low = true;
  assert.match(p.claim('behaviour-main', 'plain'), /class="goal-problems-panel is-quiet" aria-label="Dismissed problems"[\s\S]*2 dismissed problems/);
});

test('Plain walks the goals; a goal\'s problems open from it and walk back to it', () => {
  const changed = structuredClone(sample);
  changed.findings.push({ id: 'low', title: 'The trial waits a little long', severity: 'low', intent: 'main', detail: 'It waits.', impact: 'Releases take a minute longer.' });
  const review = emptyReview(), p = page(view(changed), review);
  assert.deepEqual(p.queue('plain').map((s) => s.id), ['behaviour-main', 'behaviour-solo']);
  assert.deepEqual(p.queue('code').map((s) => s.id), ['behaviour-main', 'finding-one', 'finding-low', 'behaviour-solo', 'code-main', 'housekeeping']);
  // Goal to goal at the top level; inside a goal, problem to problem, then on to the next goal.
  assert.deepEqual(p.near('behaviour-main', 'plain'), [null, 'behaviour-solo']);
  assert.deepEqual(p.near('finding-one', 'plain'), ['behaviour-main', 'finding-low']);
  assert.deepEqual(p.near('finding-low', 'plain'), ['finding-one', 'behaviour-solo']);
  assert.match(p.bandAt('finding-one', 'plain'), /role="status">Goal 1 · Problem 1 of 2</);
  assert.match(p.bandAt('finding-low', 'code'), /role="status">Goal 1 · Problem 2 of 2</);
  assert.match(p.footer('finding-low', 'plain'), /aria-label="Back: Goal 1 · Problem 1: [^"]*"[\s\S]*aria-label="Next: Goal 2: One small fix"/);
  assert.match(p.footer('finding-one', 'plain'), /<span class="foot-dest">Goal 1<\/span>/);
  // The problem's page leads back up to its goal.
  assert.match(p.claim('finding-one', 'plain'), /<a class="step-context-goal step-context-goal-link is-numbered" href="#\/review\/behaviour-main\?depth=plain"[^>]*aria-label="Back to Goal 1: Releases try one copy first"/);
  // A dismissed problem is no longer counted among its goal's.
  review.dismissed.one = true;
  assert.match(p.bandAt('finding-one', 'plain'), /role="status">Dismissed problem</);
  assert.match(p.bandAt('finding-low', 'plain'), /role="status">Goal 1 · Problem</);
  assert.deepEqual(p.near('finding-low', 'plain'), ['behaviour-main', 'behaviour-solo']);
});

test('Contents lists the goals, each with its own problems nested under it', () => {
  const changed = structuredClone(sample);
  changed.findings.push({ id: 'loose', title: 'A routine rename hides a setting', severity: 'medium', intent: 'tidy', detail: 'Hidden.', impact: 'A setting is ignored.' });
  const review = emptyReview(), p = page(view(changed), review);
  for (const depth of ['plain', 'code']) {
    const contents = p.contentsAt('behaviour-main', depth);
    assert.match(contents, /<h3 class="optional-heading">Goals<\/h3><ol class="step-list is-goals"><li><a href="#\/review\/behaviour-main[^>]*aria-label="Goal 1: Releases try one copy first"[\s\S]*?<ul class="step-sublist" aria-label="Problems in Goal 1"><li><a href="#\/review\/finding-one[^"]*"[^>]*aria-label="Goal 1 · Problem: The failing version reaches every copy"[^>]*>[^<]*<span class="severity severity-high">High<\/span>[\s\S]*?<\/ul><\/li><li><a href="#\/review\/behaviour-solo/);
    assert.match(contents, /<h3 class="optional-heading">Other problems<\/h3><ol class="step-list"><li><a href="#\/review\/finding-loose[^"]*"[^>]*aria-label="Problem 1: A routine rename hides a setting"/);
    assert.equal(/The rest of the code/.test(contents), depth === 'code');
  }
  review.dismissed.one = true;
  const contents = p.contentsAt('behaviour-main', 'plain');
  assert.doesNotMatch(contents, /step-sublist/);
  assert.match(contents, /<h3 class="optional-heading">Dismissed problems<\/h3><ul class="step-list is-dismissed"><li><a href="#\/review\/finding-one/);
  assert.match(p.bandAt('finding-loose', 'plain'), /role="status">Problem 1 of 1</);
});

test('Code to Plain keeps the reader on a problem', () => {
  const p = page(view(), emptyReview());
  p.at('finding-one', 'code');
  p.location.hash = '#/review/finding-one?depth=code';
  p.setDepth('plain');
  assert.equal(p.location.hash, '#/review/finding-one?depth=plain');
  assert.equal(p.at('finding-one', 'plain').id, 'finding-one');
});

test('the Plain summary is one calm column of goals, with Before and Now on every goal', () => {
  const changed = structuredClone(sample);
  changed.limits = ['It does not change the release schedule.'];
  changed.findings.push({ id: 'loose', title: 'A routine rename hides a setting', severity: 'medium', intent: 'tidy', detail: 'Hidden.', impact: 'A setting is ignored.' });
  const p = page(view(changed), emptyReview());
  const html = p.overview('plain');
  assert.match(html, /class="storyboard summary is-plain"/);
  assert.doesNotMatch(html, /sum-columns|sum-side|sum-first|Highest-priority problem|Read this problem|summary-top-problem/);
  // The hero is the title, the why and one action: no eyebrow, no line of facts, no fact cards.
  assert.doesNotMatch(html, /sum-eyebrow|Change summary|sum-line|sum-facts|across \d|plus routine edits|problems: \d/);
  // One primary action with one short note: the goals and the problems to check.
  assert.equal([...html.matchAll(/class="btn primary"/g)].length, 1);
  assert.match(html, /Start the review →<\/a><p class="sum-start-note">2 goals · 2 problems \(1 high\)<\/p>/);
  // The routine edits line does not count again the problem Other problems lists.
  assert.match(html, /Other problems <span class="sum-subcount">1<\/span>/);
  assert.doesNotMatch(/<p class="sum-routine[\s\S]*?<\/p>/.exec(html)?.[0] ?? '', /problem/);
  // The goals' heading counts nothing until checking begins.
  assert.match(html, /<h2 id="summary-goals-h" class="sum-goals-h">What this change does<\/h2>/);
  // Each goal card: a link to the goal, its problems as one pill, and Before and Now right there.
  const card = /<li class="sum-goal is-card is-link">([\s\S]*?)<\/li>/.exec(html)[1];
  assert.match(card, /<a class="sum-goal-link" href="#\/review\/behaviour-main\?depth=plain"[^>]*><span data-words>Releases try one copy first<\/span><\/a><span class="sum-goal-problems tone-high"[^>]*>1 high problem<\/span><span class="sum-goal-go" aria-hidden="true">→<\/span>/);
  assert.match(card, /<dl class="sum-compare"><div><dt>Before<\/dt><dd><span data-words>All copies at once<\/span><\/dd><\/div><div><dt>Now<\/dt><dd><span data-words>One copy first<\/span>/);
  assert.doesNotMatch(card, /data-disclosure|sum-goal-meta|lines-delta|file/);
  assert.doesNotMatch(/<li class="sum-goal is-card is-link">(?:(?!<\/li>)[\s\S])*solo(?:(?!<\/li>)[\s\S])*<\/li>/.exec(html)?.[0] ?? '', /sum-goal-problems/, 'no pill without problems');
  // The problem outside the goals stays in reach; what it does not do is one click away.
  assert.match(html, /<section class="sum-section sum-loose" id="summary-problems"[\s\S]*Other problems <span class="sum-subcount">1<\/span>[\s\S]*href="#\/review\/finding-loose\?depth=plain"/);
  assert.match(html, /data-disclosure="summary-limits"[^>]*aria-expanded="false"[^>]*><span>What it does not do \(1\)<\/span>/);
  // The routine edits are one quiet line below the boundaries; who wrote it is in the open.
  assert.ok(html.indexOf('summary-limits') < html.indexOf('class="sum-routine is-line"'), 'routine edits after what it does not do');
  assert.match(html, /<div class="sum-foot-line"><p class="review-byline">A coding agent wrote this change[^<]*<\/p><button[^>]*>Comment on the change<\/button><\/div>/);
  // Where it lands is Architecture's and Code's: not in Plain.
  assert.doesNotMatch(html, /sum-parts|Where the change lands|sum-part-grid/);
  // Code keeps the detail, goals first, with every problem ranked below the goals.
  const code = p.overview('code');
  assert.match(code, /class="sum-facts"/);
  assert.match(code, /class="sum-eyebrow"><span>Change summary<\/span>/, 'Code keeps the source line');
  assert.match(code, /<section class="sum-section sum-parts"[\s\S]*Where the change lands/, 'Code keeps where the change lands');
  assert.match(code, /What this change does <span class="sum-subcount">2 goals<\/span>/);
  assert.doesNotMatch(code, /sum-side|Look at this first/);
  assert.ok(code.indexOf('id="summary-goals"') < code.indexOf('id="summary-problems"'));
  assert.match(code, /All problems <span class="sum-subcount">2<\/span>[\s\S]*1 high, 1 medium/);
  assert.match(code, /aria-labelledby="summary-limits-h"><h2 id="summary-limits-h">What it does not do<\/h2><ul>/);
  assert.match(code, /Takes you through the 2 goals and 1 problem, then 1 other problem, then the remaining code\./);
});

test('a comment on a line or a file keeps its place in Plain and opens in Code', () => {
  const review = emptyReview();
  review.comments.push(
    { id: 'c1', kind: 'question', text: 'Why?', replies: [], target: { type: 'line', key: 'line:0:0:1', path: 'sample.js', line: 2, side: 'new', snippet: 'second();' } },
    { id: 'c2', kind: 'note', text: 'Split it', replies: [], target: { type: 'file', key: 'file:other.js', path: 'other.js' } });
  const p = page(view(), review);
  const drawer = p.drawer('plain');
  assert.match(drawer, /<a class="where"[^>]*href="#\/intent\/main\?depth=code&at=comment%3Ac1">sample\.js:2<span class="code-cue"> · opens in the code<\/span><\/a>/);
  assert.match(drawer, /href="#\/\?depth=code&file=other\.js&at=comment%3Ac2">other\.js<span class="code-cue">/);
  assert.doesNotMatch(drawer, /Comment on the change/);
  assert.doesNotMatch(p.drawer('code'), /code-cue/);
});

test('Code to Plain opens the goal\'s own step, and D goes back while the reviewer stays put', () => {
  const p = page(view(), emptyReview());
  p.at('code-main', 'code');
  p.location.hash = '#/review/code-main?depth=code';
  p.setDepth('plain');
  assert.equal(p.location.hash, '#/review/behaviour-main?depth=plain', 'the goal, not its problem');
  p.at('behaviour-main', 'plain');
  p.setDepth('code');
  assert.equal(p.location.hash, '#/review/code-main?depth=code');
  // A step with no Plain page says why the reader lands on the summary.
  p.at('housekeeping', 'code');
  p.location.hash = '#/review/housekeeping?depth=code';
  p.setDepth('plain');
  assert.equal(p.location.hash, '#/?depth=plain');
  assert.match(p.ui().depthReturn.note, /^Routine edits are shown only in the code, so zooming out opens the summary\. Press D to go back\.$/);
  // After moving on, D is the ordinary switch again.
  p.ui().depthReturn.at = '#/elsewhere';
  p.at('behaviour-solo', 'plain');
  p.location.hash = '#/review/behaviour-solo?depth=plain';
  p.setDepth('code');
  assert.equal(p.location.hash, '#/review/behaviour-solo?depth=code');
});

test('an updated goal says so beside its place, in both depths', () => {
  const data = view();
  data.delta = { round: 2, previousRound: 1, goalStatus: { main: 'updated', solo: 'unchanged' }, findingStatus: {}, fileStatus: {} };
  const p = page(data, emptyReview());
  for (const depth of ['plain', 'code']) {
    assert.match(p.claim('behaviour-main', depth), /<span class="step-context-round"><span class="round-tag ">Updated in round 2<\/span><\/span>/);
    assert.doesNotMatch(p.claim('behaviour-solo', depth), /round-tag/);
    const pending = page(data, { ...emptyReview(), recheck: { 'behaviour-main': 2 } });
    assert.match(pending.claim('behaviour-main', depth), /Changed in round 2/);
  }
});

test('Plain Contents keeps to the queue; Code lists files with the housekeeping goal by name', () => {
  const p = page(view(), emptyReview());
  p.ui().contentsTab = 'files';
  assert.doesNotMatch(p.contents('plain'), /contents-switch|contents-files-view|Changed files/, 'Plain has no file list');
  assert.match(p.contents('code'), /contents-goal"><span data-words>Housekeeping<\/span>/);
});

test('Plain Architecture opens on the picture alone and says a part changed in a word', () => {
  const map = structuredClone(sample);
  map.system.containers[0].components.push({ id: 'old', name: 'Old part', status: 'removed' }, { id: 'fresh', name: 'Fresh part', status: 'added' }, { id: 'still', name: 'Quiet part' });
  const list = files.map((f) => ({ ...f, component: 'main' }));
  const p = page(view(map, list), emptyReview());
  const folded = (html, pane) => new RegExp(`id="arch-${pane}"[^>]*data-folded`).test(html);
  const panes = (depth) => { const html = p.arch('cli', depth); return [folded(html, 'outline'), folded(html, 'inspector')]; };

  // Both lists wait on their rails in Plain; Code opens the outline, and the details from 1280px.
  assert.deepEqual(panes('plain'), [true, true]);
  assert.match(p.arch('cli', 'plain'), /class="arch no-outline no-inspector"[\s\S]*arch-rail is-outline[\s\S]*arch-rail is-inspector/);
  assert.deepEqual(panes('code'), [false, false]);
  p.window.innerWidth = 1200;
  assert.deepEqual(panes('code'), [false, true]);
  assert.deepEqual(panes('plain'), [true, true]);
  p.window.innerWidth = 1440;
  // A choice belongs to the depth it was made in.
  p.ui().depth = 'code';
  p.ui().disclosures.set('arch-pane-code-outline', false);
  assert.deepEqual(panes('code'), [true, false]);
  assert.deepEqual(panes('plain'), [true, true]);
  p.ui().disclosures.set('arch-pane-plain-inspector', true);
  assert.deepEqual(panes('plain'), [true, false]);
  assert.deepEqual(panes('code'), [true, false]);

  // A box: Plain names its state; Code counts files and lines.
  const plain = (id) => p.box(id, 'plain'), code = (id) => p.box(id, 'code');
  assert.match(plain('main'), /<span class="lv-same lv-changed">Changed<\/span>/);
  assert.match(plain('fresh'), /class="chip chip-added">New</);
  assert.match(plain('old'), /class="chip chip-removed">Removed</);
  assert.match(plain('still'), /<span class="lv-same">Not changed<\/span>/);
  for (const id of ['main', 'fresh', 'old', 'still']) assert.doesNotMatch(plain(id), /meter-bar|lines-delta|\d+ files?|lines? (?:added|removed)/, id);
  assert.match(plain('main'), /aria-label="Main: [^"]*changed[^"]*goals 1, 2/i, 'the label keeps the state and the goals');
  assert.match(plain('main'), /class="arch-badges"/);
  assert.match(plain('main'), /1 problem/);
  assert.match(code('main'), /class="meter"[\s\S]*3 files[\s\S]*lines-delta/);
  assert.match(code('main'), /aria-label="[^"]*3 files, 4 lines added/);
  assert.match(code('still'), /Not changed/);

  // The key explains only what the boxes draw.
  assert.doesNotMatch(p.arch('cli', 'plain'), /data-key="lines"/);
  assert.match(p.arch('cli', 'plain'), /data-key="goal"/);
  assert.match(p.arch('cli', 'code'), /data-key="lines"/);
});

// ---------- one owner per problem: the goal its cases cite, the same in every view ----------

// No `<a>` ever opens inside another one.
function nestedLinks(html) {
  let depth = 0, worst = 0;
  for (const [tag] of html.matchAll(/<\/?a\b/g)) { depth += tag === '<a' ? 1 : -1; worst = Math.max(worst, depth); }
  return worst > 1;
}

test('a problem only a case cites belongs to that goal: its goal stays, counts it, lists it and is its way back', () => {
  const changed = structuredClone(sample);
  // Goal 1's only case cites the problem, which names no line and no goal.
  changed.intents[0].behaviour = changed.intents[0].behaviour.filter((row) => row.finding);
  const { file, line, ...loose } = changed.findings[0];
  changed.findings = [loose];
  const data = view(changed);
  assert.equal(data.findings[0].intent, 'main', 'the citing goal owns it');
  assert.ok(!data.warnings.some((w) => /belongs to no intent/.test(JSON.stringify(w))));
  assert.deepEqual(data.intents.find((x) => x.id === 'main').findings, ['one']);
  const review = emptyReview(), p = page(data, review);
  assert.deepEqual(p.queue('plain').map((s) => s.id), ['behaviour-main', 'behaviour-solo'], 'Goal 1 stays in Plain');
  assert.deepEqual(p.queue('code').map((s) => s.id).slice(0, 2), ['behaviour-main', 'finding-one'], 'and in Code, followed by its problem');
  // Summary: the goal's card carries its problem count.
  const card = /<li class="sum-goal is-card is-link">(?:(?!<\/li>)[\s\S])*Releases try one copy first(?:(?!<\/li>)[\s\S])*<\/li>/.exec(p.overview('plain'))?.[0] ?? '';
  assert.match(card, /<span class="sum-goal-problems tone-high"[^>]*>1 high problem<\/span>/);
  assert.doesNotMatch(p.overview('plain'), /id="summary-problems"/, 'not an other problem');
  // Contents: under its goal, in both depths.
  for (const depth of ['plain', 'code']) assert.match(p.contents(depth), /aria-label="Goal 1 · Problem: [^"]*The failing version reaches every copy/);
  // The problem's page leads back to its goal, and its band says whose it is.
  assert.match(p.claim('finding-one', 'plain'), /class="step-context-goal step-context-goal-link is-numbered" href="#\/review\/behaviour-main\?depth=plain"[^>]*aria-label="Back to Goal 1: Releases try one copy first"/);
  assert.match(p.bandAt('finding-one', 'plain'), /Goal 1 · Problem/);
  assert.deepEqual(p.near('finding-one', 'plain'), ['behaviour-main', 'behaviour-solo']);
  assert.match(p.claim('behaviour-main', 'plain'), /class="goal-problem-title" href="#\/review\/finding-one\?depth=plain"/);
  // Dismissed, the case returns to its goal; undone, it moves back into the problem.
  applyReviewOp(review, { type: 'dismiss', id: 'one', value: true });
  assert.deepEqual(p.queue('plain').map((s) => s.id), ['behaviour-main', 'behaviour-solo']);
  assert.match(p.claim('behaviour-main', 'plain'), /The trial copy fails its checks/);
  assert.match(p.claim('behaviour-main', 'plain'), /1 dismissed problem/);
  applyReviewOp(review, { type: 'dismiss', id: 'one', value: false });
  assert.deepEqual(p.queue('code').map((s) => s.id).slice(0, 2), ['behaviour-main', 'finding-one']);
  assert.match(p.claim('behaviour-main', 'plain'), /A problem in this goal/);
});

test('a problem one goal owns and another goal\'s case cites has one owner, and both goals stay', () => {
  const changed = structuredClone(sample);
  // The problem's line is Goal 1's; Goal 2's only case cites it too.
  changed.intents[1].behaviour = [{ ...changed.intents[1].behaviour[0], finding: 'one' }];
  changed.intents[0].behaviour = changed.intents[0].behaviour.filter((row) => !row.finding);
  const data = view(changed), p = page(data, emptyReview());
  assert.equal(data.findings[0].intent, 'main');
  assert.deepEqual(p.queue('plain').map((s) => s.id), ['behaviour-main', 'behaviour-solo'], 'Goal 2 keeps its step while the problem holds its case');
  assert.deepEqual(p.queue('code').map((s) => s.id).slice(0, 3), ['behaviour-main', 'finding-one', 'behaviour-solo']);
  assert.match(p.claim('behaviour-solo', 'plain'), /class="goal-problem-title" href="#\/review\/finding-one/, 'Goal 2 lists it');
  assert.match(p.claim('finding-one', 'plain'), /aria-label="Back to Goal 1: /, 'Goal 1 is its way back');
  assert.equal(p.contents('code').match(/aria-label="Goal \d · Problem: /g)?.length, 1, 'Contents lists it once, under Goal 1');
});

test('changing a problem a goal lists asks to check that goal again, also when only a case cites it', async () => {
  const { decisionClaims, reconcileClaims } = await import('../src/delta.js');
  const before = structuredClone(sample);
  // Goal 2 keeps a case of its own and cites Goal 1's problem from a second one.
  before.intents[1].behaviour.push({ when: 'A release fails', before: 'Nothing', after: 'The trial stops', tested: 'no', finding: 'one' });
  const after = structuredClone(before);
  after.findings[0].impact = 'Every copy now runs the failing version.';
  const claims = decisionClaims(view(before), files), next = decisionClaims(view(after), files);
  for (const id of ['behaviour-main', 'behaviour-solo', 'code-main']) assert.notEqual(next.understood[id], claims.understood[id], id);
  assert.notEqual(next.indexedCode['code-main'], claims.indexedCode['code-main'], 'standalone code step hashes its displayed problems');
  assert.equal(next.understood['code-solo'], claims.understood['code-solo'], 'folded code step stays independent');
  assert.equal(next.indexedCode['code-solo'], claims.indexedCode['code-solo'], 'folded code index hash stays independent');
  const review = { understood: { 'behaviour-main': true, 'behaviour-solo': true, 'code-main': true, 'code-solo': true }, claims };
  reconcileClaims(review, next, 2);
  assert.deepEqual(review.understood, { 'code-solo': true });
  assert.equal(review.recheck['behaviour-main'], 2);
  assert.equal(review.recheck['behaviour-solo'], 2);
  assert.equal(review.recheck['code-main'], 2);
});

test('a review finished with an earlier token format is not told it changed', () => {
  const finished = (tokenFormat) => ({ finishedAt: '2026-01-01T00:00:00.000Z', finishes: [{ decisionToken: 'old', tokenFormat }] });
  assert.equal(changedAfterFinish(finished(2), 'new'), false, 'v0.18 tokens are not comparable');
  assert.equal(changedAfterFinish(finished(3), 'new'), true);
  assert.equal(changedAfterFinish(finished(3), 'old'), false);
  const review = { ...emptyReview(), finishedAt: '2026-01-01T00:00:00.000Z' };
  snapshotFinish(review, outlineOf(view()), '/sample', 1, 'token');
  assert.equal(review.finishes.at(-1).tokenFormat, 3);
});

test('Plain opens a case a problem holds, and a comment on it, on that problem', () => {
  const review = emptyReview(), p = page(view(), review);
  for (const depth of ['plain', 'code']) {
    const r = p.route('#/intent/main?depth=' + depth + '&at=claim:2', depth);
    assert.equal(r.id, 'finding-one', depth);
    assert.deepEqual(r.claim, { intent: 'main', row: 2 });
  }
  assert.match(p.claim('finding-one', 'plain'), /id="claim-main-2"/, 'the case is on the problem\'s page');
  review.comments.push({ id: 'c7', kind: 'question', target: { type: 'behaviour', id: 'main', row: 2, key: 'behaviour:main:2' }, text: 'Why?', replies: [] });
  p.at('behaviour-main', 'plain');
  const link = p.commentHref(review.comments[0]);
  assert.equal(link, '#/intent/main?depth=plain&at=comment%3Ac7');
  assert.equal(p.route(link, 'plain').id, 'finding-one');
  // A case no problem holds still opens on its goal.
  assert.equal(p.route('#/intent/main?depth=plain&at=claim:0', 'plain').id, 'behaviour-main');
});

test('following a part\'s comment in Plain Architecture opens the folded details', () => {
  const review = emptyReview(), p = page(view(), review);
  review.comments.push({ id: 'c5', kind: 'note', target: { type: 'component', id: 'main', key: 'component:main' }, text: 'Look here', replies: [] });
  p.at(null, 'plain');
  assert.equal(p.archPaneOpen('inspector'), false, 'Plain folds the details');
  const link = p.commentHref(review.comments[0]);
  assert.equal(link, '#/map/main?depth=plain&at=comment%3Ac5');
  const ui = p.go(link);
  assert.equal(ui.route.map, 'main');
  assert.equal(ui.route.focus, 'comment:c5');
  // The page entering the part shows its details, where the thread is.
  const html = p.arch('main', 'plain');
  assert.doesNotMatch(/<aside class="arch-inspector"[^>]*>/.exec(html)[0], /data-folded/);
  assert.match(html, /<div class="arch[^"]*" data-level="component" data-tab="details">/, 'a narrow screen shows the details tab');
  assert.equal(p.archState().insp, true);
  assert.equal(p.archPaneOpen('inspector'), true);
  // An ordinary visit to the part leaves the details folded.
  p.go('#/map/main?depth=plain');
  p.archState().scope = null;
  assert.match(/<aside class="arch-inspector"[^>]*>/.exec(p.arch('main', 'plain'))[0], /data-folded/);
});

test('the inspector a comment opened in Code stays folded in Plain at the same place', () => {
  const p = page(view(), emptyReview());
  p.arch('main', 'code');
  p.archState().scope = p.archPlace();
  p.archState().insp = false;
  assert.match(/<aside class="arch-inspector"[^>]*>/.exec(p.arch('main', 'code'))[0], /data-folded/, 'the reader folded it in Code');
  p.archState().insp = true;
  assert.doesNotMatch(/<aside class="arch-inspector"[^>]*>/.exec(p.arch('main', 'code'))[0], /data-folded/, 'C revealed it in Code');
  assert.match(/<aside class="arch-inspector"[^>]*>/.exec(p.arch('main', 'plain'))[0], /data-folded/, 'Plain is another place');
  assert.equal(p.archState().insp, null);
});

test('Code\'s Problems found card keeps the depth and lands on All problems', () => {
  const p = page(view(), emptyReview());
  const html = p.overview('code');
  assert.match(html, /<a class="sum-fact-box" href="#\/\?depth=code&at=summary-problems" data-fk="fact-problems">/);
  assert.match(html, /<section class="sum-section sum-all-problems" id="summary-problems"/);
  assert.ok(p.focus({ focus: 'summary-problems' }).includes('#summary-problems'));
});

test('Code\'s All problems puts every disputed problem first', () => {
  const changed = structuredClone(sample);
  changed.findings.push({ id: 'two', title: 'The trial waits too long', severity: 'medium', intent: 'main', detail: 'It waits.', impact: 'Slow.' },
    { id: 'three', title: 'The log is noisy', severity: 'low', intent: 'solo', detail: 'It logs.', impact: 'Noise.' });
  const data = view(changed);
  data.findings.find((f) => f.id === 'three').verdict = { verdict: 'disputed', note: 'Not noisy.' };
  const html = page(data, emptyReview()).overview('code');
  const list = /id="summary-problems"[\s\S]*?<\/section>/.exec(html)[0];
  assert.deepEqual([...list.matchAll(/data-fk="sum-problem-(\w+)"/g)].map((m) => m[1]), ['three', 'one', 'two']);
});

test('a problem card on its goal\'s page never nests a link, and keeps the impact\'s own link', () => {
  const changed = structuredClone(sample);
  changed.findings[0].impact = 'See the [incident report](https://example.com/report) for the failing copies.';
  changed.findings[0].title = 'The failing version reaches [every copy](https://example.com/copies)';
  const p = page(view(changed), emptyReview());
  const html = p.claim('behaviour-main', 'plain');
  const panel = /<section class="goal-problems-panel"[\s\S]*?<\/section>/.exec(html)[0];
  assert.ok(!nestedLinks(panel), 'plain: no link inside a link');
  assert.match(panel, /<a href="https:\/\/example\.com\/report" target="_blank" rel="noopener noreferrer">incident report<\/a>/);
  assert.match(panel, /<span class="goal-problem-go" aria-hidden="true">Open →<\/span>/);
  assert.match(panel, /<a class="goal-problem-title" href="#\/review\/finding-one\?depth=\w+"[^>]*>(?:(?!<\/a>)[\s\S])*every copy(?:(?!<\/a>)[\s\S])*<\/a>/);
  // Layer 3 folds the goal's problems into one list of links, each a whole link without a link inside.
  const fold = /<div class="reading-details code-problems">[\s\S]*?<\/ul>/.exec(p.claim('behaviour-main', 'code'))[0];
  assert.ok(!nestedLinks(fold), 'code: no link inside a link');
  assert.match(fold, /<a class="code-problem" href="#\/review\/finding-one\?depth=code"[^>]*>(?:(?!<\/a>)[\s\S])*every copy(?:(?!<\/a>)[\s\S])*<\/a>/);
});

test('N on the summary follows its primary action: start, continue, finish', () => {
  const review = emptyReview(), p = page(view(), review);
  const steps = p.queue('plain').map((s) => s.id);
  p.go('#/?depth=plain');
  p.move(1);
  assert.equal(p.location.hash, `#/review/${steps[0]}?depth=plain`, 'unread: the first step');
  review.visited = { [steps[0]]: true };
  p.go('#/?depth=plain');
  p.move(1);
  assert.equal(p.location.hash, `#/review/${steps[1]}?depth=plain`, 'partly read: the first unread step');
  review.visited = Object.fromEntries(steps.map((id) => [id, true]));
  const ui = p.go('#/?depth=plain');
  p.move(1);
  assert.equal(p.location.hash, '#/?depth=plain', 'all read: stays on the summary');
  assert.equal(ui.drawer, 'finish', 'and opens Finish review');
});

test('a goal with only changes still opens from its Plain card, on its code in Code', () => {
  const changed = structuredClone(sample);
  changed.intents.splice(2, 0, { id: 'docs', title: 'Explain the trial copy', before: 'No word on it', after: 'The guide explains it',
    changes: [{ id: 'guide', title: 'The guide', refs: ['guide.md'] }] });
  changed.system.containers[0].components[0].files.push('guide.md');
  const list = [...files, { path: 'guide.md', status: 'added', additions: 1, deletions: 0, hunks: [{ rows: [['add', null, 1, 'The trial copy goes first.']] }] }];
  const data = view(changed, list);
  assert.ok(data.reviewPlan.some((s) => s.id === 'code-docs'));
  assert.ok(!data.reviewPlan.some((s) => s.id === 'behaviour-docs'), 'the plan is unchanged: no goal step without cases');
  const html = page(data, emptyReview()).overview('plain');
  const card = /<li class="sum-goal is-card[^"]*">(?:(?!<\/li>)[\s\S])*Explain the trial copy(?:(?!<\/li>)[\s\S])*<\/li>/.exec(html)?.[0] ?? '';
  assert.match(card, /^<li class="sum-goal is-card is-link">/);
  assert.match(card, /<a class="sum-goal-link" href="#\/review\/code-docs\?depth=code" data-fk="sum-goal-docs">/);
  assert.match(card, /<span class="sum-goal-go is-code"><span class="visually-hidden">opens <\/span>in the code <span aria-hidden="true">→<\/span><\/span>/);
});

test('changing a problem displayed on housekeeping asks to check housekeeping again', async () => {
  const { decisionClaims, reconcileClaims } = await import('../src/delta.js');
  const before = structuredClone(sample);
  // Housekeeping goal with one mechanical change, one owned finding, and no behaviour rows.
  before.intents.find((x) => x.id === 'tidy').behaviour = [];
  before.findings.push({ id: 'hk-one', severity: 'low', intent: 'tidy', title: 'Unused helper left behind', detail: 'Still exported.', impact: 'Extra symbol in the bundle.' });
  const after = structuredClone(before);
  after.findings.find((f) => f.id === 'hk-one').impact = 'Dead code runs on import.';
  const dataBefore = view(before), dataAfter = view(after);
  assert.ok(!dataBefore.reviewPlan.some((s) => s.id === 'behaviour-tidy'), 'no behaviour step for housekeeping');
  assert.match(page(dataBefore, emptyReview()).claim('housekeeping', 'code'), /Unused helper left behind/);
  const claims = decisionClaims(dataBefore, files), next = decisionClaims(dataAfter, files);
  assert.notEqual(next.understood.housekeeping, claims.understood.housekeeping);
  const review = { understood: { housekeeping: true }, claims };
  reconcileClaims(review, next, 2);
  assert.deepEqual(review.understood, {});
  assert.equal(review.recheck.housekeeping, 2);
});

test('finding titles with bracketed code spans inside links never emit nested links anywhere', () => {
  const changed = structuredClone(sample);
  changed.findings[0].title = 'Read [`a[0]`](https://example.org) safely';
  const p = page(view(changed), emptyReview());
  const goalPanel = /<div class="reading-details code-problems">[\s\S]*?<\/ul>/.exec(p.claim('behaviour-main', 'code'))[0];
  assert.ok(!nestedLinks(goalPanel), 'goal attached problem link has no nested links');
  assert.match(goalPanel, /Read <code>a\[0\]<\/code> safely/);
  const summaryCode = p.overview('code');
  assert.ok(!nestedLinks(summaryCode), 'Code Summary goal Details and All problems have no nested links');
  const allProblems = /id="summary-problems"[\s\S]*?<\/section>/.exec(summaryCode)[0];
  assert.match(allProblems, /Read <code>a\[0\]<\/code> safely/);
  assert.doesNotMatch(allProblems, /example\.org/);
  const archHtml = p.arch('main', 'code');
  assert.ok(!nestedLinks(archHtml), 'Architecture inspector has no nested links');
});

test('a numbered goal with only mechanical changes opens housekeeping in Code without inheriting its check', () => {
  const changed = structuredClone(sample);
  changed.intents.splice(2, 0, { id: 'mech', title: 'Rename the helper module', before: 'Old name', after: 'Clear name',
    changes: [{ id: 'rename', title: 'Rename helper', mechanical: true, refs: ['guide.md'] }] });
  changed.system.containers[0].components[0].files.push('guide.md');
  const list = [...files, { path: 'guide.md', status: 'added', additions: 1, deletions: 0, hunks: [{ rows: [['add', null, 1, 'export const helper = 1;']] }] }];
  const data = view(changed, list);
  assert.deepEqual(data.errors, view().errors);
  assert.ok(!data.reviewPlan.some((s) => s.id === 'behaviour-mech' || s.id === 'code-mech'));
  assert.ok(data.reviewPlan.find((s) => s.id === 'housekeeping')?.groups.some((g) => g.intent === 'mech'));
  const review = emptyReview();
  review.understood.housekeeping = true;
  const p = page(data, review);
  const plainCard = /<li class="sum-goal is-card[^"]*">(?:(?!<\/li>)[\s\S])*Rename the helper module(?:(?!<\/li>)[\s\S])*<\/li>/.exec(p.overview('plain'))?.[0] ?? '';
  assert.match(plainCard, /^<li class="sum-goal is-card is-link">/);
  assert.match(plainCard, /<a class="sum-goal-link" href="#\/review\/housekeeping\?depth=code" data-fk="sum-goal-mech">/);
  assert.match(plainCard, /<span class="sum-goal-go is-code"><span class="visually-hidden">opens <\/span>in the code <span aria-hidden="true">→<\/span><\/span>/);
  assert.doesNotMatch(plainCard, /Checked/, 'checking housekeeping does not tag a numbered goal');
  const codeCard = /<li class="sum-goal[^"]*">(?:(?!<\/li>)[\s\S])*Rename the helper module(?:(?!<\/li>)[\s\S])*<\/li>/.exec(p.overview('code'))?.[0] ?? '';
  assert.doesNotMatch(codeCard, /Checked/, 'Code card also does not inherit housekeeping check');
});

test('a citing goal counts its cited problem on its Summary card just like its goal page', () => {
  const changed = structuredClone(sample);
  // Goal 1 owns finding-one; Goal 2 cites it via a behaviour row.
  changed.intents[1].behaviour.push({ when: 'A release fails', before: 'Nothing', after: 'The trial stops', tested: 'no', finding: 'one' });
  const p = page(view(changed), emptyReview());
  const plainCard = /<li class="sum-goal is-card[^"]*">(?:(?!<\/li>)[\s\S])*One small fix(?:(?!<\/li>)[\s\S])*<\/li>/.exec(p.overview('plain'))?.[0] ?? '';
  assert.match(plainCard, /<span class="sum-goal-problems tone-high"[^>]*>1 high problem<\/span>/);
  const codeHtml = p.overview('code');
  const codeCard = /<li class="sum-goal">(?:(?!<li class="sum-goal">)[\s\S])*One small fix[\s\S]*?id="disclose-story-solo"[\s\S]*?<\/div><\/div><\/li>/.exec(codeHtml)?.[0] ?? '';
  assert.match(codeCard, /<span class="sum-heat">1 problem<\/span>/);
  assert.match(codeCard, /class="story-problem"><a href="#\/review\/finding-one\?depth=code">/);
});

test('a goal with more than two problems shows the worst two and folds the rest; a low one stays compact', () => {
  const changed = structuredClone(sample);
  changed.findings.push(
    { id: 'low1', title: 'The trial waits a little long', severity: 'low', intent: 'main', detail: 'It waits.', impact: 'Releases take a minute longer.' },
    { id: 'mid', title: 'The trial picks the busiest copy', severity: 'medium', intent: 'main', detail: 'It picks.', impact: 'The busiest copy slows down.' },
    { id: 'low2', title: 'The log line repeats', severity: 'low', intent: 'main', detail: 'It repeats.', impact: 'The log is noisier.' });
  const p = page(view(changed), emptyReview());
  const fold = /<div class="reading-details code-problems">[\s\S]*?<\/ul>/.exec(p.claim('behaviour-main', 'code'))[0];
  assert.match(fold, /data-disclosure="code-goal-problems"[^>]*aria-expanded="false"[^>]*><span>Problems in this goal \(4\) <span class="severity severity-high">High<\/span>/);
  assert.deepEqual([...fold.matchAll(/data-fk="code-problem-(\w+)"/g)].map((m) => m[1]), ['one', 'mid', 'low1', 'low2'], 'Code: worst first, all in one fold');
  for (const depth of ['plain']) {
    const goal = p.claim('behaviour-main', depth);
    const panel = /<section class="goal-problems-panel"[\s\S]*?<\/section>/.exec(goal)[0];
    assert.match(panel, /Problems in this goal <span class="sum-subcount">4<\/span>/);
    const [shown, folded = ''] = panel.split('class="reading-details goal-more-problems"');
    assert.deepEqual([...shown.matchAll(/data-fk="goal-problem-(\w+)"/g)].map((m) => m[1]), ['one', 'mid'], 'worst two first');
    assert.match(folded, /data-disclosure="goal-more-problems"[^>]*><span>2 more problems<\/span>/);
    assert.deepEqual([...folded.matchAll(/data-fk="goal-problem-(\w+)"/g)].map((m) => m[1]), ['low1', 'low2']);
    assert.match(folded, /<li class="goal-problem is-low is-compact" data-card>/);
    assert.doesNotMatch(folded, /goal-problem-impact|The log is noisier/, 'a low problem keeps its impact for its own page');
    assert.match(shown, /The busiest copy slows down\./, 'a medium problem says what it means');
  }
  // Two problems, one of them low: nothing folds, and the low one is still a compact row.
  const two = structuredClone(sample);
  two.findings.push({ id: 'low1', title: 'The trial waits a little long', severity: 'low', intent: 'main', detail: 'It waits.', impact: 'Releases take a minute longer.' });
  const panel = page(view(two), emptyReview()).claim('behaviour-main', 'plain');
  assert.doesNotMatch(panel, /goal-more-problems/);
  assert.match(panel, /<li class="goal-problem is-low is-compact" data-card>/);
});

test('a new check reads as one line in Plain, while a real before and now stay side by side', () => {
  const p = page(view(), emptyReview());
  const side = (output) => ({ output, exit: 0, ms: 5, lines: output.split('\n').length });
  const fresh = p.run({ kind: 'run', id: 'new', command: 'npm test', after: side('ℹ tests 4\nℹ pass 4\nℹ fail 0') }, 'plain');
  assert.match(fresh, /<div class="plain-run plain-tally is-new"><section class="plain-tally-side"><h3>Now · a new check<\/h3><p>All 4 automated checks passed\.<\/p><\/section><\/div>/);
  assert.doesNotMatch(fresh, /did not exist yet|<h3>Before<\/h3>/);
  const both = p.run({ kind: 'run', id: 'both', command: 'npm test', before: side('ℹ tests 4\nℹ pass 3\nℹ fail 1'), after: side('ℹ tests 4\nℹ pass 4\nℹ fail 0') }, 'plain');
  assert.match(both, /<div class="plain-run plain-tally"><section[^>]*><h3>Before<\/h3>[\s\S]*<h3>Now<\/h3>/);
});

test('Plain\'s problem page leads back with "Goal N: title" in full, and names no part of the system', () => {
  const p = page(view(), emptyReview());
  const plain = p.claim('finding-one', 'plain');
  assert.doesNotMatch(plain, /step-context-place|step-context-where|step-context-map|Show on the map/, 'Plain names no place above a problem');
  assert.match(p.claim('finding-one', 'code'), /class="step-context-map"[^>]*>Show on the map</, 'Code keeps the place and the map link');
  assert.match(plain, /<p class="step-context is-stacked">[\s\S]*?<a class="step-context-goal step-context-goal-link is-numbered"[^>]*><span class="step-context-back" aria-hidden="true">←<\/span><span class="step-context-label">Goal 1:<\/span><span class="step-context-title">/);
  assert.doesNotMatch(/<p class="step-context[\s\S]*?<\/p>/.exec(plain)[0], /intent-no|step-context-sep/);
  assert.doesNotMatch(p.claim('finding-one', 'code'), /is-stacked/, 'Code keeps its one line');
  assert.match(p.footer('finding-one', 'plain'), /<span class="foot-dest">Goal 1<\/span><\/a>/, 'Back names its destination at every width');
  assert.doesNotMatch(p.footer('finding-one', 'plain'), /foot-dest-short/);
});

test('Layer 1: a goal proved only by passing checks folds them under How this was checked, with no proof pane', () => {
  const v = view();
  const side = (output, exit = 0) => ({ output, exit, ms: 5, lines: output.split('\n').length });
  v.tour = [...(v.tour ?? []), { id: 'checks', title: 'The sample checks', say: 'Runs the checks.', exhibit: { kind: 'run', id: 'checks' }, code: [] }];
  v.media.checks = { kind: 'run', id: 'checks', command: 'npm test', before: side('ℹ tests 4\nℹ pass 4\nℹ fail 0'), after: side('ℹ tests 5\nℹ pass 5\nℹ fail 0') };
  v.intents.find((x) => x.id === 'solo').behaviour[0].seen = 'checks';
  const p = page(v, emptyReview());
  assert.equal(p.proof('behaviour-solo', 'plain')?.inline, true, 'no pane for a passing check');
  const goal = p.claim('behaviour-solo', 'plain');
  assert.match(goal, /data-disclosure="goal-checked"[^>]*aria-expanded="false"[^>]*><span>How this was checked<\/span><\/button><div class="disclosure-body" id="disclose-goal-checked" hidden><ul class="check-strip" aria-label="Checks"><li><span class="check-strip-mark" aria-hidden="true">✓<\/span><span class="check-strip-text"><strong>[\s\S]*?The sample checks[\s\S]*?<\/strong> <span class="check-strip-tally">All 5 automated checks passed\. <button type="button" class="link" data-act="picture-full"[^>]*aria-label="Show output: The sample checks">Show output<\/button><\/span><\/span><\/li><\/ul>/);
  const order = ['goal-compare', 'goal-status', 'goal-cases', 'goal-checked', 'goal-decision', 'Looks good'].map((mark) => goal.indexOf(mark));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'Before and Now, problems, the folded cases and checks, then the decision');
  assert.ok(order.every((at) => at > 0));
  assert.doesNotMatch(goal, /About this run|npm test|plain-tally/, 'no run metadata on Layer 1');
  // A failed run is something to look at: it keeps its pane, and the strip goes.
  v.media.checks.after = side('ℹ tests 5\nℹ pass 4\nℹ fail 1', 1);
  assert.notEqual(p.proof('behaviour-solo', 'plain')?.inline, true);
  assert.doesNotMatch(p.claim('behaviour-solo', 'plain'), /check-strip/);
  // A run that skipped every check proved nothing: it keeps its pane to be inspected.
  v.media.checks.after = side('ℹ tests 3\nℹ pass 0\nℹ fail 0\nℹ skipped 3');
  assert.notEqual(p.proof('behaviour-solo', 'plain')?.inline, true, '0 passed, 3 skipped is no passing check');
  assert.doesNotMatch(p.claim('behaviour-solo', 'plain'), /check-strip|How this was checked/);
  v.media.checks.after = side('ℹ tests 3\nℹ pass 1\nℹ fail 0\nℹ skipped 2');
  assert.equal(p.proof('behaviour-solo', 'plain')?.inline, true, 'one pass with skips still folds');
  // So is a fix: it failed before and passes now.
  v.media.checks.before = side('ℹ tests 5\nℹ pass 4\nℹ fail 1', 1);
  v.media.checks.after = side('ℹ tests 5\nℹ pass 5\nℹ fail 0');
  assert.notEqual(p.proof('behaviour-solo', 'plain')?.inline, true);
});

test('Layer 1: a problem holds its affected case below the actions unless the case contradicts the agent', () => {
  const p = page(view(), emptyReview());
  const plain = p.claim('finding-one', 'plain');
  const actions = plain.indexOf('Ask the agent to fix this');
  assert.ok(actions > 0 && plain.indexOf('The trial copy fails its checks') > actions, 'the case waits below the actions');
  assert.match(plain, /data-disclosure="plain-before"[^>]*><span>What was it like before\? \(1 case\)<\/span>/);
  assert.doesNotMatch(plain, /claim-rows-inline|code-peek|Preview code|As described above/);
  assert.match(plain, /<a class="zoom-in" href="#\/review\/finding-one\?depth=code&view=code&at=row%3A0%3A0%3A0" data-fk="code-bridge"[^>]*>[\s\S]*?<span class="zoom-in-title">See where this happens in the code<\/span>/);
  assert.ok(plain.indexOf('class="zoom-in"') > plain.indexOf('class="step-details"'), 'the way into the code is the last thing on the problem');
});

test('the band names the tool on the summary, whose own title is its heading, and the change elsewhere', () => {
  const p = page(view(), emptyReview());
  for (const depth of ['plain', 'code']) {
    const band = p.band(depth);
    assert.match(band, /<a class="band-brand is-wordmark" href="#\/\?depth=\w+" data-fk="band-brand" aria-label="patchtour: the summary">[\s\S]*?<span class="band-title band-wordmark">patchtour<\/span><\/a>/);
    assert.doesNotMatch(band, /class="band-title">A sample change/, 'the title is not said twice');
    assert.match(p.bandAt('behaviour-main', depth), /<span class="band-title">A sample change<\/span>/, 'inner pages keep the title for orientation');
  }
});

test('Layer 2: a Plain goal draws its picture whatever its type, with no way into the code from a stage', () => {
  const pictures = {
    flow: { type: 'flow', caption: 'What a deploy does, before and now', before: [{ id: 'one', label: 'Build' }], now: [{ id: 'one', label: 'Build' }, { id: 'two', label: 'Try one copy', changes: ['core'] }] },
    sequence: { type: 'sequence', caption: 'What happens when it runs', actors: ['cli', 'main'], steps: [{ from: 'cli', to: 'main', text: 'start a trial copy', changes: ['core'] }, { at: 'main', text: 'checks the copy', changes: ['extra'], finding: 'one' }] },
    structure: { type: 'structure', caption: 'Where the trial runs', show: ['cli', 'main'] },
    shape: { type: 'shape', of: 'a release', caption: 'What a release records', before: [{ name: 'copies', kind: 'Number', example: '3' }], now: [{ name: 'copies', kind: 'Number', example: '3' }, { name: 'trial', kind: 'Yes or no', example: 'yes' }] },
  };
  for (const [type, picture] of Object.entries(pictures)) {
    const map = structuredClone(sample);
    map.intents[0].picture = picture;
    // A structure is drawn from the map's own relations: with no arrow Plain draws no picture.
    if (type === 'structure') map.system.relations = [{ from: 'cli', to: 'main', label: 'runs', status: 'unchanged' }];
    map.intents[0].behaviour.push({ when: 'A copy starts', before: 'Nothing waited', after: 'The release waits until it answers', tested: 'yes' });
    const p = page(view(map), emptyReview());
    const goal = p.claim('behaviour-main', 'plain');
    assert.match(goal, new RegExp(`<figure class="goal-diagram goal-diagram-${type}"><figcaption><span data-words>${picture.caption}</span></figcaption>`), type);
    assert.doesNotMatch(goal, /Code ›|data-act="step"|class="step-hit"/, `${type}: no stage leads into the code`);
    assert.doesNotMatch(goal, /plain-structure|graph-list/, `${type}: the picture, not a list`);
    const order = ['<h1>', 'goal-diagram', 'goal-practice', 'goal-problems', 'class="zoom-in"', 'goal-decision'].map((mark) => goal.indexOf(mark));
    assert.ok(order.every((at, i) => at > (order[i - 1] ?? -1)), `${type}: header, picture, in practice, problems, the way into the code, decision`);
    if (type === 'structure') assert.match(goal, /<div class="goal-diagram-body"><div class="graph-box graph-after"><div class="graph" data-graph="0">/, 'boxes and arrows, drawn where there is room');
    if (type === 'sequence') assert.match(goal, /class="seq-flag"/, 'a problem\'s flag still leads to the problem');
    // Code keeps its way from a stage to the code.
    if (type !== 'shape' && type !== 'structure') assert.match(p.claim('behaviour-main', 'code'), /Code ›/, `${type} in Code`);
  }
});

test('Layer 2: "In practice" shows a few cases as situation and outcome; every comparison waits under one fold', () => {
  const map = structuredClone(sample);
  map.intents[0].behaviour.splice(2, 0,
    { when: 'When a copy starts', before: 'Nothing waited', after: 'The release waits until it answers', tested: 'yes' },
    { when: 'A copy never answers', before: 'Nobody noticed', after: 'The release stops and says which copy', tested: 'partly' },
    { when: 'Only technical', before: 'Old', after: '`x()`', tested: 'no' });
  const p = page(view(map), emptyReview());
  const goal = p.claim('behaviour-main', 'plain');
  assert.match(goal, /<p class="goal-eyebrow">Goal 1 of 2<\/p><h1>/, 'where the goal sits among the goals');
  const practice = /<section class="goal-practice"[\s\S]*?<\/section>/.exec(goal)[0];
  assert.match(practice, /<h2 id="goal-practice-h">In practice<\/h2><dl class="goal-practice-list">[\s\S]*<div><dt><span data-words>A copy starts<\/span><\/dt><dd><span data-words>The release waits until it answers<\/span><\/dd><\/div>/, 'the situation without "When", then its outcome');
  // Only cases in everyday words: one that Plain would mark "(technical wording)" waits in the fold.
  assert.equal(practice.match(/<dt>/g).length, 2, 'up to three cases when there is no picture, everyday ones only');
  assert.ok(practice.includes('A copy never answers'));
  assert.doesNotMatch(practice, /A staging deploy|kubectl|python -m tool|technical wording/, 'technical cases wait in the fold');
  assert.doesNotMatch(practice, /Before|button|Technical detail|test covers|second agent|row-trust|x\(\)/, 'no fold, no Before, no checks metadata, no technical-only case');
  assert.match(goal, /data-disclosure="goal-cases"[^>]*aria-expanded="false"[^>]*><span>Compare before &amp; after \(5 cases\)<\/span>[\s\S]*<dt>Before<\/dt>[\s\S]*class="row-trust"/, 'the fold keeps every comparison and how it was checked');
  // A picture and an open problem: two cases are enough.
  map.intents[0].picture = { type: 'flow', caption: 'Before and now', before: [{ id: 'a', label: 'A' }], now: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] };
  const busy = page(view(map), emptyReview()).claim('behaviour-main', 'plain');
  assert.equal(/<section class="goal-practice"[\s\S]*?<\/section>/.exec(busy)[0].match(/<dt>/g).length, 2);
  // Every case shown already: the fold only compares.
  const solo = p.claim('behaviour-solo', 'plain');
  assert.match(solo, /<span>Compare before &amp; after \(1 case\)<\/span>/, 'one label, whatever In practice shows');
  assert.match(solo, /<dt>Open problems<\/dt><dd>None reported by the coding agent<\/dd>/);
});

test('a review under way keeps its high problems in the hero, and the phone pill stays short', () => {
  const review = emptyReview(), p = page(view(), review);
  const steps = p.queue('plain');
  review.visited = { [steps[0].id]: true };
  assert.match(p.overview('plain'), /<p class="sum-start-note">\d+ of \d+ steps? left · 1 high problem<\/p>/);
  assert.match(p.band('plain'), /<span class="area-count-long">\d+ of \d+ steps? left<\/span><span class="area-count-short">\d+\/\d+ left<\/span>/);
});

// A structure where one part is new, one removed and one changed (with a problem inside it).
function structureMap() {
  const map = structuredClone(sample);
  map.system.containers[0].components.push({ id: 'store', name: 'Store', status: 'added', description: 'Keeps each release' },
    { id: 'old', name: 'Old queue', status: 'removed', description: 'Held releases' }, { id: 'loose', name: 'Loose part', status: 'unchanged' });
  map.system.relations = [{ from: 'main', to: 'store', label: 'writes', status: 'added' }, { from: 'main', to: 'old', label: 'reads', status: 'removed' }];
  map.intents[0].picture = { type: 'structure', caption: 'Where releases are kept', show: ['main', 'store', 'old', 'loose'] };
  return map;
}

test('a before/after structure says the same on both sides of the reflow threshold', () => {
  const p = page(view(structureMap()), emptyReview());
  const { specs } = p.structure(view(structureMap()).intents[0].picture, 'code');
  assert.deepEqual(specs.map((spec) => spec.mode), ['before', 'after']);
  const label = { removed: 'removed', added: 'new', changed: 'changed' };
  for (const spec of specs) {
    const listed = p.listed(spec, 'code');
    assert.doesNotMatch(listed, /finding-flag|severity/, `${spec.mode}: the drawn boxes carry no problem flags, so the list carries none`);
    for (const { id } of spec.nodes) {
      const drawn = /st-(\w+)/.exec(p.drawnBox(id, spec.mode, 'code'))[1];
      const item = new RegExp(`<li>(?:<a [^>]*>)?[^<]*${{ main: 'Main', store: 'Store', old: 'Old queue', loose: 'Loose part' }[id]}(?:</a>)?([^<]*)</li>`).exec(listed)[1];
      assert.equal(item.trim(), drawn === 'unchanged' ? '' : `· ${label[drawn]}`, `${spec.mode} ${id}: list says what the box says (${drawn})`);
    }
  }
  const before = p.listed(specs[0], 'code');
  assert.doesNotMatch(before, /Main(?:<\/a>)? · changed/, 'Before does not call a part changed');
  assert.match(before, /Old queue · removed/);
  assert.match(p.listed(specs[1], 'code'), /Main(?:<\/a>)? · changed/);
});

test('Plain draws a structure as one Now picture of its connected boxes, marked new, removed and changed', () => {
  const p = page(view(structureMap()), emptyReview());
  const d = view(structureMap()).intents[0].picture;
  const { html, specs } = p.structure(d, 'plain');
  assert.doesNotMatch(html, /class="compare"/, 'no Before and Now pair stacked in Plain');
  assert.equal(specs.length, 1);
  assert.deepEqual(specs[0].nodes.map((n) => n.id).sort(), ['main', 'old', 'store'], 'a box no arrow reaches is left out');
  assert.deepEqual(specs[0].edges.map((e) => `${e.label}:${e.status}`), ['writes:added', 'reads:removed']);
  assert.match(p.drawnBox('old', 'after', 'plain'), /st-removed/);
  assert.match(p.drawnBox('store', 'after', 'plain'), /st-added/);
  const goal = p.claim('behaviour-main', 'plain');
  assert.match(goal, /<div class="goal-diagram-body"><div class="graph-box graph-after">/);
});

test('Plain draws the relation that exists now when the map lists the removed one it replaced first', () => {
  const map = structureMap();
  map.system.relations = [{ from: 'main', to: 'store', label: 'polls', status: 'removed' }, { from: 'main', to: 'store', label: 'writes', status: 'added' },
    { from: 'main', to: 'old', label: 'reads', status: 'unchanged' }, { from: 'main', to: 'old', label: 'drained', status: 'removed' }];
  const p = page(view(map), emptyReview());
  const { specs } = p.structure(view(map).intents[0].picture, 'plain');
  assert.deepEqual(specs[0].edges.map((e) => `${e.from}>${e.to} ${e.label}:${e.status}`), ['main>store writes:added', 'main>old reads:unchanged'], 'one arrow per pair, the current one, in the map\'s order');
  const code = p.structure(view(map).intents[0].picture, 'code').specs;
  assert.deepEqual(code.map((spec) => spec.edges.map((e) => e.label)), [['reads'], ['writes']], 'Code\'s Before (no new Store) and Now (no Old queue) are as they were');
});

test('a Plain structure with no arrow between its boxes draws nothing: no loose boxes, no empty frame', () => {
  const map = structureMap();
  map.system.relations = [];
  map.intents[0].picture.show = ['main', 'store'];
  const p = page(view(map), emptyReview());
  const d = view(map).intents[0].picture;
  const { html, specs } = p.structure(d, 'plain');
  assert.equal(html, '');
  assert.equal(specs.length, 0, 'no graph is registered to draw');
  const goal = p.claim('behaviour-main', 'plain');
  assert.doesNotMatch(goal, /goal-diagram|has-diagram|graph-box|Not connected/);
  assert.deepEqual(p.structure(d, 'code').specs.map((spec) => `${spec.mode}:${spec.nodes.map((n) => n.id)}`), ['before:main', 'after:main,store'], 'Code still draws Before and Now');
});

test('Before folded on a phone keeps a removed stage\'s problem and what happens when it fails', () => {
  const map = structuredClone(sample);
  map.intents[0].picture = { type: 'flow', caption: 'A deploy', before: [{ id: 'deploy', label: 'Deploy all' }, { id: 'smoke', label: 'Smoke test', finding: 'one', else: { label: 'Roll back', finding: 'one' } }],
    now: [{ id: 'deploy', label: 'Deploy all' }] };
  const review = emptyReview(), p = page(view(map), review);
  const fold = (depth) => /<ol class="reflow-before"[\s\S]*?<\/ol>/.exec(p.lanes('main', depth))[0];
  for (const depth of ['plain', 'code']) {
    const item = /<li class="ch-removed">[\s\S]*<\/li>/.exec(fold(depth))[0];
    assert.equal((item.match(/class="flow-flag"/g) ?? []).length, 2, `${depth}: the stage's problem and its failure branch's problem both link`);
    assert.match(item, /<span class="flow-tag">removed<\/span> <a class="flow-flag" href="[^"]+"/);
    assert.match(item, /<div class="flow-fails flagged">[\s\S]*if it fails[\s\S]*Roll back/);
    const wide = /<div class="lane lane-before"[\s\S]*?<div class="lane lane-now"/.exec(p.lanesNative('main', depth))[0];
    assert.equal((wide.match(/class="flow-flag"/g) ?? []).length, 2, `${depth}: as many as the wide picture`);
  }
  review.dismissed = { one: true };
  assert.doesNotMatch(fold('plain'), /flow-flag/, 'a dismissed problem is not flagged');
  assert.match(fold('plain'), /Roll back/, 'its failure branch stays');
});

test('a dismissed problem is not flagged on a sequence drawn at full width', () => {
  const map = structuredClone(sample);
  map.intents[0].picture = { type: 'sequence', caption: 'What happens', actors: ['cli', 'main'], steps: [{ from: 'cli', to: 'main', text: 'start a trial copy' }, { at: 'main', text: 'checks the copy', finding: 'one' }] };
  for (const depth of ['plain', 'code']) {
    const review = emptyReview(), p = page(view(map), review);
    const seq = (html) => /<div class="seq-scroll"[\s\S]*?<\/div><\/div>/.exec(html)[0];
    assert.match(seq(p.claim('behaviour-main', depth)), /class="seq-flag"/, `${depth}: an open problem is flagged`);
    review.dismissed = { one: true };
    assert.doesNotMatch(seq(p.claim('behaviour-main', depth)), /class="seq-flag"/, `${depth}: a dismissed one is not`);
  }
});

test('Plain keeps a stage\'s link to its goal on a problem\'s page, and drops it only on that goal\'s own page', () => {
  const map = structuredClone(sample);
  map.findings[0].intent = 'main';
  const p = page(view(map), emptyReview());
  assert.equal(p.hit({ intent: 'main', label: 'A' }, 'behaviour-main', 'plain'), null, 'no link back to the goal being read');
  assert.match(p.hit({ intent: 'solo', label: 'A' }, 'behaviour-main', 'plain').cue, /Goal 2 ›/, 'another goal stays a link');
  assert.equal(p.ui().route.id, 'behaviour-main');
  const onProblem = p.hit({ intent: 'main', label: 'A' }, 'finding-one', 'plain');
  assert.equal(p.ui().route.id, 'finding-one');
  assert.match(onProblem?.cue ?? '', /Goal 1 ›/, 'on the problem page the stage still leads to its goal');
});

test('a flow on a phone lists Now in order and folds Before into one line, with no empty cells', () => {
  const map = structuredClone(sample);
  map.intents[0].picture = { type: 'flow', caption: 'A deploy', before: [{ id: 'deploy', label: 'Deploy all' }, { id: 'smoke', label: 'Smoke test' }],
    now: [{ id: 'marker', label: 'Read marker' }, { id: 'canary', label: 'Try one copy', approval: true }, { id: 'deploy', label: 'Deploy all', note: 'Only after the gate' }] };
  const p = page(view(map), emptyReview());
  const phone = p.lanes('main', 'plain');
  assert.doesNotMatch(phone, /—|reflow-side|reflow-stage|class="muted"/, 'no Before — / Now placeholders');
  const now = /<ol class="reflow-lane"[\s\S]*?<\/ol>/.exec(phone)[0];
  assert.deepEqual([...now.matchAll(/class="flow-label">(?:<span data-words>)?([^<]+)/g)].map((m) => m[1]), ['Read marker', 'Try one copy', 'Deploy all'], 'Now in its own order');
  assert.match(now, /<span class="flow-tag">new<\/span>[\s\S]*<span class="flow-tag">changed<\/span>/);
  assert.match(phone, /data-disclosure="before-stages"[^>]*><span>Before \(2 stages, 1 removed\)<\/span>/);
  assert.match(phone, /<ol class="reflow-before"[^>]*><li><span class="reflow-before-label">(?:<span data-words>)?Deploy all[\s\S]*<li class="ch-removed"><span class="reflow-before-label">(?:<span data-words>)?Smoke test(?:<\/span>)?<\/span> <span class="flow-tag">removed<\/span><\/li>/);
  // At full width each lane packs to the left, with no gap cells, and only Now marks a move.
  const wide = p.lanesNative('main', 'plain');
  assert.doesNotMatch(wide, /lane-gap/);
  const before = /<div class="lane lane-before"[\s\S]*?<div class="lane lane-now"/.exec(wide)[0];
  assert.equal((before.match(/role="listitem"/g) ?? []).length, 2);
  assert.doesNotMatch(before, /ch-moved|ch-changed|ch-new/);
});

test('a Plain problem card without an impact shows its title only, never the technical detail', () => {
  const map = structuredClone(sample);
  delete map.findings[0].impact;
  map.findings[0].detail = 'The `notes-api-release` ConfigMap is read by `read_release_marker`.';
  map.intents[0].behaviour[2].finding = undefined;
  map.findings[0].intent = 'main';
  const p = page(view(map), emptyReview());
  const plain = p.claim('behaviour-main', 'plain');
  const card = /<li class="goal-problem[^"]*"[\s\S]*?<\/li>/.exec(plain)[0];
  assert.match(card, /goal-problem is-high is-compact/);
  assert.match(card, /The failing version reaches every copy/);
  assert.doesNotMatch(card, /notes-api-release|read_release_marker|ConfigMap|goal-problem-impact/);
  assert.match(p.claim('finding-one', 'code'), /notes-api-release/, 'Code still explains it from the detail');
  assert.match(p.claim('finding-one', 'code'), /data-disclosure="technical-detail-only"[^>]*aria-expanded="true"/, 'without a plain explanation the detail opens by itself');
});

test('Layer 3: a goal zooms into its code, opens on the code, lists every change and zooms back out', () => {
  const map = structuredClone(sample);
  map.tour = [{ id: 'pic', title: 'How a release flows', say: 'See the flow.', picture: 'change', intent: 'main' }];
  const review = emptyReview(), p = page(view(map), review);
  assert.ok(p.at('behaviour-main', 'code').captures.includes('pic'), 'the goal has proof of its own');
  // Inspect the code shows code: the proof waits a tab away.
  const e = p.evidence('behaviour-main', 'code');
  assert.deepEqual(e.options, ['code', 'capture']);
  assert.equal(e.mode, 'code');
  // It opens on all its parts: the one file both parts touch, in the code pane.
  assert.equal(e.change, null);
  assert.deepEqual(e.reader.rows.map((r) => [r.file, r.keys]), [[0, ['main/core', 'main/extra']]]);
  // A proof the reviewer asks for still opens.
  p.ui().stop = 'pic';
  assert.equal(p.evidence('behaviour-main', 'code').mode, 'capture');
  p.ui().stop = null;
  const goal = p.claim('behaviour-main', 'code');
  assert.match(goal, /^<div class="code-layer is-goal"><header class="claim-head code-head"><nav class="layer-nav" aria-label="Zoom out"><a class="layer-back" href="#\/review\/behaviour-main\?depth=plain" data-fk="layer-back"[^>]*><span aria-hidden="true">←<\/span> Goal 1 · Overview<\/a><span class="layer-tag"/);
  assert.match(goal, /<h1><span data-words>Goal 1: Releases try one copy first<\/span><\/h1><p class="code-meta">1 file /);
  assert.doesNotMatch(goal, /goal-compare|goal-ownership|goal-problems-panel/, 'no Before and Now card, no ownership line, no problem cards');
  assert.deepEqual([...goal.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]), ['main/core', 'main/extra'], 'every part of the goal, in order');
  assert.match(goal, /<option value="" selected>All parts \(2\)<\/option>/);
  assert.match(goal, /<li class="file-item is-active" data-anchor="file:sample\.js"><button class="claim-row file-row" type="button" data-act="code-file" data-file="0" data-keys="main\/core main\/extra"[^>]*aria-pressed="true" aria-label="sample\.js, new file, 2 lines added, high problem, 2 parts">/);
  for (const fold of ['code-goal-problems', 'code-goal-cases']) assert.match(goal, new RegExp(`data-disclosure="${fold}"[^>]*aria-expanded="false"`), `${fold} starts folded`);
  assert.match(goal, /Cases &amp; test coverage \(2\)/, 'the case its problem holds waits on the problem');
  assert.ok(goal.indexOf('class="code-changes code-files"') > 0 && goal.indexOf('class="code-changes code-files"') < goal.indexOf('code-goal-problems') && goal.indexOf('code-goal-cases') < goal.indexOf('class="code-decision"'));
  // One part chosen: its files alone, its gist under the filter, and a way back to all.
  p.ui().change = 'main/extra';
  const chosen = p.claim('behaviour-main', 'code');
  assert.match(chosen, /<option value="main\/extra" selected aria-label="Part 2\. Other logic · 1 file">/);
  assert.match(chosen, /data-fk="part-all">All parts<\/button>/);
  assert.match(chosen, /data-keys="main\/extra"/);
  assert.doesNotMatch(chosen, /data-keys="main\/core/);
  p.ui().change = null;
  // A file counts as read once every part's code in it was on screen.
  review.opened = { 'main/core': true };
  assert.doesNotMatch(p.claim('behaviour-main', 'code'), /file-item[^"]*is-seen/);
  review.opened = { 'main/core': true, 'main/extra': true };
  assert.match(p.claim('behaviour-main', 'code'), /<li class="file-item is-active is-seen"[^>]*><button[^>]*aria-label="sample\.js, new file, 2 lines added, high problem, 2 parts, read">[\s\S]*?class="change-seen"/);
  review.opened = {};
  // Its remaining code and the routine edits share the outline and zoom out to the goal and the summary.
  assert.match(p.claim('code-main', 'code'), /class="layer-back" href="#\/review\/behaviour-main\?depth=plain"[\s\S]*?Goal 1 · Overview[\s\S]*class="code-meta">The rest of its code/);
  assert.match(p.claim('housekeeping', 'code'), /class="layer-back" href="#\/\?depth=plain"[^>]*>[\s\S]*?Back to summary<\/a>/);
  // The outline lists changes its code step approves: the page carries both checks, each named,
  // and V marks the code. Checking the goal never marks its code as read.
  const decision = /<div class="code-decision">[\s\S]*$/.exec(p.claim('behaviour-main', 'code'))[0];
  assert.match(decision, /data-id="behaviour-main" aria-pressed="false" title="Mark this goal’s overview and cases as checked[^"]*">Goal looks good<\/button>/);
  assert.match(decision, /data-id="code-main" aria-pressed="false" aria-keyshortcuts="V" title="[^"]*">Code looks good<\/button>/);
  p.check('behaviour-main', 'code');
  assert.equal(review.understood['behaviour-main'], true);
  assert.equal(review.understood['code-main'], undefined);
  const after = p.claim('behaviour-main', 'code');
  assert.match(after, /class="btn small step-check is-checked"[^>]*data-id="behaviour-main"[^>]*>Goal checked <span aria-hidden="true">✓<\/span>/);
  assert.match(after, /class="btn small step-check"[^>]*data-id="code-main"[^>]*>Code looks good<\/button>/, 'the code is not hidden under the goal\'s Checked');
  p.at('behaviour-main', 'code');
  assert.equal(p.checkTarget('behaviour-main'), 'code-main');
  // On Layer 2 Looks good stays the goal's own, and a goal whose code folds into it keeps one check for both.
  assert.match(p.claim('behaviour-main', 'plain'), /data-id="behaviour-main"[^>]*>Checked <span/);
  assert.doesNotMatch(p.claim('behaviour-main', 'plain'), /code-main/);
  const solo = /<div class="code-decision">[\s\S]*$/.exec(p.claim('behaviour-solo', 'code'))[0];
  assert.match(solo, /data-id="behaviour-solo"[^>]*aria-keyshortcuts="V"[^>]*>Looks good<\/button>/);
  assert.doesNotMatch(solo, /code-solo|Goal looks good|Code looks good/);
  p.check('behaviour-solo', 'code');
  assert.equal(review.understood['behaviour-solo'], true);
  assert.equal(review.understood['code-solo'], true, 'the folded code is approved with its goal');
});

test('Layer 3: a problem opens on its line, explains itself once, and folds the rest', () => {
  const p = page(view(), emptyReview());
  const e = p.evidence('finding-one', 'code');
  assert.equal(e.mode, 'code');
  assert.deepEqual(e.marked, { file: 0, hunk: 0, row: 0 });
  const html = p.claim('finding-one', 'code');
  assert.match(html, /<a class="layer-back" href="#\/review\/finding-one\?depth=plain"[^>]*>[\s\S]*?Back to problem<\/a><a class="layer-goal" href="#\/review\/behaviour-main\?depth=code"[^>]*>Goal 1<\/a>/);
  assert.match(html, /class="finding-impact"><span data-words>All copies get the failing version\.<\/span>/);
  for (const fold of ['technical-detail', 'finding-trust', 'affected-behaviour', 'finding-goal']) assert.match(html, new RegExp(`data-disclosure="${fold}"[^>]*aria-expanded="false"`), `${fold} starts folded`);
  assert.match(html, /<span>Affected cases \(1\)<\/span>/);
  assert.doesNotMatch(html, /class="trust-sentence"|finding-trust-chips/, 'the trust facts show once, as chips, inside How we know');
  assert.equal((html.match(/class="trust-chips"/g) ?? []).length, 1);
});

test('the code is a layer, not a mode: an address without a depth opens in words and Summary is always Layer 1', () => {
  const p = page(view(), emptyReview());
  assert.equal(p.go('#/review/behaviour-main?depth=code').depth, 'code', '?depth=code still opens the code');
  assert.equal(p.go('#/review/behaviour-main').depth, 'plain', 'nothing remembers Code for the next address');
  assert.equal(p.location.hash, '#/review/behaviour-main?depth=plain');
  assert.equal(p.go('#/review/finding-one?at=row:0:0:0').depth, 'code', 'an old line address still opens the code');
  // The band has no Plain | Code switch; its Summary tab and brand lead to Layer 1 from the code.
  const band = p.bandAt('behaviour-main', 'code');
  assert.doesNotMatch(band, /depth-switch|data-act="depth"/);
  assert.match(band, /<a class="area-tab" href="#\/\?depth=plain" data-fk="area-summary"/);
  assert.match(band, /class="band-brand" href="#\/\?depth=plain"/);
  // Back and Next from the code open the next goal or problem in words (Layer 2); a step only
  // the code shows stays in the code. The first step's Back leads to the summary in words.
  assert.match(p.footer('behaviour-main', 'code'), /class="btn small foot-back" href="#\/\?depth=plain"/);
  assert.match(p.footer('behaviour-main', 'code'), /class="btn small foot-next" href="#\/review\/finding-one\?depth=plain"/);
  assert.match(p.footer('finding-one', 'code'), /class="btn small foot-next" href="#\/review\/behaviour-solo\?depth=plain"[^>]*>Next: Goal 2 →/);
  assert.match(p.footer('finding-one', 'code'), /class="btn small foot-back" href="#\/review\/behaviour-main\?depth=plain"/);
  assert.match(p.footer('behaviour-solo', 'code'), /class="btn small foot-next" href="#\/review\/code-main\?depth=code"[^>]*>Next: Goal 1 code →/);
  assert.match(p.footer('code-main', 'code'), /class="btn small foot-next" href="#\/review\/housekeeping\?depth=code"[^>]*>Next: Housekeeping →/);
  assert.match(p.footer('housekeeping', 'code'), /class="btn small foot-back" href="#\/review\/code-main\?depth=code"/);
  // N, P and the arrows go exactly where the footer does.
  for (const [id, direction, to] of [['behaviour-main', -1, '#/?depth=plain'], ['behaviour-main', 1, '#/review/finding-one?depth=plain'],
    ['finding-one', 1, '#/review/behaviour-solo?depth=plain'], ['behaviour-solo', 1, '#/review/code-main?depth=code'], ['code-main', -1, '#/review/behaviour-solo?depth=plain']]) {
    p.at(id, 'code');
    p.location.hash = `#/review/${id}?depth=code`;
    p.move(direction);
    assert.equal(p.location.hash, to, `${id} ${direction > 0 ? 'N' : 'P'}`);
  }
  // D zooms out of a problem's code to the problem itself.
  p.at('finding-one', 'code');
  p.location.hash = '#/review/finding-one?depth=code';
  p.setDepth('plain');
  assert.equal(p.location.hash, '#/review/finding-one?depth=plain');
  assert.match(p.keys(), /<kbd>D<\/kbd><\/dt><dd>Zoom into the code of this goal or problem, or back out to plain words/);
});

test('Layer 3 is two panes, the goal\'s file list and the code: no second file column', () => {
  const p = page(view(), emptyReview());
  p.window.innerWidth = 1600;
  for (const hash of ['#/review/behaviour-main?depth=code', '#/review/finding-one?depth=code', '#/review/housekeeping?depth=code']) {
    const html = p.paint(hash);
    assert.match(html, /<main class="workbench code-workbench"/, hash);
    assert.doesNotMatch(html, /files-rail|files-folded|id="files-by-goal"|files-pane-btn|atlas-sheet/, hash);
    assert.equal((html.match(/<section class="pane /g) ?? []).length, 2, `${hash}: the list and the code`);
  }
  // Files by goal is still a sheet, opened with A or from Contents.
  p.ui().atlas = true;
  const sheet = p.repaint();
  assert.match(sheet, /<dialog class="atlas-sheet" aria-label="Files by goal"><aside id="files-by-goal"/);
  assert.doesNotMatch(sheet, /files-pane-btn/);
  assert.doesNotMatch(p.keys(), /hide or show the file list/, 'no left-rail toggle is advertised');
  assert.match(p.keys(), /<kbd>J \/ K<\/kbd><\/dt><dd>Move through the files on the left/);
});

test('Architecture zooms into a file\'s code with the same card, and its code leads back to the words', () => {
  const p = page(view(sample, files.map((f) => ({ ...f, component: 'main' }))), emptyReview());
  const plain = p.arch('main', 'plain', 0);
  assert.match(plain, /<div class="arch-codeswitch"><button type="button" class="zoom-in" data-act="depth" data-fk="arch-show-code" data-depth="code" aria-keyshortcuts="D">[\s\S]*?<span class="zoom-in-title">Show the code<\/span>/);
  const code = p.arch('main', 'code', 0);
  assert.match(code, /<a class="layer-back arch-layer-back" href="#\/map\/main\?depth=plain&file=sample\.js" data-fk="arch-back-plain"[^>]*><span aria-hidden="true">←<\/span> Back to plain<\/a>/);
  assert.doesNotMatch(code, /arch-show-code/);
});

test('Layer 3: the goal page\'s code check follows its changes across rounds, so a changed note asks for a re-check', async () => {
  const { decisionClaims, reconcileClaims, snapshotRound, computeDelta, reconcileReviewForRound } = await import('../src/delta.js');
  const first = structuredClone(sample);
  first.intents[0].changes[1].note = 'Retries once.';
  const review = emptyReview(), p = page(view(first), review);
  // Open the goal's code, pick its second change and approve what the page lists.
  p.at('behaviour-main', 'code');
  p.ui().change = 'main/extra';
  assert.match(p.claim('behaviour-main', 'code'), /<option value="main\/extra" selected/);
  p.toggle(p.checkTarget('behaviour-main'));
  p.toggle('behaviour-main');
  assert.deepEqual(Object.keys(review.understood).sort(), ['behaviour-main', 'code-main']);
  review.claims = { understood: { ...decisionClaims(view(first), files).understood }, dismissed: {} };
  // Round 2 edits only that change's note.
  const second = structuredClone(first);
  second.intents[0].changes[1].note = 'Retries twice.';
  const archive = snapshotRound(1, { map: first, files, skeleton: {} });
  const delta = computeDelta(archive, files, second, review);
  assert.ok(delta.recheckSteps.includes('code-main'), 'the code step owns the note');
  const next = reconcileReviewForRound(review, delta, view(first).reviewPlan, 2);
  reconcileClaims(next, decisionClaims(view(second), files), 2);
  assert.equal(next.understood['code-main'], undefined);
  const data = { ...view(second), delta };
  const q = page(data, next);
  q.ui().change = 'main/extra';
  const html = q.claim('behaviour-main', 'code');
  assert.match(html, /<option value="main\/extra" selected/);
  assert.match(html, /<p class="round-banner"><strong>Its code:<\/strong> [^<]*re-check/, 'the re-check shows on the page that lists the change');
  assert.match(html, /data-id="code-main" aria-pressed="false"[^>]*>Code looks good<\/button>/, 'never hidden under a Checked badge');
  assert.doesNotMatch(html, /data-id="code-main" aria-pressed="true"/);
});

test('Layer 3: picking another change after a line address marks nothing of the old change', () => {
  const review = emptyReview(), p = page(view(), review);
  p.go('#/review/behaviour-main?depth=code&at=row:0:0:0');
  assert.deepEqual(p.routedEvidence().marked, { file: 0, hunk: 0, row: 0 }, 'the address marks its line');
  assert.match(p.routed(), /<h2>Code at line 1<\/h2>/);
  // The reviewer picks the goal's other change in the outline.
  p.ui().change = 'main/extra'; p.ui().mode = 'code';
  const e = p.routedEvidence();
  assert.equal(e.change.key, 'main/extra');
  assert.equal(e.marked, null, 'the old change\'s line is not kept');
  const code = p.routed();
  assert.match(code, /<div class="evidence-code-head"><h2>Other logic<\/h2>/, 'the heading names the chosen change');
  assert.match(code, /data-anchor="change:main\/extra"/);
  assert.match(code, /data-key="change:main\/extra"[^>]*>Comment on this change/, 'comments go to the chosen change');
  assert.doesNotMatch(code, /review-anchor/, 'no line of the first change stays marked');
  // Picking the change that shows the line keeps it marked.
  p.ui().change = 'main/core';
  assert.deepEqual(p.routedEvidence().marked, { file: 0, hunk: 0, row: 0 });
});

test('Layer 3: a case with proof opens its proof even when the page was entered through Inspect the code', () => {
  const map = structuredClone(sample);
  map.tour = [{ id: 'pic', title: 'How a release flows', say: 'See the flow.', picture: 'change' }];
  map.intents[0].behaviour[0].seen = 'pic';
  const p = page(view(map), emptyReview());
  p.go('#/review/behaviour-main?depth=code&view=code');
  assert.equal(p.ui().route.codeFirst, true);
  assert.equal(p.ui().phone, 'code');
  assert.equal(p.evidence('behaviour-main', 'code').mode, 'code', 'the card opens on the code');
  p.go('#/review/behaviour-main?depth=code&view=code');
  p.choose({ dataset: { act: 'claim-row', fk: 'row-main-0', stop: 'pic' } });
  const e = p.evidence('behaviour-main', 'code');
  assert.equal(e.stop.id, 'pic');
  assert.equal(e.mode, 'capture', 'the chosen proof wins over view=code');
});

test('a goal whose first change is routine opens on its own change, and its card counts only what the code page lists', () => {
  const map = structuredClone(sample);
  map.intents[1].changes = [{ id: 'cfg', title: 'Settings rename', mechanical: true, refs: ['config.txt'] }, { id: 'only', title: 'The fix', refs: ['other.js:1'] }];
  map.intents.splice(2, 1);
  const p = page(view(map), emptyReview());
  const goal = p.claim('behaviour-solo', 'code');
  assert.deepEqual([...goal.matchAll(/data-act="code-file" data-file="(\d+)" data-keys="([^"]+)"/g)].map((m) => [m[1], m[2]]), [['1', 'solo/only']], 'the routine edit reads in the housekeeping');
  assert.doesNotMatch(goal, /class="part-filter"/, 'one part needs no filter');
  assert.match(goal, /<li class="file-item is-active" data-anchor="change:solo\/only"><button[^>]*data-keys="solo\/only"/, 'the list marks the file on screen');
  assert.equal(p.evidence('behaviour-solo', 'code').change.key, 'solo/only');
  // The goal step shows its one change in full, so its code step folds into it.
  assert.equal(p.at('behaviour-solo', 'code').merged, 'code-solo');
  assert.ok(!p.queue('code').some((s) => s.id === 'code-solo'));
  assert.ok(p.queue('code').some((s) => s.kind === 'housekeeping' && s.groups.some((g) => g.changes.includes('solo/cfg'))));
  assert.match(p.claim('behaviour-solo', 'plain'), /aria-label="Inspect the code: 1 change across 1 file, opens this goal’s code"[\s\S]*?<span class="zoom-in-sub">1 change across 1 file<\/span>/);
});

test('a problem whose line lies outside the stored diff opens on its code without promising the line', () => {
  const map = structuredClone(sample);
  map.findings.push({ id: 'far', title: 'The retry loop never ends', severity: 'medium', file: 'other.js', line: 40, intent: 'solo', detail: 'It loops.', impact: 'Runs forever.' });
  const data = view(map);
  const far = data.findings.find((f) => f.id === 'far');
  assert.ok(far.path && !far.row, 'a path without a stored line');
  const p = page(data, emptyReview());
  const card = /<a class="zoom-in"[\s\S]*?<\/a>/.exec(p.claim('finding-far', 'plain'))?.[0] ?? '';
  assert.match(card, /href="#\/review\/finding-far\?depth=code&view=code" data-fk="code-bridge" aria-label="Inspect the related code: opens this problem’s code"/);
  assert.match(card, /<span class="zoom-in-title">Inspect the related code<\/span><span class="zoom-in-sub">Opens the code this problem is about<\/span>/);
  assert.doesNotMatch(card, /at=row|right where/);
  assert.equal(p.go('#/review/finding-far?depth=code&view=code').phone, 'code', 'a phone opens on the Code tab');
});

test('Architecture in the code layer leads back to plain words at every level, once', () => {
  const p = page(view(sample, files.map((f) => ({ ...f, component: 'main' }))), emptyReview());
  const component = p.arch('main', 'code');
  assert.match(component, /<header class="arch-head"><div class="arch-zoomout"><a class="layer-back arch-layer-back" href="#\/map\/main\?depth=plain" data-fk="arch-back-plain" aria-label="Back to this part of the system in plain words"/);
  for (const level of ['context', 'system']) assert.match(p.arch(level, 'code'), /data-fk="arch-back-plain"/, level);
  const file = p.arch('main', 'code', 0);
  assert.equal((file.match(/data-fk="arch-back-plain"/g) ?? []).length, 1, 'a text file shows it once');
  assert.doesNotMatch(p.arch('main', 'plain'), /arch-back-plain/);
});

test('the housekeeping keeps each numbered goal\'s comment and thread beside its routine edits', () => {
  const map = structuredClone(sample);
  map.intents[0].changes.push({ id: 'fmt', title: 'Formatting', mechanical: true, refs: ['config.txt'] });
  map.intents[1].changes.push({ id: 'ws', title: 'Whitespace', mechanical: true, refs: ['config.txt'] });
  const review = emptyReview();
  review.comments.push({ id: 'c1', kind: 'question', text: 'Why reformat here?', replies: [], target: { type: 'intent', id: 'main', key: 'intent:main', label: 'Goal 1' } });
  const p = page(view(map), review);
  const house = p.claim('housekeeping', 'code');
  const group = (title) => new RegExp(`<section class="code-changes house-group"><h2><span data-words>${title}<\\/span><\\/h2>[\\s\\S]*?<\\/section>`).exec(house)?.[0] ?? '';
  const main = group('Goal 1: Releases try one copy first'), solo = group('Goal 2: One small fix');
  assert.match(main, /data-act="code-file" data-file="2" data-group="main" data-keys="main\/fmt"/);
  assert.match(main, /data-act="comment" data-key="intent:main"[^>]*>Comment on this goal<\/button>/);
  assert.match(main, /id="comment-c1"[\s\S]*Why reformat here\?/, 'the goal\'s thread stays with its edits');
  assert.match(solo, /data-act="comment" data-key="intent:solo"[^>]*>Comment on this goal<\/button>/);
  assert.equal((house.match(/data-act="step-check"/g) ?? []).length, 1, 'one Looks good for the routine edits');
});

test('closing the technical detail on an explained problem never hides the only explanation of another', () => {
  const map = structuredClone(sample);
  map.findings.push({ id: 'bare', title: 'The marker is read twice', severity: 'low', intent: 'solo', file: 'other.js', line: 1, detail: 'read_marker runs twice per call.' });
  const p = page(view(map), emptyReview());
  const explained = p.claim('finding-one', 'code');
  assert.match(explained, /data-disclosure="technical-detail"[^>]*aria-expanded="false"/);
  p.ui().disclosures.set('technical-detail', true);
  p.ui().disclosures.set('technical-detail', false);
  const bare = p.claim('finding-bare', 'code');
  assert.match(bare, /data-disclosure="technical-detail-only"[^>]*aria-expanded="true"[\s\S]*?read_marker/, 'its detail stays open');
  // The part filter and the file list name a problem's severity to a screen reader too.
  const goal = p.claim('behaviour-main', 'code');
  assert.match(goal, /<option value="main\/core" aria-label="Part 1\. Core logic · 1 file · high problem">/);
  assert.match(goal, /data-file="0"[^>]*aria-label="sample\.js, [^"]*high problem/);
  assert.match(goal, /class="change-flag severity-dot-high"/);
});

test('Layer 3: editing a finding-claimed change note also invalidates the goal outline check', async () => {
  const { decisionClaims, reconcileClaims, snapshotRound, computeDelta, reconcileReviewForRound } = await import('../src/delta.js');
  // Case 1: main has main/core (claimed by open finding-one) and main/extra (in code-main).
  const first = structuredClone(sample);
  first.intents[0].changes[0].note = 'First note.';
  const review = emptyReview();
  review.understood['behaviour-main'] = true;
  review.understood['code-main'] = true;
  review.claims = { understood: { ...decisionClaims(view(first), files).understood }, dismissed: {} };
  const second = structuredClone(first);
  second.intents[0].changes[0].note = 'Revised first note.';
  const archive = snapshotRound(1, { map: first, files, skeleton: {} });
  const delta = computeDelta(archive, files, second, review);
  assert.ok(delta.recheckSteps.includes('code-main'), 'code-main covers every change displayed in the goal outline');
  const next = reconcileReviewForRound(review, delta, view(first).reviewPlan, 2);
  reconcileClaims(next, decisionClaims(view(second), files), 2);
  assert.equal(next.understood['code-main'], undefined);
  const html = page({ ...view(second), delta }, next).claim('behaviour-main', 'code');
  assert.match(html, /<p class="round-banner"><strong>Its code:<\/strong> [^<]*re-check/);
  assert.match(html, /data-id="code-main" aria-pressed="false"[^>]*>Code looks good<\/button>/);

  // Case 2: a 1-change goal whose only displayed change is claimed by an open finding (no live code-* step).
  const oneA = structuredClone(sample);
  oneA.intents[0].changes = [oneA.intents[0].changes[0]];
  oneA.intents[0].changes[0].note = 'Only note.';
  const rev2 = emptyReview();
  rev2.understood['behaviour-main'] = true;
  rev2.claims = { understood: { ...decisionClaims(view(oneA), files).understood }, dismissed: {} };
  const oneB = structuredClone(oneA);
  oneB.intents[0].changes[0].note = 'Revised only note.';
  const arch2 = snapshotRound(1, { map: oneA, files, skeleton: {} });
  const delta2 = computeDelta(arch2, files, oneB, rev2);
  assert.ok(delta2.recheckSteps.includes('behaviour-main'), 'behaviour-main covers the outline when no separate code step exists');
  const next2 = reconcileReviewForRound(rev2, delta2, view(oneA).reviewPlan, 2);
  reconcileClaims(next2, decisionClaims(view(oneB), files), 2);
  assert.equal(next2.understood['behaviour-main'], undefined);
});

test('a path-only finding opens its own stored file instead of an unrelated change of its goal', () => {
  const map = structuredClone(sample);
  // Goal main's first change touches sample.js; the finding names config.txt outside the stored diff.
  map.findings.push({ id: 'cfg', title: 'Config timeout is missing', severity: 'medium', file: 'config.txt', line: 40, intent: 'main', detail: 'Missing timeout.', impact: 'Waits forever.' });
  const data = view(map);
  const cfg = data.findings.find((f) => f.id === 'cfg');
  assert.ok(cfg.path === 'config.txt' && !cfg.row && !cfg.change);
  const p = page(data, emptyReview());
  p.go('#/review/finding-cfg?depth=code&view=code');
  const e = p.routedEvidence();
  assert.equal(e.change, null, 'does not fall back to sample.js change');
  assert.equal(data.files[e.file]?.path, 'config.txt');
  const code = p.routed();
  assert.match(code, /<h2>config\.txt<\/h2>/);
  assert.match(code, /data-key="file:config\.txt"[^>]*>Comment on this file/);
  assert.doesNotMatch(code, /Core logic|Comment on this change/);
});

test('Housekeeping D shortcut matches its Back to summary link even without a housekeeping goal', () => {
  const map = structuredClone(sample);
  map.intents[0].changes.push({ id: 'fmt', title: 'Formatting', mechanical: true, refs: ['config.txt'] });
  const p = page(view(map), emptyReview());
  const house = p.claim('housekeeping', 'code');
  assert.match(house, /class="layer-back" href="#\/\?depth=plain"[^>]*aria-keyshortcuts="D"[^>]*><span aria-hidden="true">←<\/span> Back to summary<\/a>/);
  p.go('#/review/housekeeping?depth=code');
  p.setDepth('plain');
  assert.equal(p.location.hash, '#/?depth=plain', 'D zooms out to summary, not the first numbered goal');
});

// A goal of three parts over three files: two parts overlap in app.js, one sits alone in other.js.
const multiFiles = [
  { path: 'src/app.js', status: 'modified', additions: 3, deletions: 1, lang: 'slash',
    hunks: [{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 5, rows: [['ctx', 1, 1, 'a();'], ['del', 2, null, 'old();'], ['add', null, 2, 'b();'], ['add', null, 3, 'c();'], ['add', null, 4, 'd();'], ['ctx', 3, 5, 'e();']] }],
    code: { before: 'a();\nold();\ne();\n', after: 'a();\nb();\nc();\nd();\ne();\n' } },
  { path: 'src/util.js', status: 'added', additions: 2, deletions: 0, lang: 'slash', hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 2, rows: [['add', null, 1, 'u();'], ['add', null, 2, 'v();']] }],
    code: { before: null, after: 'u();\nv();\n' } },
  { path: 'other.js', status: 'added', additions: 1, deletions: 0, lang: 'slash', hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, rows: [['add', null, 1, 'w();']] }],
    code: { before: null, after: 'w();\n' } },
];
const multiMap = {
  title: 'Parts', why: 'Read a goal file by file.',
  intents: [{ id: 'multi', title: 'Three parts', before: 'One', after: 'Three',
    changes: [
      { id: 'a', title: 'First part', note: 'Adds `b` and the helper. Then more.', refs: ['src/app.js:2-3', 'src/util.js'] },
      { id: 'b', title: 'Second part', note: 'Adds `d`.', refs: ['src/app.js:3-4'] },
      { id: 'c', title: 'Third part', note: 'Adds `w`.', refs: ['other.js'] },
    ],
    behaviour: [{ when: 'It runs', before: 'One thing', after: 'Three things', tested: 'yes' }] }],
  findings: [{ id: 'w', title: 'w runs twice', severity: 'medium', file: 'other.js', line: 1, detail: 'Twice.', impact: 'Twice.' }],
};
const multiPage = (review = emptyReview()) => page(view(multiMap, multiFiles), review);
const rowsOf = (html, key) => (html.match(new RegExp(`data-row="${key}"`, 'g')) ?? []).length;

test('Layer 3 opens every code view as a Diff, first of its four versions', () => {
  const p = multiPage();
  const pressed = (html) => [...html.matchAll(/data-act="code-view"[^>]*data-view="(\w+)"[^>]*aria-pressed="(true|false)"[^>]*>([^<]+)</g)].map((m) => [m[3], m[2]]);
  const order = [['Diff', 'true'], ['New', 'false'], ['Original', 'false'], ['Side by side', 'false']];
  p.go('#/review/behaviour-multi?depth=code');
  assert.deepEqual(pressed(p.routed()), order, 'a goal\'s code');
  p.go('#/review/finding-w?depth=code');
  assert.deepEqual(pressed(p.routed()), order, 'a problem\'s code');
  assert.match(p.routed(), /<table class="diff/, 'the Diff table, not the New reader');
  p.go('#/review/behaviour-multi?depth=code&file=src%2Fapp.js');
  assert.deepEqual(pressed(p.peek(0)), order, 'a file peek');
  const arch = page(view(multiMap, multiFiles.map((f) => ({ ...f, component: 'main' }))), emptyReview());
  arch.ui().depth = 'code'; arch.ui().route = { map: 'main', mapFile: 0 };
  assert.deepEqual(pressed(arch.archWhole(0)), order, 'Architecture\'s whole file');
  // The reader can still switch: New shows the file's lines, and the choice holds.
  p.go('#/review/behaviour-multi?depth=code');
  p.ui().codeView = 'after';
  assert.match(p.routed(), /data-view="after"[^>]*aria-pressed="true"/);
});

test('Layer 3 lists a goal\'s files once, all parts at first, and filters them to one part', () => {
  const p = multiPage();
  p.go('#/review/behaviour-multi?depth=code');
  const all = p.claim('behaviour-multi', 'code');
  const listed = (html) => [...html.matchAll(/data-act="code-file" data-file="(\d+)" data-keys="([^"]+)"/g)].map((m) => [Number(m[1]), m[2]]);
  assert.deepEqual(listed(all), [[0, 'multi/a multi/b'], [1, 'multi/a'], [2, 'multi/c']], 'each file once, in the order the parts name them');
  assert.match(all, /<h2 id="code-files-h">Files <span class="sum-subcount">3<\/span><\/h2><div class="part-filter">/);
  assert.match(all, /<option value="" selected>All parts \(3\)<\/option><option value="multi\/a" aria-label="Part 1\. First part · 2 files">1\. First part · 2 files<\/option>/);
  assert.match(all, /<option value="multi\/c" aria-label="Part 3\. Third part · 1 file · medium problem">/);
  assert.match(all, /<span class="file-name"><span class="file-dir">src\/<wbr><\/span><span class="file-base">app\.js<\/span><\/span>/, 'the name strong, the directory quiet');
  assert.match(all, /data-file="0"[^>]*>[\s\S]*?<span class="file-parts">2 parts<\/span>[\s\S]*?class="file-delta"/, 'a file two parts touch says so');
  assert.match(all, /data-file="2"[^>]*aria-label="other\.js, new file, 1 line added, medium problem">[\s\S]*?severity-dot-medium/);
  assert.doesNotMatch(all, /part-all|part-active/, 'no reset while every part shows');
  // One part: its files alone, its gist, a way back.
  p.selectPart('multi/a');
  const one = p.claim('behaviour-multi', 'code');
  assert.deepEqual(listed(one), [[0, 'multi/a'], [1, 'multi/a']]);
  assert.match(one, /<option value="multi\/a" selected/);
  assert.match(one, /<div class="part-active"[^>]*><p class="part-gist"><span data-words>Adds <code>b<\/code> and the helper\.<\/span><\/p><button[^>]*data-fk="part-all">All parts<\/button><\/div>/);
  assert.doesNotMatch(one, /file-parts/, 'no part count once one part shows');
  p.selectPart(null);
  assert.equal(p.reader().part, null);
  assert.equal(listed(p.claim('behaviour-multi', 'code')).length, 3, 'All parts lists every file again');
  // ‹ and › step through All parts and each part, and around.
  const steps = [];
  for (let i = 0; i < 4; i++) { p.stepPart(1); steps.push(p.reader().part); }
  assert.deepEqual(steps, ['multi/a', 'multi/b', 'multi/c', null]);
  p.stepPart(-1);
  assert.equal(p.reader().part, 'multi/c');
  assert.match(p.keys(), /Move through the files on the left/);
});

test('Layer 3 shows a file across a goal\'s parts once, and one part\'s diff with its note', () => {
  const review = emptyReview();
  review.comments.push({ id: 'c1', kind: 'question', text: 'Why d?', replies: [], target: { type: 'change', key: 'change:multi/b', id: 'multi/b', label: 'Second part' } });
  const p = multiPage(review);
  p.go('#/review/behaviour-multi?depth=code');
  const e = p.routedEvidence();
  assert.equal(e.change, null);
  assert.deepEqual(e.reader.runs, [{ file: 0, hunk: 0, from: 1, to: 4 }], 'the overlapping runs of both parts merge into one');
  const code = p.routed();
  assert.match(code, /<h2><a class="code-file-title" href="#\/review\/behaviour-multi\?[^"]*file=src%2Fapp\.js" data-act="peek"[^>]*><span class="file-dir">src\/<wbr><\/span><span class="file-base">app\.js<\/span><\/a><\/h2>/, 'the file names the pane, and opens its peek');
  assert.doesNotMatch(code, /class="excerpt-head"><a class="path"/, 'the heading names the file once');
  for (const row of ['0:0:1', '0:0:2', '0:0:3', '0:0:4']) assert.equal(rowsOf(code, row), 1, `row ${row} once`);
  assert.match(code, /<div class="part-strip" role="group" aria-label="Parts in this file"><span class="part-strip-label">Parts<\/span><button type="button" class="part-pill" data-act="part" data-key="multi\/a"[^>]*aria-label="Show only part 1: First part"/);
  assert.match(code, /data-key="multi\/b"[^>]*aria-label="Show only part 2: Second part"/);
  // The parts' notes and comments wait below the diff, open where a thread already is.
  assert.match(code, /data-disclosure="code-part-notes"[^>]*aria-expanded="true"[^>]*><span>Notes and comments \(2 parts\)/);
  assert.ok(code.indexOf('<table class="diff') < code.indexOf('code-part-notes'), 'the diff first');
  assert.match(code, /data-key="change:multi\/a"[^>]*>Comment on this change[\s\S]*data-key="change:multi\/b"[^>]*>Comment on this change[\s\S]*Why d\?/);
  // Another file in All parts.
  p.selectFile(1);
  assert.equal(p.ui().phone, 'code', 'a phone shows the Code tab');
  assert.match(p.routed(), /file-base">util\.js</);
  assert.match(p.claim('behaviour-multi', 'code'), /<li class="file-item is-active"[^>]*><button[^>]*data-file="1"/);
  // A part pill isolates that part: its title, its note, its comment, its lines in the file.
  p.go('#/review/behaviour-multi?depth=code');
  p.selectPart('multi/b');
  const part = p.routed();
  assert.match(part, /<div class="evidence-code-head[^"]*"><h2>Second part<\/h2>/);
  assert.match(part, /class="prose change-note" data-words><p>Adds <code>d<\/code>\.<\/p>/);
  assert.match(part, /data-key="change:multi\/b"[^>]*>Comment on this change/);
  assert.doesNotMatch(part, /part-strip|code-part-notes/);
  assert.deepEqual(p.routedEvidence().reader.runs, p.routedEvidence().change.excerpts, 'only the second part\'s lines');
  assert.equal(rowsOf(part, '0:0:1'), 0, 'the first part\'s own line is not shown');
});

test('Layer 3 addresses: a part picks the filter and its first file, a line picks its file, and another pick drops a stale mark', () => {
  const p = multiPage();
  p.go('#/review/behaviour-multi?depth=code&at=change:multi/c');
  assert.equal(p.reader().part, 'multi/c');
  assert.equal(p.reader().file, 2);
  assert.equal(p.ui().phone, 'code');
  p.go('#/review/behaviour-multi?depth=code&at=row:1:0:1');
  assert.equal(p.reader().part, null, 'a line keeps every part listed');
  assert.equal(p.reader().file, 1, 'and opens its file');
  assert.deepEqual(p.routedEvidence().marked, { file: 1, hunk: 0, row: 1 });
  assert.match(p.routed(), /<h2>Code at line 2<\/h2>[\s\S]*data-row="1:0:1" aria-current="location"/);
  p.selectFile(0);
  assert.equal(p.routedEvidence().marked, null, 'another file drops the mark');
  assert.doesNotMatch(p.routed(), /review-anchor/);
  p.selectFile(1);
  assert.deepEqual(p.routedEvidence().marked, { file: 1, hunk: 0, row: 1 }, 'back on its file, the line it shows is marked again');
  p.selectPart('multi/b');
  assert.equal(p.routedEvidence().marked, null, 'a part that does not show the line drops it');
});

test('Layer 3 counts a part as read once each of its files was on screen', () => {
  const review = emptyReview(), p = multiPage(review);
  p.go('#/review/behaviour-multi?depth=code');
  p.shown();
  assert.deepEqual(Object.keys(review.opened).sort(), ['multi/b'], 'app.js finishes the second part; the first still has util.js');
  p.selectFile(1); p.shown();
  assert.deepEqual(Object.keys(review.opened).sort(), ['multi/a', 'multi/b']);
  assert.match(p.claim('behaviour-multi', 'code'), /<li class="file-item is-seen"[^>]*><button[^>]*data-file="0"/);
  assert.doesNotMatch(p.claim('behaviour-multi', 'code'), /<li class="file-item[^"]*is-seen"[^>]*><button[^>]*data-file="2"/);
});

test('Layer 3 routine edits list each goal\'s files under that goal and open as a Diff', () => {
  const map = structuredClone(sample);
  map.intents[0].changes.push({ id: 'fmt', title: 'Formatting', mechanical: true, refs: ['config.txt'] });
  map.intents[1].changes.push({ id: 'ws', title: 'Whitespace', mechanical: true, refs: ['config.txt'] });
  const p = page(view(map), emptyReview());
  p.go('#/review/housekeeping?depth=code');
  const house = p.claim('housekeeping', 'code');
  assert.doesNotMatch(house, /part-filter/);
  assert.match(house, /data-file="2" data-group="main" data-keys="main\/fmt"[^>]*aria-pressed="true"/);
  assert.match(house, /data-file="2" data-group="solo" data-keys="solo\/ws"[^>]*aria-pressed="false"/, 'the same file under each goal, each its own row');
  assert.match(p.routed(), /<h2><a class="code-file-title"[^>]*>[\s\S]*?config\.txt<\/span><\/a><\/h2>[\s\S]*?<span class="part-strip-label">Edits here<\/span><span class="part-pill is-static"[^>]*><span class="part-pill-title">Formatting<\/span>[\s\S]*<table class="diff[^"]*"><tbody><tr class="add" data-row="2:0:0">/, 'its one routine edit, as a Diff');
  p.selectFile(2, 'solo');
  assert.equal(p.routedEvidence().change.key, 'solo/ws');
  assert.match(p.claim('housekeeping', 'code'), /data-group="solo" data-keys="solo\/ws"[^>]*aria-pressed="true"/);
});

// ---------- Layer 3 file list: review findings ----------
const multiArch = () => page(view({ ...multiMap, system: { name: 'Parts', containers: [{ id: 'cli', name: 'CLI', components: [{ id: 'main', name: 'Main', status: 'changed', files: multiFiles.map((f) => f.path) }] }] } },
  multiFiles.map((f) => ({ ...f, component: 'main' }))), emptyReview());
const fakeStage = (rows = true) => (selector) => selector === '.arch-stage' ? { getClientRects: () => [{}], querySelector: () => (rows ? {} : null) } : null;

test('Layer 3 keeps the step\'s file list over a file peek and an unclaimed line, on a goal and the routine edits', () => {
  const p = multiPage();
  const peek = p.paint('#/review/behaviour-multi?depth=code&file=src%2Fapp.js');
  assert.match(peek, /class="file-peek"/);
  assert.match(peek, /<li class="file-item is-active"[^>]*><button[^>]*data-file="0"/, 'the peeked file is the one marked in the list');
  assert.match(peek, /data-file="1"[^>]*aria-pressed="false"/);
  const line = p.paint('#/review/behaviour-multi?depth=code&at=row:0:0:0');
  assert.equal(p.ui().route.file, 0, 'a context line no part shows opens its file as a peek');
  assert.match(line, /class="file-peek"[\s\S]*data-row="0:0:0"/);
  assert.match(line, /class="code-changes code-files"/);
  const map = structuredClone(sample);
  map.intents[0].changes.push({ id: 'fmt', title: 'Formatting', mechanical: true, refs: ['config.txt'] });
  const house = page(view(map), emptyReview());
  const html = house.paint('#/review/housekeeping?depth=code&file=sample.js');
  assert.match(html, /class="file-peek"/);
  assert.match(html, /data-file="2" data-group="main" data-keys="main\/fmt"[^>]*aria-pressed="false"/, 'the list stays, nothing in it on screen');
  // A file row picked during the peek closes it on that file.
  p.paint('#/review/behaviour-multi?depth=code&file=src%2Fapp.js');
  p.selectFile(2);
  assert.equal(p.location.hash, '#/review/behaviour-multi?depth=code');
  p.go(p.location.hash);
  assert.equal(p.reader().file, 2);
});

test('Layer 3: a line inside a large replacement keeps the rest of its merged excerpt, reachable and commentable', () => {
  const rows = [...Array.from({ length: 100 }, (_, k) => ['del', k + 1, null, `old${k}();`]), ...Array.from({ length: 100 }, (_, k) => ['add', null, k + 1, `new${k}();`]),
    ['ctx', 101, 101, 'keep();'], ['add', null, 102, 'tail();']];
  const big = [{ path: 'big.js', status: 'modified', additions: 101, deletions: 100, lang: 'slash', hunks: [{ oldStart: 1, oldLines: 101, newStart: 1, newLines: 102, rows }] }];
  const map = { title: 'Big', why: 'Swap.', intents: [{ id: 'big', title: 'Swap it all', before: 'Old', after: 'New', changes: [{ id: 'swap', title: 'Swap', refs: ['big.js'] }],
    behaviour: [{ when: 'It runs', before: 'Old', after: 'New', tested: 'yes' }] }], findings: [] };
  const p = page(view(map, big), emptyReview());
  p.go('#/review/behaviour-big?depth=code&at=row:0:0:150');
  const code = p.routed();
  assert.match(code, /data-row="0:0:150" aria-current="location"/, 'the marked line is in the focused window');
  assert.match(code, /<tr class="add" data-row="0:0:201"[^>]*>[\s\S]*?data-fk="line-0:0:201"/, 'the trailing addition still shows, with its line link');
  assert.equal(rowsOf(code, '0:0:200'), 1, 'and the context before it');
});

test('Layer 3 routine edits: a line address opens the goal whose edit holds the line, with its note and comment', () => {
  const shared = { path: 'shared.txt', status: 'modified', additions: 2, deletions: 0,
    hunks: [{ oldStart: 1, oldLines: 20, newStart: 1, newLines: 22, rows: [['add', null, 1, 'top'], ...Array.from({ length: 20 }, (_, k) => ['ctx', k + 1, k + 2, `line ${k}`]), ['add', null, 22, 'bottom']] }] };
  const map = structuredClone(sample);
  map.intents[0].changes.push({ id: 'fmt', title: 'Top line', mechanical: true, refs: ['shared.txt:1'] });
  map.intents[1].changes.push({ id: 'ws', title: 'Bottom line', mechanical: true, refs: ['shared.txt:22'] });
  const p = page(view(map, [...files, shared]), emptyReview());
  p.go('#/review/housekeeping?depth=code&at=row:3:0:21');
  const reader = p.reader();
  assert.equal(reader.row.group, 'solo', 'the second goal\'s row, not the first that lists the file');
  assert.equal(reader.change.key, 'solo/ws');
  assert.deepEqual(p.routedEvidence().marked, { file: 3, hunk: 0, row: 21 });
  const code = p.routed();
  assert.match(code, /data-key="change:solo\/ws"[^>]*>Comment on this change/);
  assert.doesNotMatch(code, /data-key="change:main\/fmt"/);
  assert.match(p.paint('#/review/housekeeping?depth=code&at=row:3:0:21'), /data-file="3" data-group="solo" data-keys="solo\/ws"[^>]*aria-pressed="true"/);
  p.go('#/review/housekeeping?depth=code&at=row:3:0:0');
  assert.equal(p.reader().row.group, 'main', 'the first goal\'s line still opens the first goal');
});

test('Layer 3 records a part\'s files as read in the review: the list, Finish and a reload agree, and a finished review is left alone', () => {
  const review = emptyReview(), p = multiPage(review);
  p.go('#/review/behaviour-multi?depth=code');
  p.selectFile(1); p.shown();
  assert.deepEqual(review.filesRead, { 'multi/a@src/util.js': true }, 'one of the first part\'s two files, by path');
  assert.equal(review.opened['multi/a'], undefined);
  const unopened = p.unopened();
  assert.match(unopened, /Not opened yet: 2 files/);
  assert.match(unopened, /src\/app\.js/);
  assert.doesNotMatch(unopened, /src\/util\.js/, 'Finish no longer lists the file just read');
  assert.match(p.claim('behaviour-multi', 'code'), /<li class="file-item is-active is-seen"[^>]*><button[^>]*data-file="1"/, 'the list marks it read from the same record');
  // Reload (a static export restores the review from storage): the second file completes the part.
  const saved = restoreReview(JSON.parse(JSON.stringify(review)), null);
  assert.deepEqual(saved.filesRead, { 'multi/a@src/util.js': true });
  const again = multiPage(saved);
  again.go('#/review/behaviour-multi?depth=code');
  again.shown();
  assert.deepEqual(Object.keys(saved.opened).sort(), ['multi/a', 'multi/b']);
  assert.doesNotMatch(again.unopened(), /src\/app\.js|src\/util\.js/);
  // A saved review without the record still loads.
  assert.equal(restoreReview({ comments: [], opened: { 'multi/a': true } }, null).filesRead, undefined);
  // A finished review is history: browsing it adds no read marks or visits, and late ops are ignored.
  const done = emptyReview(); done.finishedAt = '2026-01-01T00:00:00Z';
  const q = multiPage(done);
  q.go('#/review/behaviour-multi?depth=code');
  q.shown(); q.selectFile(1); q.shown();
  assert.deepEqual(done.opened, {});
  assert.deepEqual(done.visited, {});
  assert.equal(done.filesRead, undefined);
  assert.doesNotMatch(q.claim('behaviour-multi', 'code'), /is-seen/);
  applyReviewOp(done, { type: 'opened', key: 'multi/a', file: 'src/util.js' });
  applyReviewOp(done, { type: 'opened', key: 'multi/a' });
  applyReviewOp(done, { type: 'review.visit', id: 'behaviour-multi' });
  assert.deepEqual([done.opened, done.filesRead, done.visited], [{}, undefined, {}]);
});

test('Architecture reads a file the way Layer 3 does: one file of a two-file part leaves its sibling unread', () => {
  const p = multiArch();
  const review = p.review ?? null;
  p.ui().depth = 'code'; p.ui().route = { map: 'main', mapFile: 1 };
  p.element.querySelector = fakeStage();
  p.archMounted();
  p.element.querySelector = () => null;
  p.go('#/review/behaviour-multi?depth=code');
  const claim = p.claim('behaviour-multi', 'code');
  assert.match(claim, /<li class="file-item is-seen"[^>]*><button[^>]*data-file="1"/, 'util.js is read');
  assert.doesNotMatch(claim, /<li class="file-item[^"]*is-seen"[^>]*><button[^>]*data-file="0"/, 'its sibling app.js is not');
  assert.match(p.unopened(), /src\/app\.js/);
  assert.equal(review, null);
  // Opening app.js completes both parts that touch it.
  p.ui().depth = 'code'; p.ui().route = { map: 'main', mapFile: 0 };
  p.element.querySelector = fakeStage();
  p.archMounted();
  p.element.querySelector = () => null;
  p.go('#/review/behaviour-multi?depth=code');
  assert.match(p.claim('behaviour-multi', 'code'), /<li class="file-item is-active is-seen"[^>]*><button[^>]*data-file="0"/);
});

test('"Since Round N" reads nothing while it shows only a notice that the file is unchanged or not stored', () => {
  for (const roundDiff of [{ status: 'unchanged' }, { status: 'modified', unavailable: true }]) {
    const v = view({ ...multiMap, system: { name: 'Parts', containers: [{ id: 'cli', name: 'CLI', components: [{ id: 'main', name: 'Main', status: 'changed', files: multiFiles.map((f) => f.path) }] }] } },
      multiFiles.map((f, i) => ({ ...f, component: 'main', ...(i === 1 ? { roundDiff } : {}) })));
    v.delta = { round: 2, previousRound: 1 };
    const review = emptyReview(), p = page(v, review);
    p.go('#/review/behaviour-multi?depth=code');
    p.ui().diffScope = 'round';
    p.selectFile(1);
    assert.match(p.routed(), /class="round-diff-empty/, 'the notice is all the pane shows');
    p.shown();
    assert.deepEqual([review.filesRead, review.opened], [undefined, {}], JSON.stringify(roundDiff));
    p.ui().depth = 'code'; p.ui().route = { map: 'main', mapFile: 1 };
    p.element.querySelector = fakeStage();
    p.archMounted();
    assert.deepEqual([review.filesRead, review.opened], [undefined, {}], `Architecture, ${JSON.stringify(roundDiff)}`);
  }
  // A finding linked to a two-file part shows both files' notices in Since Round N: neither file was read.
  const findingMap = { ...multiMap, findings: [{ id: 'f1', severity: 'high', title: 'Both files unchanged', detail: 'Check', impact: 'None', intent: 'multi', change: 'multi/a', row: '0:0:1' }] };
  const bothEmpty = view(findingMap, multiFiles.map((f, i) => ({ ...f, ...(i < 2 ? { roundDiff: { status: 'unchanged' } } : {}) })));
  bothEmpty.delta = { round: 2, previousRound: 1 };
  const rBoth = emptyReview(), pf = page(bothEmpty, rBoth);
  pf.go('#/review/finding-f1?depth=code');
  pf.ui().diffScope = 'round';
  pf.shown();
  assert.deepEqual([rBoth.filesRead, rBoth.opened], [undefined, {}], 'both files showed notices: nothing marked read');
  // When only one of the finding's two files changed in the round, only that file is marked read.
  const oneChanged = view(findingMap, multiFiles.map((f, i) => ({ ...f, ...(i === 0 ? { roundDiff: { status: 'unchanged' } } : {}) })));
  oneChanged.delta = { round: 2, previousRound: 1 };
  const rOne = emptyReview(), po = page(oneChanged, rOne);
  po.go('#/review/finding-f1?depth=code');
  po.ui().diffScope = 'round';
  po.shown();
  assert.deepEqual(rOne.filesRead, { 'multi/a@src/util.js': true }, 'only the file with round code on screen');
  assert.deepEqual(rOne.opened, {}, 'the unchanged sibling keeps the part incomplete');
});

test('Layer 3: picking a sidebar file or filtering a part from a file peek opens the chosen file, not peekBack', () => {
  const p = multiPage();
  p.go('#/review/behaviour-multi?depth=code');
  p.selectFile(1); // src/util.js
  assert.equal(p.reader().file, 1);
  // Open peek with peekBack recorded from src/util.js, then explicitly click other.js (2) in the sidebar.
  p.ui().peekBack = { from: '#/review/behaviour-multi?depth=code', to: '#/review/behaviour-multi?depth=code&file=src%2Futil.js', state: { codeFile: 1, codeGroup: null, change: null, allParts: false, mode: 'code', phone: 'code' }, top: 0 };
  p.go('#/review/behaviour-multi?depth=code&file=src%2Futil.js');
  p.selectFile(2);
  p.go(p.location.hash);
  assert.equal(p.ui().route.file, null, 'left the peek');
  assert.equal(p.reader().file, 2, 'other.js stays open instead of reverting to peekBack');
  // Filtering from a direct peek of src/util.js keeps src/util.js when the chosen part includes it.
  p.go('#/review/behaviour-multi?depth=code&file=src%2Futil.js');
  p.selectPart('multi/a');
  p.go(p.location.hash);
  assert.deepEqual([p.reader().part, p.reader().file], ['multi/a', 1], 'Part 1 includes src/util.js: keep it');
  // Filtering to a part that does not include the peeked file opens that part's first file.
  p.go('#/review/behaviour-multi?depth=code&file=src%2Futil.js');
  p.selectPart('multi/b');
  p.go(p.location.hash);
  assert.deepEqual([p.reader().part, p.reader().file], ['multi/b', 0], 'Part 2 has no src/util.js: open its first file');
});

test('"Since Round N": a line link past the first window opens with the line marked in it, and a line not in the round opens All changes', () => {
  const all = Array.from({ length: 120 }, (_, k) => ['add', null, k + 1, `line${k}();`]);
  const long = [{ path: 'long.js', status: 'added', additions: 120, deletions: 0, lang: 'slash', hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 120, rows: all }],
    roundDiff: { status: 'modified', diffStatus: 'modified', additions: 100, deletions: 0, hunks: [{ oldStart: 21, oldLines: 0, newStart: 21, newLines: 100, rows: all.slice(20) }] } }];
  const map = { title: 'Long', why: 'Grow.', intents: [{ id: 'long', title: 'A long file', before: 'Short', after: 'Long', changes: [{ id: 'grow', title: 'Grow', refs: ['long.js'] }],
    behaviour: [{ when: 'It runs', before: 'Short', after: 'Long', tested: 'yes' }] }], findings: [] };
  const v = view(map, long);
  v.delta = { round: 2, previousRound: 1 };
  const p = page(v, emptyReview());
  p.ui().diffScope = 'round';
  p.go('#/review/behaviour-long?depth=code&at=row:0:0:110');
  assert.equal(p.ui().diffScope, 'round', 'the line is in the round: the round stays');
  const code = p.routed();
  assert.match(code, /<tr class="add review-anchor" data-row="0:0:110" aria-current="location">/, 'row 91 of the round diff is in the window and marked');
  p.go('#/review/behaviour-long?depth=code&at=row:0:0:5');
  assert.equal(p.ui().diffScope, 'all', 'a line from an earlier round opens All changes, where it is');
  assert.match(p.routed(), /data-row="0:0:5" aria-current="location"/);
});

test('Layer 3: a part pill or the part filter keeps the file on screen when the part has it', () => {
  const p = multiPage();
  p.go('#/review/behaviour-multi?depth=code');
  p.selectFile(1);
  p.selectPart('multi/a');
  assert.deepEqual([p.reader().part, p.reader().file], ['multi/a', 1], 'util.js belongs to the first part: it stays');
  p.selectPart(null);
  assert.deepEqual([p.reader().part, p.reader().file], [null, 1], 'All parts has it too');
  p.selectPart('multi/b');
  assert.deepEqual([p.reader().part, p.reader().file], ['multi/b', 0], 'the second part has no util.js: its first file opens');
  p.stepPart(1);
  assert.deepEqual([p.reader().part, p.reader().file], ['multi/c', 2]);
  p.stepPart(1);
  assert.deepEqual([p.reader().part, p.reader().file], [null, 2], 'back to All parts on other.js');
  // In one part, the code pane has its own way back (a phone's Code tab has no list beside it).
  p.selectPart('multi/b');
  assert.match(p.routed(), /<div class="part-context"><span>Part 2 of 3<\/span><button[^>]*data-act="part" data-key=""[^>]*>All parts<\/button><\/div>/);
  p.selectPart(null);
  assert.doesNotMatch(p.routed(), /part-context/);
});

test('Architecture: W from By goal opens the whole file with its unchanged lines in one press', () => {
  const p = multiArch();
  p.ui().depth = 'code';
  p.go('#/map/main?depth=code&file=src%2Fapp.js');
  assert.equal(p.ui().route.mapFile, 0);
  // The reader's pane is there once Whole file is on screen, as in the browser.
  p.element.querySelector = (selector) => selector.includes('[data-code-pane]') && /view=file/.test(p.location.hash) ? { matches: () => false, querySelectorAll: () => [], querySelector: () => null, parentElement: null } : null;
  assert.equal(p.shortcut('w'), true);
  assert.match(p.location.hash, /view=file/, 'Whole file');
  assert.equal(p.ui().codeView, 'after', 'the New version, not the Diff');
  assert.equal(p.sourceUI(0).whole, true, 'with its unchanged lines');
});

test('Layer 3: C on a file row picked with J comments on what the row opens', () => {
  const p = multiPage();
  p.go('#/review/behaviour-multi?depth=code');
  p.claim('behaviour-multi', 'code');
  const row = (html, file) => {
    const anchor = new RegExp(`<li class="file-item[^"]*" data-anchor="([^"]+)"><button[^>]*data-file="${file}"`).exec(html)?.[1];
    return { dataset: { act: 'code-file', file: String(file) }, closest: (selector) => selector === '[data-anchor]' ? { dataset: { anchor } } : null };
  };
  p.press('c', row(p.claim('behaviour-multi', 'code'), 0));
  assert.equal(p.ui().composer?.target.key, 'file:src/app.js', 'All parts: the file');
  p.ui().composer = null;
  p.selectPart('multi/a');
  p.press('c', row(p.claim('behaviour-multi', 'code'), 1));
  assert.equal(p.ui().composer?.target.key, 'change:multi/a', 'one part: that part');
});

test('Layer 3 code header: a file read across parts names its path once, and many ranges read as three and "+N more"', () => {
  const rows = [];
  for (let k = 0; k < 6; k++) rows.push(['ctx', 2 * k + 1 + rows.filter((r) => r[0] === 'add').length - k, 0, `keep${k}();`], ['add', null, 0, `add${k}();`]);
  // Six single-line additions with context between them, each its own part.
  let oldNo = 1, newNo = 1;
  const hunk = [];
  for (let k = 0; k < 6; k++) {
    for (let c = 0; c < 8; c++) hunk.push(['ctx', oldNo++, newNo++, `keep${k}_${c}();`]);
    hunk.push(['add', null, newNo++, `add${k}();`]);
  }
  const many = [{ path: 'app/app.js', status: 'modified', additions: 6, deletions: 0, lang: 'slash', hunks: [{ oldStart: 1, oldLines: oldNo - 1, newStart: 1, newLines: newNo - 1, rows: hunk }] }];
  const adds = hunk.map((r, i) => [r, i]).filter(([r]) => r[0] === 'add').map(([r]) => r[2]);
  const map = { title: 'Many', why: 'Parts.', intents: [{ id: 'six', title: 'Six parts', before: 'None', after: 'Six',
    changes: adds.map((line, k) => ({ id: `p${k}`, title: `Part ${k} with a rather long descriptive title`, refs: [`app/app.js:${line}`] })),
    behaviour: [{ when: 'It runs', before: 'None', after: 'Six', tested: 'yes' }] }], findings: [] };
  const p = page(view(map, many), emptyReview());
  p.go('#/review/behaviour-six?depth=code');
  const code = p.routed();
  assert.match(code, /<h2><a class="code-file-title"[^>]*data-act="peek"/, 'the heading is the file\'s peek link');
  assert.doesNotMatch(code, /<a class="path"/, 'no second path under it');
  const range = /<span class="range"( title="[^"]+")?>([^<]+)<\/span>/.exec(code);
  assert.ok(range, code.slice(0, 400));
  assert.match(range[2], /^lines? [^·]+ · \+\d+ more$|^lines? [\d–, ]+$/);
  if (/more/.test(range[2])) assert.match(range[1], /title="Lines /, 'the full list is in its title');
  assert.match(code, /<span class="part-pill-title">Part 0 with a rather long descriptive title<\/span>/);
  assert.match(code, /title="Show only this part: Part 0 with a rather long descriptive title"/);
  // One part chosen: the part's title heads the pane, so its excerpt names the file.
  p.selectPart('six/p2');
  assert.match(p.routed(), /<h2>Part 2 with a rather long descriptive title<\/h2>[\s\S]*<a class="path"/);
});

test('excerpt heads summarise more than three line ranges', () => {
  let oldNo = 1, newNo = 1;
  const hunk = [];
  for (let k = 0; k < 5; k++) {
    for (let c = 0; c < 12; c++) hunk.push(['ctx', oldNo++, newNo++, `keep${k}_${c}();`]);
    hunk.push(['add', null, newNo++, `add${k}();`]);
  }
  const f = [{ path: 'x.js', status: 'modified', additions: 5, deletions: 0, lang: 'slash', hunks: [{ oldStart: 1, oldLines: oldNo - 1, newStart: 1, newLines: newNo - 1, rows: hunk }] }];
  const adds = hunk.filter((r) => r[0] === 'add').map((r) => r[2]);
  const map = { title: 'X', why: 'X.', intents: [{ id: 'x', title: 'Five lines', before: 'A', after: 'B', changes: [{ id: 'c', title: 'Five lines', refs: adds.map((n) => `x.js:${n}`) }],
    behaviour: [{ when: 'It runs', before: 'A', after: 'B', tested: 'yes' }] }], findings: [] };
  const p = page(view(map, f), emptyReview());
  p.go('#/review/behaviour-x?depth=code');
  const code = p.routed();
  const ranges = p.routedEvidence().reader.runs.length;
  assert.ok(ranges > 3, `${ranges} runs`);
  assert.match(code, new RegExp(`<span class="range" title="Lines [^"]+">lines [^<]+ · \\+${ranges - 3} more</span>`));
});

test('Layer 3 sidebar has a draggable separator that resizes and resets without moving steps', () => {
  const p = multiPage();
  const codeHtml = p.paint('#/review/behaviour-multi?depth=code');
  assert.match(codeHtml, /<div class="pane-resizer" role="separator" aria-orientation="vertical" aria-label="Resize sidebar"/);
  assert.doesNotMatch(p.paint('#/review/behaviour-multi?depth=plain'), /pane-resizer/, 'Plain mode has no code sidebar resizer');
  assert.doesNotMatch(p.paint('#/?depth=plain'), /pane-resizer/, 'Summary has no resizer');
  p.paint('#/review/behaviour-multi?depth=code');
  const startHash = p.location.hash;
  const separator = { matches: (s) => s === '.pane-resizer', closest: () => null };
  // ArrowRight widens by 24px from default 360px fallback, and does not navigate to the next step.
  p.press('ArrowRight', separator);
  assert.equal(p.location.hash, startHash, 'ArrowRight on the separator resizes instead of navigating');
  assert.equal(p.ui().sidebarWidth, 384);
  const widened = p.repaint();
  assert.match(widened, /class="workbench code-workbench has-sidebar-width" style="--code-sidebar:384px"/);
  assert.match(widened, /pane-resizer[^>]*aria-valuenow="384"/);
  // ArrowLeft narrows and clamps at 220px minimum.
  for (let i = 0; i < 10; i++) p.press('ArrowLeft', separator);
  assert.equal(p.ui().sidebarWidth, 220);
  // Home resets back to the default layout.
  p.press('Home', separator);
  assert.equal(p.ui().sidebarWidth, null);
  assert.doesNotMatch(p.repaint(), /has-sidebar-width|--code-sidebar/);
});

test('a Plain run on its goal page shows short outputs whole and keeps a long one fair and expandable', () => {
  const p = page(view(), emptyReview());
  const side = (output) => ({ exit: 0, signal: null, timedOut: false, ms: 13, output, lines: output.split('\n').length, cut: 0 });
  const run = (id, before, after) => p.run({ kind: 'run', id, command: 'probe', before: side(before), after: side(after) }, 'plain');
  const shown = (html, heading) => [...(new RegExp(`<h3>${heading}</h3>([\\s\\S]*?)</section>`).exec(html)?.[1] ?? '').matchAll(/<p class="printed-line( is-same)?"[^>]*>(?:<span class="visually-hidden">Unchanged: <\/span>)?([^<]*)<\/p>/g)].map((m) => `${m[1] ? '= ' : ''}${m[2]}`);
  // The attrs study run (05/media/subtypes.json): each changed check as often as it was printed.
  const check = (types) => `class checks {${types}}`;
  const before = `OrderedDict [1]\n${check("'OrderedDict': 1, 'str': 2")}\ndict [1]\n${check("'OrderedDict': 1, 'str': 2")}`;
  const after = `OrderedDict [1]\n${check("'OrderedDict': 1")}\ndict [1]\n${check("'OrderedDict': 1")}`;
  const subtypes = run('subtypes', before, after);
  assert.deepEqual(shown(subtypes, 'Now'), ['= OrderedDict [1]', check("'OrderedDict': 1"), '= dict [1]', check("'OrderedDict': 1")]);
  assert.doesNotMatch(subtypes, /Show what was printed/, 'everything printed is on screen');
  // A long output shows a repeated line once, so what it leaves out stays one click away.
  const steps = Array.from({ length: 6 }, (_, i) => `step ${i + 1} done`).join('\n');
  assert.match(run('repeat', `${steps}\nresult: ok\nresult: ok`, `${steps}\nresult: failed\nresult: failed`), /Show what was printed/);
  // The Jinja study run (06/media/dictionary.json): the unchanged failure stays as context, though technical.
  const error = 'TemplateRuntimeError cannot assign attribute on non-namespace object';
  const jinja = run('dictionary', `ordinary dictionary ${error}\nblock and dictionary ${error}`, `ordinary dictionary ${error}\nblock and dictionary hello`);
  assert.deepEqual(shown(jinja, 'Now'), [`= ordinary dictionary ${error}`, 'block and dictionary hello']);
  // The Commander study run (08/media/manual.json): both manuals, the technical one too.
  const manual = run('manual', 'deprecated.md true\n不再推荐使用的功能.md true', 'deprecated.md false\n不再推荐使用的功能.md false');
  assert.deepEqual(shown(manual, 'Before'), ['deprecated.md true', '不再推荐使用的功能.md true']);
  assert.deepEqual(shown(manual, 'Now'), ['deprecated.md false', '不再推荐使用的功能.md false']);
  // Two long sides that share nothing: each keeps its latest lines, never "Only technical lines".
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).join('\n');
  const unpaired = run('parcels', many(6, (i) => `Rejected parcel ${i}`), many(7, (i) => `Queued item ${i}`));
  assert.doesNotMatch(unpaired, /Only technical lines/);
  assert.deepEqual(shown(unpaired, 'Before'), [2, 3, 4, 5, 6].map((i) => `Rejected parcel ${i}`));
  assert.deepEqual(shown(unpaired, 'Now'), [3, 4, 5, 6, 7].map((i) => `Queued item ${i}`));
  assert.match(unpaired, /Show what was printed/);
});

test('the Plain Summary stays one calm card per goal: a run shows on its goal page, not as a glance', () => {
  const v = view();
  const side = (output) => ({ output, exit: 0, ms: 5, lines: output.split('\n').length });
  v.tour = [...(v.tour ?? []), { id: 'probe', title: 'The probe', say: 'Runs the probe.', exhibit: { kind: 'run', id: 'probe' }, code: [] }];
  v.media.probe = { kind: 'run', id: 'probe', command: 'node probe.js', before: side('row count: 2'), after: side('row count: 1') };
  v.intents.find((x) => x.id === 'solo').behaviour[0].seen = 'probe';
  const p = page(v, emptyReview());
  const plain = p.overview('plain');
  assert.doesNotMatch(plain, /story-run|story-terminal|row count/, 'no run on the Plain Summary');
  assert.match(p.overview('code'), /story-terminal[\s\S]*row count: 1/, 'Code keeps its terminal excerpt');
  assert.match(p.run(v.media.probe, 'plain'), /<p class="printed-line">row count: 2<\/p>[\s\S]*<p class="printed-line">row count: 1<\/p>/, 'the goal page shows both sides');
});

test('a goal whose last problem was dismissed says so, not that none was reported', () => {
  const data = view(), review = emptyReview();
  applyReviewOp(review, { type: 'dismiss', id: 'one', value: true }, undefined, data.reviewPlan);
  const goal = page(data, review).claim('behaviour-main', 'plain');
  assert.match(goal, /<dt>Open problems<\/dt><dd>0 open \(1 dismissed\)<\/dd>/);
  assert.doesNotMatch(goal, /None reported by the coding agent/);
});

test('a verdict on an earlier wording never counts as a current check: goal, Summary and details agree', () => {
  const stale = (verdict) => ({ verdict, note: 'Read the old wording.', by: 'codex', at: '2026-01-01T00:00:00Z', stale: true });
  const v = view();
  v.findings.find((f) => f.id === 'one').verdict = stale('disputed');
  const main = v.intents.find((x) => x.id === 'main');
  main.behaviour[0].verdict = stale('confirmed');
  main.behaviour[1].verdict = { verdict: 'confirmed', note: 'Fine.', by: 'codex', at: '2026-01-01T00:00:00Z', stale: false };
  v.secondReading = { findings: { total: 1, confirmed: 0, disputed: 0, unclear: 0, stale: 1, unchecked: 0 }, rows: { total: 5, confirmed: 1, disputed: 0, unclear: 0, stale: 1, unchecked: 3 } };
  const p = page(v, emptyReview());
  // The goal: one claim checked as worded now; the stale dispute and agreement named apart.
  const goal = p.claim('behaviour-main', 'plain');
  assert.match(goal, /<div class="tone-caution"><dt>Second agent<\/dt><dd>1 of 4 claims checked as worded now: 1 confirmed · on an earlier wording only: 1 confirmed, 1 disputed<\/dd>/);
  // The case details: the stale agreement reads as one on an earlier wording.
  assert.match(p.claim('behaviour-main', 'code'), /Codex \(2nd agent\) agreed with an earlier wording and has not checked this one\./);
  // The problem: no current dispute, no confirmation, the old note marked as such.
  const problem = p.claim('finding-one', 'code');
  assert.doesNotMatch(problem, /class="dispute|disagrees\.|agrees/);
  assert.match(problem, /tone-caution[^>]*>(?:<span[^>]*>!<\/span>)?Codex \(2nd agent\) disagreed with older wording/);
  assert.match(problem, /Second agent’s note on an earlier wording/);
  // The Summary: only the current check counts.
  assert.match(p.overview('code'), /A second, independent AI agent checked 1 of its 6 claims: 1 confirmed\. 2 claims were checked only on an earlier wording\. The other 3 were not checked\./);
  // An older export: the problem's earlier reading kept as earlierVerdict.
  const old = view();
  old.findings.find((f) => f.id === 'one').earlierVerdict = { verdict: 'disputed', note: 'Too few details.', by: 'codex', at: '2026-01-01T00:00:00Z' };
  assert.match(page(old, emptyReview()).overview('plain'), /1 claim was checked only on an earlier wording/);
  const oldGoal = page(old, emptyReview()).claim('behaviour-main', 'plain');
  assert.match(oldGoal, /<dt>Second agent<\/dt><dd>None of its 4 claims checked as worded now · on an earlier wording only: 1 disputed<\/dd>/);
  assert.doesNotMatch(page(old, emptyReview()).claim('finding-one', 'plain'), /disagrees\./);
});
