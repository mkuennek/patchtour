// Presentation decisions shared by the storyboard and steps, without DOM measurements.
// Preferences belong to a review in this tab, not to saved feedback or the author’s map.
function disclosureState(storage, session) {
  const key = `patchtour:disclosures:${session}`;
  const values = new Map();
  try {
    for (const [kind, open] of JSON.parse(storage?.getItem(key) ?? '[]')) {
      if (typeof kind === 'string' && typeof open === 'boolean') values.set(kind, open);
    }
  } catch { /* unavailable or invalid browser storage */ }
  return {
    open: (kind, fallback = false) => values.get(kind) ?? fallback,
    set(kind, open) {
      values.set(kind, open);
      try { storage?.setItem(key, JSON.stringify([...values])); } catch { /* keep the in-memory preference */ }
    },
  };
}

function filesInStep(step, rangesByChange, anchor = null) {
  const keys = new Set([...(step?.opens ?? []), ...(step?.changes ?? []), ...(step?.groups ?? []).flatMap((g) => g.changes)]);
  const files = new Map();
  for (const key of keys) for (const entry of rangesByChange[key] ?? []) {
    if (!files.has(entry.file)) files.set(entry.file, { ...entry, changes: [], ranges: [] });
    const file = files.get(entry.file);
    file.changes.push(key);
    file.ranges.push(...entry.ranges);
  }
  if (anchor && !files.has(anchor.file)) files.set(anchor.file, { ...anchor, changes: [], ranges: [[anchor.line, anchor.line]] });
  return [...files.values()].map((file) => {
    const ranges = [];
    for (const [from, to] of file.ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
      const prev = ranges.at(-1);
      if (prev && from <= prev[1] + 4) prev[1] = Math.max(prev[1], to);
      else ranges.push([from, to]);
    }
    return { ...file, ranges };
  }).sort((a, b) => Number(b.file === anchor?.file) - Number(a.file === anchor?.file) || a.path.localeCompare(b.path));
}

// Keep whole regions in file order. Once a region would cross the budget,
// the remaining locations stay together in the disclosure below it.
function stepCodeBlocks(primaryLines, blocks, limit = 160) {
  const ordered = [...blocks].sort((a, b) => a.file - b.file || (a.hunk ?? 0) - (b.hunk ?? 0) || a.from - b.from || a.to - b.to);
  let index = 0, lines = primaryLines;
  for (; index < ordered.length && lines + ordered[index].lines <= limit; index++) lines += ordered[index].lines;
  const closed = ordered.slice(index);
  return { open: ordered.slice(0, index), closed, closedLines: closed.reduce((n, block) => n + block.lines, 0) };
}

// The second reader is another AI agent started fresh to check the claims, never a person.
// The name it recorded (`--by`) says which agent; the default label adds nothing to show.
function readerName(claim) {
  const by = String(verdictRecord(claim)?.by ?? '').trim().slice(0, 40);
  return by && !/^(?:an?\s+|the\s+)?(?:second|2nd)\s+(?:reader|agent)$/i.test(by) ? by[0].toUpperCase() + by.slice(1) : '';
}
const readerWho = (claim) => readerName(claim) ? `${readerName(claim)} (2nd agent)` : '';
const READER_VERB = { confirmed: 'agrees', unclear: 'could not tell', disputed: 'disagrees' };
// A reading of an earlier wording says what it found then and that the current one is unchecked:
// a stale dispute never reads as agreement, a stale agreement never as a current one.
const READER_EARLIER = { confirmed: 'agreed with an earlier wording', disputed: 'disagreed with an earlier wording', unclear: 'could not tell on an earlier wording' };
function readerSentence(claim) {
  const status = verdictStatus(claim), who = readerWho(claim) || 'A second agent';
  if (status === 'stale') return `${who} ${READER_EARLIER[earlierVerdict(claim)] ?? 'read an earlier wording'} and has not checked this one.`;
  return READER_VERB[status] ? `${who} ${READER_VERB[status]}.` : '';
}

function trustStatement({ capture, note, claim, tests = [], row = false, grouped = false, place = 'right', checked = false }) {
  const verdict = verdictStatus(claim);
  const reader = readerSentence(claim) || (!row && checked ? 'A second agent has not checked this problem.' : '');
  const dispute = verdict === 'disputed' ? { sentence: reader, note: claim.verdict.note } : null;
  const second = dispute ? '' : reader;
  const worst = ['no', 'partly', 'yes'].find((status) => tests.includes(status));
  if (row) {
    const onlyWord = !capture && worst === 'no';
    return { dispute, second, capture: capture ? 'See the proof ›' : '', tests: grouped ? (onlyWord ? 'Only the agent’s word.' : '') : ({
      yes: 'A test covers this.', partly: 'A test covers part of this.',
      no: capture ? 'No test covers this.' : "No test and no recording: only the agent's word.",
    }[worst] ?? '') };
  }
  const proof = { shots: ['screenshots', 'show'], run: ['recorded run', 'shows'], demo: ['step-by-step demo', 'shows'], trace: ['recorded run of both versions', 'shows'] }[capture];
  const where = { right: ' on the right', below: ' below', phone: ' in the Proof tab', overview: '' }[place] ?? '';
  const [lead, tail] = proof ? ['This was seen happening:', `the ${proof[0]}${where} ${proof[1]} it${capture === 'trace' ? ', step by step' : ''}.`]
    : note ? ['The coding agent says it checked this,', 'but recorded nothing that shows it.'] : ['Not checked:', 'the agent found this by reading the code.'];
  return { lead, tail, dispute, second, how: Boolean(note && !capture), tests: ({
    no: 'No automated test would catch it.', partly: 'Tests cover only part of it.', yes: 'Its tests pass anyway.',
  })[worst] ?? '' };
}

// A problem's trust facts as three short chips beside its sentence: what shows it happening,
// whether a test covers it, and what the second agent said. "Code claim only" (a caution) is a
// problem nothing recorded shows and no second agent confirmed: the place to verify in the code.
function trustChips({ capture, claim, tests = [] }) {
  const status = verdictStatus(claim);
  const who = readerWho(claim) || 'Second agent';
  const shown = { shots: 'Shown in screenshots', demo: 'Shown in demo', run: 'Shown in run', trace: 'Shown in run' }[capture];
  const worst = ['no', 'partly', 'yes'].find((value) => tests.includes(value));
  const confirmed = status === 'confirmed';
  return [
    { kind: 'proof', text: shown ?? (confirmed ? 'No recording' : 'Code claim only'), tone: shown ? 'good' : confirmed ? 'quiet' : 'caution' },
    ...(worst ? [{ kind: 'test', text: { yes: 'Tests cover this', partly: 'Tests cover part', no: 'No test' }[worst], tone: worst === 'yes' ? 'good' : 'quiet' }] : []),
    { kind: 'reader', tone: confirmed ? 'good' : status === 'disputed' ? 'bad' : status === 'stale' && earlierVerdict(claim) === 'disputed' ? 'caution' : 'quiet',
      text: status === 'stale' ? `${who} ${{ confirmed: 'agreed with', disputed: 'disagreed with', unclear: 'could not tell on' }[earlierVerdict(claim)] ?? 'read'} older wording`
        : { confirmed: `${who} agrees`, disputed: `${who} disagrees`, unclear: `${who} could not tell` }[status] ?? 'Not checked by 2nd agent' },
  ];
}

// Whether a second agent recorded any reading at all: a verdict, not merely claims to check.
const READING_STATUSES = ['confirmed', 'disputed', 'unclear', 'stale'];
const CURRENT_VERDICTS = ['confirmed', 'disputed', 'unclear'];
// Legacy finding hashes cover fewer details. The CLI keeps those findings unchecked.
const legacyReadings = (findings) => (findings ?? []).filter((f) => !f.verdict && f.earlierVerdict?.verdict).length;
const secondReadingDone = (reading, findings) => legacyReadings(findings) > 0 || ['findings', 'rows'].some((group) => READING_STATUSES.some((status) => (reading?.[group]?.[status] ?? 0) > 0));
const earlierWording = (count) => `${count === 1 ? '1 claim was' : `${formatNumber(count)} claims were`} checked only on an earlier wording`;
// The whole change's line on the second agent. It says how many of the claims it checked as
// worded now, so "6 confirmed" is never read as "everything was confirmed" when 20 were never
// looked at, and a reading of an earlier wording never counts as a check of the current one.
// A reading without totals (older exports) keeps the sentence without the scope.
function secondReaderStatus(reading, findings) {
  const count = (status) => (reading?.findings?.[status] ?? 0) + (reading?.rows?.[status] ?? 0);
  const results = CURRENT_VERDICTS.filter(count).map((status) => `${formatNumber(count(status))} ${status}`);
  const stale = count('stale') + legacyReadings(findings), checked = CURRENT_VERDICTS.reduce((n, status) => n + count(status), 0);
  if (!checked && !stale) return 'No second AI agent has checked its claims yet.';
  const earlier = stale ? earlierWording(stale) : '';
  const totals = ['findings', 'rows'].map((group) => reading?.[group]?.total);
  const scoped = totals.every(Number.isInteger);
  const total = scoped ? totals[0] + totals[1] : null, rest = scoped ? Math.max(0, total - checked - stale) : 0;
  const others = rest ? `The other ${formatNumber(rest)} ${rest === 1 ? 'was' : 'were'} not checked.` : '';
  if (!checked) return [`A second, independent AI agent has not checked its claims as worded now: ${earlier}.`, others].filter(Boolean).join(' ');
  const scope = !scoped ? 'its claims' : checked >= total ? (total === 1 ? 'its only claim' : `all ${formatNumber(total)} of its claims`) : `${formatNumber(checked)} of its ${formatNumber(total)} claims`;
  return [`A second, independent AI agent checked ${scope}: ${results.join(', ')}.`, earlier && `${earlier}.`, others].filter(Boolean).join(' ');
}

// A goal's review status where the reviewer decides on it: its open problems, and what a second
// agent checked of its own claims (its cases and its problems). "No problems" alone reads like a
// clean bill of health; it only means the coding agent reported none, so the two facts stand
// apart. Only a verdict on the claim as worded now counts as checked; a verdict on an earlier
// wording is named apart, with what it found then. `claims` are the goal's cases and problems;
// `anyReading`: whether a second agent read the change at all. [{ label, value, tone }] with
// tone good | quiet | caution | bad.
function goalReviewStatus({ open = 0, dismissed = 0, claims = [], anyReading = false } = {}) {
  const n = (count, one, many = `${one}s`) => `${formatNumber(count)} ${count === 1 ? one : many}`;
  const problems = {
    label: 'Open problems',
    value: open || dismissed ? `${formatNumber(open)}${open ? '' : ' open'}${dismissed ? ` (${formatNumber(dismissed)} dismissed)` : ''}` : 'None reported by the coding agent',
    tone: open ? 'caution' : 'quiet',
  };
  const tally = (list) => CURRENT_VERDICTS.map((status) => [status, list.filter((x) => x === status).length]).filter(([, count]) => count)
    .map(([status, count]) => `${formatNumber(count)} ${status}`).join(', ');
  const current = claims.map((claim) => verdictStatus(claim)).filter((status) => CURRENT_VERDICTS.includes(status));
  const earlier = claims.map((claim) => earlierVerdict(claim)).filter(Boolean);
  const total = claims.length, checked = current.length;
  const read = anyReading || earlier.length > 0;
  const now = earlier.length ? ' as worded now' : '';
  const value = !read ? 'Not done: only the coding agent’s own account'
    : !total ? 'Nothing in this goal to check'
      : (!checked ? (total === 1 ? `Its one claim was not checked${now}` : `None of its ${n(total, 'claim')} checked${now}`)
        : `${checked >= total ? (total === 1 ? 'Its one claim' : `All ${n(total, 'claim')}`) : `${formatNumber(checked)} of ${n(total, 'claim')}`} checked${now}: ${tally(current)}`)
        + (earlier.length ? ` · on an earlier wording only: ${tally(earlier)}` : '');
  const tone = current.includes('disputed') ? 'bad'
    : read && total && checked >= total && current.every((x) => x === 'confirmed') ? 'good'
      : !read || checked < total ? 'caution' : 'quiet';
  return [problems, { label: 'Second agent', value, tone }];
}

// What the reviewer decided on a step, in words for Contents and the summary (none for
// 'visited' and 'unread': reading is not a decision).
const DECISION_LABEL = { checked: 'Checked', fix: 'Fix requested', dismissed: 'Dismissed', discussion: 'Discussion' };
const decisionLabel = (decision) => DECISION_LABEL[decision] ?? '';

// The finish drawer's one line of outcome: "2 fix requests · 1 problem dismissed · 3 of 6 goals
// checked". Empty until the reviewer has decided something.
function decisionLine(d) {
  const count = (n, one, many) => `${formatNumber(n)} ${n === 1 ? one : many}`;
  const any = d.fixes || d.questions || d.dismissed || d.checked || d.more;
  if (!any) return '';
  return [
    d.fixes && count(d.fixes, 'fix request', 'fix requests'),
    d.questions && count(d.questions, 'question', 'questions'),
    d.dismissed && count(d.dismissed, 'problem dismissed', 'problems dismissed'),
    d.goals && (d.checked ? `${formatNumber(d.checked)} of ${count(d.goals, 'goal', 'goals')} checked` : `no goal checked yet`),
    d.more && count(d.more, 'more part checked in Code', 'more parts checked in Code'),
  ].filter(Boolean).join(' · ');
}

// The quiet live line under a sent thread whose last word is the reviewer's: whether the agent has
// seen it, and whether it is waiting for comments right now. Null when the agent answered last.
function threadDelivery(comment, listening) {
  const turns = [{ mine: true, item: comment }, ...(comment.replies ?? []).map((r) => ({ mine: r.author === 'reviewer', item: r }))]
    .filter(({ mine, item }) => !mine || item.sentAt);
  const last = turns.at(-1);
  if (!comment.sentAt || !last?.mine) return null;
  const seen = Boolean(last.item.deliveredAt);
  if (!listening) return { text: `${seen ? 'Seen by agent' : 'Sent'} — agent is not checking right now`, connect: true, state: 'away' };
  return seen ? { text: 'Seen by agent — waiting for answer', connect: false, state: 'seen' } : { text: 'Sent — agent is ready', connect: false, state: 'sent' };
}

// Match authored terms in reading order, preferring the longer phrase at a shared start.
function screenTerms(terms, parts) {
  const patterns = terms.map((entry) => [entry, termPattern(entry.term, 'giu')]);
  const used = new Set();
  const marks = parts.map(({ text, code }) => {
    if (code) return [];
    const hits = patterns.flatMap(([entry, re]) => [...text.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length, entry })));
    const spans = [];
    for (const hit of hits.sort((a, b) => a.start - b.start || b.end - a.end)) {
      if (used.has(hit.entry)) continue;
      used.add(hit.entry);
      const last = spans.at(-1);
      if (last && hit.start < last.end) last.end = Math.max(last.end, hit.end);
      else spans.push(hit);
    }
    return spans;
  });
  return { marks, used: [...used] };
}

function demoPoster(m, side) {
  const index = m?.steps.findLastIndex((s) => s[side]?.src) ?? -1;
  if (index < 0) return null;
  const frame = m.steps[index][side];
  const prior = m.steps.slice(0, index).findLast((s) => s[side]?.src)?.[side];
  const other = side === 'after' ? 'before' : 'after';
  // The filmstrip’s result cut is more useful than the full change between frames
  // (closing a dialog can change nearly every pixel at once).
  const cut = m.strip?.[side]?.[index];
  const x = cut && Math.max(cut.x, m.crop?.x ?? 0);
  const look = cut && { x, y: cut.y, width: Math.min(cut.width, frame.width - x) };
  return { id: m.id, [side]: frame, [other]: prior, view: m.posters?.[side], look, posterSide: side };
}

function storyboardPicture(stops, diagram, media, { includeBefore = false, show = null } = {}) {
  if (show) {
    if (show.exhibit.kind === 'picture') return { kind: 'picture', diagram: show.exhibit.diagram };
    const chosen = storyboardPicture([show], null, media, { includeBefore: true });
    if (chosen) return chosen;
  }
  for (const stop of stops) {
    const e = stop?.exhibit;
    if (e?.frames === 'text') {
      const trace = e.items.map((id) => media[id]).find((item) => item?.frames === 'text');
      if (trace) return { kind: 'trace', stop, trace, ending: traceRows(trace).at(-1) };
    }
    for (const side of includeBefore ? ['after', 'before'] : ['after']) {
      if (e?.kind === 'shots') {
        const items = e.items.map((id) => media[id]).filter((m) => m?.[side]?.src);
        if (items.length) return { kind: e.kind, stop, items, side };
      }
      if (e?.kind === 'demo') {
        const items = e.items.map((id) => demoPoster(media[id], side)).filter(Boolean);
        if (items.length) return { kind: e.kind, stop, items, side };
      }
      const run = e?.kind === 'run' && media[e.id];
      if (run?.[side] && !run[side].missing) return { kind: e.kind, stop, run, side };
    }
  }
  return diagram ? { kind: 'picture', diagram } : null;
}

function plainGoalPicture(stops, show, media) {
  // A goal panel is about its own behaviour, not a diagram or an incidental terminal run.
  const chosen = show && stops.includes(show) && show.exhibit.kind !== 'picture' ? show : null;
  const automatic = stops.filter((stop) => ['shots', 'demo'].includes(stop?.exhibit.kind));
  return storyboardPicture(automatic, null, media, { show: chosen });
}

function shapeRows(fields, changesOnly = false) {
  const changed = fields.filter((field) => field.status !== 'unchanged');
  if (changesOnly) return { visible: changed, folded: [] };
  const unchanged = fields.filter((field) => field.status === 'unchanged');
  return unchanged.length > 6 ? { visible: changed, folded: unchanged } : { visible: fields, folded: [] };
}

const DEMO_SIDES = ['before', 'after'];

function goalProblem(goal, live) {
  // The model has already ranked live findings by severity and author order.
  return live.find((f) => f.intent === goal && f.severity === 'high') ?? null;
}

function traceRows(trace, plain = true) {
  return trace.steps.map((step, index) => {
    const sides = Object.fromEntries(DEMO_SIDES.map((side) => {
      const text = step[`${side}_text`];
      const missing = text == null;
      return [side, { missing, note: missing ? 'does not happen' : step[`sees_${side}`], text: plain ? null : text }];
    }));
    const ending = index === trace.steps.length - 1;
    const shared = plain && !sides.before.missing && !sides.after.missing && sides.before.note === sides.after.note;
    return { n: step.n, action: step.action, sides, ending, shared };
  });
}

function storyTraceEnding(pic, topFinding, terms) {
  if (!topFinding || !pic.ending) return null;
  return DEMO_SIDES.every((side) => {
    const { missing, note } = pic.ending.sides[side];
    return !missing && note?.trim() && !traceCopyWarnings(note, terms).length;
  }) ? pic.ending : null;
}

function demoStepAt(demo, index, phase) {
  const step = demo.steps[index];
  const sides = Object.fromEntries(DEMO_SIDES.map((side) => {
    const prior = demo.steps.slice(0, index).findLast((s) => s[side]);
    const missing = !step[side];
    const still = phase === 'action' || missing ? prior : step;
    const pointer = side === 'after' || !step.after ? step.pointer : step.pointer_before;
    const target = !missing && prior ? pointer ?? null : null;
    const note = missing ? `No such step in the ${side === 'before' ? 'old' : 'new'} version.`
      : still ? still[`sees_${side}`] : 'No earlier frame was captured.';
    return [side, { frame: still?.[side] ?? null, note, missing, target, pointer: phase === 'action' ? target : null }];
  }));
  return { n: step.n, action: step.action, sides };
}

function demoTimeline(demo) {
  return demo.steps.flatMap((_, index) => {
    const action = demoStepAt(demo, index, 'action');
    const result = { index, phase: 'result' };
    return DEMO_SIDES.some((s) => action.sides[s].pointer) ? [{ index, phase: 'action' }, result] : [result];
  });
}

const DEMO_STRIP_GAP = 10;
function demoStripLayout(room, steps) {
  if (room >= steps * 190 + (steps - 1) * DEMO_STRIP_GAP) return 'columns';
  return room >= 2 * 190 + DEMO_STRIP_GAP ? 'rows' : 'stack';
}

// Show fewer pixels, not smaller text, when the cell is narrower than the saved cut.
function demoStripFrame(demo, index, side, room, height) {
  const f = demo.steps[index][side];
  const scale = Math.min(1, demo.viewport[0] / f.width, demo.viewport[1] / f.height);
  const base = demo.strip?.[side]?.[index] ?? { x: 0, y: 0, width: f.width, height: f.height };
  const focus = base.focus ?? { x: base.x, y: base.y, width: 1, height: 1 };
  const windowAxis = (axis, span, limit) => {
    const size = Math.max(1, Math.min(base[span], Math.floor(limit / scale)));
    const inset = Math.max(12 / scale, (size - focus[span]) / 3);
    const start = Math.max(base[axis], Math.min(base[axis] + base[span] - size, Math.floor(focus[axis] - inset)));
    return [start, size];
  };
  const [x, width] = windowAxis('x', 'width', room);
  const [y, h] = windowAxis('y', 'height', height);
  return { x, y, width, height: h, scale };
}

function pictureFit(naturalWidth, room, smallestText) {
  const scale = Math.min(1, Math.max(0, room) / Math.max(1, naturalWidth));
  return { scale, reflow: scale < 1 && scale * smallestText < 11 };
}

function shotFrame(m, side, useFocus = true) {
  const x = m[side];
  const r = (useFocus ? m.focus : null) ?? m.view?.crop ?? { x: 0, y: 0, width: x.width, height: x.height };
  const left = Math.max(0, Math.min(r.x, x.width - 1)), top = Math.max(0, Math.min(r.y, x.height - 1));
  return { x: left, y: top, width: Math.max(1, Math.min(r.x + r.width, x.width) - left), height: Math.max(1, Math.min(r.y + r.height, x.height) - top) };
}

function chooseShot(items, room, widthOf) {
  const ordered = [...items].sort((a, b) => widthOf(a) - widthOf(b));
  return ordered.find((m) => widthOf(m) <= room) ?? ordered[0];
}

// Intersection area is piecewise linear on each axis, with breakpoints at box edges.
// Evaluate those positions and frame edges; ties prefer the uncropped left edge and top.
function storyboardCrop(m, room, height, side = 'after') {
  const { before, after } = m;
  const image = m[side];
  // The author pointed at the part of the screen that shows the change.
  if (m.look && (m.posterSide ? side === m.posterSide : side === 'after')) {
    const width = Math.min(image.width - m.look.x, Math.max(m.look.width, Math.min(room, image.width - m.look.x)), Math.floor(room / .5));
    const scale = Math.min(1, room / width);
    const h = Math.min(image.height - m.look.y, Math.max(1, Math.floor(height / scale)));
    return { x: m.look.x, y: m.look.y, width, height: h, scale };
  }
  const boxes = before && after && before.width === after.width && before.height === after.height ? m.view?.diff ?? [] : [];
  const frame = shotFrame(m, side, boxes.length > 0);
  const width = Math.min(frame.width, Math.max(1, Math.floor(room / .75)));
  const scale = Math.min(1, room / width);
  const h = Math.min(frame.height, Math.max(1, Math.floor(height / scale)));
  let x = frame.x, y = frame.y, best = -1;
  const candidates = (axis, dimension, span) => {
    const lo = frame[axis], hi = lo + frame[dimension] - span;
    const edges = boxes.flatMap((b) => [b[axis], b[axis] + b[dimension]]);
    return [...new Set([lo, hi, ...edges.flatMap((e) => [e, e - span]).map((e) => Math.max(lo, Math.min(hi, e)))])].sort((a, b) => a - b);
  };
  // Difference boxes are disjoint in stored media; intersecting each gives the total area.
  const overlap = (a, size, b, otherSize) => Math.max(0, Math.min(a + size, b + otherSize) - Math.max(a, b));
  if (boxes.length) for (const left of candidates('x', 'width', width)) for (const top of candidates('y', 'height', h)) {
    const area = boxes.reduce((n, b) => n + overlap(left, width, b.x, b.width) * overlap(top, h, b.y, b.height), 0);
    if (area > best) { x = left; y = top; best = area; }
  }
  // Sides of different heights cannot be compared box by box: start where they first differ,
  // below whatever header they share.
  else if (Number.isInteger(m.view?.start) && m.view.start > frame.y) {
    y = Math.max(frame.y, Math.min(m.view.start - 12, frame.y + frame.height - h));
  }
  return { x, y, width, height: h, scale };
}

// Lines that only one side printed: the rest is their longest common subsequence.
function lineDiff(a, b) {
  const only = { before: new Set(), after: new Set() };
  for (const op of alignLines(a, b) ?? []) {
    if (op.after === undefined) only.before.add(op.before);
    else if (op.before === undefined) only.after.add(op.after);
  }
  return only;
}

// Plain shows what the author wrote. It leaves out only a bracket that is nothing but a pointer
// to a line of code: "(line 108)", "(lines 10, 12)", "(`app/app.js` line 239)", "(src/save.js:40)".
// Everything else the author put in brackets stays, whatever it holds: a code name can be the
// point of the sentence ("only packages with a certain status (`paid`)"), and so can a
// condition ("(requires `reports_admin`)"). Nothing inside a code span is touched, so
// `total(net_amount)` stays what it is. Every test is anchored or scans once: linear time.
const LINE_REF = /^(?:(?:on|at|see|in)\s+)?(?:old\s+)?lines?\s+\d+(?:\s*[-–,]\s*\d+)*$/i;
const CODE_FILE = /\.(?:js|mjs|cjs|ts|py|json|toml|ya?ml|html|css|md|txt|sh|sql|xml|jsx|tsx|vue|svelte|rb|go|rs|java|cs)$/i;
const FILE_LINE = /:\d+(?:[-–]\d+)?`?$/;
function codeName(word) {
  const span = /^`([^`]+)`$/.exec(word);
  const name = (span ? span[1] : word).replace(/:\d+(?:[-–]\d+)?$/, '');
  if (!/^[\w$.\/@#-]+(?:\(\))?$/.test(name)) return false;
  // Inside backticks the author marked it as code; bare, only a name shaped like code counts
  // (a snake_case name, a call, a flag, a path or a file), not a word such as "(approval)".
  return Boolean(span) || /\w_\w|\(\)$|^--\w/.test(name) || (CODE_FILE.test(name) && (name.includes('/') || /^[a-z_]/.test(name)));
}
// "src/save.js:40" points to a line; "redis:6379", "node:20" and "12:30" are the author's content.
const fileLine = (word) => FILE_LINE.test(word) && CODE_FILE.test(word.replace(/^`|`$/g, '').replace(/:\d+(?:[-–]\d+)?$/, ''));
const lineReference = (inner) => Boolean(inner.trim()) && inner.split(/,(?!\s*\d)\s*/).every((part) => {
  const words = part.trim(), gap = words.search(/\s/);
  return LINE_REF.test(words) || (gap < 0 ? fileLine(words) && codeName(words) : codeName(words.slice(0, gap)) && LINE_REF.test(words.slice(gap).trim()));
});
// The author's text without those brackets; its code marks stay, for the caller to show as
// code or to remove (plainText).
function plainCopy(text) {
  const all = String(text ?? '');
  const spans = [...all.matchAll(/`[^`\n]*`/g)].map((m) => [m.index, m.index + m[0].length]);
  let copy = '', from = 0, k = 0;
  for (const aside of all.matchAll(/\(([^()\n]*)\)/g)) {
    while (k < spans.length && spans[k][1] <= aside.index) k++;
    // A bracket that opens inside a code span is code, not an aside.
    if (k < spans.length && spans[k][0] < aside.index) continue;
    if (!lineReference(aside[1])) continue;
    copy += all.slice(from, aside.index).trimEnd();
    from = aside.index + aside[0].length;
  }
  return (copy + all.slice(from)).trim();
}
// What Plain shows: the same, without the backticks around inline code.
const plainText = (text) => plainCopy(text).replace(/`([^`]*)`/g, '$1');
// Whether what Plain shows still reads as technical: then prose says so ("technical wording").
// Judged on the words Plain shows: code marks around an ordinary word (`show`, `skip`) do not
// make a sentence technical, a name shaped like code (plan_action, --plan, deploy()) still does.
const plainTechnical = (text) => hasTechnicalCopy(plainText(text));

// A problem's explanation: the author's impact sentence, or else the first sentence or two of
// the technical detail (inline markdown kept; Plain drops "(line 108)"-style references, as plainCopy does).
function problemLead(f, { plain = false, words = 45 } = {}) {
  const impact = String(f?.impact ?? '').trim();
  if (impact) return impact;
  const paragraph = String(f?.detail ?? '').replace(/\r/g, '').split(/\n\s*\n/)
    .map((p) => p.split('\n').filter((l) => !/^\s*(?:```|#{1,6}\s|\|)/.test(l)).join(' ').replace(/^\s*(?:[-*+]|\d+\.|>)\s+/, '').trim())
    .find(Boolean) ?? '';
  if (!paragraph) return '';
  const parts = typeof Intl?.Segmenter === 'function'
    ? [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(paragraph)].map((s) => s.segment.trim()).filter(Boolean)
    : paragraph.split(/(?<=[.!?])\s+(?=[A-Z`*"])/);
  const count = (s) => s.split(/\s+/).filter(Boolean).length;
  let lead = parts[0] ?? '';
  if (parts[1] && count(lead) < 25 && count(lead) + count(parts[1]) <= words) lead = `${lead} ${parts[1]}`;
  return plain ? plainCopy(lead) : lead;
}

// Code names in prose read without the code ("`staged_deploy` overwrites…"): the bare ones —
// snake_case and camelCase names, calls, flags and file paths — become inline code too, so
// they read as names rather than as words. Existing code spans stay as they are.
function codeTokens(text) {
  const token = /(^|[\s(“"'])((?:[\w.-]+\/)+[\w-]+\.\w{1,5}|--[a-z][\w-]*|[A-Za-z_][\w.]*\(\)|[A-Za-z][A-Za-z\d]*_\w+|[a-z]{2,}[A-Z]\w*)(?=$|[\s),.;:!?”"'])/g;
  return String(text ?? '').split(/(`[^`\n]*`)/).map((part, i) => (i % 2 ? part : part.replace(token, (m, lead, code) => `${lead}\`${code}\``))).join('');
}

// Text that starts a line on its own, such as a situation after a quiet "When" label: "a
// staging deploy" → "A staging deploy". Clauses and noun phrases both read; "I", acronyms and names with inner capitals
// ("iOS", "GitHub") keep their case.
function sentenceStart(text) {
  const clause = String(text ?? '').trim();
  const first = /^[\p{L}'’-]+/u.exec(clause)?.[0] ?? '';
  return /^\p{Ll}[\p{Ll}'’-]*$/u.test(first) ? clause[0].toUpperCase() + clause.slice(1) : clause;
}

// One human sentence for a tally: "All 5 automated checks passed." / "2 of 44 automated checks
// failed." / "41 of 44 automated checks passed, 3 were skipped." The noun follows the total.
function tallySentence(t) {
  const [one, many] = t.unit === 'package' ? ['package', 'packages'] : ['automated check', 'automated checks'];
  const n = (k) => formatNumber(k), noun = t.total === 1 ? one : many;
  const skipped = t.skipped ?? 0;
  if (!t.total) return `No ${many} ran.`;
  if (t.failed) return `${n(t.failed)} of ${n(t.total)} ${noun} failed.`;
  if (t.passed === t.total) return t.total === 1 ? `The ${one} passed.` : `All ${n(t.total)} ${many} passed.`;
  if (skipped === t.total) return `No ${many} ran; ${n(skipped)} ${skipped === 1 ? 'was' : 'were'} skipped.`;
  if (skipped && t.passed + skipped === t.total) return `${n(t.passed)} of ${n(t.total)} ${noun} passed, ${n(skipped)} ${skipped === 1 ? 'was' : 'were'} skipped.`;
  return `${n(t.passed)} of ${n(t.total)} ${noun} passed; the rest did not run.`;
}

// A side whose recorded exit says it failed, in words. The exit status always wins over what
// was printed: a nonzero exit, a timeout or a signal never reads as "passed".
function failedRunSentence(x, t = null) {
  if (x.timedOut || x.exit === null) return 'The command was stopped before it finished.';
  if (t?.failed) return tallySentence(t);
  if (t?.total) {
    const noun = t.unit === 'package' ? (t.total === 1 ? 'package' : 'packages') : t.total === 1 ? 'automated check' : 'automated checks';
    return `The command failed, although none of its ${formatNumber(t.total)} ${noun} failed.`;
  }
  return t ? 'The command failed before any automated check ran.' : 'The command failed.';
}
const plainRunStatus = (x) => (failedSide(x) ? failedRunSentence(x) : '');

// A recorded run of a test command, in Plain: one sentence per side, or null when neither
// side printed a test summary (then the reduced lines of plainRun stay).
function plainRunTally(run) {
  const tally = (x) => (x && !x.missing ? testTally(x.output) : null);
  const tallies = { before: tally(run?.before), after: tally(run?.after) };
  if (!tallies.before && !tallies.after) return null;
  const sentence = (side) => {
    const x = run[side], t = tallies[side];
    if (!x) return side === 'before' ? 'This check did not exist yet.' : 'Not run on the new version.';
    if (x.missing) return 'Not recorded.';
    if (failedSide(x)) return failedRunSentence(x, t);
    return t ? tallySentence(t) : 'No test results were printed.';
  };
  return { before: sentence('before'), after: sentence('after'), failed: failedSide(run.after) || Boolean(tallies.after?.failed) };
}

// Lines that are only a runner's bookkeeping: "ℹ skipped 0", "# todo 0", "duration_ms 92.9".
const tallyNoise = (line) => /^\s*(?:[ℹ#]\s*)?(?:tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\s+[\d.]+\s*$/i.test(line);
// "✔ saves a note (0.950724ms)" → "✔ saves a note".
const withoutTiming = (line) => line.replace(/(?<!\s)\s*\(\d+(?:\.\d+)?\s*(?:ms|s|µs)\)\s*$/, '');

// A side that printed nothing but blanks (a tab, empty lines): those blanks are what it printed.
const blankOnly = (x) => Boolean(x?.output) && !x.output.trim();
// What a run of blanks is, said exactly: a tab is a tab, not a space.
function blankLabel(blank) {
  if (!blank) return 'An empty line';
  const tabs = blank.split('\t').length - 1, spaces = blank.split(' ').length - 1, other = blank.length - tabs - spaces;
  if (blank.length === 1) return tabs ? 'A tab' : spaces ? 'A blank space' : 'A blank character';
  const count = (n, one, many) => (n ? [`${n} ${n === 1 ? one : many}`] : []);
  return `Blank: ${[...count(spaces, 'space', 'spaces'), ...count(tabs, 'tab', 'tabs'), ...count(other, 'other blank character', 'other blank characters')].join(' and ')}`;
}

// The line that opens an error's own trace: what is indented below it is the trace, not output.
const ERROR_HEAD = /^\s*(?:Traceback\b|\w*(?:Error|Exception)\b)|^\s+at\s/;
// Plain keeps the readable lines each side printed of its own, each line whole. A short output is the evidence
// itself, so a side whose few lines were all filtered shows them as printed instead of nothing;
// a printed line keeps its blanks ("   : 1" is a heading made of spaces).
// The two sides compare like with like: a line shows with what the other side printed for the
// same case or measure (`rows`, from pairLines), even when that line is technical, so a Before of
// "opened page: /query/" never stands against a Now that only says "row count: 1". When both
// outputs are this short, every row shows in order, each as often as it was printed: the lines
// both printed as context, marked `same` ("ordinary dictionary: still fails" beside "block and
// dictionary: hello"), and a technical line beside its counterpart ("deprecated.md true" /
// "deprecated.md false"). A longer output keeps up to `limit` lines of each side's own, the
// latest, so a side that shares nothing with the other is never crowded out by it.
// { before: [line], after: [line], rows: [{ before, after, same? }] | null }
function plainRun(run, limit = 5) {
  const lines = { before: outputLines(run.before), after: outputLines(run.after) };
  const pairs = pairLines(lines.before, lines.after) ?? [];
  const short = Math.max(lines.before.length, lines.after.length) <= limit;
  // Drop addresses/status codes from link-report rows; keep the message and totals.
  // null: noise that never shows; { text, readable }: a line worth showing, or only beside its pair.
  const classify = (line, traced) => {
    if (!line.trim() || tallyNoise(line)) return null;
    line = withoutTiming(line);
    const report = /^\s*(ok|FAIL)\s+\d{3}\s+https?:\/\/\S+(?:\s+\((.*)\))?\s*$/i.exec(line);
    if (report) return report[2] && !/<[^>]+>/.test(report[2]) && !hasTechnicalCopy(report[2]) ? { text: report[2], readable: true } : null;
    // Indentation alone is no noise: only the indented lines of an error's trace are.
    if (traced && /^\s{2,}\S/.test(line)) return null;
    if (/^(?:\s*[~^]+|\s*---|\s*\w+(?:Error|Exception):|\s*(?:ok|exit code \d+)\s*$)/i.test(line)) return null;
    if (/^\s*Traceback\b/.test(line)) return null;
    // A printed line shows whole or not at all: never a part of what the program printed.
    return { text: line, readable: !hasTechnicalCopy(line) };
  };
  const kinds = Object.fromEntries(['before', 'after'].map((side) => {
    let traced = false;
    return [side, lines[side].map((line) => { traced ||= ERROR_HEAD.test(line); return classify(line, traced); })];
  }));
  // A changed row as shown, or null when it has nothing to show: a readable line, with its
  // counterpart; in a short output also two technical lines that name the same case.
  const shownRow = (p) => {
    const b = p.before === null ? null : kinds.before[p.before], a = p.after === null ? null : kinds.after[p.after];
    const paired = Boolean(b && a);
    if (!b?.readable && !a?.readable && !(short && paired)) return null;
    const show = (x) => (x && (x.readable || (paired && (p.by === 'label' || short))) ? x.text : null);
    return { before: show(b), after: show(a) };
  };
  const changed = [], seen = new Set();
  for (const p of pairs) {
    if (p.same) continue;
    const row = shownRow(p);
    if (!row) continue;
    // A long output repeats itself: each distinct row once (the full output stays one click away).
    const key = JSON.stringify(row);
    if (seen.has(key)) continue;
    seen.add(key);
    changed.push(row);
  }
  // The latest rows, up to `limit` lines on each side.
  // Reserve one slot per side for the latest comparable pair before filling the
  // remaining slots. A tail of new receipts must not hide every old measurement.
  const comparable = changed.findLast((r) => r.before !== null && r.after !== null);
  const remaining = limit - (comparable ? 1 : 0);
  const room = { before: remaining, after: remaining }, kept = [];
  for (const row of [...changed].reverse()) {
    if (row !== comparable) {
      const sides = ['before', 'after'].filter((side) => row[side] !== null);
      if (sides.some((side) => !room[side])) continue;
      sides.forEach((side) => room[side]--);
    }
    kept.unshift(row);
  }
  let fellBack = false;
  const sides = Object.fromEntries(['before', 'after'].map((side) => {
    const shown = [...new Set(kept.map((r) => r[side]).filter((l) => l !== null))];
    const only = new Set(pairs.filter((p) => !p.same && p[side] !== null).map((p) => p[side]));
    const blanks = blankOnly(run[side]);
    const own = lines[side].filter((line, i) => only.has(i) && (blanks || line.trim()));
    const verbatim = !shown.length && own.length <= limit && !own.some((line) => /^Traceback\b/.test(line));
    if (verbatim && own.length) fellBack = true;
    return [side, verbatim ? own : shown];
  }));
  let rows = fellBack ? null : kept;
  // Short outputs show every row, in order, when each side shows a line of its own.
  if (rows && short && ['before', 'after'].every((side) => sides[side].length)) {
    rows = pairs.flatMap((p) => {
      if (!p.same) { const row = shownRow(p); return row ? [row] : []; }
      const x = kinds.before[p.before];
      return x ? [{ before: x.text, after: x.text, same: true }] : [];
    });
  }
  return { ...sides, rows };
}

const terminalStatus = (x, m) => x.missing ? 'directory missing' : x.timedOut ? `stopped after ${m.timeout} s` : x.exit === null ? (x.signal ? `killed (${x.signal})` : 'did not run') : x.exit === 0 ? 'ok' : `exit code ${x.exit}`;

const failedSide = (x) => Boolean(x) && !x.missing && (x.timedOut || x.exit !== 0);
const outputLines = (x) => x?.output ? x.output.replace(/\n$/, '').split('\n') : [];
function terminalExcerpt(run, limit, side = 'after') {
  const now = outputLines(run[side]);
  if (failedSide(run[side])) return now.slice(-limit);
  if (side === 'before') return now.slice(0, limit);
  const before = outputLines(run.before);
  const only = lineDiff(before, now).after;
  const start = [...only].find((i) => now[i].trim());
  if (start === undefined) return now.slice(0, limit);
  let end = start + 1;
  while (only.has(end) && end < start + limit) end++;
  return now.slice(start, end);
}

// Finishing the review is one step: the drawer says what will happen and offers one button.
// `unsent` drafts are sent first; a static export has no agent to tell, so it copies instead.
function finishState({ unsent = 0, comments = 0, exported = false } = {}) {
  const count = (n) => `${formatNumber(n)} ${n === 1 ? 'comment' : 'comments'}`;
  if (exported) return {
    heading: 'Finish the review', act: 'copy-feedback', primary: 'Copy comments for the agent',
    sentence: comments ? `Copy your ${count(comments)} and paste ${comments === 1 ? 'it' : 'them'} into your coding agent’s prompt; the copy also tells it the review is done.`
      : 'You have no comments. Copy the note for the agent and paste it into its prompt: it tells the agent the review is done.',
  };
  return {
    heading: 'Finish the review', act: 'finish', primary: unsent ? `Send ${count(unsent)} and finish` : 'Finish now',
    sentence: unsent ? `${count(unsent).replace(/ comment/, ' unsent comment')} will be sent, then the agent is told the review is done.`
      : 'You have no unsent comments. Finishing tells the agent the review is done.',
  };
}

// ---------- the atoms Summary and Architecture share: their pure parts ----------

// A status as one of the fixed class suffixes the stylesheet knows (st-*, chip-*): anything
// else reads as unchanged, so no authored string ever reaches a class attribute.
const STATUS_CLASSES = ['added', 'changed', 'removed', 'renamed', 'unchanged'];
const statusClass = (status, fallback = 'unchanged') => STATUS_CLASSES.includes(status) ? status : fallback;

// 7416 → "7,416": the page is in English whatever the reader's locale.
const formatNumber = (n) => Number(n || 0).toLocaleString('en-US');
// Narrow places: 7,416 becomes 7.4k (the exact number goes in a title or a label).
const formatShort = (n) => n < 1000 ? String(n || 0) : `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')}k`;

// The change meter's bar: total length relative to the largest sibling (with a 6% floor
// when anything changed), split into the added and removed shares.
function meterBar(additions, deletions, largest) {
  const total = (additions || 0) + (deletions || 0);
  if (!total) return { total: 0, width: 0, added: 0, removed: 0 };
  const width = Math.max(0.06, Math.min(1, total / Math.max(largest || 0, total)));
  return { total, width, added: (additions || 0) / total, removed: (deletions || 0) / total };
}
const largestChange = (items) => Math.max(0, ...items.map((x) => (x?.additions || 0) + (x?.deletions || 0)));

// Files by kind for the thin stacked bar, from counts per kind: [{ kind, files, label }] in
// code, test, other order, without zeros.
const FILE_KINDS = ['code', 'test', 'other'];
function fileKinds(counts = {}) {
  return FILE_KINDS.filter((kind) => counts[kind] > 0)
    .map((kind) => ({ kind, files: counts[kind], label: kind === 'test' ? (counts[kind] === 1 ? 'test' : 'tests') : kind }));
}
