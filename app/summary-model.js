// Summary model: the counting, grouping and sorting behind the management summary (route #/).
// Pure functions of the view data, no DOM access, so `node --test` can load this file alone
// (with presentation.js for `secondReaderStatus` and the shared atoms: formatNumber, meterBar,
// fileKinds). summary.js turns the results into HTML.

const SUM_SEVERITIES = ['high', 'medium', 'low'];

// 1 → "1 file", 1200 → "1,200 files".
const sumCount = (n, one, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`;

// "A second, independent AI agent checked 7 of its 12 claims: 6 confirmed, 1 disputed. …" →
// "Second agent checked 7 of 12: 6 confirmed, 1 disputed"; an older sentence without the scope
// ("checked its claims: 6 confirmed") → "Second agent: 6 confirmed". A reading of an earlier
// wording stays apart, never among what was checked: "· 1 on an earlier wording only".
function sumReaderPhrase(status) {
  const text = String(status ?? '');
  const stale = /(\d[\d,]*) claims? (?:was|were) checked only on an earlier wording/.exec(text);
  const earlier = stale ? ` · ${stale[1]} on an earlier wording only` : '';
  if (/^A second(?:, independent AI)? agent has not checked its claims as worded now/.test(text)) return `Second agent: none checked as worded now${earlier}`;
  const scoped = /^A second(?:, independent AI)? agent checked (?:all ([\d,]+) of its claims|([\d,]+) of its ([\d,]+) claims|its (only) claim): (.*?)\.(?: |$)/.exec(text);
  if (scoped) {
    const [, all, some, total, only, results] = scoped;
    return `Second agent checked ${all ? `all ${all}` : only ? 'its only claim' : `${some} of ${total}`}: ${results}${earlier}`;
  }
  const checked = /^A second(?:, independent AI)? agent checked its claims: (.*?)\.(?: |$)/.exec(text);
  return checked ? `Second agent: ${checked[1]}${earlier}` : 'Not yet checked by a second agent';
}

// The Tested card in Code: "17 of 23" / "cases it describes are covered by a test", then the
// rest on a second line so nobody has to compute it: "3 partly, 3 not at all" (zero parts left
// out). When every case has a test the text says so and there is no second line.
// { value, text, partly }, or null when the goals describe no cases.
function sumTestedWords({ total, tested, partly }) {
  if (!total) return null;
  const none = Math.max(0, total - tested - partly);
  const rest = [partly && `${formatNumber(partly)} partly`, none && `${formatNumber(none)} not at all`].filter(Boolean);
  return {
    value: `${formatNumber(tested)} of ${formatNumber(total)}`,
    text: tested >= total ? (total === 1 ? 'the case it describes is covered by a test' : 'every case it describes is covered by a test')
      : total === 1 ? 'case it describes is covered by a test' : 'cases it describes are covered by a test',
    partly: tested >= total ? '' : rest.join(', '),
  };
}

// Plain's one calm note beside the summary's primary action: how many goals there are and how
// many problems wait to be checked, nothing about parts or sizes: "6 goals · 6 problems to
// check", "4 goals", "1 problem to check". The one severity it names is high, so the worst
// news is never left to a colour: "6 goals · 6 problems (1 high)", "1 high problem".
// A change of routine edits alone says so.
function sumPlainNote({ goals = 0, problems = 0, high = 0, housekeeping = false } = {}) {
  const found = !problems ? '' : !high ? `${sumCount(problems, 'problem')} to check`
    : high >= problems ? sumCount(problems, 'high problem') : `${sumCount(problems, 'problem')} (${formatNumber(high)} high)`;
  const items = [goals ? sumCount(goals, 'goal') : housekeeping ? 'Routine edits only' : '', found];
  return items.filter(Boolean).join(' · ');
}

// The live problems by severity, as [{ severity, count }] without zeros, worst first.
function sumSeverities(problems) {
  return SUM_SEVERITIES.map((severity) => ({ severity, count: problems.filter((f) => f.severity === severity).length })).filter((s) => s.count);
}

// The four facts at a glance: size, goals, problems and how much of it a test covers.
function summaryFacts(data, dismissed = {}) {
  const files = data.files ?? [];
  const stats = data.meta?.stats ?? {
    files: files.length,
    additions: files.reduce((sum, f) => sum + (f.additions ?? 0), 0),
    deletions: files.reduce((sum, f) => sum + (f.deletions ?? 0), 0),
  };
  const split = data.meta?.split ?? {};
  const kinds = fileKinds(Object.fromEntries(FILE_KINDS.map((kind) => [kind, split[kind]?.files ?? 0])));
  const goals = data.intents.filter((x) => !x.housekeeping);
  const live = data.findings.filter((f) => !dismissed[f.id]);
  const numbered = new Set(goals.map((x) => x.id));
  const severities = sumSeverities(live);
  const rows = goals.flatMap((x) => x.behaviour ?? []);
  return {
    size: { files: stats.files, additions: stats.additions, deletions: stats.deletions, kinds },
    goals: { count: goals.length, housekeeping: data.intents.some((x) => x.housekeeping) },
    // inGoals: the live problems a numbered goal owns; goals: how many numbered goals own one.
    problems: { count: live.length, severities, loud: live.some((f) => f.severity === 'high' || f.severity === 'medium'),
      inGoals: live.filter((f) => numbered.has(f.intent)).length, goals: new Set(live.map((f) => f.intent).filter((id) => numbered.has(id))).size },
    checked: {
      total: rows.length,
      tested: rows.filter((r) => r.tested === 'yes').length,
      partly: rows.filter((r) => r.tested === 'partly').length,
      reader: sumReaderPhrase(typeof secondReaderStatus === 'function' ? secondReaderStatus(data.secondReading, data.findings) : ''),
    },
  };
}

// The eyebrow facts Code adds: "work → main · 3 commits · plus uncommitted edits".
function sumSource(meta = {}) {
  const head = meta.branch || meta.head, commits = meta.commits?.length ?? 0;
  return [
    head && meta.base ? `${head} → ${meta.base}` : head || meta.base || '',
    commits ? sumCount(commits, 'commit') : '',
    meta.includesWorktree ? 'plus uncommitted edits' : '',
  ].filter(Boolean);
}

// Where a goal mostly lives: its containers ranked by the lines it changed there, test files
// left out. The second container is named only when it has at least a third of the first's
// lines. { ids, names } (at most two), plus the goal's file count.
function sumGoalHome(intent, data) {
  const byId = new Map((data.elements ?? []).map((e) => [e.id, e]));
  const files = data.files ?? [];
  const rows = data.atlas?.goals?.find((g) => g.id === intent.id)?.rows?.filter((r) => !r.needs);
  const lines = rows
    ? rows.map((r) => [r.file, r.ranges.reduce((n, [a, b]) => n + b - a + 1, 0)])
    : (intent.files ?? []).map((i) => [i, (files[i]?.additions ?? 0) + (files[i]?.deletions ?? 0)]);
  const totals = new Map();
  for (const [i, n] of lines) {
    const file = files[i];
    if (!file || file.kind === 'test') continue;
    const own = byId.get(file.component);
    const place = own?.type === 'component' ? byId.get(own.parent) ?? own : own;
    if (place && place.type !== 'system') totals.set(place, (totals.get(place) ?? 0) + n);
  }
  const ranked = [...totals].sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, 2).filter(([, n], i) => i === 0 || n * 3 >= ranked[0][1]);
  return { ids: top.map(([e]) => e.id), names: top.map(([e]) => e.name), files: intent.files?.length ?? 0 };
}

// The note beside "Start the review" says what awaits, goals first, from the live counts.
// `problems` are the problems walked with their goals (Code lists them as parts of the review;
// Plain opens them from each goal's page, so it passes none), `others` the problems no numbered
// goal owns, `rest` Code's remaining code:
//   "Takes you through the 5 goals.", "Takes you through the 5 goals, then 1 other problem.",
//   "Takes you through the 5 goals and 6 problems, then the remaining code.",
//   "Takes you through the goal." (one of a kind needs no count), "Takes you through the 2 problems."
function sumStartNote({ goals = 0, problems = 0, others = 0, rest = 0 } = {}) {
  const the = (n, one) => (n === 1 ? `the ${one}` : `the ${sumCount(n, one)}`);
  const head = goals ? [the(goals, 'goal'), problems && sumCount(problems, 'problem')].filter(Boolean).join(' and ') : problems ? the(problems, 'problem') : '';
  const loose = !others ? '' : head ? sumCount(others, 'other problem') : the(others, 'problem');
  const parts = [head, loose, rest && 'the remaining code'].filter(Boolean);
  return parts.length ? `Takes you through ${parts.join(', then ')}.` : '';
}

// The Review tab's pill in the band: "12 steps to read" before anything is read, then "9 of 12
// steps left" (the words the summary's "Continue the review" uses), then null once all are read
// (the band shows a check). `short` is the phone's pill: "12 to read", "9/12 left".
const sumReviewLeft = (unseen, total, { short = false } = {}) => (!unseen ? null : unseen >= total ? (short ? `${formatNumber(total)} to read` : `${sumCount(total, 'step')} to read`)
  : short ? `${formatNumber(unseen)}/${formatNumber(total)} left` : `${formatNumber(unseen)} of ${sumCount(total, 'step')} left`);

// The Review tab's title and accessible name explain the count in a sentence, goals first.
// Plain reads goal by goal and opens each goal's problems from its page (`attached`), so only
// the goals and the problems outside them (`problems`) are steps:
//   "The review has 6 steps: 5 goals, with 6 problems in them, and 1 other problem; 9 are still to read. Code adds the remaining code."
// Code lists every problem and the remaining code as steps of their own:
//   "The review has 19 steps: 5 goals, 7 problems and 7 parts of the remaining code; all 19 are still to read."
// Once the review is finished it says so instead of what is still to read.
function sumReviewTitle({ problems = 0, attached = 0, goals = 0, rest = 0, unseen, code = false, finished = false }) {
  const total = goals + problems + (code ? attached + rest : 0);
  const kinds = code
    ? [goals && sumCount(goals, 'goal'), (problems + attached) && sumCount(problems + attached, 'problem'), rest && `${sumCount(rest, 'part')} of the remaining code`]
    : [goals && `${sumCount(goals, 'goal')}${attached ? `, with ${sumCount(attached, 'problem')} in ${goals === 1 ? 'it' : 'them'},` : ''}`,
      problems && sumCount(problems, goals && attached ? 'other problem' : 'problem')];
  const state = finished ? 'you finished this review' : !unseen ? (total === 1 ? 'it is read' : 'all are read')
    : unseen >= total ? (total === 1 ? 'it is still to read' : `all ${formatNumber(total)} are still to read`)
    : `${formatNumber(unseen)} ${unseen === 1 ? 'is' : 'are'} still to read`;
  const list = sumList(kinds.filter(Boolean)).replace(/,$/, '');
  return `The review has ${sumCount(total, 'step')}${list ? `: ${list}` : ''}; ${state}.${!code && rest ? ' Code adds the remaining code.' : ''}`;
}

// The summary's primary action follows the reader's progress through the live review parts
// (the same ones the band counts). { label, step (id to open, or null), finish (opens the
// finish state), note }, or null when there is nothing to review.
//   nothing read → "Start the review" at the first part, with what awaits
//   partly read  → "Continue the review" at the first unread part, "9 of 12 steps left."
//   all read     → "Finish review…"; once finished → "Read the review again" at the first part
function sumStartAction(steps, visited = {}, { finished = false, awaits = '' } = {}) {
  if (!steps.length) return null;
  const unread = steps.filter((s) => !visited?.[s.id]);
  if (finished) return { label: 'Read the review again', step: steps[0].id, finish: false, note: 'You finished this review.' };
  if (unread.length === steps.length) return { label: 'Start the review', step: steps[0].id, finish: false, note: awaits };
  if (unread.length) return { label: 'Continue the review', step: unread[0].id, finish: false, note: `${formatNumber(unread.length)} of ${sumCount(steps.length, 'step')} left.` };
  return { label: 'Finish review…', step: null, finish: true, note: 'You have read all of it.' };
}

// Goal numbers as words: [1,2,3,4] → "goals 1 to 4", [2,5] → "goals 2 and 5", [3] → "goal 3",
// [1,2,3,5] → "goals 1 to 3 and 5", every goal (more than one) → "all 6 goals".
function sumGoalWords(numbers, total) {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  if (!sorted.length) return '';
  if (total > 1 && sorted.length === total) return `all ${formatNumber(total)} goals`;
  if (sorted.length === 1) return `goal ${sorted[0]}`;
  const runs = [];
  for (const n of sorted) {
    const last = runs.at(-1);
    if (last && n === last[1] + 1) last[1] = n; else runs.push([n, n]);
  }
  // A run of three or more reads "1 to 4"; a pair stays two numbers.
  const parts = runs.flatMap(([a, b]) => (b - a >= 2 ? [`${a} to ${b}`] : a === b ? [`${a}`] : [`${a}`, `${b}`]));
  return `goals ${sumList(parts)}`;
}

// The goal a problem belongs to, as quiet words: "Goal 2", "Housekeeping", or ''.
const sumGoalName = (intent, house = 'Housekeeping') => (intent?.number ? `Goal ${intent.number}` : intent?.housekeeping ? house : '');

// The goals on a part's tile, sentence case: "Goals 1 to 4", "All 6 goals", or "Housekeeping"
// when only routine edits touch it.
function sumPartGoals(numbers, total, housekeeping = false, house = 'Housekeeping') {
  const words = sumGoalWords(numbers, total);
  return words ? words[0].toUpperCase() + words.slice(1) : housekeeping ? house : '';
}

// The parts of the system at the start level: changed ones as tiles, largest change first,
// with the largest change their meters measure against; unchanged ones only by name.
function sumParts(data, dismissed = {}) {
  const byId = new Map(data.elements.map((e) => [e.id, e]));
  const start = byId.get(data.start);
  const children = (start?.children ?? []).map((id) => byId.get(id)).filter(Boolean);
  const housekeeping = data.intents.find((x) => x.housekeeping)?.id;
  const numbers = new Map(data.intents.filter((x) => !x.housekeeping).map((x) => [x.id, x.number]));
  const changed = children.filter((e) => e.status !== 'unchanged')
    .map((e, order) => ({ e, order, size: (e.additions ?? 0) + (e.deletions ?? 0) }))
    .sort((a, b) => b.size - a.size || a.order - b.order);
  const largest = changed[0]?.size ?? 0;
  return {
    changed: changed.map(({ e }) => ({
      id: e.id, name: e.name, technology: e.technology ?? '', status: e.status,
      files: e.files?.length ?? 0, additions: e.additions ?? 0, deletions: e.deletions ?? 0,
      housekeeping: e.intents?.includes(housekeeping) ?? false,
      goals: (e.intents ?? []).map((id) => numbers.get(id)).filter(Boolean),
      problems: (e.findings ?? []).filter((id) => !dismissed[id]).length,
    })),
    unchanged: children.filter((e) => e.status === 'unchanged').map((e) => e.name),
    largest,
  };
}

// How small and focused the change is, so the summary can drop what only a large change needs:
//   singleGoal: exactly one real goal (housekeeping is not a goal)
//   singlePart: at most one part changed at the level "Where the change lands" shows
//   small:      at most 4 files, at most 2 goals and at most one changed part
function sumIsCompact(data, dismissed = {}) {
  const goals = data.intents.filter((x) => !x.housekeeping).length;
  const { changed } = sumParts(data, dismissed);
  const files = data.files?.length ?? 0;
  return { singleGoal: goals === 1, singlePart: changed.length <= 1, small: files <= 4 && goals <= 2 && changed.length <= 1 };
}

// How "Where the change lands" lays out its changed parts. Rows without a lonely last tile
// where the count allows: 2–4 → one row, 5–6 → 3, 7+ → 4 per row. One part is one full-width
// strip, never a half-empty row, and its lead drops "Largest change first" (there is nothing
// to rank); a small change needs no key at all, its numbers sit beside the bar. `start` is
// whether the parts belong to a level of the system (the lead is the bars' key, in words).
// { cols, single, lead }
function sumPartsLayout(count, { small = false, start = true } = {}) {
  if (!count) return { cols: 0, single: false, lead: '' };
  if (count === 1) return { cols: 1, single: true, lead: start && !small ? 'In the bar, green is added and red is removed.' : '' };
  return { cols: count <= 4 ? count : count <= 6 ? 3 : 4, single: false, lead: start ? 'Largest change first. In the bars, green is added and red is removed.' : '' };
}

// "A, B and C"
function sumList(names) {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
