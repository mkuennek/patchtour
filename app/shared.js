// Review-state logic shared by the server (loaded through src/shared.js) and the browser
// (static exports apply the same operations locally). Plain script: no imports, no exports.

const COMMENT_KINDS = ['change', 'question', 'note'];

// Authored word lists use singulars; match their common plurals at word boundaries too.
function termPattern(term, flags = 'iu') {
  const plural = /[^aeiou]y$/i.test(term) ? `${term.slice(0, -1)}ies` : /(?:ch|sh|s|x|z)$/i.test(term) ? `${term}es` : `${term}s`;
  const forms = [...new Set([plural, term])].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${forms})(?![\\p{L}\\p{N}_])`, flags);
}

function plainWordIssue(value) {
  if (/`/.test(value)) return { error: true, message: 'is read before any code: say it in plain words, without backticks or code names' };
  if (/\b\w+\(\)|\b[a-z]+_[a-z_]+\b|--[a-z]/.test(value)) return { error: false, message: 'reads like code (a function call, a snake_case name or a flag); it is read by someone who has not seen the code' };
  return null;
}

function plainTermsWarning(value, terms) {
  if (typeof value !== 'string' || !value.trim() || !Array.isArray(terms)) return '';
  return terms.flatMap((entry) => {
    const term = typeof entry?.term === 'string' && entry.term.trim();
    return term && termPattern(term).test(value) ? [
      `uses "${term}", which your own word list says a newcomer does not know; say it in plain words here (your "means" is a start) and keep the term for the detail and the code`,
    ] : [];
  }).join('. ');
}

// Recognize legacy copy that quotes implementation details instead of describing the result.
// Each alternative is unambiguous, so the check stays linear on any input (a 400-letter word);
// a call and a tag need a closing mark somewhere after their opening one.
function hasTechnicalCopy(value) {
  const text = String(value), closes = (open, close) => { const at = open.exec(text)?.index ?? -1; return at >= 0 && text.indexOf(close, at + 2) >= 0; };
  return closes(/\w\(/, ')') || closes(/<[^>]/, '>') || /`|[a-z_][.-]*\/[\w.-]|\w[.-]*\/[a-z_.-]|\w[.-]*\.(?:js|ts|py|json|toml|ya?ml|html|css|md|txt|sh|sql|xml|jsx|tsx|vue|svelte|rb|go|rs|java|cs)\b|\w_\w|(?:^|\s)--[a-z]|\b(?:line|lines|exits?|status)\s+(?:code\s+)?\d|\b[a-z]{4,}(?:error|exception)\b|\b\d+(?:\.\d+){3}\b|\b(?:deploy|migrate|notes)-[a-z]|\b(?:kubectl|helm)\s+(?:wait|upgrade|uninstall|install)\b|^\s*(?:python\d*\s|Traceback\b)/i.test(text);
}

function traceCopyWarnings(value, terms) {
  if (typeof value !== 'string' || !value.trim()) return [];
  const code = plainWordIssue(value)?.message ?? (hasTechnicalCopy(value)
    ? 'reads like code; keep commands, paths and exit codes in the recorded lines' : '');
  return [code, plainTermsWarning(value, terms)].filter(Boolean);
}

// How the two sides' printed lines line up: their longest common subsequence, in order.
// [{ before: i, after: j }] for a line both printed, [{ before: i }] or [{ after: j }] for a line
// one side printed. null when the outputs are too long to compare line by line.
function alignLines(a, b) {
  const n = a.length, m = b.length;
  if (n * m > 400000) return null;
  const w = m + 1;
  const dp = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
  }
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) ops.push({ before: i++, after: j++ });
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) ops.push({ before: i++ });
    else ops.push({ after: j++ });
  }
  while (i < n) ops.push({ before: i++ });
  while (j < m) ops.push({ after: j++ });
  return ops;
}

// The start two printed lines share, cut back to a whole word: "row count: " of "row count: 2"
// and "row count: 1", "number NaN " of "number NaN ran" and "number NaN TypeError". It names
// the case or the measure, so it holds a letter; a bare "[ " or "- " names nothing.
function sharedLead(a, b) {
  const max = Math.min(a.length, b.length, 200);
  let k = 0;
  while (k < max && a[k] === b[k]) k++;
  const boundary = (s, at) => at >= s.length || /[\s:=]/.test(s[at]) || /[\s:=]/.test(s[at - 1]);
  while (k > 0 && !(boundary(a, k) && boundary(b, k))) k--;
  const lead = a.slice(0, k);
  // A lead is a name only with something after it on both sides: "Saved" is no label of "Saved to a.js".
  return k < a.trimEnd().length && k < b.trimEnd().length && /\p{L}/u.test(lead) && lead.trim().length >= 2 ? lead : '';
}

// The field a printed line names before its value: "query result" of "query result: 12 records",
// "row count" of "row count = 2". null for a line without one, or whose text before the colon is
// data, not a name ("class checks {'dict'" of "class checks {'dict': 1}").
function fieldName(line) {
  // A name is short: only the line's start is read, which keeps a long line linear.
  const m = /^([^:=]{1,120})[:=]/.exec(line.slice(0, 160));
  const name = m?.[1].trim();
  return name && /\p{L}/u.test(name) && !/[{}[\]()'"<>,]/.test(name) ? name : null;
}

// How strongly two printed lines name the same case or measure (0: not at all). Lines with a
// field name pair only on the whole same name: "query duration: 23 ms" never pairs with
// "query result: 12 records" for sharing "query". Lines without one pair on their shared start
// when what follows it is a single word on one side, the outcome of the same case
// ("number NaN ran" / "number NaN TypeError"), not a different measure of the same subject.
function fieldLead(a, b) {
  const x = fieldName(a), y = fieldName(b);
  const lead = sharedLead(a, b);
  if (x || y) return x === y ? Math.max(lead.length, x.length + 1) : 0;
  if (!lead) return 0;
  const rest = (s) => s.slice(lead.length).trim();
  return [a, b].some((s) => !/\s/.test(rest(s))) ? lead.length : 0;
}

// The two sides' printed lines as rows that compare like with like. A line both printed is
// one row (`same`). Within a stretch of lines that differ, a line pairs with the later line of
// the other side that names the same field or case (fieldLead), or that differs from it only in
// its numbers (`by: 'label'`: the same case or measure);
// a stretch with as many lines on each side and no shared names pairs them in order
// (`by: 'place'`), unless that would set two different named fields side by side. Everything
// else is a row of one side. null when too long to compare.
// [{ before: i | null, after: j | null, same?: true, by?: 'label' | 'place' }]
function pairLines(a, b) {
  const ops = alignLines(a, b);
  if (!ops) return null;
  const rows = [];
  let stretch = { before: [], after: [] };
  const flush = () => {
    const B = stretch.before, A = stretch.after;
    stretch = { before: [], after: [] };
    if (!B.length && !A.length) return;
    const pairs = [];
    let from = 0;
    for (const i of B) {
      let best = -1, bestLead = 0;
      // A window keeps a long stretch linear enough: a label repeats close by or not at all.
      // A line that differs from the other only in its numbers is the same measure: the best match.
      const field = fieldName(a[i]);
      const shape = a[i].replace(/\d+(?:\.\d+)?/g, '#');
      for (let k = from; k < Math.min(A.length, from + 50); k++) {
        if (field !== fieldName(b[A[k]])) continue;
        const lead = shape.includes('#') && /\p{L}/u.test(shape) && shape === b[A[k]].replace(/\d+(?:\.\d+)?/g, '#') ? Infinity : fieldLead(a[i], b[A[k]]);
        if (lead > bestLead) { best = k; bestLead = lead; }
      }
      if (best >= 0) { pairs.push([i, A[best], 'label']); from = best + 1; }
    }
    const named = (i, j) => { const x = fieldName(a[i]), y = fieldName(b[j]); return x === y; };
    if (!pairs.length && B.length === A.length && B.every((i, k) => named(i, A[k]))) B.forEach((i, k) => pairs.push([i, A[k], 'place']));
    let ib = 0, ia = 0;
    for (const [i, j, by] of pairs) {
      while (B[ib] < i) rows.push({ before: B[ib++], after: null });
      while (A[ia] < j) rows.push({ before: null, after: A[ia++] });
      rows.push({ before: i, after: j, by });
      ib++; ia++;
    }
    while (ib < B.length) rows.push({ before: B[ib++], after: null });
    while (ia < A.length) rows.push({ before: null, after: A[ia++] });
  };
  for (const op of ops) {
    if (op.before !== undefined && op.after !== undefined) { flush(); rows.push({ before: op.before, after: op.after, same: true }); }
    else if (op.before !== undefined) stretch.before.push(op.before);
    else stretch.after.push(op.after);
  }
  flush();
  return rows;
}

// The tally of a recorded test run, only from evidence of a runner's own format: a TAP plan or
// version line, node:test's (or tape's) "tests N" block, pytest's "… passed … in 0.12s" line,
// jest's and vitest's "Tests:" line, mocha's "N passing (12ms)", go's "ok\t<pkg>", "FAIL\t<pkg>"
// and "--- PASS:", cargo's "test result:". Bare "ok …" rows are not enough: a link checker prints
// those too. Every summary in the output counts (several packages, several runners), not only
// the last. { passed, failed, skipped, total, unit } (unit "check", or "package" for go without
// -v), or null.
function testTally(output) {
  const lines = String(output ?? '').replace(/\x1b\[[0-9;]*m/g, '').replace(/\r/g, '').split('\n');
  const all = (re) => lines.map((l) => re.exec(l)).filter(Boolean);
  const sum = (matches, i = 1) => matches.reduce((n, m) => n + Number(m[i] ?? 0), 0);
  // "2 failed, 10 passed, 3 skipped" → the number before a word, summed over every match.
  const count = (text, word) => [...text.matchAll(new RegExp(`(?<!\\d)(\\d+) (?:${word})\\b`, 'g'))].reduce((n, m) => n + Number(m[1]), 0);
  const tallies = [];
  const add = (passed, failed, skipped = 0, total = 0, unit = 'check') => tallies.push({ passed, failed, skipped, total, unit });
  // node:test (spec reporter ℹ, TAP reporter #) and tape: a "tests N" line opens each block.
  const summary = (word) => all(new RegExp(`^\\s*[ℹ#]\\s*${word}\\s+(\\d+)\\s*$`));
  const nodeTests = summary('tests');
  if (nodeTests.length) add(sum(summary('pass')), sum(summary('fail')) + sum(summary('cancelled')), sum(summary('skipped')) + sum(summary('todo')), sum(nodeTests));
  // TAP rows count only under a plan ("1..N") or a version line; node's own TAP reporter is
  // already counted by its summary block above.
  const plans = all(/^\s*1\.\.(\d+)\s*(?:#.*)?$/);
  if (!nodeTests.length && (plans.length || lines.some((l) => /^TAP version \d+/.test(l)))) {
    const rows = all(/^(not )?ok\b(?:\s+\d+)?(.*)$/);
    const skip = (m) => /#\s*(?:skip|todo)\b/i.test(m[2]);
    add(rows.filter((m) => !m[1] && !skip(m)).length, rows.filter((m) => m[1] && !skip(m)).length, rows.filter(skip).length, sum(plans));
  }
  // cargo: one "test result:" line per test binary.
  const cargo = all(/test result: \w+\. (\d+) passed; (\d+) failed; (\d+) ignored/);
  if (cargo.length) add(sum(cargo, 1), sum(cargo, 2), sum(cargo, 3));
  // jest "Tests:       1 failed, 5 passed, 6 total"; vitest "Tests  1 failed | 5 passed (6)".
  const jest = lines.filter((l) => /^\s*Tests:?\s(?=.*?\d (?:passed|failed|skipped|todo)\b)/.test(l));
  if (jest.length) add(count(jest.join('\n'), 'passed'), count(jest.join('\n'), 'failed'), count(jest.join('\n'), 'skipped|todo'),
    jest.reduce((n, l) => n + Number(/(?<!\d)(\d+) total|\((\d+)\)\s*$/.exec(l)?.slice(1).find(Boolean) ?? 0), 0));
  // pytest "===== 1 failed, 3 passed, 2 skipped in 0.12s =====", or the same without the rules (-q).
  const pytest = lines.filter((l) => /^\s*(?:=+ )?(?:\d+ (?:passed|failed|errors?|skipped|deselected|xfailed|xpassed|warnings?)(?:, |\s(?=in\b)))+in [\d.]+s\b/.test(l));
  const pytestNone = lines.some((l) => /^=+ no tests ran in [\d.]+s/.test(l));
  if (pytest.length || pytestNone) {
    const text = pytest.join('\n');
    add(count(text, 'passed|xpassed'), count(text, 'failed|errors?'), count(text, 'skipped|xfailed'));
  }
  // mocha "5 passing (12ms)", "1 failing", "2 pending".
  const passing = all(/^\s*(\d+) passing \(\d+(?:\.\d+)?(?:ms|s|m)\)\s*$/);
  if (passing.length) add(sum(passing), sum(all(/^\s*(\d+) failing\s*$/)), sum(all(/^\s*(\d+) pending\s*$/)));
  // go: verbose runs list each test; otherwise one ok/FAIL line per package.
  const go = (word) => lines.filter((l) => new RegExp(`^--- ${word}: `).test(l)).length;
  if (go('PASS') + go('FAIL') + go('SKIP')) add(go('PASS'), go('FAIL'), go('SKIP'));
  else {
    const ok = lines.filter((l) => /^ok\s*\t\S+\t/.test(l)).length, bad = lines.filter((l) => /^FAIL\t\S+(?:\t|\s+\[)/.test(l)).length;
    if (ok + bad) add(ok, bad, 0, 0, 'package');
  }
  if (!tallies.length) return null;
  const t = tallies.reduce((a, b) => ({ passed: a.passed + b.passed, failed: a.failed + b.failed, skipped: a.skipped + b.skipped, total: a.total + Math.max(b.total, b.passed + b.failed + b.skipped) }), { passed: 0, failed: 0, skipped: 0, total: 0 });
  return { ...t, unit: tallies.every((x) => x.unit === 'package') ? 'package' : 'check' };
}

// Whether a recorded run's two sides can be compared line for line: they print something
// different on both sides, and no differing line of one side pairs with a line of the other.
function unpairedRun(beforeOutput, afterOutput) {
  const lines = (text) => String(text ?? '').replace(/\n$/, '').split('\n');
  if (!beforeOutput || !afterOutput || beforeOutput === afterOutput) return false;
  if (testTally(beforeOutput) || testTally(afterOutput)) return false;
  const rows = pairLines(lines(beforeOutput), lines(afterOutput));
  if (!rows) return false;
  const changed = rows.filter((r) => !r.same);
  const own = (side) => changed.some((r) => r[side] !== null && lines(side === 'before' ? beforeOutput : afterOutput)[r[side]].trim());
  return own('before') && own('after') && !changed.some((r) => r.before !== null && r.after !== null);
}

// What a second agent said of a claim: its verdict on the claim as worded now, or 'stale' when
// it only read an earlier wording. An older export keeps that earlier reading as
// `earlierVerdict` (a problem that gained details since); it is stale too, never a current check.
const verdictStatus = (claim) => claim?.verdict?.stale || (!claim?.verdict && claim?.earlierVerdict?.verdict) ? 'stale' : claim?.verdict?.verdict;
// The verdict a second agent gave an earlier wording of the claim ('confirmed', 'disputed',
// 'unclear'), or undefined when its reading is current or missing.
const earlierVerdict = (claim) => verdictStatus(claim) === 'stale' ? (claim.verdict ?? claim.earlierVerdict).verdict : undefined;
// The record behind either: its note, its reader's name.
const verdictRecord = (claim) => claim?.verdict ?? claim?.earlierVerdict ?? null;

// Pass the severity-ordered live findings, so dismissing a finding still updates the lead.
function summaryFindings(live) {
  const top = live.find((f) => verdictStatus(f) !== 'disputed') ?? null;
  const leadingDisputes = top ? live.slice(0, live.indexOf(top)) : live;
  return { top, leadingDisputes, others: top ? live.slice(leadingDisputes.length + 1) : [] };
}

// The anchored excerpt is the change's run with at least three rows of context either
// side where available, stopping short of any other run the queue shows separately.
function reviewExcerptRange(files, anchor, run = null, runs = []) {
  const { file, hunk, row } = anchor;
  let from = Math.max(0, Math.min(run?.from ?? row, row - 3));
  let to = Math.min(files[file].hunks[hunk].rows.length - 1, Math.max(run?.to ?? row, row + 3));
  for (const other of runs) if (other.file === file && other.hunk === hunk) {
    if (other.to < row) from = Math.max(from, other.to + 1);
    if (other.from > row) to = Math.min(to, other.from - 1);
  }
  return { file, hunk, from, to };
}

// The changes a goal's code page lists and opens on: its own (non-routine) ones, or all of them
// when every one is routine or the goal is the housekeeping. Its routine edits read in the housekeeping.
function goalDisplayedChanges(goal) {
  if (!goal) return [];
  const own = goal.housekeeping ? goal.changes : goal.changes.filter(c => !c.mechanical);
  return own.length ? own : goal.changes;
}
// The default change in the goal's code pane also determines whether its code step repeats it.
const goalChangeKey = goal => goalDisplayedChanges(goal)[0]?.key ?? null;
function outlineOf(view) {
  return {
    reviewPlan: view.reviewPlan,
    goals: view.intents.map(({ id, title }) => ({ id, title })),
    goalShows: goalCodeShown(view.intents),
    intents: view.intents.map((x) => ({ key: x.id, number: x.number, title: x.title, changes: x.changes.filter((c) => !c.mechanical).map((c) => ({ key: c.key, title: c.title })) }))
      .filter((x) => x.number || x.changes.length),
    findings: view.findings.map((f) => ({ id: f.id, title: f.title, disputed: verdictStatus(f) === 'disputed' })),
  };
}

// Only live findings claim rows and automatically open code. A shared code anchor may
// be visible in two finding steps, but cannot also appear in the remaining-code outline.
// `goalShows` (optional) maps a goal to the changes its own goal step shows in full: a goal's
// code step whose every remaining change is among them would only repeat that step, so it is
// left out. The housekeeping goal's situations and routine edits read as one step.
function liveReviewQueue(plan, dismissed = {}, goalShows = null) {
  const steps = liveSteps(plan, dismissed);
  const house = steps.find((s) => s.kind === 'housekeeping');
  const houseRows = house && steps.find((s) => s.kind === 'behaviour' && s.housekeeping && s.intent === house.intent);
  const folded = new Map();
  for (const s of steps) {
    if (s.kind === 'code' && goalShows?.[s.intent]?.length && s.changes.every(key => goalShows[s.intent].includes(key))
      && steps.some(g => g.kind === 'behaviour' && g.intent === s.intent)) folded.set(s.intent, s.id);
  }
  return steps.flatMap((s) => {
    if (s === houseRows) return [];
    if (s === house && houseRows) return [{ ...s, unpinned: houseRows.unpinned, tested: houseRows.tested, captures: houseRows.captures ?? [], merged: houseRows.id }];
    if (folded.has(s.intent)) {
      if (s.kind === 'code') return [];
      if (s.kind === 'behaviour') return [{ ...s, merged: folded.get(s.intent) }];
    }
    return [s];
  });
}
// What a structure picture draws, resolved from the system's own elements and relations: Before
// (without what the change adds), Now (without what it removes), and the single picture Plain
// draws (everything, with its New, Removed and Changed marks, and only the boxes an arrow
// reaches). The renderer draws exactly these, and the approval and delta hashes bind them.
function structureSides(d, elements, relations) {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const shown = new Set(d.show);
  const lift = (id) => { for (let e = byId.get(id); e; e = byId.get(e.parent)) if (shown.has(e.id)) return e.id; return null; };
  const side = (hide) => {
    const nodes = d.show.map((id) => byId.get(id)).filter((e) => e && e.status !== hide).map((e) => ({ id: e.id, inside: true }));
    const ids = new Set(nodes.map((n) => n.id));
    const seen = new Map();
    const edges = [];
    for (const r of relations) {
      const from = lift(r.from), to = lift(r.to);
      if ((hide && r.status === hide) || !from || !to || from === to || !ids.has(from) || !ids.has(to)) continue;
      const key = `${from}>${to}`, edge = { from, to, label: r.label, status: r.status };
      if (seen.has(key)) {
        // The one picture draws one arrow per pair: the relation that exists now wins over the
        // removed one it replaced, whichever the map lists first.
        const at = seen.get(key);
        if (!hide && edges[at].status === 'removed' && r.status !== 'removed') edges[at] = edge;
        continue;
      }
      seen.set(key, edges.length);
      edges.push(edge);
    }
    return { nodes, edges };
  };
  const before = side('added'), after = side('removed'), both = side(null);
  // No arrow at all leaves nothing to draw: Plain shows no picture rather than loose boxes.
  const linked = new Set(both.edges.flatMap((r) => [r.from, r.to]));
  const plain = { nodes: both.nodes.filter((n) => linked.has(n.id)), edges: both.edges };
  const structural = d.show.some((id) => ['added', 'removed'].includes(byId.get(id)?.status)) || both.edges.some((e) => e.status !== 'unchanged');
  return { before, after, plain, structural };
}
// The claim a structure picture makes, as displayed: every box with what it says, every arrow
// with its label and state. Null for any other picture, which carries its own words.
function structureClaim(d, elements, relations) {
  if (d?.type !== 'structure' || !Array.isArray(d.show)) return null;
  const byId = new Map(elements.map((e) => [e.id, e]));
  const { before, after, plain, structural } = structureSides(d, elements, relations);
  const box = ({ id }) => { const e = byId.get(id); return [e.id, e.type, e.name, e.description, e.before, e.technology, e.status]; };
  return [structural, [before, after, plain].map((s) => [s.nodes.map(box), s.edges.map((r) => [r.from, r.to, r.label, r.status])])];
}
function liveSteps(plan, dismissed) {
  const live = plan.filter((s) => s.kind !== 'finding' || !Object.hasOwn(dismissed, s.finding) || !dismissed[s.finding]);
  const claimed = new Set(), opened = new Set(), owners = new Set();
  const rowKey = (r) => `${r.intent}:${r.row}`;
  for (const s of live) if (s.kind === 'finding') {
    for (const r of s.rows) claimed.add(rowKey(r));
    for (const key of s.opens) opened.add(key);
    if (s.intent) owners.add(s.intent);
    for (const r of s.rows) owners.add(r.intent);
  }
  const remaining = (rows) => rows.filter((r) => !claimed.has(rowKey(r)));
  const closed = (keys) => keys.filter((key) => !opened.has(key));
  return live.flatMap((s) => {
    if (s.kind === 'behaviour') {
      const unpinned = remaining(s.unpinned), tested = remaining(s.tested);
      // A goal keeps its own step while a problem it lists is live (one it owns, or one that
      // holds one of its cases), even when every one of its cases moved into a problem: its page
      // is where those problems are listed.
      return unpinned.length || tested.length || s.captures?.length || (!s.housekeeping && owners.has(s.intent)) ? [{ ...s, unpinned, tested }] : [];
    }
    if (s.kind === 'code') {
      const changes = closed(s.changes);
      return changes.length ? [{ ...s, changes }] : [];
    }
    if (s.kind === 'housekeeping') {
      const groups = s.groups.map((g) => ({ ...g, changes: closed(g.changes) })).filter((g) => g.changes.length);
      return groups.length ? [{ ...s, groups }] : [];
    }
    return [s];
  });
}

const essentialStep = (s) => s.kind === 'finding' || (s.kind === 'behaviour' && !s.housekeeping);

function goalCodeShown(intents) {
  return Object.fromEntries(intents.map(goal => [goal.id, [goalChangeKey(goal)].filter(Boolean)]));
}
function reviewSections(plan, dismissed, depth, goalShows = null) {
  if (!Array.isArray(plan)) {
    goalShows = goalCodeShown(plan.intents);
    plan = plan.reviewPlan;
  }
  const live = liveReviewQueue(plan, dismissed, goalShows);
  // Goals first, each followed by its own live problems (the plan's order). Plain walks the
  // goals; a goal's problems open from its page, so only a problem no live goal step owns (a
  // routine edit's, or one outside every goal) is a step of its own there.
  const goals = new Set(live.filter((s) => s.kind === 'behaviour' && !s.housekeeping).map((s) => s.intent));
  const shown = depth === 'plain' ? live.filter((s) => (s.kind === 'behaviour' && !s.housekeeping) || (s.kind === 'finding' && !goals.has(s.intent))) : live.filter(essentialStep);
  // Plain shows only the goal's cases. Its check never includes folded code.
  const essential = shown.map(step => {
    if (depth !== 'plain' || !step.merged) return step;
    const { merged, ...goal } = step;
    return goal;
  });
  return { essential, optional: depth === 'code' ? live.filter((s) => !essentialStep(s)) : [] };
}

// One clear status per review step, from the reviewer's own actions. A problem: 'fix' (a fix
// request on it), 'dismissed', 'discussion' (any other comment), else 'visited' or 'unread'. A goal,
// its remaining code or the housekeeping: 'checked' (marked Looks good), 'fix' (a fix request on the
// goal, one of its situations or its code), 'discussion', 'visited' or 'unread'.
const REVIEW_STEP_ID = /^(?:(?:finding|behaviour|code)-[\w.-]+|housekeeping)$/;
function stepComments(step, review) {
  const comments = review?.comments ?? [];
  if (!step) return [];
  if (step.kind === 'finding') return comments.filter((c) => c.target?.type === 'finding' && c.target.id === step.finding);
  const intents = new Set([step.intent, ...(step.groups ?? []).map((g) => g.intent)].filter(Boolean));
  const changes = new Set([...(step.opens ?? []), ...(step.changes ?? []), ...(step.groups ?? []).flatMap((g) => g.changes)]);
  return comments.filter(({ target: t }) => (['intent', 'behaviour'].includes(t?.type) && intents.has(t.id))
    || (t?.type === 'change' && (changes.has(t.id) || intents.has(String(t.id).split('/')[0]))));
}
function checkedStep(step, review = {}) {
  return Boolean(review.understood?.[step.id] && (!step.merged || review.understood[step.merged]));
}
function portionLabel(id) {
  return id.startsWith('code-') ? 'Code' : id === 'housekeeping' ? 'Routine edits' : 'Cases';
}
function partialDecision(step, review) {
  if (!step?.merged || checkedStep(step, review)) return '';
  const parts = [];
  for (const id of [step.id, step.merged]) {
    if (review.understood?.[id]) parts.push(portionLabel(id) + ' checked');
    else if (review.recheck?.[id]) parts.push('Re-check ' + portionLabel(id).toLowerCase());
  }
  if (parts.length) return parts.join(' · ');
  return review.visited?.[step.merged] && !review.visited?.[step.id] ? portionLabel(step.merged) + ' visited' : '';
}
function stepDecision(step, review) {
  if (!step) return 'unread';
  const comments = stepComments(step, review);
  const visited = review?.visited?.[step.id] ? 'visited' : 'unread';
  const fix = comments.some((c) => c.kind === 'change');
  if (step.kind === 'finding') {
    return fix ? 'fix' : review?.dismissed?.[step.finding] ? 'dismissed' : comments.length ? 'discussion' : visited;
  }
  return checkedStep(step, review) ? 'checked' : fix ? 'fix' : comments.length ? 'discussion' : visited;
}

// The reviewer's outcome in counts, for the finish drawer: fix requests and questions asked,
// problems dismissed, and how many of the goals' own steps were marked as checked.
function checkedGoals(plan, review) {
  return plan.filter(s => s.kind === 'behaviour' && !s.housekeeping && checkedStep(s, review));
}
function reviewDecisions(plan, review, depth = 'code') {
  const raw = Array.isArray(plan) ? plan : plan.reviewPlan;
  if (!Array.isArray(plan)) {
    const { essential, optional } = reviewSections(plan, review.dismissed, depth);
    plan = [...essential, ...optional];
  }
  const comments = review?.comments ?? [];
  const goals = plan.filter((s) => s.kind === 'behaviour' && !s.housekeeping);
  return {
    fixes: comments.filter((c) => c.kind === 'change').length,
    questions: comments.filter((c) => c.kind === 'question').length,
    dismissed: raw.filter((s) => s.kind === 'finding' && review?.dismissed?.[s.finding]).length,
    checked: checkedGoals(plan, review).length,
    goals: goals.length,
    more: plan.filter((s) => s.kind !== 'finding' && !goals.includes(s) && checkedStep(s, review)).length,
  };
}

function recordOpened(review, keys) {
  if (!keys.every((key) => typeof key === 'string' && key.includes('/'))) throw new Error('Reading history needs a key "<intentId>/<changeId>"');
  if (!review.opened) review.opened = {};
  for (const key of keys) review.opened[key] = true;
}
// A change read one file at a time: '<intentId>/<changeId>@<path>' for each file whose lines of it
// were on screen. The path, not the file's index, so the record holds across rounds and reloads.
const fileReadKey = (key, path) => `${key}@${path}`;
function recordFileRead(review, key, path) {
  if (typeof key !== 'string' || !key.includes('/') || typeof path !== 'string' || !path) throw new Error('A file read needs a key "<intentId>/<changeId>" and a path');
  if (!review.filesRead) review.filesRead = {};
  review.filesRead[fileReadKey(key, path)] = true;
}

const dismissalScope = review => JSON.stringify(Object.keys(review.dismissed ?? {}).filter(id => review.dismissed[id]).sort());
// Include the identities behind the counts in the Finish drawer. Sending a draft
// or visiting a step changes neither the decision nor its identity.
function finishDecisions(review) {
  const active = values => Object.keys(values ?? {}).filter(key => values[key]).sort();
  return { checks: active(review.understood), dismissals: active(review.dismissed),
    comments: review.comments.map(({ id, kind, text }) => ({ id, kind, text })) };
}

function finishClaim(shown, newId) {
  const comments = shown.comments;
  return [shown.checks, shown.dismissals, comments.filter(c => c.kind === 'change' || c.kind === 'question')
    .map(({ id, kind, text }) => [id ?? newId, kind, text]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)];
}

function reviewScopes(plan, dismissed) {
  return Object.fromEntries(liveSteps(plan, dismissed).filter(s => s.kind !== 'finding').map(s =>
    [s.id, JSON.stringify([s.unpinned, s.tested, s.changes, s.groups])]));
}

function adjustDismissalCoverage(review, before, after, dismissed) {
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[id] === after[id]) continue;
    if (review.understood[id]) {
      const scopes = (review.scopedChecks ??= {})[id] ??= {};
      scopes[before[id]] = review.claims?.understood?.[id] ?? null;
      delete review.understood[id];
      delete review.claims?.understood?.[id];
    }
    const scopes = review.scopedChecks?.[id];
    if (!scopes || !Object.keys(scopes).length) continue;
    if (Object.hasOwn(scopes, after[id])) {
      review.understood[id] = true;
      if (scopes[after[id]]) ((review.claims ??= {}).understood ??= {})[id] = scopes[after[id]];
      delete scopes[after[id]];
      if (!Object.keys(scopes).length) delete review.scopedChecks[id];
      delete review.scopeReason?.[id];
    } else (review.scopeReason ??= {})[id] = dismissed ? 'dismissed' : 'undone';
  }
}

function applyReviewOp(review, op, now, plan) {
  const at = now || new Date().toISOString();
  const find = (id) => review.comments.find((c) => c.id === id);
  switch (op.type) {
    case 'comment.add': {
      const text = String(op.text || '').trim();
      if (!text) throw new Error('comment text is empty');
      if (review.finishedAt) throw new Error('the review is finished');
      const comment = {
        id: `c${review.nextId++}`,
        kind: COMMENT_KINDS.includes(op.kind) ? op.kind : 'change',
        target: op.target && typeof op.target === 'object' ? op.target : { type: 'overall' },
        text,
        createdAt: at,
        sentAt: null,
        deliveredAt: null,
        replies: [],
      };
      review.comments.push(comment);
      break;
    }
    case 'comment.edit': {
      const c = find(op.id);
      if (!c) throw new Error(`no comment ${op.id}`);
      if (c.sentAt) throw new Error('a sent comment cannot be edited');
      if (op.text !== undefined) {
        const text = String(op.text).trim();
        if (!text) throw new Error('comment text is empty');
        c.text = text;
      }
      if (COMMENT_KINDS.includes(op.kind)) c.kind = op.kind;
      break;
    }
    case 'comment.delete': {
      const c = find(op.id);
      if (!c) break;
      if (c.sentAt) throw new Error('a sent comment cannot be deleted');
      review.comments = review.comments.filter((x) => x.id !== op.id);
      break;
    }
    // The reviewer marked a step as checked ("Looks good"); undone by marking it again.
    case 'understood':
      if (typeof op.key !== 'string' || !REVIEW_STEP_ID.test(op.key)) throw new Error('invalid review step');
      if (op.merged != null && (typeof op.merged !== 'string' || !REVIEW_STEP_ID.test(op.merged))) throw new Error('invalid review step');
      for (const id of [op.key, op.merged].filter(Boolean)) {
        if (op.value) {
          review.understood[id] = true;
          // A step the reviewer checked has been read, also when a re-check had cleared its visit.
          review.visited[id] = true;
          delete review.scopeReason?.[id];
          if (review.recheck) delete review.recheck[id];
        } else {
          delete review.understood[id];
          delete review.claims?.understood?.[id];
        }
      }
      break;
    // The reviewer opened a piece of code ('<intentId>/<changeId>'). Never undone: it records
    // what was on screen, not a judgement.
    // With a `file` (a path), only that file's lines of the change were read: the change itself
    // counts as opened once each of its files was (the page sends the plain op then).
    case 'opened': {
      if (review.finishedAt) break;
      if (op.file != null) recordFileRead(review, op.key, op.file);
      else recordOpened(review, Array.isArray(op.keys) ? op.keys : [op.key]);
      break;
    }
    case 'review.visit': {
      if (typeof op.id !== 'string' || !REVIEW_STEP_ID.test(op.id)) throw new Error('invalid review step');
      if (review.finishedAt) break;
      if (Array.isArray(op.keys) && op.keys.length) recordOpened(review, op.keys);
      if (!review.visited) review.visited = {};
      review.visited[op.id] = true;
      break;
    }
    case 'dismiss': {
      const before = plan && reviewScopes(plan, review.dismissed);
      if (op.value) {
        review.dismissed[op.id] = true;
        delete review.scopeReason?.['finding-' + op.id];
        delete review.recheck?.['finding-' + op.id];
      } else {
        delete review.dismissed[op.id];
        delete review.claims?.dismissed?.[op.id];
      }
      if (before) adjustDismissalCoverage(review, before, reviewScopes(plan, review.dismissed), op.value);
      break;
    }
    case 'send':
      if (review.finishedAt) throw new Error('the review is finished');
      for (const c of review.comments) {
        if (!c.sentAt) c.sentAt = at;
        for (const r of c.replies) if (r.author === 'reviewer' && !r.sentAt) r.sentAt = at;
      }
      if (op.finish) {
        review.finishedAt = at;
        review.closedAt = null;
      }
      break;
    case 'reopen':
      review.finishedAt = null;
      review.finishDeliveredAt = null;
      review.closedAt = null;
      if (Array.isArray(review.finishes)) review.finishes = review.finishes.filter((f) => f.deliveredAt);
      break;
    case 'finish.close':
      if (review.finishedAt) review.closedAt = at;
      break;
    case 'reply.add':
    case 'reply.edit':
    case 'reply.delete': {
      const c = find(op.id);
      if (!c?.sentAt) throw new Error('follow-ups require a sent comment');
      if (review.finishedAt && !(op.type === 'reply.add' && op.reopen)) throw new Error('the review is finished');
      const text = typeof op.text === 'string' ? op.text.trim() : '';
      if (op.type !== 'reply.delete' && !text) throw new Error('reply text is empty');
      if (op.type === 'reply.add') {
        if (review.finishedAt && op.reopen) {
          review.finishedAt = null;
          review.finishDeliveredAt = null;
          review.closedAt = null;
          if (Array.isArray(review.finishes)) review.finishes = review.finishes.filter((f) => f.deliveredAt);
        }
        c.replies.push({ id: `r${review.nextId++}`, author: 'reviewer', text, createdAt: at, sentAt: op.send ? at : null, deliveredAt: null });
      } else {
        const r = c.replies.find((item) => item.author === 'reviewer' && item.id === op.replyId);
        if (!r || r.sentAt) throw new Error('only draft reviewer replies can be changed');
        if (op.type === 'reply.edit') r.text = text;
        else c.replies.splice(c.replies.indexOf(r), 1);
      }
      break;
    }
    case 'reply': {
      const c = find(op.id);
      if (!c) throw new Error(`no comment ${op.id}`);
      const text = String(op.text || '').trim();
      if (!text) throw new Error('reply text is empty');
      c.replies.push({ text, at });
      break;
    }
    default:
      throw new Error(`unknown operation ${op.type}`);
  }
  return review;
}

// A review read back from browser storage (static exports keep the reviewer's work there).
// Anything can be in storage, so keep only the shape the page renders: comments with string
// ids, text and an allowlisted kind; targets with string fields; flag maps of `true`. Returns
// a clean copy, or `fallback` (the review embedded in the export) when the value is unusable.
function restoreReview(value, fallback) {
  const isObject = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
  if (!isObject(value) || !Array.isArray(value.comments)) return fallback;
  const text = (x) => (typeof x === 'string' ? x : null);
  const flags = (x) => Object.fromEntries(Object.entries(isObject(x) ? x : {}).filter(([, v]) => v === true));
  const target = (t) => {
    const overall = { type: 'overall', key: 'overall' };
    const required = {
      overall: [], line: ['path', 'line'], file: ['path'], behaviour: ['id', 'label', 'row'],
      finding: ['id', 'label'], change: ['id', 'label'], intent: ['id', 'label'],
      component: ['id', 'label'], stop: ['id', 'label'],
    };
    if (!isObject(t) || typeof t.type !== 'string' || !Object.hasOwn(required, t.type) || typeof t.key !== 'string') return overall;
    const clean = { type: t.type, key: t.key };
    if (typeof t.ambiguous === 'boolean') clean.ambiguous = t.ambiguous;
    if (typeof t.removed === 'boolean') clean.removed = t.removed;
    if (t.detached === true) clean.detached = true;
    for (const field of ['id', 'label', 'path', 'context', 'side', 'snippet', 'round', 'originalLine', 'line', 'number', 'row']) {
      if (t[field] == null) {
        if (required[t.type].includes(field)) return overall;
        if (t[field] === null) clean[field] = null;
        continue;
      }
      const numeric = ['line', 'originalLine', 'round', 'number', 'row'].includes(field);
      if (numeric ? !Number.isInteger(t[field]) : typeof t[field] !== 'string') return overall;
      clean[field] = t[field];
    }
    if (t.type === 'line' && !(t.detached ? /^(?:detached:)?line:\d+:\d+:\d+$/ : /^line:\d+:\d+:\d+$/).test(t.key)) return overall;
    const id = t.type === 'file' ? t.path : t.id;
    if (t.type === 'overall' && t.key !== 'overall') return overall;
    if (id && t.key !== `${t.type}:${id}${t.type === 'behaviour' ? `:${t.row}` : ''}`) return overall;
    if (isObject(t.live)) clean.live = t.live; // liveCommentLines validates its fields
    return clean;
  };
  const comments = value.comments.filter((c) => isObject(c) && typeof c.id === 'string' && /^[\w.-]{1,40}$/.test(c.id) && text(c.text) !== null)
    .map((c) => ({
      id: c.id, kind: COMMENT_KINDS.includes(c.kind) ? c.kind : 'note', target: target(c.target), text: c.text,
      createdAt: text(c.createdAt), sentAt: text(c.sentAt), deliveredAt: text(c.deliveredAt),
      replies: (Array.isArray(c.replies) ? c.replies : []).filter((r) => isObject(r) && text(r.text) !== null).flatMap((r) => {
        if (r.author == null || r.author === 'agent') return [{ ...(r.author ? { author: 'agent' } : {}), text: r.text, at: text(r.at) }];
        if (r.author !== 'reviewer' || typeof r.id !== 'string' || !/^r\d+$/.test(r.id)) return [];
        return [{ id: r.id, author: r.author, text: r.text, createdAt: text(r.createdAt), sentAt: text(r.sentAt), deliveredAt: text(r.deliveredAt) }];
      }),
    }));
  const numbers = comments.flatMap((c) => [c.id, ...c.replies.map((r) => r.id)]).map((id) => Number(/^[cr](\d+)$/.exec(id)?.[1] ?? 0));
  const nextId = Math.max(Number.isInteger(value.nextId) ? value.nextId : 1, ...numbers.map((n) => n + 1));
  return {
    ...(isObject(fallback) ? fallback : {}), comments, nextId,
    ...(isObject(value.scopedChecks) && { scopedChecks: Object.fromEntries(Object.entries(value.scopedChecks).filter(([id, scopes]) => REVIEW_STEP_ID.test(id) && isObject(scopes))) }),
    ...(isObject(value.scopeReason) && { scopeReason: Object.fromEntries(Object.entries(value.scopeReason).filter(([id, reason]) => REVIEW_STEP_ID.test(id) && ['dismissed', 'undone', 'proof', 'added', 'unverified'].includes(reason))) }),
    understood: flags(value.understood), opened: flags(value.opened), dismissed: flags(value.dismissed), visited: flags(value.visited),
    ...(isObject(value.filesRead) && { filesRead: flags(value.filesRead) }),
    finishedAt: text(value.finishedAt), finishDeliveredAt: text(value.finishDeliveredAt), closedAt: text(value.closedAt),
  };
}

const reviewerReplies = (state) => state.comments.flatMap((c) => c.replies.filter((r) => r.author === 'reviewer'));

// How the token that identifies the reviewed version is computed. Raise it whenever that changes:
// a token saved at Finish is only comparable with one computed the same way, and a finished
// review opened by a later version must not be told that it changed.
const DECISION_TOKEN_FORMAT = 3;
function changedAfterFinish(review, token) {
  const finished = review?.finishedAt && review.finishes?.at(-1);
  return Boolean(token && finished?.decisionToken && finished.tokenFormat === DECISION_TOKEN_FORMAT && finished.decisionToken !== token);
}

// Finish owns the exact feedback and the sent items it covers, even if another round starts.
function snapshotFinish(review, outline, sessionDir, round, decisionToken) {
  const reserved = new Set((review.finishes ?? []).flatMap(f => f.ids));
  const pending = item => item.sentAt && !item.deliveredAt && !reserved.has(item.id);
  const comments = review.comments.filter(pending);
  const replies = reviewerReplies(review).filter(pending);
  const text = formatFeedback(review, { comments, replies, finished: true }, outline, sessionDir);
  (review.finishes ??= []).push({ round, decisionToken, tokenFormat: DECISION_TOKEN_FORMAT, at: review.finishedAt, text, ids: [...comments, ...replies].map(i => i.id) });
}

function pendingDelivery(review) {
  const snapshot = review.finishes?.find(f => !f.deliveredAt);
  const pending = item => snapshot ? snapshot.ids.includes(item.id) : item.sentAt && !item.deliveredAt;
  const comments = review.comments.filter(pending);
  const finished = Boolean(snapshot || (review.finishedAt && !review.finishDeliveredAt));
  const replies = reviewerReplies(review).filter(pending);
  return comments.length || replies.length || finished ? { comments, replies, finished, ...(snapshot && { snapshot }) } : null;
}

function finishedFeedback(delivery, currentRound) {
  const finish = delivery.snapshot;
  if (!finish) return null;
  return finish.round === currentRound ? finish.text : finish.text +
    `\n\nThis feedback is from round ${finish.round}. Round ${currentRound} has since started. Run patchtour wait again for its feedback.`;
}

function markDelivered(review, delivery, now) {
  const at = now || new Date().toISOString();
  for (const c of delivery.comments) c.deliveredAt = at;
  for (const r of delivery.replies || []) r.deliveredAt = at;
  if (delivery.snapshot) delivery.snapshot.deliveredAt = at;
  if (delivery.finished && review.finishedAt && !review.finishes?.some(f => !f.deliveredAt)) review.finishDeliveredAt = at;
}

function lineSideLabel(t) {
  return t.side === 'old' ? (t.removed ? ' (removed line)' : ' (original line)') : '';
}
function describeTarget(t) {
  if (!t) return 'the change';
  // Existing drafts may have stored this prefix before the reviewer-facing rename.
  const where = t.context ? ` (${t.context.replace(/^intent (?=")/, 'goal ')})` : '';
  switch (t.type) {
    case 'line': {
      const origin = t.detached ? ` (written in ${t.round ? 'round ' + t.round : 'an earlier round'}, line could not be located)` : '';
      return `${t.path}:${t.detached ? t.originalLine ?? t.line : t.line}${lineSideLabel(t)}${origin}${where}`;
    }
    case 'change': return `change "${t.label}"${where}`;
    case 'intent': return `goal "${t.label}"`;
    case 'behaviour': return `behaviour "${t.label}"${where}`;
    case 'component': return `component "${t.label}"`;
    case 'finding': return `finding "${t.label}"${t.path ? ` at ${t.path}${Number.isInteger(t.line) ? `:${t.line}` : ''}` : ''}`;
    case 'file': return `file ${t.path}`;
    case 'stop': return `capture "${t.label}"${where}`;
    default: return 'the change';
  }
}

function liveCommentLines(target) {
  const live = target?.live;
  if (!live || typeof live.path !== 'string' || typeof live.width !== 'string') return [];
  return [`Live review: ${live.path} · ${live.width}`,
    ...(Array.isArray(live.actions) ? live.actions.filter((line) => typeof line === 'string').slice(-3) : [])];
}

// Plain text for the agent. `outline` = { intents: [{ key, number, title, changes: [{ key, title }] }],
// findings: [{ id, title, disputed }] }; `changes` are the pieces of code that count (not the mechanical ones).
function formatFeedback(review, delivery, outline, sessionDir) {
  const lines = [];
  const finished = delivery.finished || Boolean(review.finishedAt);
  lines.push(`patchtour review: ${finished ? 'finished' : 'open'}`);
  if (sessionDir) lines.push(`session: ${sessionDir}`);

  const groups = [
    ['change', 'Fix requests', 'Apply each one, or say why not.'],
    ['question', 'Questions', 'Answer each one.'],
    ['note', 'Notes', 'No action needed unless you disagree.'],
  ];
  const fresh = new Set(delivery.replies || []);
  if (!delivery.comments.length && !fresh.size) {
    lines.push('', finished ? 'The reviewer finished without new comments.' : 'No new comments.');
  }
  for (const [kind, title, hint] of groups) {
    const items = delivery.comments.filter((c) => c.kind === kind);
    if (!items.length) continue;
    lines.push('', `## ${title} (${items.length})`, hint);
    for (const c of items) {
      lines.push('', `[${c.id}] ${describeTarget(c.target)}`);
      if (c.target && c.target.snippet) lines.push(`    > ${c.target.detached ? c.target.snippet : String(c.target.snippet).trim().slice(0, 200)}`);
      for (const l of c.text.split('\n')) lines.push(`    ${l}`);
      for (const l of liveCommentLines(c.target)) lines.push(`    ${l}`);
    }
  }

  if (fresh.size) {
    lines.push('', `## Follow-ups (${fresh.size})`);
    const turn = (label, text) => {
      const parts = String(text).split('\n');
      lines.push(`    ${label}: ${parts[0]}`);
      for (const p of parts.slice(1)) lines.push(`      ${p}`);
    };
    for (const c of review.comments) {
      if (!c.replies.some((r) => fresh.has(r))) continue;
      lines.push('', `[${c.id}] ${describeTarget(c.target)}`);
      if (c.target?.snippet) lines.push('    > ' + c.target.snippet);
      turn('Reviewer', c.text);
      for (const r of c.replies) {
        if (fresh.has(r)) turn('New follow-up — Reviewer', r.text);
        else if (r.author !== 'reviewer') turn('Agent', r.text);
        else if (r.sentAt) turn('Reviewer', r.text);
      }
    }
  }

  if (finished && outline) {
    const opened = review.opened || {};
    const parts = outline.intents.filter((p) => (p.changes || []).length);
    lines.push('', '## Review state');
    if (parts.length) lines.push('Code the reviewer opened, per goal:');
    for (const p of parts) {
      const missed = p.changes.filter((c) => !opened[c.key]);
      const name = `${p.number ? p.number : 'Housekeeping'} "${p.title}"`;
      const count = `${p.changes.length - missed.length} of ${p.changes.length} piece${p.changes.length === 1 ? '' : 's'}`;
      lines.push(`- ${name}: ${count}${missed.length ? `. Not opened: ${missed.map((c) => `"${c.title}"`).join(', ')}.` : ', all opened.'}`);
    }
    const sections = outline.reviewPlan && reviewSections(outline.reviewPlan, review.dismissed, 'code', outline.goalShows);
    const steps = sections && [...sections.essential, ...sections.optional];
    if (steps) {
      const unread = steps.filter(s => !review.visited?.[s.id]);
      lines.push(`Review steps visited: ${steps.length - unread.length} of ${steps.length}.`);
      if (unread.length) lines.push(`Unread steps: ${unread.map(s => s.id).join(', ')}.`);
    }
    const checkedGoals = steps && new Set(steps.filter(s => s.kind === 'behaviour' && !s.housekeeping && checkedStep(s, review)).map(s => s.intent));
    const checked = outline.intents.filter(p => checkedGoals ? checkedGoals.has(p.key) : review.understood?.['behaviour-' + p.key]);
    if (checked.length) lines.push(`Goals the reviewer marked as checked: ${checked.map((p) => `${p.number ? p.number : 'Housekeeping'} "${p.title}"`).join(', ')}.`);
    for (const step of steps ?? []) {
      let label = partialDecision(step, review);
      if (!essentialStep(step) && checkedStep(step, review)) {
        const part = step.kind === 'housekeeping' && step.merged ? 'Housekeeping' : portionLabel(step.id);
        label = part + ' checked';
      }
      if (label) lines.push(`${label}: "${outline.goals.find(x => x.id === step.intent)?.title ?? step.title}".`);
    }
    const dismissed = outline.findings.filter((f) => review.dismissed[f.id]);
    if (dismissed.length) lines.push(`Findings the reviewer dismissed: ${dismissed.map((f) => `"${f.title}"`).join(', ')}.`);
    const disputes = outline.findings.filter((f) => f.disputed);
    if (disputes.length) lines.push('', '## Findings disputed by the second reader');
    for (const f of disputes) {
      const comments = review.comments.filter((c) => c.target?.type === 'finding' && c.target.id === f.id
        && (c.sentAt || delivery.comments.includes(c)));
      const actions = [review.dismissed[f.id] && 'dismissed the finding',
        comments.some((c) => c.kind === 'change') && 'requested a fix',
        comments.some((c) => c.kind === 'question') && 'asked a question',
        comments.some((c) => c.kind === 'note') && 'left a note'].filter(Boolean);
      const state = actions.join('; ') || (review.visited?.[`finding-${f.id}`] ? 'visited the step; no action recorded' : 'no action recorded');
      lines.push(`- finding:${f.id} "${f.title}": ${state}.`);
    }
  }

  lines.push('');
  if (finished) {
    const hasFixes = delivery.comments.some((c) => c.kind === 'change');
    const hasComments = delivery.comments.length > 0 || fresh.size > 0;
    if (delivery.copied || !sessionDir) {
      lines.push('The review is over. Apply the fix requests, validate, and summarize what you changed.');
    } else if (hasFixes) {
      lines.push('The reviewer finished this round with fix requests. Reply to comments with `patchtour reply <session> <id> "<markdown>"`,');
      lines.push('apply the fixes, validate, then run `patchtour update <session>`, refresh `map.json`, run `patchtour check <session>`,');
      lines.push('and resume `patchtour wait <session>` so the reviewer can inspect the fixes and follow up.');
      lines.push('If you did not edit code and replied in the review, run `patchtour wait <session> --follow-up` to stay connected for follow-up.');
    } else if (hasComments) {
      lines.push('The reviewer finished this round with comments. Reply to each comment with `patchtour reply <session> <id> "<markdown>"`');
      lines.push('(the reviewer sees replies in the page), then run `patchtour wait <session> --follow-up` so they can reply or continue from the web UI.');
    } else {
      lines.push('The review is over. Summarize the outcome for the user.');
    }
  } else if (delivery.copied) {
    lines.push('The reviewer copied these comments before finishing the review.');
  } else {
    lines.push('The review is still open. Reply to each comment with `patchtour reply <session> <id> "<markdown>"`');
    lines.push('(the reviewer sees replies in the page), then run `patchtour wait <session>` again.');
  }
  return lines.join('\n');
}
