import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const read = (name) => fs.readFileSync(new URL(`../app/${name}`, import.meta.url), 'utf8');
const names = 'sumStartAction, formatNumber, formatShort, sumCount, sumReaderPhrase, sumSeverities, summaryFacts, sumSource, sumGoalHome, sumStartNote, sumReviewLeft, sumReviewTitle, sumTestedWords, sumPlainNote, sumGoalWords, sumGoalName, sumPartGoals, meterBar, sumParts, sumIsCompact, sumPartsLayout, sumList, plainCopy, plainText, plainTechnical, secondReaderStatus';
const m = new Function(`${read('shared.js')}\n${read('presentation.js')}\n${read('summary-model.js')}\nreturn { ${names} };`)();

const intent = (id, number, behaviour = [], extra = {}) => ({ id, number, housekeeping: !number, behaviour: behaviour.map((tested) => ({ tested })), components: [], ...extra });
const view = (overrides = {}) => ({
  meta: { stats: { files: 26, additions: 4160, deletions: 3900 }, split: { code: { files: 8 }, test: { files: 7 }, other: { files: 11 } } },
  files: [], intents: [], findings: [], elements: [], secondReading: null, ...overrides,
});

test('counts carry their unit, singular and plural, with thousands separators', () => {
  assert.equal(m.formatNumber(7416), '7,416');
  assert.equal(m.formatNumber(0), '0');
  assert.equal(m.formatShort(7416), '7.4k');
  assert.equal(m.formatShort(12000), '12k');
  assert.equal(m.formatShort(999), '999');
  assert.equal(m.sumCount(1, 'file'), '1 file');
  assert.equal(m.sumCount(0, 'file'), '0 files');
  assert.equal(m.sumCount(1200, 'file'), '1,200 files');
  assert.equal(m.sumCount(2, 'part', 'parts'), '2 parts');
  assert.equal(m.sumList([]), '');
  assert.equal(m.sumList(['A']), 'A');
  assert.equal(m.sumList(['A', 'B', 'C']), 'A, B and C');
});

test('the size fact sums the change and names the file kinds without zeros', () => {
  const { size } = m.summaryFacts(view());
  assert.deepEqual(size, { files: 26, additions: 4160, deletions: 3900, kinds: [
    { kind: 'code', label: 'code', files: 8 }, { kind: 'test', label: 'tests', files: 7 }, { kind: 'other', label: 'other', files: 11 }] });
  const onlyCode = m.summaryFacts(view({ meta: { split: { code: { files: 1 }, test: { files: 0 } } }, files: [{ additions: 1200, deletions: 3 }] })).size;
  assert.deepEqual(onlyCode, { files: 1, additions: 1200, deletions: 3, kinds: [{ kind: 'code', label: 'code', files: 1 }] }, 'without stats the files are summed');
  const oneTest = m.summaryFacts(view({ meta: { stats: {}, split: { test: { files: 1 } } } })).size.kinds;
  assert.deepEqual(oneTest, [{ kind: 'test', label: 'test', files: 1 }], 'one test file is "1 test"');
});

test('goals exclude housekeeping and say whether there is any', () => {
  assert.deepEqual(m.summaryFacts(view({ intents: [intent('a', 1), intent('h', null)] })).goals, { count: 1, housekeeping: true });
  assert.deepEqual(m.summaryFacts(view({ intents: [intent('a', 1), intent('b', 2)] })).goals, { count: 2, housekeeping: false });
  assert.deepEqual(m.summaryFacts(view()).goals, { count: 0, housekeeping: false });
});

test('problems count only live ones, by severity, and are loud only for high or medium', () => {
  const findings = [{ id: 'a', severity: 'high' }, { id: 'b', severity: 'medium' }, { id: 'c', severity: 'low' }, { id: 'd', severity: 'low' }];
  const all = m.summaryFacts(view({ findings })).problems;
  assert.equal(all.count, 4);
  assert.equal(all.loud, true);
  assert.deepEqual(m.sumSeverities(findings), [{ severity: 'high', count: 1 }, { severity: 'medium', count: 1 }, { severity: 'low', count: 2 }]);
  const lowOnly = m.summaryFacts(view({ findings }), { a: true, b: true }).problems;
  assert.deepEqual(lowOnly, { count: 2, severities: [{ severity: 'low', count: 2 }], loud: false, inGoals: 0, goals: 0 }, 'zeros are omitted');
  const one = m.summaryFacts(view({ findings: [findings[1]] })).problems;
  assert.equal(one.count, 1);
  assert.deepEqual(m.sumSeverities([findings[1]]), [{ severity: 'medium', count: 1 }]);
  assert.deepEqual(m.summaryFacts(view()).problems, { count: 0, severities: [], loud: false, inGoals: 0, goals: 0 });
  // Which numbered goals the live problems sit in: housekeeping and loose problems do not count.
  const owned = [{ id: 'a', severity: 'high', intent: 'g1' }, { id: 'b', severity: 'low', intent: 'g1' }, { id: 'c', severity: 'low', intent: 'g2' }, { id: 'd', severity: 'low', intent: 'h' }, { id: 'e', severity: 'low' }];
  const placed = m.summaryFacts(view({ intents: [intent('g1', 1), intent('g2', 2), intent('h', null)], findings: owned })).problems;
  assert.deepEqual([placed.count, placed.inGoals, placed.goals], [5, 3, 2]);
});

test('how it was checked counts tested behaviours of real goals and shortens the second agent', () => {
  const intents = [intent('a', 1, ['yes', 'partly', 'no']), intent('b', 2, ['yes', 'yes']), intent('h', null, ['yes', 'yes'])];
  const { checked } = m.summaryFacts(view({ intents }));
  assert.deepEqual(checked, { total: 5, tested: 3, partly: 1, reader: 'Not yet checked by a second agent' });
  const reading = { findings: { confirmed: 5, disputed: 1 }, rows: { confirmed: 1 } };
  assert.equal(m.summaryFacts(view({ intents, secondReading: reading })).checked.reader, 'Second agent: 6 confirmed, 1 disputed');
  assert.equal(m.sumReaderPhrase(m.secondReaderStatus(null)), 'Not yet checked by a second agent');
  // A reading with totals keeps its scope in the short form too.
  const scoped = { findings: { total: 2, confirmed: 1, disputed: 1, unclear: 0, stale: 0 }, rows: { total: 10, confirmed: 3, disputed: 0, unclear: 0, stale: 0 } };
  assert.equal(m.summaryFacts(view({ intents, secondReading: scoped })).checked.reader, 'Second agent checked 5 of 12: 4 confirmed, 1 disputed');
  const all = { findings: { total: 1, confirmed: 1, disputed: 0, unclear: 0, stale: 0 }, rows: { total: 1, confirmed: 1, disputed: 0, unclear: 0, stale: 0 } };
  assert.equal(m.sumReaderPhrase(m.secondReaderStatus(all)), 'Second agent checked all 2: 2 confirmed');
  assert.equal(m.sumReaderPhrase(m.secondReaderStatus({ ...all, rows: { ...all.rows, total: 0, confirmed: 0 } })), 'Second agent checked its only claim: 1 confirmed');
  // A reading of an earlier wording stays apart in the short form, never among what was checked.
  const stale = { findings: { total: 1, confirmed: 0, disputed: 0, unclear: 0, stale: 1 }, rows: { total: 2, confirmed: 1, disputed: 0, unclear: 0, stale: 0 } };
  assert.equal(m.sumReaderPhrase(m.secondReaderStatus(stale)), 'Second agent checked 1 of 3: 1 confirmed · 1 on an earlier wording only');
  assert.equal(m.sumReaderPhrase(m.secondReaderStatus({ ...stale, rows: { ...stale.rows, confirmed: 0 } })), 'Second agent: none checked as worded now · 1 on an earlier wording only');
  assert.equal(m.sumReaderPhrase(m.secondReaderStatus({ findings: { confirmed: 2, stale: 1 } })), 'Second agent: 2 confirmed · 1 on an earlier wording only');
  assert.equal(m.summaryFacts(view({ intents: [intent('h', null, ['yes'])] })).checked.total, 0, 'housekeeping rows do not count');
});

test('the source line names the branch or head, the base, the commits and uncommitted edits', () => {
  assert.deepEqual(m.sumSource({ branch: 'work', head: 'abc', base: 'main', commits: [{}, {}, {}], includesWorktree: true }), ['work → main', '3 commits', 'plus uncommitted edits']);
  assert.deepEqual(m.sumSource({ branch: '', head: '4ebba4e', base: '89870b8', commits: [{}] }), ['4ebba4e → 89870b8', '1 commit']);
  assert.deepEqual(m.sumSource({}), []);
});

const elements = [
  { id: 'sys', type: 'system', name: 'Shop', children: ['web', 'api', 'db', 'docs'] },
  { id: 'web', type: 'container', parent: 'sys', name: 'Web app', status: 'changed', additions: 10, deletions: 2, files: [1, 2], intents: ['a', 'h'], findings: ['f1', 'f2'] },
  { id: 'api', type: 'container', parent: 'sys', name: 'API', status: 'added', additions: 400, deletions: 0, files: [3], intents: ['b'], findings: [] },
  { id: 'db', type: 'container', parent: 'sys', name: 'Database', status: 'unchanged', additions: 0, deletions: 0, files: [], intents: [], findings: [] },
  { id: 'docs', type: 'container', parent: 'sys', name: 'Docs', status: 'removed', additions: 0, deletions: 100, files: [4], intents: [], findings: [] },
  { id: 'page', type: 'component', parent: 'web', name: 'Page' }, { id: 'form', type: 'component', parent: 'web', name: 'Form' },
  { id: 'route', type: 'component', parent: 'api', name: 'Route' }, { id: 'table', type: 'component', parent: 'db', name: 'Table' },
];

test('a goal mostly lives in the container where it changed the most lines, tests left out', () => {
  const files = [
    { component: 'route', kind: 'code' }, { component: 'page', kind: 'code' }, { component: 'form', kind: 'code' },
    { component: 'route', kind: 'test' }, { component: 'docs', kind: 'other' },
  ];
  const rows = (pairs) => pairs.map(([file, lines]) => ({ file, ranges: [[1, lines]], needs: false }));
  const data = (pairs) => ({ elements, files, atlas: { goals: [{ id: 'g', rows: rows(pairs) }] } });
  const goal = { id: 'g', files: [0, 1, 2, 3, 4] };
  assert.deepEqual(m.sumGoalHome(goal, data([[0, 300], [1, 50], [2, 40], [3, 900]])), { ids: ['api'], names: ['API'], files: 5 },
    'the test file is ignored and Web app (90) is under a third of API (300)');
  assert.deepEqual(m.sumGoalHome(goal, data([[0, 300], [1, 60], [2, 40]])).names, ['API', 'Web app'], 'a second container with a third of the lines is named');
  assert.deepEqual(m.sumGoalHome(goal, data([[0, 40], [4, 100]])).names, ['Docs', 'API'], 'a container file counts for its container');
  const noAtlas = { elements, files: files.map((f, i) => ({ ...f, additions: [5, 40, 0, 99, 0][i], deletions: 0 })) };
  assert.deepEqual(m.sumGoalHome({ id: 'g', files: [0, 1, 3] }, noAtlas).names, ['Web app'], 'without an atlas, the files’ own line counts');
  assert.deepEqual(m.sumGoalHome({ id: 'g', files: [] }, noAtlas), { ids: [], names: [], files: 0 });
  const dependency = { elements, files, atlas: { goals: [{ id: 'g', rows: [{ file: 1, ranges: [[1, 500]], needs: true }, ...rows([[0, 5]])] }] } };
  assert.deepEqual(m.sumGoalHome(goal, dependency).names, ['API'], 'a file the goal only depends on does not count');
});

test('the start note says what the review takes you through, goals first, in plain words', () => {
  // Plain: the goals (their problems open from each goal), then any problem outside them.
  assert.equal(m.sumStartNote({ goals: 5 }), 'Takes you through the 5 goals.');
  assert.equal(m.sumStartNote({ goals: 5, others: 1 }), 'Takes you through the 5 goals, then 1 other problem.');
  assert.equal(m.sumStartNote({ goals: 5, others: 2 }), 'Takes you through the 5 goals, then 2 other problems.');
  assert.equal(m.sumStartNote({ goals: 1 }), 'Takes you through the goal.', 'one of a kind needs no count');
  assert.equal(m.sumStartNote({ others: 2 }), 'Takes you through the 2 problems.', 'no goals: the problems are all there is');
  assert.equal(m.sumStartNote({ others: 1 }), 'Takes you through the problem.');
  // Code: the goals with their problems, then the rest.
  assert.equal(m.sumStartNote({ goals: 5, problems: 6, rest: 7 }), 'Takes you through the 5 goals and 6 problems, then the remaining code.');
  assert.equal(m.sumStartNote({ goals: 5, problems: 1, others: 1, rest: 2 }), 'Takes you through the 5 goals and 1 problem, then 1 other problem, then the remaining code.');
  assert.equal(m.sumStartNote({ goals: 1, rest: 2 }), 'Takes you through the goal, then the remaining code.');
  assert.equal(m.sumStartNote({ problems: 1200 }), 'Takes you through the 1,200 problems.');
  assert.equal(m.sumStartNote({}), '');
  assert.equal(m.sumStartNote(), '');
  assert.doesNotMatch(m.sumStartNote({ goals: 6, problems: 6, rest: 7 }), /\bsteps?\b/);
});

test('the Review tab shows what is still to read, and its name explains the parts in a sentence', () => {
  assert.equal(m.sumReviewLeft(12, 12), '12 steps to read', 'nothing read yet: how much there is');
  assert.equal(m.sumReviewLeft(1200, 1200), '1,200 steps to read');
  assert.equal(m.sumReviewLeft(9, 12), '9 of 12 steps left', 'the words the summary uses');
  assert.equal(m.sumReviewLeft(9, 12, { short: true }), '9/12 left', 'the phone pill stays short');
  assert.equal(m.sumReviewLeft(12, 12, { short: true }), '12 to read');
  assert.equal(m.sumReviewLeft(1, 1200), '1 of 1,200 steps left');
  assert.equal(m.sumReviewLeft(0, 12), null, 'all read shows a check instead');
  // Plain: the goals are the parts; their problems sit inside them.
  assert.equal(m.sumReviewTitle({ goals: 5, attached: 6, problems: 1, rest: 7, unseen: 4 }), 'The review has 6 steps: 5 goals, with 6 problems in them, and 1 other problem; 4 are still to read. Code adds the remaining code.');
  assert.equal(m.sumReviewTitle({ goals: 5, attached: 6, rest: 7, unseen: 5 }), 'The review has 5 steps: 5 goals, with 6 problems in them; all 5 are still to read. Code adds the remaining code.');
  assert.equal(m.sumReviewTitle({ goals: 1, attached: 1, unseen: 1 }), 'The review has 1 step: 1 goal, with 1 problem in it; it is still to read.');
  assert.equal(m.sumReviewTitle({ goals: 6, rest: 0, unseen: 1 }), 'The review has 6 steps: 6 goals; 1 is still to read.');
  assert.equal(m.sumReviewTitle({ goals: 2, problems: 1, unseen: 3 }), 'The review has 3 steps: 2 goals and 1 problem; all 3 are still to read.', 'no goal holds a problem: nothing to call it other than');
  assert.equal(m.sumReviewTitle({ problems: 1, goals: 11, rest: 7, unseen: 11, finished: true }), 'The review has 12 steps: 11 goals and 1 problem; you finished this review. Code adds the remaining code.', 'finished: not what is left to read');
  assert.equal(m.sumReviewTitle({ goals: 1, unseen: 0 }), 'The review has 1 step: 1 goal; it is read.');
  // Code: every problem and the remaining code are parts of their own.
  assert.equal(m.sumReviewTitle({ goals: 5, attached: 6, problems: 1, rest: 7, unseen: 19, code: true }), 'The review has 19 steps: 5 goals, 7 problems and 7 parts of the remaining code; all 19 are still to read.');
  assert.equal(m.sumReviewTitle({ problems: 2, goals: 3, unseen: 0, rest: 1, code: true }), 'The review has 6 steps: 3 goals, 2 problems and 1 part of the remaining code; all are read.');
});

test('the Tested card says in words what the numbers count', () => {
  assert.deepEqual(m.sumTestedWords({ total: 23, tested: 17, partly: 3 }), { value: '17 of 23', text: 'cases it describes are covered by a test', partly: '3 partly, 3 not at all' });
  assert.deepEqual(m.sumTestedWords({ total: 1, tested: 0, partly: 1 }), { value: '0 of 1', text: 'case it describes is covered by a test', partly: '1 partly' });
  assert.equal(m.sumTestedWords({ total: 5, tested: 3, partly: 0 }).partly, '2 not at all', 'a zero part is left out');
  assert.deepEqual(m.sumTestedWords({ total: 4, tested: 4, partly: 0 }), { value: '4 of 4', text: 'every case it describes is covered by a test', partly: '' }, 'everything tested: said once, no second line');
  assert.equal(m.sumTestedWords({ total: 1, tested: 1, partly: 0 }).text, 'the case it describes is covered by a test');
  assert.equal(m.sumTestedWords({ total: 0, tested: 0, partly: 0 }), null);
});

test('Plain\'s one note beside the action says the goals and the problems to check, nothing more', () => {
  assert.equal(m.sumPlainNote({ goals: 6, problems: 6, housekeeping: true }), '6 goals · 6 problems to check');
  assert.equal(m.sumPlainNote({ goals: 4 }), '4 goals');
  assert.equal(m.sumPlainNote({ goals: 1, problems: 1 }), '1 goal · 1 problem to check');
  assert.equal(m.sumPlainNote({ problems: 2 }), '2 problems to check');
  assert.equal(m.sumPlainNote({ housekeeping: true }), 'Routine edits only');
  assert.equal(m.sumPlainNote({ goals: 1200 }), '1,200 goals');
  assert.equal(m.sumPlainNote(), '');
  assert.doesNotMatch(m.sumPlainNote({ goals: 6, problems: 6, housekeeping: true }), /parts?|routine|high|medium|low|steps?/);
  // High is the one severity it names, so the worst news is never left to a colour alone.
  assert.equal(m.sumPlainNote({ goals: 6, problems: 6, high: 1 }), '6 goals · 6 problems (1 high)');
  assert.equal(m.sumPlainNote({ goals: 1, problems: 1, high: 1 }), '1 goal · 1 high problem');
  assert.equal(m.sumPlainNote({ goals: 3, problems: 2, high: 2 }), '3 goals · 2 high problems');
  assert.equal(m.sumReviewLeft(1, 1), '1 step to read');
});

test('goal numbers read as words: ranges, pairs, all of them', () => {
  assert.equal(m.sumGoalWords([1, 2, 3, 4], 6), 'goals 1 to 4');
  assert.equal(m.sumGoalWords([5, 2], 6), 'goals 2 and 5');
  assert.equal(m.sumGoalWords([3], 6), 'goal 3');
  assert.equal(m.sumGoalWords([1, 2, 3, 5], 6), 'goals 1 to 3 and 5');
  assert.equal(m.sumGoalWords([1, 2, 4, 5], 6), 'goals 1, 2, 4 and 5', 'a pair is two numbers, not a range');
  assert.equal(m.sumGoalWords([1, 3, 5], 6), 'goals 1, 3 and 5');
  assert.equal(m.sumGoalWords([1, 2, 3, 4, 5, 6], 6), 'all 6 goals');
  assert.equal(m.sumGoalWords([1], 1), 'goal 1', 'the only goal is not "all 1 goals"');
  assert.equal(m.sumGoalWords([], 6), '');
  assert.equal(m.sumGoalName({ number: 2 }), 'Goal 2');
  assert.equal(m.sumGoalName({ housekeeping: true }), 'Housekeeping');
  assert.equal(m.sumGoalName(undefined), '');
});

test('a part names its goals in words, or housekeeping when only routine edits touch it', () => {
  assert.equal(m.sumPartGoals([1, 3], 6), 'Goals 1 and 3');
  assert.equal(m.sumPartGoals([1, 2, 3, 4, 5, 6], 6, true), 'All 6 goals');
  assert.equal(m.sumPartGoals([2], 6, true), 'Goal 2', 'goals win over housekeeping');
  assert.equal(m.sumPartGoals([], 6, true), 'Housekeeping');
  assert.equal(m.sumPartGoals([], 6), '');
});

test('the meter bar is relative to the largest sibling with a visible minimum (shared with Architecture)', () => {
  assert.deepEqual(m.meterBar(300, 100, 400), { total: 400, width: 1, added: 0.75, removed: 0.25 });
  assert.equal(m.meterBar(1, 0, 1000).width, 0.06);
  assert.deepEqual(m.meterBar(0, 0, 1000), { total: 0, width: 0, added: 0, removed: 0 });
});

test('the parts are the start level, changed ones sorted by size, unchanged ones by name only', () => {
  const data = { start: 'sys', elements, intents: [intent('a', 1), intent('b', 2), intent('h', null)] };
  const { changed, unchanged, largest } = m.sumParts(data, { f2: true });
  assert.deepEqual(changed.map((p) => p.id), ['api', 'docs', 'web']);
  assert.deepEqual(changed[2], { id: 'web', name: 'Web app', technology: '', status: 'changed', files: 2, additions: 10, deletions: 2, housekeeping: true, goals: [1], problems: 1 });
  assert.equal(largest, changed[0].additions + changed[0].deletions, 'the meters measure against the largest part');
  assert.equal(m.meterBar(changed[1].additions, changed[1].deletions, largest).width, 0.25);
  assert.deepEqual(unchanged, ['Database']);
  assert.deepEqual(m.sumParts({ start: 'nowhere', elements, intents: [] }), { changed: [], unchanged: [], largest: 0 });
});

// A small change: one container with one changed component (and one unchanged), one goal, two files.
const smallElements = [
  { id: 'sys', type: 'system', name: 'Greeter', children: ['lib'] },
  { id: 'lib', type: 'container', parent: 'sys', name: 'Greeter package', status: 'changed', children: ['greeting', 'cli'] },
  { id: 'greeting', type: 'component', parent: 'lib', name: 'Greeting', status: 'changed', additions: 5, deletions: 1, files: [0, 1], intents: ['blank'], findings: [] },
  { id: 'cli', type: 'component', parent: 'lib', name: 'Command line', status: 'unchanged', additions: 0, deletions: 0, files: [], intents: [], findings: [] },
];
const small = (overrides = {}) => ({ start: 'lib', elements: smallElements, files: [{}, {}], intents: [intent('blank', 1)], ...overrides });

test('a small, focused change is told apart from a large one', () => {
  assert.deepEqual(m.sumIsCompact(small()), { singleGoal: true, singlePart: true, small: true });
  assert.deepEqual(m.sumIsCompact(small({ intents: [intent('blank', 1), intent('h', null)] })), { singleGoal: true, singlePart: true, small: true }, 'housekeeping is not a goal');
  assert.deepEqual(m.sumIsCompact(small({ intents: [intent('a', 1), intent('b', 2)] })), { singleGoal: false, singlePart: true, small: true }, 'two goals can still be small');
  assert.deepEqual(m.sumIsCompact(small({ intents: [intent('a', 1), intent('b', 2), intent('c', 3)] })).small, false, 'three goals are not');
  assert.deepEqual(m.sumIsCompact(small({ files: [{}, {}, {}, {}, {}] })), { singleGoal: true, singlePart: true, small: false }, 'five files are not small');
  const large = { start: 'sys', elements, files: Array.from({ length: 26 }, () => ({})), intents: [intent('a', 1), intent('b', 2), intent('h', null)] };
  assert.deepEqual(m.sumIsCompact(large), { singleGoal: false, singlePart: false, small: false }, 'three changed parts, two goals, 26 files');
  assert.deepEqual(m.sumIsCompact({ start: 'nowhere', elements: [], intents: [] }), { singleGoal: false, singlePart: true, small: true }, 'an empty map counts no part');
});

test('one changed part is a single strip without "Largest change first", never a half-empty row', () => {
  const { changed } = m.sumParts(small());
  assert.equal(changed.length, 1);
  assert.deepEqual(m.sumPartsLayout(changed.length, { small: true }), { cols: 1, single: true, lead: '' }, 'a small change needs no key: the numbers sit beside the bar');
  assert.deepEqual(m.sumPartsLayout(1), { cols: 1, single: true, lead: 'In the bar, green is added and red is removed.' }, 'a large change landing in one part keeps the key, singular');
  assert.doesNotMatch(m.sumPartsLayout(1).lead, /Largest/);
  assert.equal(m.sumPartsLayout(1, { start: false }).lead, '');
  // More than one part: rows without a lonely last tile, the key ranks them.
  assert.deepEqual([2, 3, 4, 5, 6, 7, 9].map((n) => m.sumPartsLayout(n).cols), [2, 3, 4, 3, 3, 4, 4]);
  assert.equal(m.sumPartsLayout(3).single, false);
  assert.equal(m.sumPartsLayout(3).lead, 'Largest change first. In the bars, green is added and red is removed.');
  assert.deepEqual(m.sumPartsLayout(0), { cols: 0, single: false, lead: '' });
});

test('Plain shows a problem title or impact whole, only without its code marks', () => {
  const impact = 'In the plain view, a problem like "saving returns status 500" shows only the word Finding.';
  assert.equal(m.plainText(impact), impact);
  assert.equal(m.plainText('Saving fails. The `save()` call returns 500 in `api.js`.'), 'Saving fails. The save() call returns 500 in api.js.', 'no sentence is dropped');
  const mostlyPlain = 'Saving a draft fails for everyone. Orders are lost when the page reloads. See `api.js`.';
  assert.equal(m.plainText(mostlyPlain), 'Saving a draft fails for everyone. Orders are lost when the page reloads. See api.js.');
  assert.equal(m.plainText(''), '');
  assert.equal(m.plainText(null), '');
});

test('plain copy never emits a fragment: it is the author\'s whole text, or that text less a code-only bracket', () => {
  // Every input that once risked a split inside brackets, quotes or an abbreviation is kept whole.
  for (const text of ['Helm upgrade only (migrations ran earlier; no health check)', 'Restarts once (after the gate; never twice). Then it stops.',
    'It prints "done; next" and stops.', 'Waits [about 4.5 min; at most 10]. See `wait.py`.', '1) the first item; 2) the second',
    '2 files per shard; `tests/test_store.py` (4 tests) runs in no shard', 'A staging deploy (a `helm upgrade` with migrations and a check)',
    'Use src/a.js; no check)', "She said 'run src/a.js; nobody receives their letter today'.", 'Waits for `wait.py; done',
    "Don't resend a letter. See `api.js`.", 'Retries large uploads, e.g. `big.zip`; at most 3 times', 'Saving runs `purge.sh` at night. It deletes every draft.']) {
    assert.equal(m.plainCopy(text), text, text);
  }
  assert.equal(m.plainText('Waits for `wait.py; done'), 'Waits for `wait.py; done', 'an odd backtick is the author\'s, not a code mark');
});

test('plain copy leaves out only a bracket that points to a line of code, never a name or a condition', () => {
  // A pointer to a line carries nothing for a reader.
  assert.equal(m.plainCopy('The marker is overwritten before the gate (line 108).'), 'The marker is overwritten before the gate.');
  assert.equal(m.plainCopy('The title falls back to a placeholder (`app/app.js` line 239).'), 'The title falls back to a placeholder.');
  assert.equal(m.plainCopy('Lists are checked (lines 10, 12) and saved (src/save.js:40)'), 'Lists are checked and saved');
  for (const kept of ['It runs on Node 20 (`node:20`).', 'The cache listens locally (`redis:6379`).', 'It answers on (`127.0.0.1:8080`).', 'The job starts at half past (`12:30`).', 'The service (notes_api:8000) restarts.']) {
    assert.equal(m.plainCopy(kept), kept, 'a name with a number after a colon is not a line of a file');
  }
  assert.equal(m.plainCopy('It is saved (`src/save.js:40`) and read (src/read.py:3-9).'), 'It is saved and read.');
  // A name in brackets can be the point of the sentence, so it stays; and nothing inside a code
  // span is touched (the code review's `total(net_amount)` and `load_config(tmp_path)`).
  for (const text of ['Only packages with a certain status (`paid`) are exported.', 'Up to 8 requests at once (`concurrency`)',
    'A syntax error in a module no test imports (notes_api/server.py)', 'Three buttons (`arm`, `disarm`, `CONFIRM_MS`) guard it',
    'The exported formula is `total(net_amount)`.', 'All tests call `load_config(tmp_path)` with an absolute directory',
    'The call is `read(line 3)` now']) {
    assert.equal(m.plainCopy(text), text, text);
  }
  assert.equal(m.plainText('The exported formula is `total(net_amount)`.'), 'The exported formula is total(net_amount).');
  // The code review's findings: an access prerequisite, an opt-in and a disabled side effect stay.
  for (const text of ['Every customer can download the monthly report (requires `reports_admin`).',
    'Every customer can download the monthly report (with `--allow-export` enabled).',
    'Letters are delivered to the whole team (`--dry-run` disables delivery).',
    'The service will deliver every queued letter this evening (unless `--dry-run` is set).',
    'The release job runs (`!failure() && !cancelled()`)', 'A deploy to staging (only when `CANARY` is set)',
    'A deploy to staging (when the canary is green)', 'Waits for approval (approval, if pending)', 'Runs the release (Node.js)',
    'deploy-production does not run; the old pods keep serving', 'Reads `IMAGE_REGISTRY` and `RELEASE_TAG`; the old names are ignored',
    'Canary removed, but all 4 stable pods are upgraded to the failing new tag; the job exits 1 saying "rolled back"']) {
    assert.equal(m.plainCopy(text), text, text);
  }
  // What is left shows without code marks, and says whether it still reads as technical.
  assert.equal(m.plainText('Every customer can download the monthly report (requires `reports_admin`).'), 'Every customer can download the monthly report (requires reports_admin).');
  assert.equal(m.plainTechnical('Every customer can download the monthly report (requires `reports_admin`).'), true);
  assert.equal(m.plainTechnical('The marker is overwritten before the gate (line 108).'), false, 'nothing technical is left');
  assert.equal(m.plainTechnical('notes-api service'), true);
  assert.equal(m.plainTechnical('Keep every receipt.'), false);
  // The design review's false alarms: code marks around ordinary words, and fractions.
  assert.equal(m.plainTechnical("A goal's `show` picks its picture and is checked against the tour."), false);
  assert.equal(m.plainTechnical('There is no fallback for `skip`: a closed, unmerged PR leaves the release and namespace in place.'), false);
  assert.equal(m.plainTechnical('Four test jobs (shard 1/4 to 4/4), no compile check; one shard failing does not cancel the others'), false);
  assert.equal(m.plainTechnical('Reads `IMAGE_REGISTRY` and `plan_action` from `deploy/chart/values.yaml`'), true);
  assert.equal(m.plainTechnical('Runs `--plan` first'), true);
});

test('the primary action follows the reading progress', () => {
  const steps = Array.from({ length: 12 }, (_, i) => ({ id: `s${i + 1}` }));
  const awaits = 'Takes you through the 6 problems, then the 6 goals.';
  assert.equal(m.sumStartAction([], {}), null);
  assert.deepEqual(m.sumStartAction(steps, {}, { awaits }), { label: 'Start the review', step: 's1', finish: false, note: awaits });
  assert.deepEqual(m.sumStartAction(steps, { s1: true, s2: true, s4: true }, { awaits }),
    { label: 'Continue the review', step: 's3', finish: false, note: '9 of 12 steps left.' }, 'the first unread step, not the one after the last read');
  assert.deepEqual(m.sumStartAction(steps, { other: true }, { awaits }).label, 'Start the review', 'visits outside the live steps do not count');
  const all = Object.fromEntries(steps.map((s) => [s.id, true]));
  assert.deepEqual(m.sumStartAction(steps, all), { label: 'Finish review…', step: null, finish: true, note: 'You have read all of it.' });
  assert.deepEqual(m.sumStartAction(steps, all, { finished: true }), { label: 'Read the review again', step: 's1', finish: false, note: 'You finished this review.' });
  assert.deepEqual(m.sumStartAction(steps, {}, { finished: true }).label, 'Read the review again', 'finished wins over progress');
  assert.equal(m.sumStartAction([{ id: 'a' }, { id: 'b' }], { b: true }).note, '1 of 2 steps left.');
});

test('a Plain goal card opens its goal on a click, but not after a drag that selects text or on a link inside', () => {
  const handlers = {};
  new Function('document', read('summary.js'))({ addEventListener: (type, fn) => { handlers[type] = fn; } });
  let opened = 0;
  const card = { querySelector: (selector) => selector.split(', ').includes('.sum-goal-link') ? { click: () => opened++ } : null };
  const isCard = (selector) => selector.split(', ').includes('.sum-goal.is-card.is-link');
  const target = { closest: (selector) => isCard(selector) ? card : null };
  const pointer = { target, pointerType: 'pen', clientY: 8, detail: 1 };
  handlers.pointerdown({ ...pointer, clientX: 20 });
  handlers.pointerup({ ...pointer, clientX: 80 });
  handlers.click({ ...pointer, clientX: 80 });
  assert.equal(opened, 0, 'a drag selects text');
  handlers.pointerdown({ ...pointer, clientX: 20 });
  handlers.pointerup({ ...pointer, clientX: 21 });
  handlers.click({ ...pointer, clientX: 21 });
  assert.equal(opened, 1, 'a click anywhere on the card opens the goal');
  const inner = { closest: (selector) => isCard(selector) ? card : selector.startsWith('a,') ? {} : null };
  handlers.click({ target: inner, detail: 0 });
  assert.equal(opened, 1, 'a link inside the card keeps its own target');
  handlers.click({ target, detail: 0 });
  assert.equal(opened, 2, 'a keyboard click');
  // A problem card on its goal's page opens the problem through its title link the same way.
  let problem = 0;
  const problemCard = { querySelector: (selector) => selector.split(', ').includes('[data-card-link]') ? { click: () => problem++ } : null };
  const onProblem = { closest: (selector) => selector.split(', ').includes('[data-card]') ? problemCard : null };
  handlers.click({ target: onProblem, detail: 0 });
  assert.equal(problem, 1, 'a click on the problem card opens the problem');
  const impactLink = { closest: (selector) => selector.split(', ').includes('[data-card]') ? problemCard : selector.startsWith('a,') ? {} : null };
  handlers.click({ target: impactLink, detail: 0 });
  assert.equal(problem, 1, 'a link in the impact keeps its own target');
});

// The real Summary page for a small change: one goal, two files, one changed part.
test('a small change opens its only goal with a link to the code, and lands in one strip', async () => {
  const { analyze, buildAtlas } = await import('../src/model.js');
  const { emptyReview } = await import('../src/session.js');
  const map = {
    title: 'Greet blank names politely', why: 'A missing name printed "Hello, undefined!". It now falls back to a polite greeting.', limits: [],
    system: { name: 'Greeter', containers: [{ id: 'lib', name: 'Greeter package', components: [
      { id: 'greeting', name: 'Greeting', status: 'changed', files: ['src/greet.js', 'test/greet.test.js'] },
      { id: 'cli', name: 'Command line', status: 'unchanged', files: [] }] }] },
    intents: [{ id: 'blank', title: 'A blank name gets a polite greeting', before: 'Hello, undefined!', after: 'Hello there!',
      behaviour: [{ when: 'No name is given', before: 'Hello, undefined!', after: 'Hello there!', tested: 'yes' }],
      changes: [{ id: 'trim', title: 'Fall back when empty', refs: ['src/greet.js:2'] }, { id: 'tests', title: 'Tests', refs: ['test/greet.test.js:4'] }] }],
    findings: [],
  };
  const files = [
    { path: 'src/greet.js', status: 'modified', additions: 1, deletions: 1, hunks: [{ oldStart: 2, oldLines: 1, newStart: 2, newLines: 1, rows: [['del', 2, null, 'old'], ['add', null, 2, 'new']] }] },
    { path: 'test/greet.test.js', status: 'modified', additions: 1, deletions: 0, hunks: [{ oldStart: 3, oldLines: 0, newStart: 4, newLines: 1, rows: [['add', null, 4, 'test']] }] },
  ];
  const a = analyze(map, files, {});
  const view = { ...a, files, media: {}, stepFileRanges: {}, meta: { title: map.title, split: {} }, atlas: buildAtlas(a.intents, a.inventory, a.findings), problems: { errors: [] } };
  const scripts = ['shared', 'presentation', 'delta', 'md', 'highlight', 'map', 'code', 'code-reader', 'demo', 'summary-model', 'summary', 'arch-model', 'arch', 'app'];
  const render = new Function('document', 'window', 'matchMedia', `${scripts.map((name) => read(`${name}.js`).replace(/\nboot\(\);\s*$/, '')).join('\n;\n')}
    return (view, state, closed, depth = 'plain', onMap = false) => {
      data = view; review = state; ui.depth = depth; ui.route = onMap ? { map: data.start } : {};
      ui.disclosures = disclosureState(null, 'test');
      if (closed) ui.disclosures.set('overview-goal:blank', false);
      return bandHtml(null, queue(), !onMap) + overviewHtml(queue());
    };`)({ getElementById: (id) => (id === 'app' ? { addEventListener() {}, querySelector() { return null; } } : null), addEventListener() {} }, { addEventListener() {} }, () => ({ matches: false }));
  const html = render(view, emptyReview(), false);
  assert.match(html, /<li class="sum-goal is-card is-link">[\s\S]*?<dt>Before<\/dt><dd><span data-words>Hello, undefined!<\/span>/, 'its Before and Now are on the card');
  assert.match(html, /class="sum-goal-links"><a class="link sum-code-link" href="#\/review\/[^"]*depth=code"[^>]*aria-label="Inspect the code \(2 files\): opens this goal’s code">Inspect code/);
  // Plain leaves the system's parts to Architecture and Code: no tiles, no sizes.
  assert.doesNotMatch(html, /sum-part-grid|Where the change lands|data-fk="sum-explore"/, 'Plain shows no parts');
  assert.doesNotMatch(html, /Largest change first|In the bars?, green|class="meter/, 'Plain names no sizes');
  assert.match(html, /<p class="sum-start-note">1 goal<\/p>/);
  assert.doesNotMatch(html, /sum-line|no problems reported|across \d/);
  assert.doesNotMatch(html, /sum-calm|sum-first/);
  assert.match(html, /class="area-tab is-quiet"[^>]+data-fk="area-arch"/, "Plain keeps Architecture one quiet click away");
  const code = render(view, emptyReview(), false, 'code');
  assert.match(code, /class="area-tab is-quiet"[^>]+data-fk="area-arch"/);
  assert.doesNotMatch(code, /data-fk="start-arch"|Explore the architecture/);
  assert.match(code, /class="meter/, 'Code keeps the sizes');
  assert.match(code, /<ul class="sum-part-grid is-single" style="--cols: 1"><li><a class="sum-part" href="#\/map\/greeting\?depth=code"/, 'Code keeps where the change lands');
  assert.match(code, /data-fk="sum-explore">Open map →/);
  const onMap = render(view, emptyReview(), false, 'plain', true);
  assert.match(onMap, /data-fk="area-arch" aria-current="page"/);
  const closed = render(view, emptyReview(), true);
  assert.match(closed, /<dt>Before<\/dt>/, 'nothing to close: Before and Now stay on the card');
});
