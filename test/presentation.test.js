import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';

const read = (name) => fs.readFileSync(new URL(`../app/${name}`, import.meta.url), 'utf8');
const { disclosureState, trustStatement, storyboardPicture, plainGoalPicture, storyTraceEnding, traceRows, traceRowHtml, traceEndingHtml, goalProblem, storyboardCrop, chooseShot, shotFrame, pictureFit, terminalExcerpt, terminalStatus, demoStepAt, demoTimeline, demoStripLayout, demoStripFrame, screenTerms, plainRun, secondReaderStatus } = new Function('wordText', 'esc', 'SIDE_NAME',
  `${read('shared.js')}\n${read('presentation.js')}\n${read('demo.js')}\nreturn { disclosureState, trustStatement, storyboardPicture, plainGoalPicture, storyTraceEnding, traceRows, traceRowHtml, traceEndingHtml, goalProblem, storyboardCrop, chooseShot, shotFrame, pictureFit, terminalExcerpt, terminalStatus, demoStepAt, demoTimeline, demoStripLayout, demoStripFrame, screenTerms, plainRun, secondReaderStatus };`,
)((text) => text, (text) => text, { before: 'Before', after: 'Now' });

test('disclosures remember open and closed preferences by kind and review session', () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  const first = disclosureState(storage, 'a');
  assert.equal(first.open('technical-detail'), false);
  assert.equal(first.open('first-proof', true), true);
  first.set('technical-detail', true);
  first.set('first-proof', false);
  const next = disclosureState(storage, 'a');
  assert.equal(next.open('technical-detail'), true);
  assert.equal(next.open('first-proof', true), false, 'an explicit close overrides a default opening');
  assert.equal(disclosureState(storage, 'b').open('technical-detail'), false);
  const unavailable = disclosureState({ getItem() { throw Error(); }, setItem() { throw Error(); } }, 'a');
  unavailable.set('technical-detail', true);
  assert.equal(unavailable.open('technical-detail'), true, 'storage failure does not break navigation');
});

const { stepCodeBlocks, shapeRows } = new Function(`${read('presentation.js')}\nreturn { stepCodeBlocks, shapeRows };`)();

test('shape tables keep six unchanged fields quiet and fold seven; overview shows only edits', () => {
  const same = Array.from({ length: 8 }, (_, i) => ({ name: `field${i}`, status: 'unchanged' }));
  const edits = ['new', 'removed', 'changed', 'renamed'].map((status) => ({ status }));
  const six = [...same.slice(0, 6), ...edits];
  assert.deepEqual(shapeRows(six), { visible: six, folded: [] });
  const seven = [...six, same[6]];
  assert.deepEqual(shapeRows(seven), { visible: edits, folded: same.slice(0, 7) });
  assert.deepEqual(shapeRows(same), { visible: [], folded: same });
  assert.deepEqual(shapeRows(six, true), { visible: edits, folded: [] });
});

test('problem code reserves the primary region and opens whole blocks in file order up to 160 lines', () => {
  const block = (file, from, lines) => ({ file, from, to: from + lines - 1, lines });
  const first = block(0, 10, 45), second = block(0, 80, 35), third = block(1, 1, 32), last = block(1, 45, 2);
  const unordered = [last, third, second, first];
  assert.deepEqual(stepCodeBlocks(80, unordered), { open: [first, second], closed: [third, last], closedLines: 34 });
  assert.deepEqual(stepCodeBlocks(30, unordered), { open: [first, second, third, last], closed: [], closedLines: 0 });
  assert.deepEqual(stepCodeBlocks(160, [first]), { open: [], closed: [first], closedLines: 45 });
  assert.deepEqual(unordered, [last, third, second, first]);
});

const verdicts = [
  [null, ''],
  [{ verdict: 'confirmed' }, 'A second agent agrees.'],
  [{ verdict: 'unclear' }, 'A second agent could not tell.'],
  [{ verdict: 'confirmed', stale: true }, 'A second agent agreed with an earlier wording and has not checked this one.'],
  // A stale dispute never reads as agreement, and is no current dispute either.
  [{ verdict: 'disputed', stale: true, note: 'Old wording was wrong.' }, 'A second agent disagreed with an earlier wording and has not checked this one.'],
  [{ verdict: 'unclear', stale: true }, 'A second agent could not tell on an earlier wording and has not checked this one.'],
  [{ verdict: 'disputed', note: 'The marked lines say otherwise.' }, ''],
];

test('finding trust statement names the proof, the test coverage and the second agent separately', () => {
  const agent = [
    [{ capture: 'shots', note: 'Also ran tests' }, 'This was seen happening:', 'the screenshots on the right show it.', false],
    [{ capture: 'run' }, 'This was seen happening:', 'the recorded run on the right shows it.', false],
    [{ capture: 'demo' }, 'This was seen happening:', 'the step-by-step demo on the right shows it.', false],
    [{ capture: 'trace' }, 'This was seen happening:', 'the recorded run of both versions on the right shows it, step by step.', false],
    [{ note: 'Ran the tests' }, 'The coding agent says it checked this,', 'but recorded nothing that shows it.', true],
    [{}, 'Not checked:', 'the agent found this by reading the code.', false],
  ];
  const tests = [
    [[], ''], [['yes'], 'Its tests pass anyway.'], [['yes', 'partly'], 'Tests cover only part of it.'],
    [['yes', 'partly', 'no'], 'No automated test would catch it.'],
  ];
  for (const [inputs, lead, tail, how] of agent) for (const [verdict, second] of verdicts) for (const [coverage, testWords] of tests) {
    assert.deepEqual(trustStatement({ ...inputs, claim: { verdict }, tests: coverage }), {
      lead, tail, how, second, tests: testWords,
      dispute: verdict?.verdict === 'disputed' && !verdict.stale ? { sentence: 'A second agent disagrees.', note: verdict.note } : null,
    });
  }
  assert.equal(trustStatement({ capture: 'shots', place: 'overview' }).tail, 'the screenshots show it.');
  assert.equal(trustStatement({ capture: 'demo', place: 'phone' }).tail, 'the step-by-step demo in the Proof tab shows it.');
  assert.equal(trustStatement({ capture: 'run', place: 'below' }).tail, 'the recorded run below shows it.');
  assert.equal(trustStatement({ checked: true }).second, 'A second agent has not checked this problem.');
  assert.equal(secondReaderStatus({}), 'No second AI agent has checked its claims yet.');
  assert.equal(secondReaderStatus({ findings: { confirmed: 2, disputed: 1 }, rows: { confirmed: 3 } }), 'A second, independent AI agent checked its claims: 5 confirmed, 1 disputed.', 'an older reading without totals keeps its sentence');
  // With totals, the sentence says how much was checked: never "5 confirmed" for 5 of 20.
  const reading = (findings, rows) => ({ findings: { total: 0, confirmed: 0, disputed: 0, unclear: 0, stale: 0, ...findings }, rows: { total: 0, confirmed: 0, disputed: 0, unclear: 0, stale: 0, ...rows } });
  assert.equal(secondReaderStatus(reading({ total: 3, confirmed: 2, disputed: 1 }, { total: 17, confirmed: 3 })),
    'A second, independent AI agent checked 6 of its 20 claims: 5 confirmed, 1 disputed. The other 14 were not checked.');
  // A reading of an earlier wording is never a check of the current one: named apart, not counted.
  assert.equal(secondReaderStatus(reading({ total: 1, confirmed: 1 }, { total: 2, confirmed: 1, stale: 1 })), 'A second, independent AI agent checked 2 of its 3 claims: 2 confirmed. 1 claim was checked only on an earlier wording.');
  assert.equal(secondReaderStatus(reading({ total: 1, stale: 1 }, { total: 3 })), 'A second, independent AI agent has not checked its claims as worded now: 1 claim was checked only on an earlier wording. The other 3 were not checked.');
  assert.equal(secondReaderStatus(reading({ total: 2, confirmed: 1, stale: 1 }, { total: 2, confirmed: 1 })), 'A second, independent AI agent checked 2 of its 4 claims: 2 confirmed. 1 claim was checked only on an earlier wording. The other 1 was not checked.');
  assert.equal(secondReaderStatus({ findings: { confirmed: 1, stale: 2 } }), 'A second, independent AI agent checked its claims: 1 confirmed. 2 claims were checked only on an earlier wording.', 'an older reading without totals');
  assert.equal(secondReaderStatus(reading({}, { total: 1, unclear: 1 })), 'A second, independent AI agent checked its only claim: 1 unclear.');
  assert.equal(secondReaderStatus(reading({ total: 2 }, { total: 5 })), 'No second AI agent has checked its claims yet.', 'claims waiting to be checked are no reading');
});

test('behaviour short forms separate the capture affordance and omit repeated test coverage on goal steps', () => {
  const rows = [
    ['yes', true, 'A test covers this.', ''],
    ['yes', false, 'A test covers this.', ''],
    ['partly', true, 'A test covers part of this.', ''],
    ['partly', false, 'A test covers part of this.', ''],
    ['no', true, 'No test covers this.', ''],
    ['no', false, "No test and no recording: only the agent's word.", 'Only the agent’s word.'],
  ];
  for (const [test, capture, words, groupedWords] of rows) for (const [verdict, second] of verdicts) for (const grouped of [false, true]) {
    assert.deepEqual(trustStatement({ row: true, grouped, capture, tests: [test], claim: { verdict } }), {
      capture: capture ? 'See the proof ›' : '', second: verdict ? second : '', tests: grouped ? groupedWords : words,
      dispute: verdict?.verdict === 'disputed' && !verdict.stale ? { sentence: 'A second agent disagrees.', note: verdict.note } : null,
    });
  }
});

test('term marks are whole words, recognize plurals, skip code and reset on each screen', () => {
  const terms = ['canary', 'pod', 'release marker', 'cache'].map((term) => ({ term, means: `Meaning of ${term}` }));
  const screen = [
    { text: 'cache, CANARY', code: true },
    { text: 'A canarying command; a podcaster and my_pod.' },
    { text: 'The CANARIES run beside two pods. No pod is restarted.' },
    { text: 'A canary uses release markers, and not this cacheable result.' },
  ];
  const result = screenTerms(terms, screen);
  assert.deepEqual(result.marks.map((hits, i) => hits.map(({ start, end }) => screen[i].text.slice(start, end))), [[], [], ['CANARIES', 'pods'], ['release markers']]);
  assert.deepEqual(result.used, terms.slice(0, 3));
  assert.deepEqual(screenTerms(terms, [{ text: 'A pod uses a cache. A cache can be cleared.' }]).used, [terms[1], terms[3]]);
  const overlap = screenTerms([...terms, { term: 'marker', means: 'a saved note' }], [{ text: 'release marker' }]);
  assert.deepEqual(overlap.used.map((t) => t.term), ['release marker', 'marker']);
  assert.deepEqual(overlap.marks[0].map(({ start, end }) => [start, end]), [[0, 14]]);
});

test('Plain run proof keeps changed readable output and omits commands, paths and statuses', () => {
  const run = { before: { output: 'Same\n1 checked, 0 broken\n' }, after: { output: 'Same\nTraceback (most recent call last):\n  File "src/app.py", line 2\nFileNotFoundError: src/app.py\n' } };
  const reduced = plainRun(run);
  assert.deepEqual([reduced.before, reduced.after], [['1 checked, 0 broken'], []]);
  assert.deepEqual(reduced.rows, [{ before: '1 checked, 0 broken', after: null }], 'a traceback is never pulled in as the other side of a row');
});

test('Plain run proof never hides a short output: indentation is kept and filtered few lines show as printed', () => {
  // The packing-slip run: the old heading was made of spaces, and those blanks are the proof.
  const blank = { before: { output: '   : 1', exit: 0 }, after: { output: 'Unnamed route: 1', exit: 0 } };
  const sides = ({ before, after }) => ({ before, after });
  assert.deepEqual(sides(plainRun(blank)), { before: ['   : 1'], after: ['Unnamed route: 1'] });
  assert.deepEqual(plainRun(blank, 2).before, ['   : 1'], 'the Summary keeps it too');
  // Indented lines are dropped only inside an error's trace.
  const trace = { before: { output: 'Saved\n  2 notes' }, after: { output: 'TypeError: notes is not iterable\n    in the save step\nSaved 3 notes' } };
  assert.deepEqual(sides(plainRun(trace)), { before: ['Saved', '  2 notes'], after: ['Saved 3 notes'] });
  // Every other rule (paths, error lines, bookkeeping, link rows, carets) empties a side only
  // when it printed more than the limit: a few filtered lines show as printed.
  for (const output of ['src/app.js: 2 warnings', 'ℹ todo 3', 'FAIL 404 https://example.com/a', '   ^^^', 'ok']) {
    assert.deepEqual(plainRun({ before: { output: 'Done' }, after: { output } }).after, [output], output);
  }
  const many = Array.from({ length: 6 }, (_, i) => `src/file${i}.js`).join('\n');
  assert.deepEqual(plainRun({ before: { output: 'Done' }, after: { output: many } }).after, [], 'long technical output stays behind "Show what was printed"');
  // A side that printed only blanks shows them: a tab, an empty line before spaces.
  assert.deepEqual(plainRun({ before: { output: 'East: 2' }, after: { output: '\t' } }).after, ['\t']);
  assert.deepEqual(plainRun({ before: { output: 'East: 2' }, after: { output: '\n  ' } }).after, ['', '  ']);
  assert.deepEqual(plainRun({ before: { output: '\t' }, after: { output: '\t\nSaved' } }).before, [], 'blanks the other side printed too are not its own');
});

test('Plain run proof compares like with like: each side shows the same cases and measures', () => {
  const run = (before, after) => ({ before: { output: before, exit: 0 }, after: { output: after, exit: 0 } });
  // A recorded browser probe: Now's menu and path lines read as technical, Before's do not. Both
  // sides still show all four measures, so "row count: 1" never stands alone against a Before
  // that says where the page opened.
  const probe = plainRun(run('menu: Insert, Legacy\nopened path: /query/ prompt: 0\nrow count: 2', 'menu: Insert(books), Legacy\nopened path: /books/query/ prompt: 1\nrow count: 1'));
  assert.deepEqual(probe.before, ['menu: Insert, Legacy', 'opened path: /query/ prompt: 0', 'row count: 2']);
  assert.deepEqual(probe.after, ['menu: Insert(books), Legacy', 'opened path: /books/query/ prompt: 1', 'row count: 1']);
  assert.deepEqual(probe.rows.map((r) => [r.before, r.after].map((l) => l.split(':')[0])), [['menu', 'menu'], ['opened path', 'opened path'], ['row count', 'row count']]);
  // Lines that differ only in their numbers are the same measure, whatever they start with.
  assert.deepEqual(plainRun(run('a.py: error\n2 errors, 0 warnings', '0 errors, 0 warnings')).rows.at(-1), { before: '2 errors, 0 warnings', after: '0 errors, 0 warnings' });
  // A technical line without a matching name on the other side stays out.
  assert.deepEqual(plainRun(run('count: 1\nDone', 'wrote src/a.js\ncount: 2\nDone')).rows, [{ before: 'count: 1', after: 'count: 2' }, { before: 'Done', after: 'Done', same: true }]);
  // Short outputs keep the lines both versions printed, marked, as the context of a change.
  const context = plainRun(run('ordinary dictionary fails\nblock and dictionary fails', 'ordinary dictionary fails\nblock and dictionary hello'));
  assert.deepEqual(context.rows, [{ before: 'ordinary dictionary fails', after: 'ordinary dictionary fails', same: true }, { before: 'block and dictionary fails', after: 'block and dictionary hello' }]);
  assert.deepEqual([context.before, context.after], [['block and dictionary fails'], ['block and dictionary hello']], 'the sides list only their own lines');
  const long = plainRun(run('a 1\nb 1\nc 1\nd 1\ne 1\nf 1', 'a 1\nb 1\nc 1\nd 1\ne 1\nf 2'));
  assert.deepEqual(long.rows, [{ before: 'f 1', after: 'f 2' }], 'a long output keeps only what changed');
});

test('printed lines pair on their whole field name, never on a shared first word', () => {
  const { pairLines } = new Function(`${read('shared.js')}\nreturn { pairLines };`)();
  const run = (before, after) => ({ before: { output: before, exit: 0 }, after: { output: after, exit: 0 } });
  const pairs = (a, b) => pairLines(a.split('\n'), b.split('\n')).map((r) => [r.before, r.after, r.by ?? (r.same ? 'same' : null)]);
  // A duration is no result: "query" names the subject, the field is "query duration".
  assert.deepEqual(pairs('query duration: 23 ms\nquery result: PermissionError', 'query result: 12 records'), [[0, null, null], [1, 0, 'label']]);
  assert.deepEqual(pairs('query duration: 23 ms', 'query result: 12 records'), [[0, null, null], [null, 0, null]], 'not even in place: two different named fields');
  assert.deepEqual(pairs('query duration 23 ms', 'query result 12 records\nx'), [[0, null, null], [null, 0, null], [null, 1, null]], 'without a colon, a shared first word is no name either');
  for (const [before, after] of [
    ['query duration:23ms\nquery result:PermissionError', 'query result:12 records'],
    ['p50 latency: 23 ms\np99 latency: TimeoutError', 'p99 latency: 140 ms'],
  ]) assert.deepEqual(pairs(before, after), [[0, null, null], [1, 0, 'label']]);
  // A case name with a one-word outcome still pairs: the outcome is what changed.
  assert.deepEqual(pairs('number NaN ran\nstring 1 ran', 'number NaN TypeError\nstring 1 TypeError'), [[0, 0, 'label'], [1, 1, 'label']]);
  assert.deepEqual(pairs('deprecated.md true', 'deprecated.md false'), [[0, 0, 'label']]);
  assert.deepEqual(pairs('row count = 2', 'row count = 1'), [[0, 0, 'label']]);
  const reduced = plainRun(run('query duration: 23 ms\nquery result: PermissionError', 'query result: 12 records'));
  assert.deepEqual(reduced.rows, [{ before: 'query duration: 23 ms', after: null }, { before: 'query result: PermissionError', after: 'query result: 12 records' }]);
});

test('Plain keeps each side’s own lines fairly when nothing pairs: neither side is crowded out', () => {
  const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).join('\n');
  const reduced = plainRun({ before: { output: lines(6, (i) => `Rejected parcel ${i}`), exit: 0 }, after: { output: lines(7, (i) => `Queued item ${i}`), exit: 0 } });
  assert.deepEqual(reduced.before, ['Rejected parcel 2', 'Rejected parcel 3', 'Rejected parcel 4', 'Rejected parcel 5', 'Rejected parcel 6']);
  assert.deepEqual(reduced.after, ['Queued item 3', 'Queued item 4', 'Queued item 5', 'Queued item 6', 'Queued item 7']);
  assert.equal(plainRun({ before: { output: lines(6, (i) => `Rejected parcel ${i}`) }, after: { output: lines(7, (i) => `Queued item ${i}`) } }, 2).before.length, 2, 'the limit holds per side');
});

test('mixed receipts preserve a comparable pair and short sides keep duplicate results', () => {
  const values = Array.from({ length: 6 }, (_, i) => 'parcel ' + i);
  const run = (before, after) => plainRun({ before: { output: before.join('\n') }, after: { output: after.join('\n') } });
  const result = run(values.map(k => k + ': queued'), [...values.map(k => k + ': sent'), ...values.slice(1).map(k => 'receipt ' + k)]);
  assert.ok(result.rows.some(r => r.before === 'parcel 5: queued' && r.after === 'parcel 5: sent'));
  const short = run(['Header','old option: yes','result: queued','result: queued'],
    ['Header','new field: first','result: sent','result: sent','new receipt: yes']);
  assert.deepEqual(short.rows.map(r => r.before).filter(Boolean), ['Header','old option: yes','result: queued','result: queued']);
});

test('Plain shows short outputs whole: every repeated line, and technical lines as context or counterpart', () => {
  const run = (before, after) => ({ before: { output: before, exit: 0 }, after: { output: after, exit: 0 } });
  const rows = (r) => plainRun(r).rows.map((x) => x.same ? `= ${x.before}` : `${x.before} → ${x.after}`);
  // The attrs study run (05/media/subtypes.json): the same check printed for two dictionary types.
  const before = "OrderedDict [('count', 'Count', 2), ('nested', 'tuple', (7,))]\nclass checks {'OrderedDict': 1, 'str': 2, 'Count': 1, 'Box': 1}\ndict [('count', 'Count', 2), ('nested', 'tuple', (7,))]\nclass checks {'OrderedDict': 1, 'str': 2, 'Count': 1, 'Box': 1}\n";
  const after = "OrderedDict [('count', 'Count', 2), ('nested', 'tuple', (7,))]\nclass checks {'OrderedDict': 1, 'Count': 1, 'Box': 1}\ndict [('count', 'Count', 2), ('nested', 'tuple', (7,))]\nclass checks {'OrderedDict': 1, 'Count': 1, 'Box': 1}\n";
  assert.deepEqual(rows(run(before, after)), [
    "= OrderedDict [('count', 'Count', 2), ('nested', 'tuple', (7,))]",
    "class checks {'OrderedDict': 1, 'str': 2, 'Count': 1, 'Box': 1} → class checks {'OrderedDict': 1, 'Count': 1, 'Box': 1}",
    "= dict [('count', 'Count', 2), ('nested', 'tuple', (7,))]",
    "class checks {'OrderedDict': 1, 'str': 2, 'Count': 1, 'Box': 1} → class checks {'OrderedDict': 1, 'Count': 1, 'Box': 1}",
  ]);
  // The Jinja study run (06/media/dictionary.json): the unchanged failure bounds the change.
  const error = 'TemplateRuntimeError cannot assign attribute on non-namespace object';
  assert.deepEqual(rows(run(`ordinary dictionary ${error}\nblock and dictionary ${error}\n`, `ordinary dictionary ${error}\nblock and dictionary hello\n`)),
    [`= ordinary dictionary ${error}`, `block and dictionary ${error} → block and dictionary hello`]);
  // The Commander study run (08/media/manual.json): the technical file name beside its counterpart.
  assert.deepEqual(rows(run('deprecated.md true\n不再推荐使用的功能.md true\n', 'deprecated.md false\n不再推荐使用的功能.md false\n')),
    ['deprecated.md true → deprecated.md false', '不再推荐使用的功能.md true → 不再推荐使用的功能.md false']);
});

test('check finds the runs whose two sides print different things that cannot be compared', () => {
  const { unpairedRun, pairLines } = new Function(`${read('shared.js')}\nreturn { unpairedRun, pairLines };`)();
  assert.equal(unpairedRun('opened: /query/\nrows: 2', 'saved: x\nrows: 1'), false);
  assert.equal(unpairedRun('third, second, first', 'first, second, third'), false, 'one line each compares in place');
  assert.equal(unpairedRun('ran\nran', 'TypeError\nok\nok'), true);
  assert.equal(unpairedRun('same', 'same'), false);
  assert.equal(unpairedRun('', 'new'), false, 'a side that printed nothing has nothing to pair');
  assert.equal(pairLines(Array(1000).fill('a'), Array(1000).fill('b')), null, 'too long to compare');
});

test('a run of blanks is named exactly: a tab is a tab, not a space', () => {
  const { blankLabel } = new Function(`${read('presentation.js')}\nreturn { blankLabel };`)();
  assert.equal(blankLabel(' '), 'A blank space');
  assert.equal(blankLabel('   '), 'Blank: 3 spaces');
  assert.equal(blankLabel('\t'), 'A tab');
  assert.equal(blankLabel('\t\t'), 'Blank: 2 tabs');
  assert.equal(blankLabel('  \t'), 'Blank: 2 spaces and 1 tab');
  assert.equal(blankLabel('\u00a0'), 'A blank character');
  assert.equal(blankLabel(''), 'An empty line');
});

// Map text and captured output reach these expressions unbounded by anything but the author and
// the capture limit (400 characters a line). Each input below stalled, or took quadratic time
// in, an earlier expression (a 400-letter word ran for more than 18 seconds); a child process
// with a time limit fails instead of hanging the suite.
test('no map text or captured output can stall the Plain filters', () => {
  const script = `
    import fs from 'node:fs';
    import { cleanOutput } from ${JSON.stringify(new URL('../src/evidence.js', import.meta.url).href)};
    const read = (name) => fs.readFileSync(new URL('../app/' + name, ${JSON.stringify(import.meta.url)}), 'utf8');
    const f = new Function(read('shared.js') + read('presentation.js') + 'return { hasTechnicalCopy, plainCopy, plainText, plainTechnical, codeTokens, problemLead, plainRun, testTally, traceCopyWarnings, sentenceStart };')();
    const worst = (n) => ['a'.repeat(n), 'Ab'.repeat(n / 2), 'a'.repeat(n) + 'Errors', '('.repeat(n), '(' + '\`'.repeat(n), '<'.repeat(n), 'a('.repeat(n / 2),
      '.'.repeat(n), 'a.'.repeat(n / 2), '/'.repeat(n), 'a/'.repeat(n / 2), '-'.repeat(n), 'a-'.repeat(n / 2), 'a_'.repeat(n / 2) + '-', 'deploy-'.repeat(n / 7),
      ' '.repeat(n), 'x' + ' '.repeat(n) + '(1 ms) x', '1.'.repeat(n / 2), 'Tests: ' + '1'.repeat(n), '1 passed in 1s' + ' '.repeat(n) + 'x', "'".repeat(n), '\\n '.repeat(n / 2) + 'x',
      '(' + 'a.'.repeat(n / 2) + ')', '(line 1' + ', 1'.repeat(n / 3) + ' x)', 'x' + ' '.repeat(n) + '(line 1)', '(' + 'a'.repeat(n) + ' line 1)', '(\`' + 'a_'.repeat(n / 2) + '\`, x)'];
    // The capture limit is 400 characters a line; an authored field, or a recording written by
    // hand, has no limit at all: a long one makes a quadratic expression fail the time limit too.
    for (const text of [...worst(400), ...worst(100000)]) {
      const line = cleanOutput(text).output;
      f.testTally(text); f.plainRun({ before: { output: text, exit: 0 }, after: { output: 'Done', exit: 0 } });
      f.hasTechnicalCopy(text); f.plainCopy(text); f.plainText(text); f.plainTechnical(text); f.codeTokens(text); f.sentenceStart(text);
      f.problemLead({ detail: text }, { plain: true }); f.traceCopyWarnings(text, [{ term: 'parcel' }]); f.testTally(line);
      f.plainRun({ before: { output: line, exit: 0 }, after: { output: 'Done\\n' + line, exit: 1 } });
    }`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { timeout: 10000, encoding: 'utf8' });
  assert.equal(child.signal, null, 'the filters did not finish within 10 seconds');
  assert.equal(child.status, 0, child.stderr);
});

test('storyboard uses the first available Now capture, then a diagram, then the words alone', () => {
  const diagram = { type: 'flow' };
  const shot = { exhibit: { kind: 'shots', items: ['old', 'missing', 'now'] } };
  const run = { exhibit: { kind: 'run', id: 'run' } };
  const picture = { exhibit: { kind: 'picture', diagram } };
  const media = {
    old: { before: { src: 'old.png' } }, missing: { after: { src: null } }, now: { after: { src: 'now.png' } },
    run: { after: { exit: 1, output: 'Oops' } },
  };
  assert.deepEqual(storyboardPicture([null, picture, shot, run], diagram, media), { kind: 'shots', stop: shot, items: [media.now], side: 'after' });
  assert.deepEqual(storyboardPicture([run, shot], diagram, media), { kind: 'run', stop: run, run: media.run, side: 'after' });
  assert.deepEqual(storyboardPicture([shot, run], diagram, { ...media, now: null }, { includeBefore: true }), { kind: 'shots', stop: shot, items: [media.old], side: 'before' });
  assert.deepEqual(storyboardPicture([run, shot], diagram, {}), { kind: 'picture', diagram });
  assert.equal(storyboardPicture([], null, media), null);
});

test('a demo uses the last Now frame, and show overrides even a usable automatic picture', () => {
  const demo = { exhibit: { kind: 'demo', items: ['delete'] } };
  const shots = { exhibit: { kind: 'shots', items: ['dialog'] } };
  const run = { exhibit: { kind: 'run', id: 'run' } };
  const diagram = { type: 'flow' };
  const drawn = { exhibit: { kind: 'picture', diagram } };
  const last = { src: 'deleted.png' };
  const media = { delete: { id: 'delete', steps: [{ after: { src: 'list.png' } }, { after: last }, { before: { src: 'done.png' }, after: null }] },
    dialog: { after: { src: 'dialog.png' } }, run: { before: { exit: 0 } } };
  const pick = (show) => storyboardPicture([demo, shots], null, media, { show });
  assert.equal(pick().items[0].after, last);
  assert.equal(pick(shots).stop, shots);
  assert.equal(pick(run).side, 'before');
  assert.equal(pick(drawn).diagram, diagram);
  assert.equal(pick(demo).kind, 'demo');
});

test('Plain goal panels show only their own captures, with an explicit choice required for runs', () => {
  const run = { exhibit: { kind: 'run', id: 'run' } };
  const shots = { exhibit: { kind: 'shots', items: ['own'] } };
  const unrelated = { exhibit: { kind: 'shots', items: ['other'] } };
  const demo = { exhibit: { kind: 'demo', items: ['demo'] } };
  const diagram = { exhibit: { kind: 'picture', diagram: { type: 'flow' } } };
  const missing = { exhibit: { kind: 'run', id: 'missing' } };
  const media = { run: { after: { output: 'Done' } }, own: { after: { src: 'own.png' } }, other: { after: { src: 'other.png' } }, demo: { steps: [{ after: { src: 'frame.png' } }] } };
  assert.equal(plainGoalPicture([run, diagram], null, media), null);
  assert.equal(plainGoalPicture([run, shots], null, media).stop, shots);
  assert.equal(plainGoalPicture([run, shots], run, media).stop, run);
  assert.equal(plainGoalPicture([shots], run, media).stop, shots);
  assert.equal(plainGoalPicture([shots], unrelated, media).stop, shots);
  assert.equal(plainGoalPicture([shots, diagram], diagram, media).stop, shots);
  assert.equal(plainGoalPicture([missing, demo], missing, media).stop, demo);
  assert.equal(plainGoalPicture([shots, demo], demo, media).stop, demo);
  assert.equal(plainGoalPicture([], unrelated, media), null);
});

const exampleTrace = { frames: 'text', steps: [
  { n: 1, action: 'Read invoices', before_text: 'read 12', after_text: 'read 12 again', sees_before: 'Twelve invoices loaded.', sees_after: 'Twelve invoices loaded.' },
  { n: 2, action: 'Skip the paid invoice', before_text: null, after_text: 'skip 42', sees_before: '', sees_after: 'The paid invoice is skipped.' },
  { n: 3, action: 'Read the outbox', before_text: '1 message', after_text: '0 messages', sees_before: 'One reminder was sent.', sees_after: 'No reminders were sent.' },
] };

test('the expanded Plain trace shows shared events and endings once across Before and Now', () => {
  const [shared, skip, end] = traceRows(exampleTrace);
  assert.match(traceRowHtml(shared), /Same in both: Read invoices — Twelve invoices loaded/);
  assert.deepEqual(skip.sides.before, { missing: true, note: 'does not happen', text: null });
  assert.deepEqual(skip.sides.after, { missing: false, note: 'The paid invoice is skipped.', text: null });
  assert.match(traceRowHtml(end), /class="trace-ending"/);
  assert.doesNotMatch(traceRowHtml(end), /colspan|Same as before/);
  const bothEndTheSame = { ...exampleTrace, steps: [exampleTrace.steps[1], exampleTrace.steps[0]] };
  const sharedEnding = traceRows(bothEndTheSame).at(-1);
  const plainEnding = traceRowHtml(sharedEnding);
  assert.match(traceEndingHtml(sharedEnding), /How it ends: before and now<\/h3><p><strong>Same as before:<\/strong> Twelve invoices loaded\./);
  assert.doesNotMatch(traceEndingHtml(end), /Same as before/);
  assert.match(plainEnding, /class="trace-ending".*<td colspan="2" role="cell">Same as before: Twelve invoices loaded\./);
  assert.equal(plainEnding.match(/Twelve invoices loaded\./g).length, 1);
  assert.doesNotMatch(plainEnding, /details|read 12/);
  const codeEnding = traceRowHtml(traceRows(bothEndTheSame, false).at(-1));
  assert.doesNotMatch(codeEnding, /colspan|Same as before/);
  assert.match(codeEnding, />read 12<.*>read 12 again</);
});

test('the storyboard shows a trace ending only on the top finding and only for two plain observations', () => {
  const stop = { exhibit: { kind: 'demo', frames: 'text', items: ['missing', 'invoice'] } };
  const pick = (ending = {}) => plainGoalPicture([stop], stop, { invoice: { ...exampleTrace,
    steps: [...exampleTrace.steps.slice(0, -1), { ...exampleTrace.steps.at(-1), ...ending }] } });
  const pic = pick();
  assert.deepEqual([pic.kind, pic.stop], ['trace', stop], 'the goal can still open the trace');
  assert.equal(storyTraceEnding(pic, false), null);
  const ending = storyTraceEnding(pic, true);
  assert.equal(ending.action, 'Read the outbox');
  assert.equal(ending.sides.before.note, 'One reminder was sent.');
  assert.equal(ending.sides.after.note, 'No reminders were sent.');
  assert.equal(ending.sides.after.text, null);
  const terms = [{ term: 'credit note' }];
  for (const side of ['before', 'after']) for (const note of ['`send` ran.', 'The job ran send_mail().', 'The job exits 0.', '2 credit notes were sent.']) {
    assert.equal(storyTraceEnding(pick({ [`sees_${side}`]: note }), true, terms), null, note);
  }
  assert.equal(storyTraceEnding(pick({ before_text: null }), true), null);
});

test('a goal panel flags only its top live high finding', () => {
  const other = { id: 'a', intent: 'other', severity: 'high' };
  const first = { id: 'b', intent: 'invoices', severity: 'high' };
  const next = { id: 'c', intent: 'invoices', severity: 'high' };
  const lesser = { id: 'd', intent: 'invoices', severity: 'medium' };
  assert.equal(goalProblem('invoices', [other, first, next, lesser]), first);
  assert.equal(goalProblem('invoices', [other, next, lesser]), next);
  assert.equal(goalProblem('invoices', [other, lesser]), null);
});

test('demo timing and side states keep actions aligned, with pointers only on preceding frames', () => {
  const frames = ['b1', 'a1', 'a2', 'b3', 'a3', 'b4'].map((src) => ({ src }));
  const [b1, a1, a2, b3, a3, b4] = frames;
  const point = [1011, 455], old = [1010, 462];
  const demo = { steps: [
    { n: 1, action: 'Open', before: b1, after: a1, pointer: null, sees_before: 'Old list.', sees_after: 'New list.' },
    { n: 2, action: 'Open menu', before: null, after: a2, pointer: point, sees_after: 'Actions.' },
    { n: 3, action: 'Delete', before: b3, after: a3, pointer: point, pointer_before: old, sees_before: 'Really delete?', sees_after: 'Row gone.' },
    { n: 4, action: 'Confirm', before: b4, after: null, pointer: old, sees_before: 'Row gone.' },
  ] };
  assert.deepEqual(demoTimeline(demo).map((s) => `${s.index + 1} ${s.phase}`), ['1 result', '2 action', '2 result', '3 action', '3 result', '4 action', '4 result']);
  const actual = (i, phase) => Object.values(demoStepAt(demo, i - 1, phase).sides).map((s) => [s.frame?.src, s.note, s.missing, s.pointer]);
  const missingBefore = ['b1', 'No such step in the old version.', true, null];
  const missingAfter = ['a3', 'No such step in the new version.', true, null];
  assert.deepEqual(actual(1, 'result'), [['b1', 'Old list.', false, null], ['a1', 'New list.', false, null]]);
  assert.deepEqual(actual(2, 'action'), [missingBefore, ['a1', 'New list.', false, point]]);
  assert.deepEqual(actual(2, 'result'), [missingBefore, ['a2', 'Actions.', false, null]]);
  assert.deepEqual(actual(3, 'action'), [['b1', 'Old list.', false, old], ['a2', 'Actions.', false, point]]);
  assert.deepEqual(actual(3, 'result'), [['b3', 'Really delete?', false, null], ['a3', 'Row gone.', false, null]]);
  delete demo.steps[2].pointer_before;
  assert.equal(demoStepAt(demo, 2, 'action').sides.before.pointer, null, 'do not guess the old coordinates');
  assert.deepEqual(actual(4, 'action'), [['b3', 'Really delete?', false, old], missingAfter]);
  assert.deepEqual(actual(4, 'result'), [['b4', 'Row gone.', false, null], missingAfter]);
  const nowOnly = { steps: [{ ...demo.steps[0], before: null }, demo.steps[1]] };
  assert.deepEqual(demoStepAt(nowOnly, 1, 'result').sides.before, { frame: null, note: missingBefore[1], missing: true, target: null, pointer: null });
});

test('screenshot choice is the narrowest trimmed frame; fitting does not upscale', () => {
  const item = (width) => ({ after: { width, height: 300 } });
  const items = [item(1280), item(390), item(620)];
  const width = (m) => shotFrame(m, 'after').width;
  assert.equal(chooseShot(items, 750, width), items[1]);
  assert.equal(chooseShot(items, 200, width), items[1]);
  assert.equal(storyboardCrop(items[1], 500, 200).scale, 1);
  assert.deepEqual(pictureFit(350, 550, 12), { scale: 1, reflow: false });
  assert.deepEqual(pictureFit(500, 440, 12.5), { scale: .88, reflow: false });
  assert.deepEqual(pictureFit(500, 439, 12.5), { scale: .878, reflow: true });
  assert.deepEqual(pictureFit(800, 400, 12), { scale: .5, reflow: true });
});

test('crop maximizes differing area in both axes at readable scale and otherwise uses the trimmed top', () => {
  const frame = { width: 500, height: 600 };
  const crop = { x: 20, y: 30, width: 450, height: 500 };
  const diff = [{ x: 20, y: 30, width: 30, height: 30 }, { x: 320, y: 380, width: 100, height: 40 }, { x: 360, y: 420, width: 80, height: 40 }];
  const pair = { before: frame, after: frame, view: { crop, diff } };
  assert.deepEqual(storyboardCrop(pair, 150, 90), { x: 240, y: 340, width: 200, height: 120, scale: .75 });
  const top = { x: 20, y: 30, width: 200, height: 120, scale: .75 };
  assert.deepEqual(storyboardCrop({ ...pair, before: { width: 499, height: 600 } }, 150, 90), top);
  assert.deepEqual(storyboardCrop({ ...pair, before: null }, 150, 90), top);
  assert.deepEqual(storyboardCrop({ ...pair, view: { crop } }, 150, 90), top);
  const focus = { x: 320, y: 370, width: 100, height: 140 };
  assert.deepEqual(storyboardCrop({ ...pair, focus }, 150, 90), { x: 320, y: 370, width: 100, height: 90, scale: 1 });
  assert.deepEqual(storyboardCrop({ after: frame, view: { crop }, focus }, 150, 90), top);
});

test('filmstrip picks columns while each fits, then side-by-side or stacked rows', () => {
  for (const [room, steps, layout] of [
    [620, 3, 'columns'], [590, 3, 'columns'], [589, 3, 'rows'], [620, 7, 'rows'],
    [1390, 7, 'columns'], [560, 2, 'columns'], [390, 3, 'rows'], [389, 2, 'stack'], [350, 7, 'stack'],
  ]) assert.equal(demoStripLayout(room, steps), layout, `${room}px, ${steps} steps`);
  const frame = (width, height) => demoStripFrame({ viewport: [500, 300], steps: [{ after: { width, height } }] }, 0, 'after', 190, 170);
  assert.equal(frame(500, 300).scale, 1);
  assert.equal(frame(1000, 600).scale, .5, 'normalize high-density frames to their viewport');
  assert.equal(frame(100, 60).scale, 1, 'never upscale');
  assert.equal(frame(1000, 600).width, 380, 'narrow cells crop without shrinking viewport text');
});

test('run status describes the exit neutrally and keeps the interrupted cases distinct', () => {
  for (const [run, words] of [
    [{ exit: 0 }, 'ok'], [{ exit: 1 }, 'exit code 1'], [{ exit: 42 }, 'exit code 42'],
    [{ exit: null, missing: true }, 'directory missing'], [{ exit: null, timedOut: true }, 'stopped after 15 s'],
    [{ exit: null, signal: 'SIGTERM' }, 'killed (SIGTERM)'], [{ exit: null }, 'did not run'],
  ]) assert.equal(terminalStatus(run, { timeout: 15 }), words);
});

test('terminal storyboard shows a contiguous differing block or the last lines of a nonzero exit', () => {
  const run = (output, exit = 0) => ({ output, exit });
  const after = run('same\nnew\nnew line\nsame again\nanother change\n');
  assert.deepEqual(terminalExcerpt({ before: run('same\nold\nsame again\n'), after }, 10), ['new', 'new line']);
  assert.deepEqual(terminalExcerpt({ before: run('same\nold\nsame again\n'), after }, 1), ['new']);
  assert.deepEqual(terminalExcerpt({ after }, 2), ['same', 'new']);
  assert.deepEqual(terminalExcerpt({ after: { ...after, exit: 1 } }, 2), ['same again', 'another change']);
});

const runs = new Function(`${read('shared.js')}\n${read('presentation.js')}\nreturn { testTally, tallySentence, plainRunTally, plainRunStatus, problemLead, sentenceStart, plainRun };`)();

// Real summary lines of the common runners, trimmed to what they print at the end.
const RUNNER_OUTPUT = {
  nodeSpec: '✔ saves a note (0.950724ms)\n✔ lists notes (1.2ms)\nℹ tests 44\nℹ suites 0\nℹ pass 44\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 97.986082',
  nodeFailed: '✖ rejects an empty note (2.1ms)\nℹ tests 44\nℹ pass 42\nℹ fail 2\nℹ skipped 0',
  nodeTap: 'TAP version 13\n# Subtest: saves\nok 1 - saves\n  ---\n  duration_ms: 0.5\n  ...\n1..1\n# tests 1\n# suites 0\n# pass 1\n# fail 0',
  tap: 'TAP version 13\n1..3\nok 1 - adds\nnot ok 2 - removes\n  ---\n  ...\nok 3 - lists',
  pytest: 'tests/test_store.py ..F.                                                  [100%]\n=================================== FAILURES ===================================\nFAILED tests/test_store.py::test_delete - assert 1 == 0\n========================= 1 failed, 3 passed in 0.12s ==========================',
  pytestQuiet: '....                                                                     [100%]\n4 passed in 0.03s',
  pytestErrors: '==================== 2 passed, 1 error in 0.40s ====================',
  jest: 'Test Suites: 1 failed, 2 passed, 3 total\nTests:       2 failed, 10 passed, 12 total\nSnapshots:   0 total\nTime:        1.234 s',
  vitest: ' ✓ src/a.test.ts (5)\n\n Test Files  1 passed (1)\n      Tests  5 passed (5)\n   Start at  10:00:00\n   Duration  312ms',
  vitestFailed: ' Test Files  1 failed (1)\n      Tests  1 failed | 4 passed (5)',
  mocha: '  notes\n    ✓ saves\n\n  3 passing (12ms)\n  1 failing',
  go: 'ok  \texample.com/notes/store\t0.012s\nFAIL\texample.com/notes/api\t0.020s\nok  \texample.com/notes/cli\t(cached)',
  goVerbose: '=== RUN   TestSave\n--- PASS: TestSave (0.00s)\n=== RUN   TestDelete\n    store_test.go:12: got 1\n--- FAIL: TestDelete (0.00s)\nFAIL\nFAIL\texample.com/notes/store\t0.01s',
  cargo: 'running 3 tests\ntest save ... ok\ntest result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n\nrunning 2 tests\ntest result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out',
};

test('a recorded test run is recognised from the summary lines of the common runners', () => {
  const t = (name) => runs.testTally(RUNNER_OUTPUT[name]);
  const check = (passed, failed, total = passed + failed, unit = 'check', skipped = 0) => ({ passed, failed, skipped, total, unit });
  assert.deepEqual(t('nodeSpec'), check(44, 0));
  assert.deepEqual(t('nodeFailed'), check(42, 2, 44));
  assert.deepEqual(t('nodeTap'), check(1, 0));
  assert.deepEqual(t('tap'), check(2, 1, 3));
  assert.deepEqual(t('pytest'), check(3, 1));
  assert.deepEqual(t('pytestQuiet'), check(4, 0));
  assert.deepEqual(t('pytestErrors'), check(2, 1), 'an error counts as a failure');
  assert.deepEqual(t('jest'), check(10, 2, 12));
  assert.deepEqual(t('vitest'), check(5, 0));
  assert.deepEqual(t('vitestFailed'), check(4, 1));
  assert.deepEqual(t('mocha'), check(3, 1));
  assert.deepEqual(t('go'), check(2, 1, 3, 'package'), 'go without -v counts packages');
  assert.deepEqual(t('goVerbose'), check(1, 1), 'go -v counts the tests');
  assert.deepEqual(t('cargo'), check(4, 1), 'cargo sums every test binary');
  assert.equal(runs.testTally('Listening on :3000\nGET / 200 OK'), null);
  assert.equal(runs.testTally(''), null);
  assert.equal(runs.testTally('\x1b[34mℹ tests 3\x1b[39m\n\x1b[32mℹ pass 3\x1b[39m\n\x1b[31mℹ fail 0\x1b[39m').passed, 3, 'colours are ignored');
});

test('a tally reads as one human sentence', () => {
  const s = (passed, failed, total = passed + failed, unit = 'check', skipped = 0) => runs.tallySentence({ passed, failed, skipped, total, unit });
  assert.equal(s(5, 0), 'All 5 automated checks passed.');
  assert.equal(s(1, 0), 'The automated check passed.');
  assert.equal(s(42, 2, 44), '2 of 44 automated checks failed.');
  assert.equal(s(0, 1), '1 of 1 automated check failed.');
  assert.equal(s(0, 0), 'No automated checks ran.');
  assert.equal(s(3, 0, 5), '3 of 5 automated checks passed; the rest did not run.');
  assert.equal(s(2, 1, 3, 'package'), '1 of 3 packages failed.');
  assert.equal(s(1200, 0), 'All 1,200 automated checks passed.');
  assert.equal(s(41, 0, 44, 'check', 3), '41 of 44 automated checks passed, 3 were skipped.', 'a skip is not a pass');
  assert.equal(s(1, 0, 2, 'check', 1), '1 of 2 automated checks passed, 1 was skipped.');
  assert.equal(s(0, 0, 3, 'check', 3), 'No automated checks ran; 3 were skipped.');
  assert.equal(s(0, 0, 1, 'check', 1), 'No automated checks ran; 1 was skipped.');
  assert.equal(s(1, 0, 1, 'package'), 'The package passed.');
});

test('in Plain a test run is one sentence per side, and anything else keeps the reduced lines', () => {
  const side = (output, exit = 0) => ({ output, exit, ms: 10, lines: output.split('\n').length });
  assert.deepEqual(runs.plainRunTally({ before: null, after: side(RUNNER_OUTPUT.nodeSpec) }),
    { before: 'This check did not exist yet.', after: 'All 44 automated checks passed.', failed: false });
  assert.deepEqual(runs.plainRunTally({ before: side(RUNNER_OUTPUT.nodeSpec), after: side(RUNNER_OUTPUT.nodeFailed, 1) }),
    { before: 'All 44 automated checks passed.', after: '2 of 44 automated checks failed.', failed: true });
  assert.deepEqual(runs.plainRunTally({ before: side('Error: Cannot find module test/live.test.js', 1), after: side(RUNNER_OUTPUT.pytestQuiet) }),
    { before: 'The command failed.', after: 'All 4 automated checks passed.', failed: false });
  assert.equal(runs.plainRunTally({ before: side('hello'), after: side('hello, world') }), null);
  // Without a tally: no timing suffixes, and never a bookkeeping tail as the preview.
  const reduced = runs.plainRun({ before: side('Saved 1 note'), after: side('✔ Saved 2 notes (0.950724ms)\nℹ skipped 0\nℹ todo 0') });
  assert.deepEqual(reduced.after, ['✔ Saved 2 notes']);
});

test('a problem without an impact is explained by the start of its detail', () => {
  assert.equal(runs.problemLead({ impact: 'Saving loses the note.', detail: 'Long detail.' }), 'Saving loses the note.');
  const detail = '`staged_deploy` overwrites the marker (line 108) **before** the gate runs. When the gate fails, `rollback()` reads it again. The rest is long.';
  assert.equal(runs.problemLead({ impact: '', detail }), '`staged_deploy` overwrites the marker (line 108) **before** the gate runs. When the gate fails, `rollback()` reads it again.');
  assert.equal(runs.problemLead({ detail }, { plain: true }).startsWith('`staged_deploy` overwrites the marker **before**'), true, 'Plain drops line references');
  const long = `${'word '.repeat(30).trim()}. A second sentence that would make it too long to read at a glance here.`;
  assert.equal(runs.problemLead({ detail: long }), `${'word '.repeat(30).trim()}.`, 'a long first sentence stands alone');
  assert.equal(runs.problemLead({ detail: '## Why\n\n- The list item explains it. More.' }), 'The list item explains it. More.', 'headings and list marks are skipped');
  assert.equal(runs.problemLead({}), '');
});

test('a situation after the quiet "When" label starts upper-case unless it is a name, an acronym or "I"', () => {
  assert.equal(runs.sentenceStart('nobody uses the two apps for 15 minutes'), 'Nobody uses the two apps for 15 minutes');
  assert.equal(runs.sentenceStart('a staging deploy'), 'A staging deploy');
  assert.equal(runs.sentenceStart('The reviewer presses Start'), 'The reviewer presses Start');
  assert.equal(runs.sentenceStart('I press save'), 'I press save');
  assert.equal(runs.sentenceStart('CI runs on a fork'), 'CI runs on a fork');
  assert.equal(runs.sentenceStart('URLs contain spaces'), 'URLs contain spaces');
  assert.equal(runs.sentenceStart('GitHub sends a webhook'), 'GitHub sends a webhook');
  assert.equal(runs.sentenceStart('iOS opens the link'), 'iOS opens the link');
  assert.equal(runs.sentenceStart(''), '');
});

// The reviewers' examples: ordinary output is not a test run, and the exit status always wins.
test('only a runner format makes a tally, and every summary in the output counts', () => {
  const linkCheck = 'Checking 3 links\nok 200 https://example.com/a\nok 200 https://example.com/b\nFAIL 404 https://example.com/c (Not Found)\n2 of 3 links ok';
  assert.equal(runs.testTally(linkCheck), null, 'bare ok rows without a plan are not test results');
  assert.equal(runs.testTally('ok 1 - adds\nnot ok 2 - removes'), null, 'TAP rows need a plan or a version line');
  assert.deepEqual(runs.testTally('1..2\nok 1 - adds\nnot ok 2 - removes'), { passed: 1, failed: 1, skipped: 0, total: 2, unit: 'check' });
  const workspaces = '> @app/core test\nℹ tests 5\nℹ pass 4\nℹ fail 1\n\n> @app/web test\nℹ tests 3\nℹ pass 3\nℹ fail 0';
  assert.deepEqual(runs.testTally(workspaces), { passed: 7, failed: 1, skipped: 0, total: 8, unit: 'check' }, 'an earlier package’s failure is not lost');
  const jestTwice = 'Tests:       1 failed, 4 passed, 5 total\n…\nTests:       6 passed, 6 total';
  assert.deepEqual(runs.testTally(jestTwice), { passed: 10, failed: 1, skipped: 0, total: 11, unit: 'check' });
  const pytestTwice = '==== 2 passed in 0.10s ====\n==== 1 failed, 1 passed in 0.20s ====';
  assert.deepEqual(runs.testTally(pytestTwice), { passed: 3, failed: 1, skipped: 0, total: 4, unit: 'check' });
  const tapSkip = 'TAP version 13\n1..44\n' + Array.from({ length: 41 }, (_, i) => `ok ${i + 1} - t${i}`).join('\n') + '\nok 42 - a # SKIP slow\nok 43 - b # skip\nok 44 - c # TODO later';
  assert.deepEqual(runs.testTally(tapSkip), { passed: 41, failed: 0, skipped: 3, total: 44, unit: 'check' }, '# SKIP rows are not passes');
  const nodeSkip = 'ℹ tests 44\nℹ pass 41\nℹ fail 0\nℹ cancelled 0\nℹ skipped 2\nℹ todo 1';
  assert.equal(runs.tallySentence(runs.testTally(nodeSkip)), '41 of 44 automated checks passed, 3 were skipped.');
  assert.equal(runs.tallySentence(runs.testTally('TAP version 13\n1..0 # no tests')), 'No automated checks ran.', 'a plan of 1..0');
  assert.equal(runs.tallySentence(runs.testTally('ℹ tests 0\nℹ pass 0\nℹ fail 0')), 'No automated checks ran.');
  assert.equal(runs.tallySentence(runs.testTally('=== 3 passed, 2 skipped in 0.30s ===')), '3 of 5 automated checks passed, 2 were skipped.');
  assert.equal(runs.tallySentence(runs.testTally('test result: ok. 3 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out')), '3 of 4 automated checks passed, 1 was skipped.');
  assert.equal(runs.tallySentence(runs.testTally('ok  \texample.com/x\t0.01s')), 'The package passed.');
  assert.equal(runs.testTally('  5 passing\n'), null, 'mocha counts only with its timing');
});

test('a failed, stopped or killed run never reads as passed', () => {
  const side = (output, extra = {}) => ({ output, exit: 0, ms: 10, lines: output.split('\n').length, ...extra });
  const linkCheck = 'ok 200 https://example.com/a\nFAIL 404 https://example.com/c (The page is gone)';
  assert.equal(runs.plainRunTally({ before: side(linkCheck), after: side(linkCheck, { exit: 1 }) }), null, 'no tally: the reduced lines stay');
  assert.equal(runs.plainRunStatus(side(linkCheck, { exit: 1 })), 'The command failed.');
  assert.equal(runs.plainRunStatus(side(linkCheck)), '');
  assert.equal(runs.plainRunStatus(side('', { exit: null, timedOut: true })), 'The command was stopped before it finished.');
  assert.equal(runs.plainRunStatus(side('', { exit: null, signal: 'SIGKILL' })), 'The command was stopped before it finished.');
  // The last package printed "pass 3", an earlier one failed, the command exited 1.
  const workspaces = 'ℹ tests 2\nℹ pass 0\nℹ fail 2\nnpm error code 1\nℹ tests 3\nℹ pass 3\nℹ fail 0';
  assert.deepEqual(runs.plainRunTally({ before: null, after: side(workspaces, { exit: 1 }) }),
    { before: 'This check did not exist yet.', after: '2 of 5 automated checks failed.', failed: true });
  // Every test passed, but the command still failed (a lint step after the tests, say).
  assert.deepEqual(runs.plainRunTally({ before: null, after: side(RUNNER_OUTPUT.nodeSpec, { exit: 1 }) }),
    { before: 'This check did not exist yet.', after: 'The command failed, although none of its 44 automated checks failed.', failed: true });
  assert.equal(runs.plainRunTally({ before: null, after: side(RUNNER_OUTPUT.nodeSpec, { exit: null, timedOut: true }) }).after, 'The command was stopped before it finished.');
  assert.equal(runs.plainRunTally({ before: null, after: side('ℹ tests 0\nℹ pass 0', { exit: 1 }) }).after, 'The command failed before any automated check ran.');
});

test('finishing says what will happen, with one button that says it too', () => {
  const { finishState } = new Function(`${read('presentation.js')}\nreturn { finishState };`)();
  assert.deepEqual(finishState({ unsent: 0 }), { heading: 'Finish the review', act: 'finish', primary: 'Finish now',
    sentence: 'You have no unsent comments. Finishing tells the agent the review is done.' });
  assert.deepEqual(finishState({ unsent: 2, comments: 3 }), { heading: 'Finish the review', act: 'finish', primary: 'Send 2 comments and finish',
    sentence: '2 unsent comments will be sent, then the agent is told the review is done.' });
  assert.equal(finishState({ unsent: 1 }).sentence, '1 unsent comment will be sent, then the agent is told the review is done.');
  assert.equal(finishState({ unsent: 1 }).primary, 'Send 1 comment and finish');
  const exported = finishState({ comments: 2, exported: true });
  assert.equal(exported.act, 'copy-feedback');
  assert.equal(exported.primary, 'Copy comments for the agent');
  assert.match(exported.sentence, /^Copy your 2 comments and paste them/);
  assert.match(finishState({ exported: true }).sentence, /^You have no comments\./);
});

test('code names in a borrowed explanation become inline code, and nothing else does', () => {
  const { codeTokens } = new Function(`${read('presentation.js')}\nreturn { codeTokens };`)();
  assert.equal(codeTokens('plan_action returns teardown only for closed with merged: true.'), '`plan_action` returns teardown only for closed with merged: true.');
  assert.equal(codeTokens('`staged_deploy` overwrites the marker before rollback() reads it.'), '`staged_deploy` overwrites the marker before `rollback()` reads it.', 'existing code spans stay');
  assert.equal(codeTokens('Run it with --force on scripts/ci/deploy.py (or readMarker).'), 'Run it with `--force` on `scripts/ci/deploy.py` (or `readMarker`).');
  assert.equal(codeTokens('An iPhone user and/or a well-known e-mail stay words.'), 'An iPhone user and/or a well-known e-mail stay words.');
  assert.equal(codeTokens(''), '');
});

test('recorded runner summaries describe mixed and skipped-only runs', () => {
  const mixed = '1 of 3 automated checks failed.';
  const samples = [
    ['TAP version 13\nok 1 - add\nnot ok 2 - remove\nok 3 - edit # SKIP\n1..3\n# tests 3\n# pass 1\n# fail 1\n# skipped 1', mixed],
    ['test_app.py .Fs\n============ 1 failed, 1 passed, 1 skipped in 0.04s ============', mixed],
    ['FAIL ./app.test.js\nTests:       1 failed, 1 skipped, 1 passed, 3 total', mixed],
    ['Test Files  1 failed (1)\n     Tests  1 failed | 1 passed | 1 skipped (3)', mixed],
    ['=== RUN   TestA\n--- PASS: TestA (0.00s)\n=== RUN   TestB\n--- FAIL: TestB (0.00s)\n=== RUN   TestC\n--- SKIP: TestC (0.00s)\nFAIL\nFAIL\texample/app\t0.03s', mixed],
    ['ok  \texample/app\t0.03s\n?   \texample/util\t[no test files]\nFAIL\texample/web\t0.02s\nFAIL', '1 of 2 packages failed.'],
    ['running 3 tests\ntest add ... ok\ntest edit ... ignored\ntest drop ... FAILED\ntest result: FAILED. 1 passed; 1 failed; 1 ignored; 0 measured; 0 filtered out', mixed],
    ['  changes\n    ✔ adds\n    1) removes\n    - edits\n\n  1 passing (8ms)\n  1 pending\n  1 failing', mixed],
    ['=== RUN   TestX\n--- SKIP: TestX (0.00s)\nPASS\nok  \texample/app\t0.01s', 'No automated checks ran; 1 was skipped.'],
    ['Tests: 3 skipped, 3 total', 'No automated checks ran; 3 were skipped.'],
    [' Tests  2 skipped (2)', 'No automated checks ran; 2 were skipped.'],
    ['Tests: 2 todo, 2 total', 'No automated checks ran; 2 were skipped.'],
  ];
  for (const [output, expected] of samples) {
    assert.equal(runs.plainRunTally({ after: { output, exit: expected.endsWith('failed.') ? 1 : 0 } }).after, expected, output);
  }
});

const clarity = new Function(`${read('shared.js')}\n${read('presentation.js')}\nreturn { trustChips, trustStatement, decisionLine, decisionLabel, threadDelivery, secondReaderStatus, secondReadingDone, goalReviewStatus };`)();

test('trust chips say what shows a problem, what tests it and what the second agent said, with a caution for code alone', () => {
  const text = (input) => clarity.trustChips(input).map((c) => `${c.tone}:${c.text}`);
  assert.deepEqual(text({ capture: 'shots', tests: ['yes'], claim: { verdict: { verdict: 'confirmed' } } }), ['good:Shown in screenshots', 'good:Tests cover this', 'good:Second agent agrees']);
  assert.deepEqual(text({ capture: 'demo', tests: ['yes', 'partly'] }), ['good:Shown in demo', 'quiet:Tests cover part', 'quiet:Not checked by 2nd agent']);
  assert.deepEqual(text({ capture: 'trace', tests: ['no'], claim: { verdict: { verdict: 'disputed', by: 'codex' } } }), ['good:Shown in run', 'quiet:No test', 'bad:Codex (2nd agent) disagrees']);
  assert.deepEqual(text({}), ['caution:Code claim only', 'quiet:Not checked by 2nd agent'], 'no proof, no confirming verdict, no linked tests');
  assert.deepEqual(text({ claim: { verdict: { verdict: 'confirmed', by: 'second reader' } } }), ['quiet:No recording', 'good:Second agent agrees'], 'the default label names no one');
  assert.deepEqual(text({ claim: { verdict: { verdict: 'unclear' } } })[0], 'caution:Code claim only');
  assert.equal(text({ claim: { verdict: { verdict: 'confirmed', stale: true } } }).at(-1), 'quiet:Second agent agreed with older wording');
  // A stale dispute is neither agreement nor a current dispute, and never confirms the problem.
  assert.deepEqual(text({ claim: { verdict: { verdict: 'disputed', stale: true } } }), ['caution:Code claim only', 'caution:Second agent disagreed with older wording']);
  assert.deepEqual(text({ claim: { verdict: { verdict: 'confirmed', stale: true } } })[0], 'caution:Code claim only', 'a stale agreement confirms nothing now');
  // An older export keeps the earlier reading of a problem that gained details as earlierVerdict.
  assert.deepEqual(text({ claim: { earlierVerdict: { verdict: 'disputed', by: 'codex', note: 'No.' } } }), ['caution:Code claim only', 'caution:Codex (2nd agent) disagreed with older wording']);
  assert.equal(clarity.trustStatement({ claim: { earlierVerdict: { verdict: 'disputed', note: 'No.' } } }).dispute, null);
});

test('the second reader reads as another AI agent, named when it recorded a name', () => {
  assert.equal(clarity.trustStatement({ claim: { verdict: { verdict: 'confirmed', by: 'codex' } } }).second, 'Codex (2nd agent) agrees.');
  assert.equal(clarity.trustStatement({ claim: { verdict: { verdict: 'confirmed', by: '  A second agent ' } } }).second, 'A second agent agrees.');
  assert.deepEqual(clarity.trustStatement({ claim: { verdict: { verdict: 'disputed', by: 'Gemini', note: 'No.' } } }).dispute, { sentence: 'Gemini (2nd agent) disagrees.', note: 'No.' });
  assert.equal(clarity.secondReaderStatus(null), 'No second AI agent has checked its claims yet.');
  assert.equal(clarity.secondReadingDone({ findings: { confirmed: 0 }, rows: { stale: 2 } }), true);
  assert.equal(clarity.secondReadingDone({ findings: { confirmed: 0 } }), false);
  assert.equal(clarity.secondReadingDone({ findings: { total: 3, unchecked: 3 }, rows: { total: 4, unchecked: 4 } }), false, 'claims waiting to be checked are no reading');
});

test('a goal states its open problems and what a second agent checked of it as two separate facts', () => {
  const status = (args) => clarity.goalReviewStatus(args).map(({ label, value, tone }) => `${label}: ${value} [${tone}]`);
  const claim = (verdict, stale = false) => ({ verdict: verdict ? { verdict, stale } : undefined });
  const older = (verdict) => ({ earlierVerdict: { verdict, note: 'n', by: 'b', at: 't' } });
  // The study's case: no problems on the goal while nobody else has read the change.
  assert.deepEqual(status({ claims: [claim(), claim()] }), ['Open problems: None reported by the coding agent [quiet]', 'Second agent: Not done: only the coding agent’s own account [caution]']);
  assert.deepEqual(status({ open: 2, dismissed: 1, claims: [claim('confirmed'), claim(), claim(), claim()], anyReading: true }),
    ['Open problems: 2 (1 dismissed) [caution]', 'Second agent: 1 of 4 claims checked: 1 confirmed [caution]']);
  assert.deepEqual(status({ claims: [claim(), claim()], anyReading: true }).at(-1), 'Second agent: None of its 2 claims checked [caution]', 'a reading elsewhere says nothing of this goal');
  assert.deepEqual(status({ claims: [claim('confirmed'), claim('confirmed')], anyReading: true }).at(-1), 'Second agent: All 2 claims checked: 2 confirmed [good]');
  assert.deepEqual(status({ claims: [claim('confirmed'), claim('disputed')], anyReading: true }).at(-1), 'Second agent: All 2 claims checked: 1 confirmed, 1 disputed [bad]');
  // Only a verdict on the claim as worded now counts; an earlier one is named apart with what it found.
  assert.deepEqual(status({ claims: [claim('confirmed', true)], anyReading: true }).at(-1), 'Second agent: Its one claim was not checked as worded now · on an earlier wording only: 1 confirmed [caution]');
  assert.deepEqual(status({ claims: [claim('confirmed'), claim('disputed', true)], anyReading: true }).at(-1),
    'Second agent: 1 of 2 claims checked as worded now: 1 confirmed · on an earlier wording only: 1 disputed [caution]', 'a stale dispute is never counted as checked or confirmed');
  assert.deepEqual(status({ claims: [claim('confirmed'), older('disputed')] }).at(-1),
    'Second agent: 1 of 2 claims checked as worded now: 1 confirmed · on an earlier wording only: 1 disputed [caution]', 'an older export’s earlierVerdict is an earlier reading too');
  assert.deepEqual(status({ claims: [older('disputed')] }).at(-1), 'Second agent: Its one claim was not checked as worded now · on an earlier wording only: 1 disputed [caution]', 'a reading only of earlier wordings is still a reading');
  // The last open problem dismissed: the coding agent did report one, so say what became of it.
  assert.deepEqual(status({ dismissed: 1 })[0], 'Open problems: 0 open (1 dismissed) [quiet]');
  assert.deepEqual(status({ dismissed: 2, open: 1 })[0], 'Open problems: 1 (2 dismissed) [caution]');
  assert.deepEqual(status({ claims: [], anyReading: true }).at(-1), 'Second agent: Nothing in this goal to check [quiet]');
});

test('the finish outcome line counts decisions only once there are any', () => {
  const none = { fixes: 0, questions: 0, dismissed: 0, checked: 0, goals: 6, more: 0 };
  assert.equal(clarity.decisionLine(none), '');
  assert.equal(clarity.decisionLine({ ...none, fixes: 2, dismissed: 1, checked: 3 }), '2 fix requests · 1 problem dismissed · 3 of 6 goals checked');
  assert.equal(clarity.decisionLine({ ...none, questions: 1 }), '1 question · no goal checked yet');
  assert.equal(clarity.decisionLine({ ...none, goals: 1, checked: 1, more: 2 }), '1 of 1 goal checked · 2 more parts checked in Code');
  assert.equal(clarity.decisionLine({ ...none, goals: 0, fixes: 1 }), '1 fix request');
  assert.deepEqual(['checked', 'fix', 'dismissed', 'discussion', 'visited', 'unread'].map(clarity.decisionLabel), ['Checked', 'Fix requested', 'Dismissed', 'Discussion', '', '']);
});

test('an inline thread says whether the agent has the reviewer’s last word and is waiting', () => {
  const sent = { sentAt: 't', deliveredAt: null, replies: [] };
  assert.deepEqual(clarity.threadDelivery(sent, true), { text: 'Sent — agent is ready', connect: false, state: 'sent' });
  assert.deepEqual(clarity.threadDelivery({ ...sent, deliveredAt: 't' }, true), { text: 'Seen by agent — waiting for answer', connect: false, state: 'seen' });
  assert.deepEqual(clarity.threadDelivery(sent, false), { text: 'Sent — agent is not checking right now', connect: true, state: 'away' });
  assert.equal(clarity.threadDelivery({ ...sent, sentAt: null }, true), null, 'a draft is not sent');
  const answered = { ...sent, deliveredAt: 't', replies: [{ text: 'Done.', at: 't' }] };
  assert.equal(clarity.threadDelivery(answered, true), null, 'the agent answered last');
  const followed = { ...answered, replies: [...answered.replies, { author: 'reviewer', id: 'r2', sentAt: 't', deliveredAt: null }] };
  assert.equal(clarity.threadDelivery(followed, true).text, 'Sent — agent is ready', 'a sent follow-up is the last word');
  const drafted = { ...answered, replies: [...answered.replies, { author: 'reviewer', id: 'r2', sentAt: null }] };
  assert.equal(clarity.threadDelivery(drafted, true), null, 'a draft follow-up does not count');
});
