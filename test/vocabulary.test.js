import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { analyze, buildAtlas, intentFiles } from '../src/model.js';
import { emptyReview } from '../src/session.js';
import { claimHash, claimsOf } from '../src/verdicts.js';

const banned = /\b(?:intents?|atlas|mechanical|seen running|not pinned|opened|listening|stops?|tour|exhibits?|quick review|open large|how the parts connect|all steps|enlarge|what else behaves differently|request a fix|capture|issues?|pieces?)\b|(?<!This was )\bseen happening:|N next · P back|\b[HML]\d+\b/i;
const authored = ['An atlas of examples', 'The stop is described by the second reader'];

// Exercise the same plain browser scripts and HTML renderers as serve/export. Strip
// markup and internal href/data/class attributes, but check accessibility and UI copy.
function reviewerStrings(html) {
  const allowed = html.replace(/Not opened yet: \d+ files?/g, '');
  return allowed.replace(/<(?:"[^"]*"|'[^']*'|[^'">])*>/g, (tag) =>
    ` ${[...tag.matchAll(/\s(?:aria-label|title|placeholder|alt)="([^"]*)"/g)].map((m) => m[1]).join(' ')} `)
    .replace(new RegExp(authored.join('|'), 'g'), '');
}

function renderers() {
  const app = new Function('document', 'window', 'matchMedia', ['shared', 'presentation', 'md', 'highlight', 'map', 'code', 'code-reader', 'demo', 'delta', 'summary-model', 'summary', 'arch-model', 'arch', 'live-sync', 'app'].map((name) =>
    fs.readFileSync(new URL(`../app/${name}.js`, import.meta.url), 'utf8').replace(/\nboot\(\);\s*$/, '')).join('\n;\n') + `
      return (view, state) => {
        data = view; review = state; ui.depth = 'code'; ui.disclosures = disclosureState(null, 'test');
        const steps = queue(), s = steps.find((step) => step.kind === 'finding') ?? steps[0], change = intentById(s.intent).changes[0];
        ui.route = { id: s.id }; ui.drawer = true;
        const e = evidenceState(s), x = intentById(s.intent);
        const html = [bandHtml(null, steps, true), bandHtml(s, steps, false), bandHtml(steps.at(-1), steps, false),
          footerHtml(s, steps),
          overviewHtml(steps), ...steps.map((s) => claimHtml(s, steps)), stepsOverlay(steps), keysOverlay(),
          atlasHtml(s, e), evidenceHtml(s, e), evidenceSwitch(e, true, s), codeEvidence(e), filePeek(0),
          ...e.stops.map((stop) => captureEvidence(stop, e.stops)),
          ...e.stops.filter((s) => s.exhibit.kind === 'shots').map((stop) => shotContent(stop, 150)),
          archHtml(x.components[0]), archHtml(data.start), drawerHtml(),
          runHtml(stopById('terminal')), diagramHtml(x.picture),
        ];
        ui.disclosures.set('technical-detail', false); ui.disclosures.set('atlas-goal-main', false);
        const remembered = { claim: findingClaim(findingById(s.finding), x, s), atlas: atlasHtml(s, e) };
        ui.listening = true; html.push(atlasHtml(s, e), bandHtml(s, steps, false));
        html.push(describeTarget(tIntent(x)), describeTarget(tChange(change, x)), reviewerTarget(tStop(stopById('terminal'))));
        ui.composer = { kind: 'change', text: '' }; html.push(composerHtml());
        review.finishedAt = 'done'; html.push(drawerHtml());
        review.finishedAt = null; ui.composer = null;
        ui.depth = 'plain'; const plain = queue();
        const goal = plain.find((item) => item.kind === 'behaviour');
        const diagram = plain.find((item) => item.finding === 'two') ?? reviewStep('finding-two');
        const plainHtml = {
          overview: overviewHtml(plain), summaryBand: bandHtml(null, plain, true), band: bandHtml(s, plain, false), goalBand: bandHtml(goal, plain, false),
          contents: stepsOverlay(plain), claim: plainClaim(s, plainProof(s)), goal: plainClaim(goal, plainProof(goal)),
          diagram: plainClaim(diagram, plainProof(diagram)), run: runHtml(stopById('terminal')),
          proof: plainProof(s).html(),
          nextProblem: footerHtml(s, plain), nextGoal: footerHtml(diagram, plain),
        };
        const goalLinks = { first: goalStep('main')?.id, plain: goalHref('main'), code: goalHref('main', 'code'), legacy: parseRoute('#/intent/main?depth=plain').id, none: goalHref('missing') };
        // A housekeeping goal with situations of its own has two steps: its link opens the housekeeping one.
        data.intents.push({ id: 'hk-both', housekeeping: true, title: 'Docs', changes: [], behaviour: [], findings: [] });
        data.reviewPlan.push({ ...data.reviewPlan.find((step) => step.kind === 'behaviour'), id: 'behaviour-hk-both', intent: 'hk-both' }, { id: 'housekeeping-hk-both', kind: 'housekeeping', intent: 'hk-both', title: 'Docs', opens: [], groups: [{ title: 'Docs', changes: ['hk-both/docs'] }] });
        goalLinks.housekeeping = goalOwnStep('hk-both', 'code')?.id;
        data.reviewPlan.splice(-2, 2); data.intents.pop();
        // The reviewer's decisions, Contents' file view and the inline delivery line.
        let codeFiles = '';
        const clarity = (() => {
          const saved = review.comments;
          review.understood = { [goal.id]: true };
          const checkedGoal = plainClaim(goal, plainProof(goal));
          ui.contentsTab = 'files'; const files = stepsOverlay(plain);
          ui.depth = 'code'; codeFiles = stepsOverlay(queue()); ui.depth = 'plain'; ui.contentsTab = 'queue';
          const asked = { id: 'c9', kind: 'question', target: tFinding(findingById('one')), text: 'Why?', sentAt: 'now', deliveredAt: null, replies: [] };
          review.comments = [...saved, asked];
          const decided = stepsOverlay(plain), summary = overviewHtml(plain), decidedGoal = plainClaim(goal, plainProof(goal));
          ui.listening = true; const ready = thread('finding:one');
          asked.deliveredAt = 'now'; const seen = thread('finding:one');
          ui.listening = false; const away = thread('finding:one');
          asked.replies.push({ text: 'Because.', at: 'now' }); const answered = thread('finding:one');
          ui.drawer = 'finish'; const finishDecided = drawerHtml();
          ui.drawer = true; ui.listening = true; review.comments = saved; review.understood = {};
          return { checkedGoal, files, decided, decidedGoal, summary, ready, seen, away, answered, finishDecided };
        })();
        ui.drawer = 'finish'; ui.listening = false; review.comments = [];
        const finish = drawerHtml();
        for (const f of data.findings) f.impact = '';
        const fallback = plainClaim(s, plainProof(s));
        const routine = sumRoutine({ ...intentById('main'), title: 'Docs and version', housekeeping: true });
        data.intents.push({ id: 'routine-only', housekeeping: true, changes: [] });
        const part = elementById(elementById(data.start).children[0]);
        part.intents = ['routine-only'];
        ui.depth = 'code';
        const tiles = sumPartsHtml();
        ui.route = { map: data.files[0].component, mapFile: 0 };
        let stories = 0;
        const original = archFileStory;
        archFileStory = (...args) => { stories++; return original(...args); };
        const filePage = archHtml(ui.route.map);
        return { html, plainHtml, remembered, goalLinks, diagramProof: plainProof(diagram), finish, fallback, routine, tiles, filePage, stories, clarity, codeFiles };
      };`);
  const element = { addEventListener() {}, querySelector: () => null };
  return app({ getElementById: id => id === 'app' ? element : null, addEventListener() {} },
    { addEventListener() {} }, () => ({ matches: false }));
}

const flow = { type: 'flow', caption: 'Before and now', before: [{ id: 'one', label: 'First' }], now: [{ id: 'one', label: 'First' }, { id: 'two', label: 'Second', changes: ['main'] }] };
const sample = {
  title: authored[0], why: 'Make the sample work. Keep the other cases unchanged.', limits: ['Nothing else changes.'], picture: flow,
  system: { name: 'Sample', containers: [{ id: 'cli', name: 'CLI', components: [{ id: 'main', name: 'Main', status: 'changed', files: ['sample.js'] }] }] },
  intents: [{ id: 'main', title: 'Makes it work', before: 'Did not work', after: 'Works now', picture: flow,
    changes: [{ id: 'main', title: 'Core logic', refs: ['sample.js:1', 'sample.js:16'] }, { id: 'tidy', title: 'Miscellaneous', mechanical: true, refs: ['config.txt'] }, { id: 'extra', title: 'Other logic', refs: ['sample.js:2'] }],
    behaviour: [{ when: 'A caller asks', before: 'No result', after: 'A result', tested: 'no', finding: 'one', seen: 'screen', contradicted: true }, { when: 'Without a call', before: 'Silent', after: 'Silent', tested: 'yes', seen: 'terminal' },
      { when: 'A caller asks again', before: 'An old result', after: 'Returns the wrong result', tested: 'no', finding: 'one' },
      { when: 'Many callers ask', before: 'Accepted', after: 'Too many are accepted', tested: 'no', finding: 'two' }] }],
  findings: [{ id: 'one', title: 'Wrong result', severity: 'high', detail: 'The result is wrong.', file: 'sample.js', line: 1, seen: 'screen', verified: 'Ran the example.', impact: 'Returns the wrong result' },
    { id: 'two', title: 'Missing limit', severity: 'medium', detail: 'There is no limit.', intent: 'main', diagram: flow }],
  tour: [{ id: 'screen', title: 'The result', say: 'See the result.', shots: 'sample' }, { id: 'terminal', title: 'Command output', say: 'See the output.', run: 'terminal' }],
};

test('renderer copy and accessible names use the review vocabulary', () => {
  const files = [
    { path: 'sample.js', status: 'added', additions: 3, deletions: 0, lang: 'slash',
      code: { before: null, after: `function first() {\n  b();\n${'  c();\n'.repeat(11)}}\n\nfunction second() {}\n` },
      hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 2, rows: [['add', null, 1, 'function first() {'], ['add', null, 2, '  b();']] },
        { oldStart: 0, oldLines: 0, newStart: 16, newLines: 1, rows: [['add', null, 16, 'function second() {}']] }] },
    { path: 'config.txt', status: 'added', additions: 1, deletions: 0, hunks: [{ rows: [['add', null, 1, 'sample']] }] },
  ];
  const png = { width: 390, height: 450, src: 'sample.png' };
  const media = { sample: { kind: 'shots', id: 'sample', group: 'sample', before: png, after: png },
    terminal: { kind: 'run', id: 'terminal', command: 'example', before: { output: 'same\nold', exit: 0, ms: 4 }, after: { output: 'same\nnew', exit: 1, ms: 4 } } };
  media.terminal.after.lines = '"invalid';
  media.terminal.after.cut = '<invalid>';
  const claims = claimsOf(analyze(sample, files, { media }));
  const verdicts = Object.fromEntries(['finding:one', 'row:main/1'].map((ref) => [ref, {
    hash: claimHash(claims.get(ref)), verdict: 'disputed', note: authored[1], by: 'Reviewer', at: '2026-01-01',
  }]));
  const a = analyze(sample, files, { media, verdicts });
  const stepFileRanges = Object.fromEntries(a.intents.flatMap((x) => x.changes.map((c) => [c.key, intentFiles([c], files)])));
  const data = { ...a, files, media, stepFileRanges, meta: { title: sample.title, split: {}, sessionDir: '/sample' }, atlas: buildAtlas(a.intents, a.inventory, a.findings), problems: { errors: [] } };
  const review = emptyReview();
  review.comments.push({ id: 'c1', kind: 'change', target: { type: 'intent', id: 'main', label: 'Makes it work', key: 'intent:main' }, replies: [], text: 'Please fix this.' });
  const { html, plainHtml, remembered, goalLinks, diagramProof, finish, fallback, routine, tiles, filePage, stories, clarity, codeFiles } = renderers()(data, review);
  assert.match(html.join(''), /&lt;invalid&gt; of &quot;invalid/);
  assert.doesNotMatch(html.join(''), /<invalid>/);
  // Plain's hero says no second-agent tally; who checked it waits in the footer.
  assert.doesNotMatch(plainHtml.overview, /Second agent:|sum-line-reader|sum-line-tested|sum-line-size/);
  assert.match(plainHtml.overview, /class="review-byline">A coding agent wrote this change and this explanation of it\. \S/);
  // Layer 2 keeps to the idea: no code fold, no part of the system, no run metadata, no wall of
  // cases on a Plain goal or problem; one card, the same on both, is the way into the code.
  for (const section of [plainHtml.goal, plainHtml.claim]) {
    assert.doesNotMatch(section, /code-peek|Preview code|Mostly in|step-context-where|step-context-map|Show on the map|About this run/);
    assert.match(section, /<a class="zoom-in" href="[^"]*depth=code[^"]*" data-fk="code-bridge"/);
    assert.equal((section.match(/class="zoom-in"/g) ?? []).length, 1, 'one way into the code');
  }
  assert.equal((plainHtml.goal.match(/data-disclosure="plain-row-/g) ?? []).length, 0, 'no case folded on its own on a goal');
  assert.doesNotMatch(Object.values(plainHtml).join(''), /About this run|run-notes/, 'no run metadata anywhere in Plain');
  // Code keeps the technical detail: the place and the map link above a step.
  assert.match(html.join(''), /class="step-context-where"[\s\S]*class="step-context-map"/);
  const reader = html.find(section => section.includes('aria-label="Code version"'));
  assert.deepEqual([...reader.matchAll(/data-view="[^"]+"[^>]*>([^<]*)<\/button>/g)].slice(0, 4).map(m => m[1]),
    ['Diff', 'New', 'Original', 'Side by side'], 'the Diff comes first: the code opens on it');
  assert.match(html.join(''), /Flip between Original and New code/);
  const shots = html.find(section => section.includes('aria-label="Version shown"') && section.includes('data-act="shot-side"'));
  assert.match(shots, /data-side="before"[^>]*>Before</);
  assert.match(shots, /data-side="after"[^>]*>Now</);
  assert.equal(stories, 1);
  assert.match(filePage, /data-fk="arch-change-review-main\/main">Open in review/);
  assert.match(html.join(''), /data-fk="phone-code"[^>]*>Code</);
  assert.match(html.join(''), /data-fk="phone-claim"[^>]*>Problem</, 'a phone names the left pane by what it holds');
  assert.match(html.join(''), /Switch Code and Proof/);
  assert.match(finish, /is-finishing-empty/);
  assert.match(finish, /The agent will see this when it next checks/);
  assert.doesNotMatch(finish, /Sent comments wait/);
  assert.match(tiles, /class="sum-all-goals">Housekeeping</, "Code names the housekeeping goal on its part");
  assert.match(fallback, /Taken from the technical detail; no plain summary was written/);
  // "Read this goal" opens the goal's own step, never the first of its problems.
  assert.deepEqual(goalLinks, { first: 'behaviour-main', plain: '#/review/behaviour-main?depth=plain', code: '#/review/behaviour-main?depth=code', legacy: 'behaviour-main', none: null, housekeeping: 'housekeeping-hk-both' });
  for (const [index, section] of [...html, ...Object.values(plainHtml), ...Object.values(clarity)].entries()) assert.doesNotMatch(reviewerStrings(section), banned, `section ${index}: ${reviewerStrings(section)}`);
  // A goal decides with one press beside Comment; right above it one card zooms into its code,
  // saying how much waits there without a path, a line count or a code name.
  assert.match(plainHtml.goal, /<a class="zoom-in" href="#\/review\/behaviour-main\?depth=code&view=code" data-fk="code-bridge" aria-label="Inspect the code: 2 changes across 1 file, opens this goal’s code">[\s\S]*?<span class="zoom-in-title">Inspect the code<\/span><span class="zoom-in-sub">2 changes across 1 file<\/span>[\s\S]*?<\/a><div class="goal-decision"><div class="claim-tools has-check"><button class="btn small step-check" type="button" data-act="step-check" data-fk="check-behaviour-main" data-id="behaviour-main" aria-pressed="false" aria-keyshortcuts="V"[^>]*>Looks good<\/button><button[^>]*data-act="comment"[^>]*>Comment<\/button><\/div>/);
  assert.doesNotMatch(plainHtml.goal, /sample\.js|lines? added/, 'Layer 2 names no file and no line count');
  assert.match(clarity.checkedGoal, /class="btn small step-check is-checked"[^>]*aria-pressed="true"[^>]*>Checked <span aria-hidden="true">✓<\/span>/);
  // Trust facts as chips: what shows it, the tests, the second agent; Plain keeps them inside "How do we know this?".
  assert.match(plainHtml.claim, /class="step-details"><div class="reading-details "><button[^>]*data-disclosure="plain-review-notes"[^>]*><span>How do we know this\?<\/span><\/button><div class="disclosure-body"[^>]*><ul class="trust-chips"[^>]*><li class="trust-chip tone-good">Shown in screenshots<\/li><li class="trust-chip tone-quiet">No test<\/li><li class="trust-chip tone-bad"[^>]*>Reviewer \(2nd agent\) disagrees<\/li><\/ul>/);
  assert.doesNotMatch(plainHtml.claim + plainHtml.diagram, /class="trust-sentence"/, 'Plain does not repeat the chips in a sentence');
  assert.match(plainHtml.claim, /^\s*<div class="plain-reading finding[^>]*>\s*<div class="verdict-lead">/, 'a dispute stays at the top, never folded');
  assert.match(plainHtml.diagram, /<li class="trust-chip tone-caution"><span class="trust-chip-mark" aria-hidden="true">!<\/span>Code claim only<\/li>/, 'nothing shows it and no second agent confirmed it');
  // Contents: Plain shows the queue alone; Code switches between the queue and the changed files.
  assert.doesNotMatch(plainHtml.contents, /contents-switch|contents-files-view|Changed files/);
  assert.doesNotMatch(clarity.files, /contents-switch|contents-files-view/, 'a remembered files tab does not reach Plain');
  assert.match(clarity.files, /class="step-list is-goals"/);
  assert.match(codeFiles, /class="contents-switch"[^>]*>[\s\S]*data-tab="queue" aria-pressed="false"[^>]*>Review queue[\s\S]*data-tab="files" aria-pressed="true"[^>]*>Changed files/);
  assert.match(codeFiles, /class="contents-files-view">[\s\S]*>Goal 1: Makes it work<[\s\S]*class="contents-file" href="#\/review\/[^"]*file=sample\.js"[^>]*data-act="peek"[^>]*>[\s\S]*sample\.js[\s\S]*class="contents-dot severity-dot-high"/);
  assert.doesNotMatch(codeFiles, /class="step-index"/);
  assert.match(clarity.decided, /aria-label="Goal 1: Makes it work \(Checked\)"[\s\S]*class="decision-tag decision-checked"><span aria-hidden="true">✓<\/span>Checked<[\s\S]*class="step-sublist"[\s\S]*aria-label="Goal 1 · Problem 1: Disputed: Wrong result \(Discussion\)"[\s\S]*class="decision-tag decision-discussion">Discussion</);
  assert.doesNotMatch(plainHtml.contents, /decision-discussion|decision-checked/);
  // The summary shows a decision only once one is made.
  assert.match(clarity.summary, /class="sum-goal-title">[\s\S]*?Makes it work<\/span><\/a><span class="decision-tag decision-checked">/);
  assert.match(clarity.decidedGoal, /class="goal-problem-title" href="#\/review\/finding-one\?depth=plain"[\s\S]*?<span class="decision-tag decision-discussion">Discussion<\/span>/);
  assert.doesNotMatch(plainHtml.overview.replace(/decision-fix/, ''), /decision-tag decision-(?:checked|discussion)/);
  // Under an inline thread: whether the agent has it, and whether it is waiting.
  assert.match(clarity.ready, /class="thread-live is-sent">[\s\S]*Sent — agent is ready<\/p>/);
  assert.match(clarity.seen, /class="thread-live is-seen">[\s\S]*Seen by agent — waiting for answer<\/p>/);
  assert.match(clarity.away, /Seen by agent — agent is not checking right now <button type="button" class="link quiet" data-act="drawer" data-fk="connect-c9">How to connect<\/button>/);
  assert.doesNotMatch(clarity.answered, /thread-live/, 'the agent answered last');
  // Finishing names the outcome first.
  assert.match(clarity.finishDecided, /class="drawer-decisions"><span class="drawer-decisions-label">Your decisions<\/span> <span>1 fix request · 1 question · 1 of 1 goal checked<\/span><\/p>/);
  assert.match(finish, /class="drawer-decisions" hidden/);
  assert.match(html.join(' '), /High problem, line 1/);
  assert.match(plainHtml.claim, /The agent wrote[\s\S]*What actually happened/);
  const finding = html.find((section) => section.includes('id="finding-one"'));
  // Below only the way back out and the place, a dispute stays at the top, never folded.
  assert.match(finding, /id="finding-one"[^>]*>\s*<nav class="layer-nav"[\s\S]*?<\/nav><p class="step-context">[\s\S]*?<\/p><div class="verdict-lead"><strong>Reviewer \(2nd agent\) disagrees\.<\/strong>/, "the second agent is named by its recorded label");
  // Layer 3 says how we know it once: the chips, then the agents' notes, inside one fold.
  assert.doesNotMatch(finding, /class="trust-sentence"/, 'the chips are not repeated in a sentence');
  assert.match(finding, /data-disclosure="finding-trust"[^>]+aria-expanded="false"[^>]*><span>How we know<\/span><\/button><div class="disclosure-body"[^>]*hidden><div class="trust-block"><ul class="trust-chips"[\s\S]*?<\/ul><div class="prose check-note" data-words><h3>How the agent checked<\/h3>/);
  assert.match(finding, /Reviewer \(2nd agent\) disagrees\.[\s\S]*A caller asks:[\s\S]*class="finding-head"/, 'both disputes precede the claim');
  // With its plain explanation on screen, the problem folds its technical detail and its cases.
  assert.match(finding, /class="finding-impact"><span data-words>Returns the wrong result<\/span>/);
  assert.match(finding, /data-disclosure="technical-detail"[^>]+aria-expanded="false"/);
  assert.match(finding, /data-disclosure="affected-behaviour"[^>]+aria-expanded="false"[^>]*><span>Affected cases \(2\)/);
  assert.match(finding, /<nav class="layer-nav" aria-label="Zoom out"><a class="layer-back" href="#\/review\/finding-one\?depth=plain"[^>]*>[\s\S]*?Back to problem<\/a><a class="layer-goal" href="#\/review\/behaviour-main\?depth=code"[^>]*>Goal 1<\/a>/);
  assert.match(finding, /data-disclosure="finding-goal"[^>]+aria-expanded="false"/);
  assert.match(remembered.claim, /data-disclosure="technical-detail"[^>]+aria-expanded="false"/);
  assert.match(remembered.atlas, /data-disclosure="atlas-goal-main"[^>]+aria-expanded="false"/);
  const atlas = html.find((section) => section.includes('aria-label="Files by goal"'));
  assert.match(atlas, /data-disclosure="atlas-goal-main"[^>]+aria-expanded="true"/);
  const code = html.find((section) => section.includes('data-fk="ev-code"'));
  assert.match(code, /data-fk="ev-code"[^>]*aria-pressed="true"[\s\S]*data-fk="ev-capture"[^>]*aria-pressed="false"/);
  // The code opens as a Diff: the marked line, then the step's other block under its place.
  assert.match(code, /data-row="0:0:0" aria-current="location"[\s\S]*aria-label="Also changed in this step"[\s\S]*<h3>sample\.js:16<\/h3>[\s\S]*data-row="0:1:0"/);
  assert.doesNotMatch(code, /data-disclosure="other-place-0"/, 'the second block fits in the open code budget');
  assert.match(finding, /data-act="claim-row"[^>]+data-stop="screen"/);
  assert.match(finding, /No test covers this\.<\/span>/);
  assert.doesNotMatch(finding, /See the proof ›/, 'the row and the Proof tab already open the proof');
  assert.match(html.join(' '), /Ask the agent to fix this/);
  assert.match(html.join(' '), /Not a problem/);
  assert.match(html.join(' '), /A coding agent wrote this change and this explanation of it\./);
  assert.match(html.join(' '), /Your comments go to the coding agent, which answers here and makes the fixes you ask for\./);
  const codeList = html.find((section) => section.includes('aria-label="Review contents"'));
  const count = (list) => [...list.matchAll(/class="step-index"/g)].length;
  assert.match(html[1], /Goal 1 · Problem 1 of 2/);
  assert.equal(count(codeList), 3, 'Goal 1 and the rest of the code; the goal\'s problems sit under it');
  assert.equal([...codeList.matchAll(/<ul class="step-sublist"[^>]*>([\s\S]*?)<\/ul>/g)].map((m) => (m[1].match(/<li>/g) ?? []).length).join(), '2');
  assert.match(codeList, /The rest of the code/);
  assert.match(html[0], /<nav class="area-tabs" aria-label="Areas">[\s\S]*href="#\/\?depth=plain"[^>]*aria-current="page"[\s\S]*href="#\/map\?depth=code"[\s\S]*>Architecture<[\s\S]*>Review</, 'the band leads to the three areas; Summary is always Layer 1');
  // No global Plain | Code switch: the code is a layer reached from a goal or a problem.
  for (const band of [html[0], html[1], html[2], plainHtml.band, plainHtml.goalBand, plainHtml.summaryBand]) {
    assert.doesNotMatch(band, /depth-switch|data-act="depth"|Reading depth/);
    assert.match(band, /class="band-brand[^"]*" href="#\/\?depth=plain"/);
  }
  assert.match(html[1], /data-fk="area-review"[^>]*aria-current="page"[\s\S]*role="status">Goal 1 · Problem 1 of 2</, 'the Review tab carries the position');
  assert.doesNotMatch(html.join(' '), />System map</, 'the Architecture tab replaces the summary link');
  assert.match(plainHtml.band, /Problem 1 of 2/);
  assert.match(plainHtml.band, />Contents</);
  assert.match(plainHtml.goalBand, /Goal 1 of 1/);
  assert.match(plainHtml.contents, />Goals<\/h3>[\s\S]*>Goal 1<\/span>[\s\S]*<ul class="step-sublist"[\s\S]*Goal 1 · Problem 2: Missing limit/);
  assert.doesNotMatch(plainHtml.contents, />Problems<\/h3>|What else changed, by goal/);
  assert.doesNotMatch(plainHtml.contents, /The rest of the code|Step 1/);
  assert.match(plainHtml.nextProblem, />Next: Goal 1 · Problem 2 →</, "Next names its destination");
  assert.match(plainHtml.nextProblem, /aria-label="Back: Goal 1: Makes it work"/, 'the first problem of a goal goes back to the goal');
  assert.match(plainHtml.nextGoal, /aria-label="Back: Goal 1 · Problem 1: [^"]*"[\s\S]*data-act="finish-open"/, 'the last problem of the last goal ends the review');
  // A Plain goal reads: title, Before and Now, a few cases in practice, its problems, one
  // disclosure of every case before and now, then the decision.
  assert.match(plainHtml.goal, /<h1>.*Makes it work.*<\/h1>[\s\S]*class="goal-practice"[\s\S]*class="goal-problems-panel"[\s\S]*data-disclosure="goal-cases"[^>]*><span>Compare before &amp; after \(\d+ cases?\)<\/span>[\s\S]*class="goal-decision"[\s\S]*Looks good/);
  assert.equal((plainHtml.goal.match(/data-disclosure=/g) ?? []).filter(Boolean).length, (plainHtml.goal.match(/data-disclosure="(?:goal-cases|goal-dismissed|goal-more-problems|unchanged-stages|before-stages|unchanged-fields|reader-[^"]*)"/g) ?? []).length, 'no other fold on the goal than its diagram\'s own');
  // Plain does not sort a goal's cases under Code's test headings; each case says its coverage inside.
  assert.doesNotMatch(plainHtml.goal, /<h2>(?:Covered by tests|Tests cover part of these|No test covers these)<\/h2>/);
  assert.doesNotMatch(plainHtml.overview, /System map|Change diagram|story-stages|sequence-list|story-run/);
  // Plain names no code, except its one quiet way into Code: the file the problem is in.
  const bridge = /<a class="zoom-in"[\s\S]*?<\/a>/.exec(plainHtml.claim);
  assert.match(bridge?.[0] ?? '', /href="#\/review\/finding-one\?depth=code&view=code&at=row%3A0%3A0%3A0" data-fk="code-bridge" aria-label="See where this happens in the code: opens this problem’s code">[\s\S]*<span class="zoom-in-title">See where this happens in the code<\/span>/);
  assert.doesNotMatch(bridge?.[0] ?? '', /sample\.js|mono/, 'Plain names no file');
  assert.doesNotMatch(plainHtml.claim.replace(bridge[0], ''), /sample\.js|finding-detail|test-note|<code|<dt>Now:/i);
  assert.match(plainHtml.claim, /<span class="when-label">When<\/span> <span data-words>A caller asks<\/span>/);
  assert.match(plainHtml.claim, /<dt>Before<\/dt><dd><span data-words>No result<\/span>/);
  assert.doesNotMatch(finding, /What actually happened/, 'no link to the finding already being read');
  assert.doesNotMatch(plainHtml.overview, /data-story-goal|story-problem/);
  assert.match(plainHtml.overview, /<span class="sum-goal-problems tone-high"[^>]*>2 problems <span class="sum-sep" aria-hidden="true">·<\/span> 1 high<\/span>/, 'high named in words, not only by colour');
  // The summary's first two sentences are shown; only a longer one folds.
  assert.match(plainHtml.overview, /Make the sample work\. Keep the other cases unchanged\.<\/span><\/p>/);
  for (const step of [plainHtml.claim, plainHtml.goal]) assert.equal([...step.matchAll(/data-act="comment"[^>]*>Comment<\/button>/g)].length, 1);
  assert.doesNotMatch(plainHtml.proof, /data-act="comment"/);
  assert.match(plainHtml.claim, /The agent wrote<\/dt><dd><span data-words>A result<\/span>/);
  assert.match(plainHtml.claim, /What actually happened/);
  assert.match(plainHtml.claim, /The coding agent expected something else: see ‘What was it like before\?’/);
  assert.match(plainHtml.claim, />How do we know this\?<\/span>[\s\S]*>What was it like before\? \(2 cases\)<\/span>/);
  assert.doesNotMatch(plainHtml.overview, /More about this problem|sum-goal-heat/);
  assert.match(plainHtml.overview, /<div class="sum-foot-line"><p class="review-byline">/);
  assert.doesNotMatch(plainHtml.overview, /Where the change lands|sum-part-grid|sum-eyebrow|Change summary/);
  // Plain: one card per goal with its Before and Now in plain sight, and no place, files or sizes.
  const card = /<li class="sum-goal is-card is-link">[\s\S]*?<\/li>/.exec(plainHtml.overview)?.[0] ?? '';
  assert.match(card, /<dt>Before<\/dt><dd><span data-words>Did not work<\/span><\/dd><\/div><div><dt>Now<\/dt><dd><span data-words>Works now<\/span>/);
  assert.doesNotMatch(card, /Mostly in|sum-goal-meta|lines-delta|data-disclosure/, 'the card holds no place, file count or folded details');
  assert.match(html.find((section) => section.includes('class="storyboard')), /class="sum-fact-text"><span class="lines-delta"[^>]*>(?:<span[^>]*>[^<]+<\/span>\s*)+<\/span><span class="visually-hidden">[^<]+<\/span><span aria-hidden="true"> lines<\/span>/);
  // Plain has no line of facts and no cards: one short note beside the action says what awaits.
  assert.doesNotMatch(plainHtml.overview, /sum-line|class="sum-facts"|sum-fact-box|across \d/);
  assert.match(plainHtml.overview, /<p class="sum-start-note">1 goal · 2 problems \(1 high\)<\/p>/);
  assert.match(plainHtml.overview, /What this change does<\/h2>/);
  assert.doesNotMatch(reviewerStrings(plainHtml.overview), /\bsteps?\b|situations?/i, 'plain words on the Summary');
  assert.match(html.find((section) => section.includes('class="storyboard')), /class="meter-text">[\s\S]*?class="visually-hidden">[^<]+<\/span><span aria-hidden="true"> lines<\/span>/);
  // The Review tab's name explains in a sentence what the review holds; nothing read yet, the pill says how much.
  assert.match(html[0], /data-fk="area-review"[^>]*aria-label="Review: The review has (\d+) steps?: [^"]*; all \1 are still to read\."[^>]*>.*?<span class="area-count" aria-hidden="true"><span class="area-count-long">\1 steps? to read<\/span><span class="area-count-short">\1 to read<\/span><\/span>/);
  assert.doesNotMatch(plainHtml.summaryBand, /class="area-count"|aria-label="Contents"/);
  assert.doesNotMatch(plainHtml.overview, /data-fk="start-arch"/);
  // Goals first in both depths: Plain has no problem column; Code ranks every problem below the goals.
  assert.doesNotMatch(plainHtml.overview, /sum-others|sum-side|sum-first|sum-columns|Highest-priority problem|data-fk="start"|sum-subhead|Show \d+ more problems?/);
  assert.match(plainHtml.overview, /<div class="sum-body">\s*<section class="sum-section sum-goals"/);
  const codeSummary = html.find((section) => section.includes('class="storyboard'));
  assert.doesNotMatch(codeSummary, /sum-side|sum-risk-actions|Look at this first/);
  assert.match(codeSummary, /<div class="sum-body">\s*<section class="sum-section sum-goals"[\s\S]*<section class="sum-section sum-all-problems"[\s\S]*All problems <span class="sum-subcount">2<\/span>[\s\S]*?<ul class="sum-problems"><li><a class="sum-problem"/, 'Code lists every problem below the goals');
  // Plain's housekeeping is one line, and the whole line opens it in Code under a name that says so.
  assert.match(routine, /^<p class="sum-routine is-line"><a class="sum-routine-row" href="#\/review\/[^"]*depth=code"[^>]*><span class="sum-routine-label">Routine edits:[\s\S]*Docs and version[\s\S]*<span class="sum-routine-go"><span class="visually-hidden">opens <\/span>in the code /);
  assert.doesNotMatch(routine, /\d+ files?/, 'no file count in Plain');
  assert.doesNotMatch(routine, /Read the housekeeping/);
  // The band names steps only as the unit of its count: "12 steps to read", "9 of 12 steps left", "The review has 12 steps".
  const counted = /\b[\d,]+ (?:of [\d,]+ )?steps? (?:to read|left)\b|\bThe review has [\d,]+ steps?\b/g;
  assert.match(reviewerStrings(plainHtml.band + html[0] + html[1]), counted);
  assert.doesNotMatch(reviewerStrings(html[0] + html[1] + plainHtml.band).replace(counted, ''), /\bsteps?\b/i, 'no other steps in the band');
  assert.doesNotMatch(html.find((section) => section.includes('class="keys-list"')), /review step|unseen step|remaining steps/, 'nor in the keyboard help');
  assert.match(html.join(''), /<p>In Review, Show larger opens a picture/);
  assert.match(html.find((section) => section.includes('class="storyboard')), /Change summary<\/span>[\s\S]*written and explained by a coding agent/, 'Code keeps the eyebrow');
  // Code keeps Before, Now and the meta visible above its Details.
  assert.match(html.join(''), /<dt>Now<\/dt><dd><span data-words>Works now<\/span><\/dd><\/div><\/dl><p class="sum-goal-meta">/);
  assert.match(html.find((section) => section.includes('class="storyboard')), /href="#\/map\?depth=code&goal=main"/);
  const codeOverview = html.find((section) => section.includes('class="storyboard'));
  assert.match(codeOverview, /data-fk="story-main"[^>]+aria-expanded="false"[\s\S]*class="story-files"[\s\S]*finding-two\?depth=code/);
  assert.match(codeOverview, /aria-labelledby="summary-limits-h"><h2[^>]*>What it does not do<\/h2><ul><li><span data-words>Nothing else changes\.<\/span>/);
  assert.equal(diagramProof, null);
  assert.match(plainHtml.diagram, /How do we know this\?[\s\S]*class="finding-diagram"/);
  assert.match(plainHtml.diagram, /<dt>Before<\/dt><dd><span data-words>Accepted<\/span>/);
  assert.doesNotMatch(plainHtml.run, /term-exit|exit code|run-cmd/);
});

test('live enrichment announces progress politely with reviewer vocabulary', () => {
  const scripts = ['md', 'delta'].map(name => fs.readFileSync(new URL('../app/' + name + '.js', import.meta.url), 'utf8'));
  const banner = new Function(scripts.join('\n') + '\nreturn enrichBannerHtml;')();
  assert.equal(banner([]), '');
  const html = banner([{ phase: 'captures' }, { phase: 'second-agent' }, { phase: 'runs', message: 'Trying <example>' }]);
  assert.match(html, /role="status" aria-live="polite"/);
  assert.match(html, /Recording screenshots and demos/);
  assert.match(html, /Checking claims with a second agent/);
  assert.match(html, /Trying &lt;example&gt;/);
  assert.match(html, /you can read and comment now/);
  assert.doesNotMatch(reviewerStrings(html), banned);
});

test('live and round notes added for reviewers stay in the review vocabulary', () => {
  const scripts = ['md', 'delta'].map(name => fs.readFileSync(new URL('../app/' + name + '.js', import.meta.url), 'utf8'));
  const { enrichBannerHtml, roundBannerHtml } = new Function(scripts.join('\n') + '\nreturn { enrichBannerHtml, roundBannerHtml };')();
  const updating = enrichBannerHtml(undefined, true);
  assert.match(updating, /role="status" aria-live="polite"[\s\S]*Updating review map…/);
  assert.doesNotMatch(updating, /<button|<a /, 'a status, not a control');
  assert.equal(enrichBannerHtml(undefined, false), '');
  const delta = { round: 2, previousRound: 1, files: { changed: [], added: [], removed: [] }, goals: { updated: [], added: [], unchanged: [] }, findings: { resolved: [], added: [] },
    revertedFiles: [{ path: 'src/one.js', prevAdditions: 2, prevDeletions: 0 }] };
  const banner = roundBannerHtml(delta, {});
  assert.match(banner, /Reverted since round 1/);
  const app = fs.readFileSync(new URL('../app/app.js', import.meta.url), 'utf8');
  const tag = app.match(/const LIVE_UPDATED_TAG = '([^']*)'/)[1];
  const notes = [tag, 'new proof since you read it'];
  for (const html of [updating, banner, ...notes]) assert.doesNotMatch(reviewerStrings(html), banned);
});
