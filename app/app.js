// Workbench: a stable step address, with independently scrollable files, step and detail panes.
let data, review, reviewId;
let recoveredText = '', savingText = '', sendingText = '';
let rev = 0, mapRev = 0, generation;
const app = document.getElementById('app');
let exportRevision, exportBaseline;
const isStatic = Boolean(document.getElementById('patchtour-data'));
const freshUi = () => ({
  route: {}, depth: 'plain', atlas: false,
  overlay: null, contentsTab: 'queue', help: false, drawer: false, composer: null, listening: false, notice: '',
  mode: null, phone: 'claim', change: null, stop: null, row: null,
  variant: new Map(), side: new Map(), diff: new Set(), unfold: new Set(),
  disclosures: null,
  codeView: null, lastCodeSide: null, diffScope: 'all', source: new Map(),
  // Layer 3's file list: every part of the goal (allParts) or one (change), and the file on screen
  // (pendingFile: the one a file row picked during a file peek, opened once the peek closes).
  allParts: false, codeFile: null, codeGroup: null, pendingFile: null, sidebarWidth: null,
  // Live updates (live-sync.js): steps already read that got new proof, and a repaint on hold.
  pendingHistory: new Map(), liveUpdatedSteps: new Set(), pendingLiveRefresh: false, pendingLivePayload: null,
});
let ui = freshUi();
const targets = new Map();
const KIND_LABEL = { change: 'Fix request', question: 'Question', note: 'Note' };
const SEVERITY_LABEL = { high: 'High', medium: 'Medium', low: 'Low' };
const STATUS_LABEL = { added: 'new', changed: 'changed', deleted: 'deleted', removed: 'removed', unchanged: 'not changed' };
const TYPE_LABEL = { system: 'Software system', person: 'Person', external: 'External system', container: 'Container', component: 'Component' };
const elementById = (id) => data.elements.find((e) => e.id === id);
const findingById = (id) => data.findings.find((f) => f.id === id);
const intentById = (id) => data.intents.find((x) => x.id === id);
const stopById = (id) => data.tour.find((s) => s.id === id);
const reviewStep = (id) => data.reviewPlan.find((s) => s.id === id);
const isPlain = () => ui.depth === 'plain';
// The change a goal's own step shows in full: its Lines pane opens on it (evidenceState). The
// queue leaves out a code step that would only repeat it (liveReviewQueue).
const goalStepChange = (id) => goalChangeKey(intentById(id));
const sections = (depth = ui.depth) => reviewSections(data, review.dismissed, depth);
const queue = (depth = ui.depth) => { const { essential, optional } = sections(depth); return [...essential, ...optional]; };
const current = () => queue().find((s) => s.id === ui.route.id) ?? reviewStep(ui.route.id);
const findingStepId = (id) => `finding-${id}`;
const changeByKey = (key) => intentById(String(key).split('/')[0])?.changes.find((c) => c.key === key);
const rowKeyOf = (r) => `${r.file}:${r.hunk}:${r.row}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// Plain calls the housekeeping goal what it is, as the summary does; Code keeps its short name.
const houseName = () => isPlain() ? 'Routine edits' : 'Housekeeping';
const goalLabel = (x) => x.number ? `Goal ${x.number}: ${x.title}` : `${houseName()}: ${x.title}`;
const delta = (a, d) => `<span class="delta"><span class="plus">+${a}</span> <span class="minus">−${d}</span></span>`;
const drafts = (state = review) => [...state.comments, ...reviewerReplies(state)].filter((item) => !item.sentAt);
const commentStatus = (item) => isStatic ? '' : item.deliveredAt ? 'Seen by the agent' : item.sentAt ? 'Sent' : 'Draft';
const commentsLabel = () => drafts().length ? `Comments · ${drafts().length} unsent` : 'Comments';
const findingsAt = (key) => data.findings.filter((f) => f.row && rowKeyOf(f.row) === key);
const liveFindings = (node) => (node ? node.findings : data.findings.map((f) => f.id)).map(findingById).filter((f) => f && !review.dismissed[f.id]);
function asRow(key) {
  if (!/^\d+:\d+:\d+$/.test(key ?? '')) return null;
  const [file, hunk, row] = key.split(':').map(Number);
  return data.files[file]?.hunks[hunk]?.rows[row] ? { file, hunk, row } : null;
}
function showsRow(run, r) {
  return run.file === r.file && run.hunk === r.hunk && r.row >= run.from && r.row <= run.to;
}
function changeShowingRow(key, goal) {
  const r = asRow(key);
  if (!r) return null;
  const first = intentById(goal);
  const intents = first ? [first, ...data.intents.filter((x) => x !== first)] : data.intents;
  for (const intent of intents) for (const change of intent.changes) {
    if (change.excerpts.some((e) => showsRow(e, r))) return { intent, change };
  }
  return null;
}

// Keep old fragments as aliases. New peeks use the path rather than its inventory index.
const enc = encodeURIComponent;
function href(page, id, focus, params = {}) {
  const path = page === 'summary' ? '' : `${page}${id == null ? '' : `/${enc(id)}`}`;
  const query = new URLSearchParams({ depth: ui.depth, ...params });
  if (focus) query.set('at', focus);
  return `#/${path}${query.size ? `?${query}` : ''}`;
}
const stepHref = (id, focus, params) => id ? href('review', id, focus, params) : href('summary', null, focus, params);
const findingHref = (f) => stepHref(findingStepId(f.id));
const peekHref = (file, focus) => stepHref(ui.route.id, focus, { file: data.files[file].path });
const rowHref = (t) => t.intent ? href('intent', t.intent, `row:${rowKeyOf(t.row)}`) : peekHref(t.row.file, `row:${rowKeyOf(t.row)}`);
function goalStep(id, depth = ui.depth) {
  return queue(depth).find((s) => s.intent === id) ?? (depth !== 'plain' ? data.reviewPlan.find((s) => s.intent === id) : undefined);
}
// A goal's OWN step (never one of its problems): its "What else changed" step; in Code a goal
// without one opens on its code, and housekeeping on its own step. Plain has no housekeeping step.
function goalOwnStep(id, depth = ui.depth) {
  const x = intentById(id);
  if (!x || (x.housekeeping && depth === 'plain')) return null;
  const own = (s) => (s.intent === id || (s.kind === 'housekeeping' && s.groups?.some((g) => g.intent === id))) && s.kind !== 'finding';
  const order = x.housekeeping ? ['housekeeping', 'behaviour', 'code'] : depth === 'plain' ? ['behaviour', 'code'] : ['behaviour', 'code', 'housekeeping'];
  const pick = (steps) => order.map((kind) => steps.find((s) => own(s) && s.kind === kind && (depth !== 'plain' || essentialStep(s)))).find(Boolean);
  // A goal whose situations all moved into problem steps keeps its step in the plan.
  return pick(queue(depth)) ?? pick(data.reviewPlan) ?? null;
}
// The address of a goal's own step in the current depth (or the one given), or null.
function goalHref(id, depth = ui.depth, focus = null) {
  const s = goalOwnStep(id, depth);
  return s ? href('review', s.id, focus, depth === ui.depth ? {} : { depth }) : null;
}
// The step that shows a change at the current reading depth, or at the one given.
function stepForChange(key, depth = ui.depth) {
  const live = queue(depth);
  return live.find((s) => s.opens.includes(key) || s.changes?.includes(key) || s.groups?.some((g) => g.changes.includes(key)))
    ?? goalStep(changeByKey(key)?.intent, depth);
}
// Every live step the current depth can open. Plain opens a goal's problems from the goal's
// page rather than walking them, but each is still a step of its own there: a case a problem
// holds is shown only on that problem.
function openableSteps(depth = ui.depth) {
  if (depth !== 'plain') return queue(depth);
  const walked = queue('plain'), ids = new Set(walked.map((s) => s.id));
  return [...walked, ...sections('code').essential.filter((s) => s.kind === 'finding' && !ids.has(s.id))];
}
function stepForRow(intent, row) {
  const matches = (r) => r.intent === intent && r.row === row;
  return openableSteps().find((s) => (s.rows ?? [...(s.unpinned ?? []), ...(s.tested ?? [])]).some(matches));
}
function stepForStop(stop) {
  const live = openableSteps();
  // A problem's proof opens on that problem, also when Plain opens it from its goal's page.
  const problem = (s) => s.kind === 'finding' && stop.findings.includes(s.finding);
  return live.find(problem) ?? data.reviewPlan.find((s) => problem(s) && !review.dismissed[s.finding])
    ?? stop.citedBy.map(({ intent, row }) => stepForRow(intent, row)).find(Boolean)
    ?? live.find((s) => s.captures?.includes(stop.id))
    ?? goalStep(stop.intent ?? changeByKey(stop.code[0])?.intent);
}
function parseRoute(hash) {
  const raw = String(hash || '').replace(/^#\/?/, '');
  const i = raw.indexOf('?');
  const params = new URLSearchParams(i < 0 ? '' : raw.slice(i + 1));
  const [page, a] = (i < 0 ? raw : raw.slice(0, i)).split('/').map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  const r = { id: null, focus: params.get('at'), file: null, map: null, atlas: false, goal: null, stop: null, change: null, row: null, claim: null, media: params.get('media'), side: params.get('side'), codeFirst: params.get('view') === 'code' };
  const foundFile = data.files.findIndex((f) => f.path === params.get('file'));
  if (foundFile >= 0) r.file = foundFile;
  const oldFile = data.files.findIndex((f, i) => f.path === a || String(i) === a);
  if (page === 'file' && oldFile >= 0) r.file = oldFile;
  if (page === 'map') r.map = elementById(a)?.type === 'component' || Object.hasOwn(data.views, a) ? a : data.start ?? 'context';
  if (page === 'files') { r.atlas = true; r.goal = intentById(params.get('intent'))?.id ?? null; }
  if (page === 'findings' || page === 'contents') r.steps = true;
  if (page === 'contents' && a === 'files') r.contentsTab = 'files';
  const goal = intentById(a);
  if (page === 'intent' && goal) { r.goal = a; r.id = (goalOwnStep(a) ?? goalStep(a))?.id ?? null; }
  if (page === 'tour' && data.tour.length) r.stop = (stopById(a) ?? data.tour[0]).id;
  if (page === 'review' && a !== 'overview') r.id = (queue('code').find(s => s.merged === a) ?? reviewStep(a) ?? queue()[0])?.id ?? null;
  if (page === 'finding' && findingById(a)) r.id = findingStepId(a);
  const split = r.focus?.indexOf(':') ?? -1;
  const kind = split < 0 ? '' : r.focus.slice(0, split);
  const anchor = split < 0 ? '' : r.focus.slice(split + 1);
  const comment = kind === 'comment' && review.comments.find((c) => c.id === anchor)?.target;
  if (comment?.type === 'line' && !lineMatchesView(comment)) r.drawerThread = anchor;
  if (kind === 'row' || (comment?.type === 'line' && !r.drawerThread)) {
    const key = kind === 'row' ? anchor : comment.key.slice(5);
    const line = asRow(key);
    if (line) {
      r.row = key;
      if (comment?.side === 'old') r.originalSide = true;
      const owner = changeShowingRow(key, r.goal);
      if (r.file != null) r.file = line.file;
      else if (owner) {
        // The line's own change: it finds the step; Layer 3 still lists every part (codeReader).
        r.change = owner.change.key; r.changeFromRow = true;
        if (page !== 'review') r.id = stepForChange(r.change)?.id ?? r.id;
      } else r.file = line.file;
    }
  }
  if (kind === 'change' || comment?.type === 'change') {
    r.change = changeByKey(comment ? comment.id : anchor)?.key ?? null; r.changeFromRow = false;
    if (r.change && page !== 'review' && !r.map) r.id = stepForChange(r.change)?.id ?? r.id;
  }
  if (kind === 'stop' || comment?.type === 'stop') r.stop = stopById(comment ? comment.id : anchor)?.id ?? null;
  if (kind === 'tour') {
    r.change = stopById(anchor)?.code.find((key) => changeByKey(key)?.intent === r.goal) ?? stopById(anchor)?.code[0] ?? null;
    if (r.change) r.id = stepForChange(r.change)?.id ?? r.id;
  }
  if (r.stop && page !== 'review') r.id = stepForStop(stopById(r.stop))?.id ?? r.id;
  if (kind === 'finding' || comment?.type === 'finding') {
    const f = findingById(comment ? comment.id : anchor);
    if (f) r.id = findingStepId(f.id);
  }
  if (kind === 'goal' && intentById(anchor)) r.goal = anchor;
  if (kind === 'claim' || comment?.type === 'behaviour') {
    const owner = intentById(comment?.id ?? r.goal ?? reviewStep(r.id)?.intent);
    const index = comment ? comment.row : Number(anchor);
    if (owner?.behaviour[index]) { r.claim = { intent: owner.id, row: index }; r.id = stepForRow(owner.id, index)?.id ?? r.id; }
  }
  // Architecture is a page of its own, never a step or a file peek.
  if (r.map) {
    r.id = null; r.file = null; r.atlas = false;
    // Architecture keeps its own file (#/map/<component>?file=<path>) and highlighted goal;
    // a marked row names its file (archRoute: inferred when missing, the row wins a conflict).
    const place = archRoute(data, { path: params.get('file'), row: r.row });
    if (place.file != null) { r.mapFile = place.file; r.map = place.scope; }
    r.row = place.row;
    r.mapGoal = intentById(params.get('goal'))?.id ?? null;
    r.mapView = params.get('view') === 'file' ? 'file' : null;
  }
  if (isPlain()) {
    const step = reviewStep(r.id);
    if (step && !essentialStep(step)) r.id = goalStep(step.intent)?.id ?? null;
    r.file = r.change = r.row = null;
    r.atlas = false;
  }
  return r;
}

function stepAction(s) {
  if (s.intent && intentById(s.intent)) return { kind: 'intent', x: intentById(s.intent), href: goalHref(s.intent) ?? href('intent', s.intent) };
  if (isPlain()) return null;
  const keys = (s.changes ?? []).filter(changeByKey);
  if (keys.length) return { kind: 'code', keys, row: s.target?.row ? rowKeyOf(s.target.row) : '' };
  return s.target ? { kind: 'link', href: rowHref(s.target) } : null;
}

function commentHref(c) {
  const t = c.target;
  const at = `comment:${c.id}`;
  switch (t.type) {
    case 'component': return href('map', t.id, at);
    case 'intent': case 'behaviour': return href('intent', t.id, at);
    case 'stop': return href('tour', t.id, at);
    // A change, a file and a line show only in Code: their comments open there from Plain too.
    case 'change': return stepHref(stepForChange(t.id, 'code')?.id, at, { depth: 'code' });
    case 'finding': return stepHref(findingStepId(t.id), at);
    case 'file': return href('summary', null, at, { file: t.path, depth: 'code' });
    case 'line': {
      if (!lineMatchesView(t)) return null;
      const owner = changeShowingRow(t.key.slice(5));
      return owner ? href('intent', owner.intent.id, at, { depth: 'code' }) : href('summary', null, at, { file: t.path, depth: 'code' });
    }
    default: return href('summary', null, at);
  }
}
// ---------- review operations and comment targets ----------
function op(operation, { quiet = false, round = data?.meta?.round ?? data?.delta?.round ?? 1, decisionToken = data?.meta?.decisionToken, scope = dismissalScope(review) } = {}) {
  const owner = ui, id = reviewId;
  if (!isStatic && ['opened', 'review.visit'].includes(operation.type)) owner.pendingHistory.set(operation, { round, decisionToken, generation });
  pendingOps = pendingOps.then(async () => {
    if (owner !== ui) return false;
    try {
      let confirmed;
      if (isStatic) {
        confirmed = applyReviewOp(review, operation, undefined, data.reviewPlan);
        try { localStorage.setItem(`patchtour:review:${reviewId}`, JSON.stringify({ revision: exportRevision, baseline: exportBaseline, review })); } catch { /* session remains usable without storage */ }
      } else {
        const res = await fetch('/api/op', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...operation, reviewId: id, round, decisionToken, dismissalScope: scope }) });
        if (owner !== ui) return false;
        owner.pendingHistory.delete(operation);
        if (res.status === 409) {
          const conflict = await res.json?.().catch(() => ({}));
          if (conflict?.error) {
            ui.notice = conflict.error;
            await refreshAfterConflict(owner);
          } else if (conflict?.roundChanged) {
            ui.notice = 'The review was updated. Please take another look at this step.';
            await refreshAfterConflict(owner);
          } else if (typeof pulse === 'function') await pulse();
          return false;
        }
        const body = await res.json();
        if (owner !== ui) return false;
        if (!res.ok) throw new Error(body.error || 'request failed');
        if (!liveReviewValid(body.review) || !Number.isSafeInteger(body.rev)) throw new Error('Invalid response');
        confirmed = body.review;
        const staged = ui.pendingLivePayload?.kind === 'data' && ui.pendingLivePayload.body;
        if (staged && staged.generation === body.generation && liveRound(staged.data) === body.round && body.rev >= staged.rev) {
          staged.review = body.review;
          staged.rev = body.rev;
        }
        if ((body.generation == null || generation === body.generation) && (body.round ?? round) === liveRound(data) && body.rev >= rev) {
          // Preserve visits queued since this response was requested.
          review = withPendingHistory(body.review, data, generation);
          rev = body.rev;
        }
      }
      if (!quiet) { ui.notice = ''; render(); }
      return confirmed;
    } catch (err) {
      if (owner !== ui) return false;
      owner.pendingHistory.delete(operation);
      ui.notice = `That did not work: ${err.message}`;
      render();
      return false;
    }
  });
  return pendingOps;
}


function reg(target) {
  targets.set(target.key, target);
  return target.key;
}
const tOverall = () => ({ type: 'overall', key: 'overall' });
const tIntent = (x) => ({ type: 'intent', key: `intent:${x.id}`, id: x.id, label: x.title });
const tBehaviour = (x, row) => ({ type: 'behaviour', key: `behaviour:${x.id}:${row}`, id: x.id, row, label: x.behaviour[row].when, context: `goal "${x.title}"` });
const tComponent = (c) => ({ type: 'component', key: `component:${c.id}`, id: c.id, label: c.name });
const tChange = (x, intent) => ({ type: 'change', key: `change:${x.key}`, id: x.key, label: x.title, context: `goal "${intent.title}"` });
const tFinding = (f) => ({ type: 'finding', key: `finding:${f.id}`, id: f.id, label: f.title, path: f.path, line: f.line });
const tFile = (file) => ({ type: 'file', key: `file:${file.path}`, path: file.path });
const tStop = (s) => {
  const x = s.intent && intentById(s.intent);
  return { type: 'stop', key: `stop:${s.id}`, id: s.id, number: s.number, label: s.title, context: x ? `goal "${x.title}"` : undefined };
};
function tLine(key, sourceSide) {
  const [f, h, r] = key.split(':').map(Number);
  const file = data.files[f];
  const [type, oldNo, newNo, text] = file.hunks[h].rows[r];
  const oldSide = type === 'del' || sourceSide === 'before';
  const hit = changeShowingRow(key, changeByKey(ui.change ?? ui.route.change ?? defaultChange(current()))?.intent);
  return {
    type: 'line', key: `line:${key}`, round: data.meta?.round ?? data.delta?.round ?? 1, path: file.path, line: oldSide ? oldNo : newNo, side: oldSide ? 'old' : 'new', removed: type === 'del', snippet: text,
    ambiguous: file.hunks.flatMap(h => h.rows).filter(row => row[oldSide ? 1 : 2] != null && row[3] === text).length > 1,
    context: hit ? `goal "${hit.intent.title}" › change "${hit.change.title}"` : undefined,
  };
}

// ---------- shared pieces ----------

function commentHtml(c, anchor = true) {
  const kind = !anchor && c.kind === 'change' && c.target?.type === 'finding' ? 'Fix requested' : KIND_LABEL[c.kind] ?? KIND_LABEL.note;
  const state = commentStatus(c);
  const composing = ui.composer?.parentId === c.id && ui.composer.inDrawer === !anchor;
  const replies = c.replies.map((r) => {
    // The agent's answer is the agent talking to the reviewer: in full at both depths, never filtered.
    if (r.author !== 'reviewer') return `<div class="reply"><span class="who">Agent</span>${isPlain() ? `<div data-words>${md(r.text)}</div>` : md(r.text)}</div>`;
    if (composing && ui.composer.editId === r.id) return '';
    const attrs = `data-id="${esc(c.id)}" data-reply-id="${esc(r.id)}"`;
    return `<div class="reply reviewer"><div class="comment-head"><span class="who">You</span><span class="state">${commentStatus(r)}</span>
      ${r.sentAt || review.finishedAt ? '' : `<span class="comment-actions"><button type="button" class="link" data-act="reply-edit" ${attrs}>Edit</button>
        <button type="button" class="link" data-act="reply-delete" ${attrs}>Delete</button></span>`}</div>${esc(r.text).replace(/\n/g, '<br>')}</div>`;
  }).join('');
  const followUp = composing ? composerHtml() : c.sentAt && (!review.finishedAt || !isStatic)
    ? `<button type="button" class="link thread-reply" data-act="comment-reply" data-id="${esc(c.id)}" data-fk="reply-${esc(c.id)}">Reply</button>` : '';
  // Inline, a thread whose last word is the reviewer's says whether the agent has it and is waiting.
  const live = anchor && !isStatic && !review.finishedAt ? threadDelivery(c, ui.listening) : null;
  const liveLine = live ? `<p class="thread-live is-${live.state}"><span class="thread-live-dot" aria-hidden="true"></span>${esc(live.text)}${live.connect
    ? ` <button type="button" class="link quiet" data-act="drawer" data-fk="connect-${esc(c.id)}">How to connect</button>` : ''}</p>` : '';
  const actions = c.sentAt || review.finishedAt ? '' : `
    <span class="comment-actions">
      <button type="button" class="link" data-act="comment-edit" data-id="${esc(c.id)}">Edit</button>
      <button type="button" class="link" data-act="comment-delete" data-id="${esc(c.id)}">Delete</button>
    </span>`;
  return `<div class="comment kind-${COMMENT_KINDS.includes(c.kind) ? c.kind : 'note'}"${anchor ? ` id="comment-${esc(c.id)}"` : ''}>
    <div class="comment-head"><span class="kind">${kind}</span>${state && !live ? `<span class="state">${state}</span>` : ''}${actions}</div>
    <div class="comment-text">${esc(c.text).replace(/\n/g, '<br>')}</div>${liveCommentHtml(c.target)}${replies}${liveLine}${followUp}
  </div>`;
}

function liveCommentHtml(target) {
  const lines = liveCommentLines(target);
  return lines.length ? `<p class="hint">${lines.map(esc).join('<br>')}</p>` : '';
}

function composerHtml() {
  const c = ui.composer;
  if (review.finishedAt && !(c.parentId && c.reopen)) return `<p>The review has finished. Copy your unsaved comment below.</p>
    <textarea readonly aria-label="Unsaved comment" data-fk="composer-text">${esc(c.text)}</textarea>
    <button type="button" class="btn" data-act="composer-cancel">Discard draft</button>`;
  if (c.parentId) return `<form class="composer" data-act="composer"${composerSave || finishing ? ' inert aria-busy="true"' : ''}>
    <textarea name="text" rows="3" placeholder="Reply to the agent…" aria-label="Reply to the agent" data-fk="composer-text">${esc(c.text)}</textarea>
    <div class="composer-actions"><button type="submit" class="btn primary">${c.editId ? 'Save reply' : isStatic ? 'Add reply' : 'Send reply'}</button>
      ${!c.editId && !isStatic && !review.finishedAt ? '<button type="button" class="btn" data-act="reply-draft">Save draft</button>' : ''}
      <button type="button" class="btn" data-act="composer-cancel">Cancel</button>${review.finishedAt && c.reopen ? '<span class="hint">Sending reopens this review.</span>' : ''}</div></form>`;
  const kinds = Object.entries(KIND_LABEL).map(([kind, label]) => `
    <label class="seg${c.kind === kind ? ' on' : ''}"><input type="radio" name="kind" value="${kind}"${c.kind === kind ? ' checked' : ''}>${label}</label>`).join('');
  const hint = { change: 'What should the agent change?', question: 'What do you want explained?', note: 'What should the agent know?' }[c.kind];
  return `<form class="composer" data-act="composer"${composerSave || finishing ? ' inert aria-busy="true"' : ''}>
    <div class="segs" role="radiogroup" aria-label="Kind of comment">${kinds}</div>
    <textarea name="text" rows="3" placeholder="${hint}" aria-label="Comment" data-fk="composer-text">${esc(c.text)}</textarea>
    ${liveCommentHtml(c.target)}
    <div class="composer-actions">
      <button type="submit" class="btn primary">${c.editId ? 'Save comment' : 'Add comment'}</button>
      <button type="button" class="btn" data-act="composer-cancel">Cancel</button>
      <span class="hint">${isStatic ? 'Kept in this browser until you copy the comments.' : 'Stays a draft until you send it.'}</span>
    </div>
  </form>`;
}

// Comments on a target, plus the composer when it is open there.
function lineMatchesView(target) {
  const row = typeof target.key === 'string' && target.key.startsWith('line:') && asRow(target.key.slice(5));
  if (!row || target.detached) return false;
  const file = data.files[row.file];
  const entry = file.hunks[row.hunk].rows[row.row];
  return target.path === file.path && entry[target.side === 'old' ? 1 : 2] === target.line && entry[3] === target.snippet;
}

function thread(key, side) {
  const matches = target => target?.key === key && (target.type !== 'line' ||
    (lineMatchesView(target) && (!side || (side === 'before') === (target.side === 'old'))));
  const list = review.comments.filter(c => matches(c.target) && ui.composer?.editId !== c.id);
  const open = ui.composer && !ui.composer.parentId && !ui.composer.inDrawer && matches(ui.composer.target);
  if (!list.length && !open) return '';
  return `<div class="thread">${list.map((c) => commentHtml(c)).join('')}${open ? composerHtml() : ''}</div>`;
}

function commentButton(target, label = 'Comment') {
  if (review.finishedAt) return '';
  return `<button type="button" class="link quiet" data-act="comment" data-key="${esc(reg(target))}" data-fk="cb-${esc(target.key)}">${label}</button>`;
}

// ---------- the atoms Summary and Architecture share (pure parts in presentation.js) ----------

// "+2,080 −1,950" for the eye, "2,080 lines added, 1,950 removed" for a screen reader.
// A zero side is left out ("+843", "−120"); with nothing on either side it reads "+0".
const linesWords = (additions, deletions) => !deletions ? `${formatNumber(additions)} ${additions === 1 ? 'line' : 'lines'} added`
  : !additions ? `${formatNumber(deletions)} ${deletions === 1 ? 'line' : 'lines'} removed` : `${formatNumber(additions)} ${additions === 1 ? 'line' : 'lines'} added, ${formatNumber(deletions)} removed`;
const linesDelta = (additions, deletions, num = formatNumber) => `<span class="lines-delta" aria-hidden="true">${[additions || !deletions ? `<span class="plus">+${num(additions)}</span>` : '', deletions ? `<span class="minus">−${num(deletions)}</span>` : ''].filter(Boolean).join(' ')}</span><span class="visually-hidden">${linesWords(additions, deletions)}</span>`;

// The change meter: "12 files · +2,080 −1,950" over a bar as long as the change against the
// largest sibling's, green then red. `lead` goes first (a status chip), `unit` after the numbers.
function meterHtml(additions, deletions, largest, { files = null, bar = true, unit = '', lead = '', short = false, title = true } = {}) {
  const m = meterBar(additions, deletions, largest);
  const words = linesWords(additions, deletions);
  const count = files != null ? `<span class="meter-files">${formatNumber(files)} ${files === 1 ? 'file' : 'files'}</span><span class="meter-sep" aria-hidden="true">·</span>` : '';
  const text = `${lead}${count}${linesDelta(additions, deletions, short ? formatShort : formatNumber)}${unit ? `<span aria-hidden="true">${unit}</span>` : ''}`;
  const track = bar && m.total ? `<span class="meter-track" aria-hidden="true"><span class="meter-bar" style="width:${(m.width * 100).toFixed(1)}%">${additions ? `<span class="meter-add" style="flex-grow:${additions}"></span>` : ''}${deletions ? `<span class="meter-del" style="flex-grow:${deletions}"></span>` : ''}</span></span>` : '';
  return `<span class="meter"${title ? ` title="${esc(words)}"` : ''}><span class="meter-text">${text}</span>${track}</span>`;
}
// A meter's place when there is nothing to count: the same line, holding words or a chip.
const meterNote = (inner) => `<span class="meter"><span class="meter-text">${inner}</span></span>`;

// The status chip: New, Changed, Removed; for files New file, Changed, Deleted, Renamed.
// Unchanged things get none. The status only ever picks from these fixed words and classes.
const CHIP_WORDS = { added: 'New', changed: 'Changed', removed: 'Removed' };
const FILE_CHIP_WORDS = { added: 'New file', changed: 'Changed', removed: 'Deleted', renamed: 'Renamed' };
const chipWords = (status, file = false) => { const words = file ? FILE_CHIP_WORDS : CHIP_WORDS; return Object.hasOwn(words, status) ? words[status] : ''; };
function chipHtml(status, file = null) {
  const label = chipWords(status, Boolean(file));
  if (!label) return '';
  const from = file && status === 'renamed' && file.oldPath ? ` title="${esc(`Renamed from ${file.oldPath}`)}"` : '';
  return `<span class="chip chip-${statusClass(status)}"${from}>${label}</span>`;
}

// Files by kind as one thin bar of neutral steps of ink (kinds from fileKinds()).
const kindsBarHtml = (kinds) => `<span class="kinds-bar" aria-hidden="true">${kinds.map((k) => `<span class="kind-${k.kind}" style="flex-grow:${k.files}"></span>`).join('')}</span>`;

function severityTag(severity, text = SEVERITY_LABEL[severity]) {
  return `<span class="severity severity-${severity}">${esc(text)}</span>`;
}

// The loudest mark on the map: the worst open finding inside a box, and how many there are.
function findingFlag(node, fk = node.id) {
  const live = liveFindings(node);
  if (!live.length) return '';
  const worst = ['high', 'medium', 'low'].find((s) => live.some((f) => f.severity === s));
  const f = live.find((x) => x.severity === worst);
  const label = esc(`${plural(live.length, 'problem')}, worst ${worst}: ${findingLabel(f)}`);
  return `<a class="finding-flag" href="${findingHref(f)}" title="${label}" aria-label="${label}" data-fk="flag-${esc(fk)}">${findingSeverity(f, live.length > 1 ? `${SEVERITY_LABEL[worst]} and ${live.length - 1} more` : SEVERITY_LABEL[worst])}</a>`;
}

const disputed = (f) => verdictStatus(f) === 'disputed';
const findingLabel = (f) => `${disputed(f) ? 'Disputed: ' : ''}${f.title}`;
const findingSeverity = (f, text = SEVERITY_LABEL[f.severity]) => severityTag(f.severity, text);
const plainFindingTitle = (f) => plainText(f.title) || 'Problem';
const plainFindingLabel = (f) => `${disputed(f) ? 'Disputed: ' : ''}${plainFindingTitle(f)}`;

function disputeHtml(dispute) {
  if (!dispute) return '';
  // Plain shows what the second agent wrote, whole (marked when technical); a capture it names
  // by its id is called what it is.
  const shown = isPlain() ? plainField(String(dispute.note ?? '').replace(/(?<![\w.-])([\w.-]+)\s+(desktop|phone)\s+capture\b/gi,
    (match, id, device) => stopById(id)?.exhibit.kind === 'shots' ? `${device} screenshot` : match)) : dispute.note ? wordText(dispute.note) : '';
  return `<div class="verdict-lead"><strong>${esc(dispute.sentence)}</strong>${shown ? ` ${shown}` : ''}</div>`;
}
function disclosureButton(id, label, kind, open, { rowStop = null } = {}) {
  return `<button type="button" class="disclosure" data-disclosure="${esc(kind)}" data-fk="${esc(id)}"${rowStop ? ` data-row-stop="${esc(rowStop)}"` : ''} aria-expanded="${open}" aria-controls="disclose-${esc(id)}"><span>${label}</span></button>`;
}
function detailsHtml(id, label, body, css = '', { kind = id, initial = false, rowStop = null } = {}) {
  const open = ui.disclosures.open(kind, initial);
  return `<div class="reading-details ${css}">${disclosureButton(id, label, kind, open, { rowStop })}<div class="disclosure-body" id="disclose-${esc(id)}"${open ? '' : ' hidden'}>${body}</div></div>`;
}
function setDisclosure(button, open, remember = true) {
  const { disclosure } = button.dataset;
  const panel = document.getElementById(button.getAttribute('aria-controls'));
  if (!panel) return;
  if (remember) ui.disclosures.set(disclosure, open);
  button.setAttribute('aria-expanded', open);
  panel.hidden = !open;
}
function afterDisclosures(root = app) {
  positionStoryImages();
  positionShots();
  mountVisibleDemos();
  for (const el of app.querySelectorAll('.demo-player')) if (el.getClientRects().length) demoResize.get(el)?.();
  positionDiagrams();
  refreshWords(root);
  // A diff table just revealed needs its one keyboard stop.
  lineStops(root);
}
function mountVisibleDemos() {
  for (const el of app.querySelectorAll('[data-demo-stop]')) {
    if (!el.dataset.mounted && el.getClientRects().length) {
      el.dataset.mounted = 'true';
      mountDemo(el, stopById(el.dataset.demoStop), { compact: el.hasAttribute('data-compact') });
    }
  }
}
function toggleDisclosures(root) {
  if (!root) return;
  const buttons = () => [...root.querySelectorAll('[data-disclosure]')];
  const visible = buttons().filter((el) => el.getClientRects().length);
  const closed = (el) => el.getAttribute('aria-expanded') === 'false' && el.getClientRects().length;
  const focused = document.activeElement;
  if (visible.some(closed)) {
    // Opening a group can reveal another disclosure or mount a recording for the first time.
    const opened = new Set();
    for (let pending = buttons().filter(closed); pending.length; pending = buttons().filter((el) => closed(el) && !opened.has(el.dataset.fk))) {
      for (const button of pending) { opened.add(button.dataset.fk); setDisclosure(button, true); }
      afterDisclosures(root.closest('dialog') ?? app);
    }
  } else {
    for (const button of buttons()) if (button.getAttribute('aria-expanded') === 'true') setDisclosure(button, false);
    afterDisclosures(root.closest('dialog') ?? app);
  }
  if (focused?.closest('[hidden]')) {
    const owner = buttons().find((el) => el.getClientRects().length && document.getElementById(el.getAttribute('aria-controls'))?.contains(focused));
    owner?.focus({ preventScroll: true });
  }
}
// The trust facts as a row of quiet chips: proof, tests, the second agent. The amber one,
// "Code claim only", marks a problem nothing recorded shows and no second agent confirmed.
const READER_TITLE = 'The second agent is another AI agent, started separately from the one that wrote the change, that checks its claims against the code and the recordings.';
function trustChipsHtml(chips) {
  return `<ul class="trust-chips" aria-label="How well this is backed">${chips.map((c) => `<li class="trust-chip tone-${c.tone}"${c.kind === 'reader' ? ` title="${esc(READER_TITLE)}"` : ''}>${c.tone === 'caution' ? '<span class="trust-chip-mark" aria-hidden="true">!</span>' : ''}${esc(c.text)}</li>`).join('')}</ul>`;
}
function trustHtml(f, rows, capture, place) {
  const tests = rows.map((r) => r.tested);
  const t = trustStatement({ capture, note: f.verified, claim: f, tests, place, checked: secondReadingDone(data.secondReading, data.findings) });
  const words = `<strong>${t.lead}</strong> ${t.tail}${t.second ? ` ${esc(t.second)}` : ''}${t.tests ? ` ${t.tests}` : ''}`;
  const authorNote = !isPlain() && f.verified ? md(f.verified) : '';
  // A note on an earlier wording says so: it is what the second agent found then, not now.
  const readerNote = !t.dispute && verdictRecord(f)?.note ? `<p>${authoredProse(verdictRecord(f).note)}</p>` : '';
  const notes = isPlain() ? readerNote
    : (authorNote ? `<h3>How the agent checked</h3>${authorNote}` : '') + (readerNote ? `<h3>Second agent’s note${earlierVerdict(f) ? ' on an earlier wording' : ''}</h3>${readerNote}` : '');
  const chips = trustChipsHtml(trustChips({ capture, claim: f, tests }));
  const text = `<p class="trust"><span class="trust-sentence">${words}</span></p>`;
  return {
    dispute: disputeHtml(t.dispute),
    chips, text,
    sentence: `<div class="trust-block">${chips}${text}</div>`,
    note: notes ? `<div class="prose check-note" data-words>${notes}</div>` : '',
  };
}

function rowsHtml(f, h, from, to, anchor = null) {
  const file = data.files[f];
  const rows = file.hunks[h].rows;
  const diffs = typeof hunkInlineDiffs === 'function' ? hunkInlineDiffs(rows) : null;
  let out = '';
  for (let r = from; r <= to; r++) {
    const [type, oldNo, newNo, text] = rows[r];
    const key = `${f}:${h}:${r}`;
    const sign = type === 'add' ? '+' : type === 'del' ? '−' : '';
    const lineNo = type === 'del' ? oldNo : newNo;
    const old = type === 'del';
    const path = ui.route.map ? archRowHref(key) : ui.route.file != null ? peekHref(f, `row:${key}`) : stepHref(ui.route.id, `row:${key}`);
    const permalink = `<a class="line-link" href="${path}" tabindex="-1" data-fk="line-${key}" aria-label="${esc(`${old ? 'Old line' : 'Line'} ${lineNo} in ${file.path}`)}">${lineNo}</a>`;
    const marked = anchor === key;
    out += `<tr class="${type}${marked ? ' review-anchor' : ''}" data-row="${key}"${marked ? ' aria-current="location"' : ''}>
      <td class="ln old">${old ? permalink : oldNo ?? ''}</td><td class="ln new">${old ? newNo ?? '' : permalink}</td><td class="sign">${sign}</td>
      <td class="code">${highlightLine(text, file.lang, diffs?.get(r)) || ' '}</td></tr>`;
    out += lineAnnotations(key, marked, 4);
  }
  return out;
}

// A diff renders one control per line, its number. A single comment button follows the pointer,
// a tap or keyboard focus to the line, so twenty rows never carry twenty idle buttons. Keyboard
// users reach each table through one line number (a roving tab stop), move with ↑ / ↓, and Tab
// to the button, or press C.
function lineAddFor(row) {
  if (!row?.dataset?.row || review.finishedAt || !row.closest('table.diff')) return null;
  const cell = row.querySelector(':scope > .source-gutter') ?? row.querySelector(':scope > td.code');
  if (!cell) return null;
  let button = app.querySelector('button.line-add');
  if (!button) {
    button = document.createElement('button');
    Object.assign(button, { type: 'button', className: 'line-add', title: 'Comment on this line', textContent: '+' });
    button.dataset.act = 'line-comment';
  }
  if (button.parentElement !== cell) cell.prepend(button);
  const n = row.querySelector('.line-link')?.textContent.trim() ?? '';
  button.setAttribute('aria-label', `Comment on ${row.dataset.side === 'before' ? 'original ' : ''}line ${n}`);
  button.dataset.fk = `line-add-${row.dataset.row}`;
  return button;
}
function lineStops(root = app) {
  for (const table of root.querySelectorAll('table.diff')) {
    const links = [...table.querySelectorAll('tr[data-row] .line-link')].filter((link) => link.getClientRects().length);
    if (!links.length || links.some((link) => link.tabIndex === 0)) continue;
    (table.querySelector('tr.review-anchor .line-link') ?? links[0]).tabIndex = 0;
  }
}
function moveLineFocus(link, direction) {
  const links = [...link.closest('table.diff').querySelectorAll('tr[data-row] .line-link')].filter((el) => el.getClientRects().length);
  const next = links[links.indexOf(link) + direction];
  if (!next) return false;
  link.tabIndex = -1;
  next.tabIndex = 0;
  next.focus({ preventScroll: true });
  next.closest('tr').scrollIntoView({ block: 'nearest' });
  return true;
}
function lineAnnotations(key, marked, cols, side) {
  const flags = findingsAt(key).filter((f) => !(marked && ui.route.id === findingStepId(f.id))).map((finding) => `<a class="code-finding${review.dismissed[finding.id] ? ' dismissed' : ''}" href="${findingHref(finding)}">${findingSeverity(finding)}<span>${mdInline(finding.title)}</span> ›</a>`).join('');
  const comments = thread(`line:${key}`, side);
  return `${flags ? `<tr class="finding-marker"><td colspan="${cols}">${flags}</td></tr>` : ''}${comments ? `<tr class="aside"><td colspan="${cols}"><div class="aside-box">${comments}</div></td></tr>` : ''}`;
}

// A new file has no old line numbers and a deleted file no new ones: drop the empty column.
function sideClass(rows) {
  if (rows.every((r) => r[1] === null)) return ' no-old';
  if (rows.every((r) => r[2] === null)) return ' no-new';
  return '';
}

function tableHtml(f, h, from, to, anchor = null) {
  const rows = data.files[f].hunks[h].rows.slice(from, to + 1);
  return `<div class="code-scroll"${anchor && asRow(anchor)?.hunk === h ? ' tabindex="0" role="region" aria-label="Diff around the marked line"' : ''}><table class="diff${data.files[f].status === 'added' ? ' new-file' : ''}${sideClass(rows)}"><tbody>${rowsHtml(f, h, from, to, anchor)}</tbody></table></div>`;
}

function rangeOf(run) {
  const file = data.files[run.file];
  const rows = file.hunks[run.hunk].rows.slice(run.from, run.to + 1);
  const side = file.status === 'deleted' ? 1 : 2;
  const nums = rows.map((r) => r[side]).filter((n) => n !== null);
  return nums.length ? (nums[0] === nums[nums.length - 1] ? `${nums[0]}` : `${nums[0]}–${nums[nums.length - 1]}`) : 'removed';
}

// The pieces of one file a change shows, in one box; skipped lines are a quiet gap.
// `path: false` when the pane's heading already names the file (its link opens the peek). More
// than three ranges read as the first three and "+N more", the full list in the title.
function excerptHtml(runs, anchor = null, { focus = false, path = true } = {}) {
  const group = Array.isArray(runs) ? runs : [runs];
  const file = data.files[group[0].file];
  const ranges = group.map(rangeOf);
  const numbers = ranges.filter((r) => r !== 'removed');
  const removed = numbers.length < ranges.length ? ' and removed lines' : '';
  const word = numbers.length === 1 && !numbers[0].includes('–') ? 'line' : 'lines';
  const listed = numbers.length > 3 ? `${numbers.slice(0, 3).join(', ')} · +${numbers.length - 3} more` : numbers.join(', ');
  const range = numbers.length ? `${word} ${listed}${removed}` : 'removed lines';
  const rangeTitle = numbers.length > 3 ? ` title="${esc(`Lines ${numbers.join(', ')}${removed}`)}"` : '';
  const tag = file.status === 'added' ? 'new file' : file.status === 'deleted' ? 'deleted file' : file.status === 'renamed' ? `renamed from ${file.oldPath}` : '';
  const runTable = (run) => (typeof diffRunHtml === 'function' ? diffRunHtml(run.file, run.hunk, run.from, run.to, anchor, { focus }) : tableHtml(run.file, run.hunk, run.from, run.to, anchor));
  return `<div class="excerpt">
    <div class="excerpt-head">${path ? `<a class="path" href="${peekHref(group[0].file)}" data-act="peek" aria-label="${esc(`Peek at file ${file.path}`)}">${esc(file.path)}</a>` : ''}<span class="range"${rangeTitle}>${range}</span>${tag ? `<span class="tag">${esc(tag)}</span>` : ''}</div>
    ${group.map(runTable).join('<div class="excerpt-gap"><span aria-hidden="true">⋯</span><span class="visually-hidden">Lines skipped</span></div>')}
  </div>`;
}

// Consecutive excerpts of the same file become one box.
function byFile(runs) {
  const groups = [];
  for (const run of runs) {
    const last = groups[groups.length - 1];
    if (last && last[0].file === run.file) last.push(run); else groups.push([run]);
  }
  return groups;
}

function commentDelivery() {
  if (ui.listening) return '<p class="hint" role="status">Agent ready for comments.</p>';
  const ask = `Run \`patchtour wait ${data.meta.sessionDir}\` and act on the comments. Keep running it until the review is finished.`;
  return `<p class="hint">Your agent isn't checking for comments. Sent comments wait until it does.</p>
    <button type="button" class="btn small" data-act="copy-listen" data-fk="drawer-copy-listen" data-text="${esc(ask)}">Copy instruction for the agent</button>`;
}

function unopenedFiles() {
  const changes = data.intents.flatMap((x) => x.changes.filter((c) => !c.mechanical));
  // A file was opened once any part's lines in it were read, the same records the file list marks.
  const seen = new Set(changes.flatMap((c) => c.files.filter((file) => fileRead(c.key, file))));
  const files = new Set(changes.flatMap((c) => c.files).filter((file) => !seen.has(file)));
  return files.size ? detailsHtml('unopened-files', `Not opened yet: ${plural(files.size, 'file')}`, `<ul>${[...files].map((i) => `<li><a href="${peekHref(i)}" data-act="follow-comment">${esc(data.files[i].path)}</a></li>`).join('')}</ul>`) : '';
}

const readerDiagnostic = (text) => text.replace(/\bintents?\b/g, (word) => word.endsWith('s') ? 'goals' : 'goal').replace(/\bmechanical\b/g, 'routine edits');
function problemsHtml() {
  const errors = data.problems.errors;
  if (!errors.length) return '';
  const uncovered = data.uncovered.map((u) => `<div class="excerpt"><div class="excerpt-head"><span class="path">${esc(u.ref)}</span></div>${tableHtml(u.file, u.hunk, u.from, u.to)}</div>`).join('');
  return `<section class="problems"><h2>This map is incomplete</h2>
    <p>${plural(errors.length, 'problem')} found. ${data.uncovered.length ? 'The lines below are not explained by any change.' : ''}</p>
    <ul>${errors.filter((e) => e.where !== 'coverage').slice(0, 12).map((e) => `<li><span class="mono">${esc(readerDiagnostic(e.where))}</span> ${esc(readerDiagnostic(e.message))}</li>`).join('')}</ul>${uncovered}</section>`;
}

const seconds = (ms) => (ms < 1000 ? `${(ms / 1000).toFixed(2).replace(/0$/, '')} s` : `${(ms / 1000).toFixed(1)} s`);
const SIDE_NAME = { before: 'Before', after: 'Now' };

// Long output on a nonzero exit shows the first and last lines, with the middle folded.
const FOLD_HEAD = 4;
const FOLD_TAIL = 12;

// Why a side that printed something shows none of its lines in Plain. Each sentence says what
// is true, and "Show what was printed" sits right below whenever a printed line is hidden.
function plainRunEmpty(x, other, otherName = 'the other version') {
  if (!x || x.missing) return 'Not recorded separately.';
  if (!x.output) return 'Nothing was printed.';
  if (x.output === other?.output) return 'The same lines were printed.';
  if (blankOnly(x)) return lineDiff(outputLines(x), outputLines(other)).before.size ? 'Only blank lines were printed.' : `Nothing different from ${otherName}.`;
  const lines = outputLines(x), own = [...lineDiff(lines, outputLines(other)).before].map((i) => lines[i]).filter((l) => l.trim());
  if (own.some((l) => /^Traceback\b/.test(l))) return 'Only a technical error was printed.';
  return own.length ? 'Only technical lines were printed.' : `Nothing different from ${otherName}.`;
}
// A printed line keeps its blanks: spaces and tabs at either end show as shaded room, so
// "   : 1" visibly has nothing before the colon, and an empty line shows as an empty box.
function printedLineHtml(line) {
  const body = line.trim(), lead = line.slice(0, line.length - line.trimStart().length);
  const tail = body ? line.slice(line.trimEnd().length) : '';
  const blank = (b, empty = false) => {
    const said = blankLabel(b);
    return b || empty ? `<span class="printed-blank${b ? '' : ' is-empty'}" role="img" aria-label="${said}" title="${said}">${esc(b)}</span>` : '';
  };
  return blank(lead, !line) + esc(body) + blank(tail);
}
// A single recording can print a flat list of measurements. Keep mixed output and
// two-sided comparisons verbatim, where even a change in indentation can matter.
function runMeasurementsHtml(lines) {
  if (lines.length < 2) return '';
  const rows = lines.map((line) => /^([ \t]*)([A-Za-z][\w -]*?):[ \t]*(-?\d+(?:\.\d+)?(?:[ \t]?(?:ms|µs|s|%))?)$/.exec(line));
  if (!rows.every((row) => row && row[1] === rows[0][1])) return '';
  return `<dl class="run-measurements">${rows.map(([, , label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`;
}
function printedHtml(m, s, large) {
  const printed = DEMO_SIDES.filter((k) => outputLines(m[k]).length).map((k) => `<section class="plain-printed"><h4>What was printed (${SIDE_NAME[k]})</h4><pre tabindex="0" aria-label="${esc(`What the ${k === 'before' ? 'old' : 'new'} version printed`)}">${outputLines(m[k]).map((l) => esc(l)).join('\n')}</pre></section>`).join('');
  if (!printed) return '';
  return large ? `<div class="plain-printed-list">${printed}</div>` : detailsHtml(`printed-${s.id}`, 'Show what was printed', `<div class="plain-printed-list">${printed}</div>`, 'plain-printed-details', { kind: 'run-printed' });
}

function plainTallyHtml(m, tally, s, large = false) {
  const side = (k, label = SIDE_NAME[k]) => `<section class="plain-tally-side${k === 'after' && tally.failed ? ' is-failed' : ''}"><h3>${label}</h3><p>${esc(tally[k])}</p></section>`;
  // A check new in this change has no Before to compare: one line says so, not an empty half.
  if (!m.before && m.after) return `<div class="plain-run plain-tally is-new">${side('after', `${SIDE_NAME.after} · a new check`)}</div>${printedHtml(m, s, large)}`;
  return `<div class="plain-run plain-tally">${side('before')}${side('after')}</div>${printedHtml(m, s, large)}`;
}
// The same command on both sides: the command once, then what each side printed.
function runHtml(s, large = false, compact = false) {
  const m = data.media[s.exhibit.id];
  if (!m) return '<p class="muted">This recording is missing.</p>';
  if (isPlain()) {
    // A test run reads as one sentence per side; what was printed stays one click away.
    const tally = plainRunTally(m);
    if (tally) return plainTallyHtml(m, tally, s, large);
    const reduced = plainRun(m);
    // Each side lists its lines in the order of the compared rows, so Before and Now show the
    // same cases and measures; a line both versions printed shows quietly, as context.
    const sideLines = (k) => reduced.rows ? reduced.rows.filter((r) => r[k] !== null).map((r) => ({ text: r[k], same: Boolean(r.same) })) : reduced[k].map((text) => ({ text, same: false }));
    // Whatever Plain leaves out of what was printed stays one click away, as for a test run:
    // counted line by line, so a line printed twice and shown once still counts as left out.
    const hidden = DEMO_SIDES.some((k) => {
      const blanks = blankOnly(m[k]), left = new Map();
      for (const { text } of sideLines(k)) left.set(text, (left.get(text) ?? 0) + 1);
      const take = (l) => (left.get(l) ?? 0) > 0 && left.set(l, left.get(l) - 1);
      return outputLines(m[k]).some((l) => (blanks || l.trim()) && !take(l) && !take(withoutTiming(l)));
    });
    const recorded = DEMO_SIDES.filter((side) => m[side] && !m[side].missing);
    const measurements = recorded.length === 1 && runMeasurementsHtml(reduced[recorded[0]]);
    const printed = hidden || measurements ? printedHtml(m, s, large) : '';
    if (m.before && m.after && m.before.output === m.after.output && !failedSide(m.before) && !failedSide(m.after)) return `<p class="muted">Both versions printed the same thing.</p>${printed}`;
    return `<div class="plain-run run-recording">${DEMO_SIDES.map((side) => {
      const lines = sideLines(side), other = side === 'before' ? 'after' : 'before';
      const empty = plainRunEmpty(m[side], m[other], SIDE_NAME[other]);
      if (!m[side] || m[side].missing) return `<section class="run-unrecorded"><h3>${SIDE_NAME[side]}</h3><p>${empty}</p></section>`;
      // The recorded exit wins over what was printed: a failed side says so first.
      const status = plainRunStatus(m[side]);
      const content = measurements || (lines.length ? lines.map((l) => l.same
        ? `<p class="printed-line is-same" title="Both versions printed this line"><span class="visually-hidden">Unchanged: </span>${printedLineHtml(l.text)}</p>`
        : `<p class="printed-line">${printedLineHtml(l.text)}</p>`).join('') : `<p class="muted">${empty}</p>`);
      return `<section${status ? ' class="is-failed"' : ''}><h3>${SIDE_NAME[side]}</h3>${status ? `<p class="plain-run-status">${status}</p>` : ''}${content}</section>`;
    }).join('')}</div>${printed}`;
  }
  const lines = outputLines;
  const both = m.before && m.after;
  let only = both ? lineDiff(lines(m.before), lines(m.after)) : { before: new Set(), after: new Set() };
  // Marks help only where the two sides share something; two unrelated outputs stay unmarked.
  const shared = lines(m.before).filter((l, i) => l.trim() && !only.before.has(i)).length;
  const unrelated = both && !shared;
  if (unrelated) only = { before: new Set(), after: new Set() };
  const differs = only.before.size + only.after.size;
  const pane = (side) => {
    const x = m[side];
    const name = SIDE_NAME[side];
    if (!x) {
      return `<section class="term term-none" aria-label="${name}: not run">
        <header class="term-head"><span class="term-side">${name}</span></header>
        <p class="term-empty">Not run on this side: the run was captured on the ${side === 'before' ? 'new' : 'old'} code only.</p></section>`;
    }
    const status = terminalStatus(x, m);
    const marks = only[side];
    const all = lines(x);
    const key = `${m.id}:${side}`;
    const failed = failedSide(x);
    const fold = !large && failed && all.length > FOLD_HEAD + FOLD_TAIL + 3 && !ui.unfold.has(key);
    const line = (l, i) => `<span class="tl${marks.has(i) ? ` tl-diff tl-${side}` : ''}">${esc(l) || ' '}</span>`;
    const hidden = all.length - FOLD_HEAD - FOLD_TAIL;
    const preview = [...marks].slice(-2);
    const body = compact ? (preview.length ? preview.map((i) => line(all[i], i)).join('') : all.slice(-2).map((l) => line(l, -1)).join('')) : fold
      ? `${all.slice(0, FOLD_HEAD).map(line).join('')}<button type="button" class="tl tl-fold" data-act="unfold" data-key="${esc(key)}" aria-label="${esc(`Show the ${hidden} folded lines`)}" data-fk="fold-${esc(key)}">… ${hidden} lines …</button>${all.slice(-FOLD_TAIL).map((l, i) => line(l, all.length - FOLD_TAIL + i)).join('')}`
      : all.map(line).join('');
    return `<section class="term" aria-label="${esc(`${name}: ${status}, ${seconds(x.ms)}`)}">
      <header class="term-head"><span class="term-side">${name}</span><span class="term-exit">${esc(status)}</span><span class="term-time">${seconds(x.ms)}</span></header>
      <pre class="term-out${fold ? ' folded' : ''}" tabindex="0"${failed ? ' data-end' : ''} aria-label="${name} output, ${esc(plural(x.lines, 'line'))}${fold ? `, ${hidden} folded in the middle` : ''}"><span class="term-lines">${body || '<span class="tl term-quiet">(no output)</span>'}</span></pre>
      ${x.cut ? `<p class="term-cut">${esc(x.cut)} of ${esc(x.lines)} lines were cut in the middle</p>` : ''}
    </section>`;
  };
  const env = m.env ? Object.entries(m.env).map(([k, v]) => `${k}=${v}`).join(' ') : '';
  const where = [m.cwd ? `in ${esc(m.cwd)}` : '', env ? `with <span class="mono">${esc(env)}</span>` : ''].filter(Boolean).join(' · ');
  const legend = !both ? '' : unrelated ? 'The two outputs share no lines.' : differs ? 'Highlighted lines appear on one side only.' : 'Both sides printed the same.';
  return `<div class="run">
    <div class="run-cmd"><span class="run-prompt" aria-hidden="true">$</span><code>${esc(m.command)}</code></div>
    ${where ? `<p class="run-where">${where}</p>` : ''}
    <div class="run-panes${both ? '' : ` only-${m.before ? 'before' : 'after'}`}">${pane('before')}${pane('after')}</div>
    ${legend ? `<p class="run-legend">${legend}</p>` : ''}
  </div>`;
}

const shotLabel = (x) => x.variant ? x.variant[0].toUpperCase() + x.variant.slice(1) : 'Screenshot';

function shotOpen(m, side, s, label, prefix = '', key = s.id, offerLive = true) {
  return `<p class="picture-open">${prefix}<button type="button" class="link" data-act="shot-full" data-media="${esc(m.id)}" data-side="${side}" data-stop="${esc(s.id)}" data-fk="shot-${esc(key)}">${label}</button>${offerLive ? liveProofButton(s, m.id, `-${key}`) : ''}</p>`;
}
const largePictures = [];
function largeButton(spec, label = 'Show larger', key = null, ariaLabel = null) {
  const id = largePictures.push(spec) - 1;
  const button = `<button type="button" class="link" data-act="picture-full" data-id="${id}" data-fk="${key ?? `large-${id}`}"${ariaLabel ? ` aria-label="${esc(ariaLabel)}"` : ''}>${label}</button>`;
  return key ? button : `<p class="picture-open">${button}</p>`;
}
function showPictureLarge({ diagram, stop, graph, demoId, demoStart }) {
  const demo = stop?.exhibit.kind === 'demo', trace = demo && stop.exhibit.frames === 'text';
  const dlg = lightbox('picture-full', 'Picture');
  dlg.setAttribute('aria-label', demo ? `${trace ? 'Trace' : 'Demo'}: ${stop.title}` : 'Picture');
  const demoBody = trace ? `<p class="capture-say">${authoredProse(stop.say)}</p><div class="large-trace"></div>` : '<div></div>';
  dlg.innerHTML = `<div class="lightbox-head"><strong>${diagram?.caption ? authoredProse(diagram.caption) : authored(stop?.title || graph?.frame || 'Picture', 'Picture')}</strong><button type="button" class="btn small" data-lb="close">Close</button></div>
    <div class="lightbox-body"${demo ? '' : ' tabindex="0"'}>${demo ? demoBody : stop ? runHtml(stop, true) : diagram ? diagramHtml(diagram, true) : graphHtml(graph)}<div data-word-list></div></div>`;
  dlg.returnFocus = document.activeElement;
  dlg.showModal();
  if (demo) {
    const root = dlg.querySelector('.lightbox-body > div');
    mountDemo(root, stop, { large: true, preferred: demoId, start: demoStart });
    (trace ? dlg.querySelector('[data-lb="close"]') : root).focus();
    if (trace) root.addEventListener('toggle', (event) => { if (event.target.matches('details')) refreshWords(dlg); }, true);
  } else {
    drawGraphs(dlg, true);
    dlg.querySelector('[data-lb="close"]').focus();
  }
  refreshWords(dlg);
}
function lightbox(id, label) {
  let dlg = document.getElementById(id);
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = id;
    dlg.className = 'lightbox';
    dlg.setAttribute('aria-label', label);
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (event) => {
      const el = event.target.closest('[data-lb]');
      if (event.target === dlg || el?.dataset.lb === 'close') dlg.close();
      else if (el?.dataset.lb === 'side') showFull(el.dataset.media, el.dataset.side, el.dataset.stop || null);
      else if (event.target.closest('[data-disclosure]')) discloseClick(event, dlg);
      else if (event.target.closest('[data-act="transcript"], [data-act="live"]')) onAction(event);
      else if (event.target.closest('a, [data-act]')) { dlg.close(); onAction(event); }
    });
    dlg.addEventListener('close', () => {
      const key = dlg.returnFocus?.dataset.fk;
      const findOpener = () => dlg.returnFocus?.isConnected ? dlg.returnFocus : key && app.querySelector(`[data-fk="${CSS.escape(key)}"]`);
      const opener = findOpener();
      const inline = opener?.closest('.demo-player');
      if (dlg.querySelector('.demo-player')) {
        dlg.replaceChildren(); // closing a demo also stops its recordings
        if (inline) demoResume.get(inline)?.();
      }
      (findOpener() || inline?.querySelector('[data-demo-control="large"]'))?.focus();
    });
  }
  return dlg;
}
async function showTranscript(mediaId, side) {
  const src = data.media[mediaId]?.transcripts?.[side]?.src;
  if (isPlain() || !src) return;
  const title = `Full transcript: ${SIDE_NAME[side]}`;
  const dlg = lightbox('trace-transcript', title);
  dlg.setAttribute('aria-label', title);
  dlg.innerHTML = `<div class="lightbox-head"><strong>${title}</strong><button type="button" class="btn small" data-lb="close">Close</button></div>
    <div class="lightbox-body" tabindex="0" aria-label="${esc(title)}"><p role="status">Loading the transcript…</p><pre class="trace-lines" hidden></pre></div>`;
  const status = dlg.querySelector('[role="status"]'), output = dlg.querySelector('pre');
  dlg.returnFocus = document.activeElement;
  dlg.showModal();
  dlg.querySelector('[data-lb="close"]').focus();
  try {
    const response = await fetch(src);
    if (!response.ok) throw new Error('Transcript unavailable');
    output.textContent = (await response.text()) || '(No output was recorded.)';
    status.hidden = true;
    output.hidden = false;
  } catch {
    status.textContent = 'The full transcript could not be loaded.';
  }
}
function showFull(mediaId, side, stopId = null) {
  const m = data.media[mediaId];
  const x = m && m[side];
  if (!x) return;
  const dlg = lightbox('shot-full', 'Screenshot at full size');
  const other = side === 'before' ? 'after' : 'before';
  const boxes = stopId && ui.diff.has(stopId) && m.before && m.after ? (m.view?.diff || []) : [];
  const pct = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
  dlg.innerHTML = `<div class="lightbox-head">
      <strong>${SIDE_NAME[side]}</strong><span>${esc(shotLabel(m))}</span>
      ${stopId ? liveProofButton(stopById(stopId), m.id, '-large') : ''}
      ${m[other] ? `<button type="button" class="btn small" data-lb="side" data-media="${esc(mediaId)}" data-side="${other}" data-stop="${esc(stopId || '')}">Show ${SIDE_NAME[other]}</button>` : ''}
      <button type="button" class="btn small" data-lb="close">Close</button>
    </div>
    <div class="lightbox-body" tabindex="0"><span class="lightbox-shot"><img src="${esc(x.src)}" width="${esc(x.width)}" height="${esc(x.height)}" alt="${esc(`${SIDE_NAME[side]}, at full size`)}">${boxes.map((b) => `<span class="diff-box" style="left: ${pct(b.x, x.width)}; top: ${pct(b.y, x.height)}; width: ${pct(b.width, x.width)}; height: ${pct(b.height, x.height)}"></span>`).join('')}</span></div>`;
  if (!dlg.open) { dlg.returnFocus = document.activeElement; dlg.showModal(); }
  dlg.querySelector('[data-lb="close"]').focus();
}
const reviewerTarget = (t) => t.type === 'stop' ? describeTarget(t).replace(/^capture /, 'proof ') : describeTarget(t);
function prospectiveReview() {
  const c = ui.composer;
  if (!c?.text.trim()) return review;
  const edit = (items, draft, defaults = {}) => c.editId
    ? items.map(item => item.id === c.editId ? { ...item, ...draft } : item)
    : [...items, { ...defaults, ...draft }];
  const text = c.text.trim();
  const comments = c.parentId
    ? review.comments.map(item => item.id === c.parentId
      ? { ...item, replies: edit(item.replies, { author: 'reviewer', text }) } : item)
    : edit(review.comments, { kind: c.kind, text }, { replies: [] });
  return { ...review, comments };
}
function drawerFinishState(state = prospectiveReview()) {
  return finishState({ unsent: drafts(state).length, comments: state.comments.length + reviewerReplies(state).length, exported: isStatic });
}
// In Plain a comment on a line, a file or a change keeps its place as its heading, and says
// that following it opens Code, the only place it is shown.
const CODE_CUE = '<span class="code-cue"> · opens in the code</span>';
function plainCommentWhere(t) {
  if (!isPlain()) return null;
  if (t?.type === 'line') return `${esc(`${t.path}:${t.line}${lineSideLabel(t)}`)}${CODE_CUE}`;
  if (t?.type === 'file') return `${esc(t.path)}${CODE_CUE}`;
  if (t?.type === 'change') return `${esc(`Change: ${unmarked(t.label)}`)}${CODE_CUE}`;
  return null;
}
function drawerDecisionSummary(state) {
  ui.finishDecisions = finishDecisions(state);
  // Before finishing, the reviewer's outcome in one line, once there is anything to say.
  const decisions = reviewDecisions(data, state, ui.depth);
  const decisionSummary = decisionLine(decisions) || (ui.notice && decisions.goals ? 'no goal checked yet' : '');
  return [decisionSummary, ...queue().flatMap(s => {
    const part = partialDecision(s, review);
    return part ? [part + ': ' + (intentById(s.intent)?.title ?? s.title)] : [];
  })].filter(Boolean).join(' · ');
}
function refreshFinishSummary() {
  if (ui.drawer !== 'finish') return;
  const state = prospectiveReview();
  const finish = drawerFinishState(state);
  app.querySelector('.drawer-finish-lead').textContent = finish.sentence;
  app.querySelector('[data-fk="drawer-finish"]').textContent = finish.primary;
  const outcome = drawerDecisionSummary(state);
  const summary = app.querySelector('.drawer-decisions');
  summary.hidden = !outcome;
  summary.lastElementChild.textContent = outcome;
}
function drawerHtml() {
  if (!ui.drawer) return '';
  const list = review.comments;
  const draftCount = drafts().length;
  const where = c => {
    const url = commentHref(c);
    if (!url) return `<span class="where">${esc(reviewerTarget(c.target))}${c.target.detached ? '' : ' · Line unavailable'}</span><pre>${esc(c.target.snippet)}</pre>`;
    return `<a class="where" data-act="follow-comment" href="${url}">${plainCommentWhere(c.target) ?? esc(isPlain() ? plainText(c.target.label) || 'Comment on the change' : reviewerTarget(c.target))}</a>`;
  };
  const group = (title, items) => (items.length ? `<h3>${title}</h3>${items.map((c) => `
    <div class="drawer-item">${where(c)}${commentHtml(c, ui.route.drawerThread === c.id)}</div>`).join('')}` : '');
  const unopened = isPlain() ? '' : unopenedFiles();
  // "Finish review…" opens the drawer in its finish state: what will happen, then one button.
  const state = ui.drawer === 'finish' && !review.finishedAt && prospectiveReview();
  const finish = state && drawerFinishState(state);
  const finishDelivery = draftCount ? commentDelivery() : ui.listening ? '' : '<p class="hint">The agent will see this when it next checks.</p>';
  const hasUnsentInFinish = !isStatic && Boolean(draftCount || ui.composer?.text.trim());
  const finishedActions = isStatic ? ''
    : `<div class="drawer-finish-actions"><button type="button" class="btn" data-act="reopen" data-fk="drawer-reopen">Continue reviewing</button>${ui.listening && review.finishDeliveredAt ? '<button type="button" class="link quiet" data-act="finish-close" data-fk="drawer-finish-close">All done</button>' : ''}</div>`;
  const finishedDelivery = isStatic ? '' : !review.finishDeliveredAt ? finishDelivery
    : ui.listening ? '<p class="hint" role="status">Agent ready for follow-up. Reply to a comment or continue reviewing, or choose All done when finished.</p>' : '';
  const actions = finish
    ? `<div class="drawer-finish-actions"><button type="button" class="btn primary" data-act="finish" data-fk="drawer-finish">${esc(finish.primary)}</button>${hasUnsentInFinish ? '<button type="button" class="btn" data-act="send" data-fk="drawer-send">Send and keep reviewing</button>' : ''}<button type="button" class="link quiet" data-act="drawer" data-fk="drawer-keep">Keep reviewing</button></div>${isStatic ? '' : unopened + finishDelivery}`
    : review.finishedAt
    ? `<p class="done-note">You finished this review.</p>${finishedActions}${unopened}${finishedDelivery}`
    : isStatic
      ? `<button type="button" class="btn primary" data-act="copy-feedback" data-fk="drawer-finish">Copy comments for the agent</button><p class="hint">Paste it into your agent's prompt.</p>`
      : `<button type="button" class="btn" data-act="send" data-fk="drawer-send"${draftCount || ui.composer?.text.trim() ? '' : ' disabled'}>Send and keep reviewing</button>
         <button type="button" class="btn primary" data-act="finish-open" data-fk="drawer-finish-open">Finish review…</button>
         ${unopened}${commentDelivery()}`;
  const outcome = finish && drawerDecisionSummary(state);
  const intro = finish ? `<p class="drawer-finish-lead">${esc(finish.sentence)}</p><p class="drawer-decisions"${outcome ? '' : ' hidden'}><span class="drawer-decisions-label">Your decisions</span> <span>${esc(outcome)}</span></p>`
    : `<p class="drawer-intro">${isStatic ? 'Copy your comments into the coding agent’s prompt to send them.' : 'Your comments go to the coding agent, which answers here and makes the fixes you ask for.'}</p>`;
  return `<dialog class="drawer${finish && !list.length ? ' is-finishing-empty' : finish ? ' is-finishing' : ''}" aria-label="${finish ? 'Finish the review' : 'Comments'}">
    <div class="drawer-head"><h2>${finish ? finish.heading : commentsLabel()}</h2>${named('drawer', 'Close', '', 'drawer-close')}</div>
    <div class="drawer-body" data-scroll="drawer">
      ${intro}
      ${ui.notice ? `<p role="status">${esc(ui.notice)}</p>` : ''}
      ${ui.composer?.inDrawer && !ui.composer.parentId ? `<p class="where">Comment on ${esc(reviewerTarget(ui.composer.target))}</p>${composerHtml()}` : list.length || review.finishedAt || finish ? '' : `<div class="drawer-empty"><p>No comments yet.</p><button type="button" class="btn" data-act="comment-overall" data-fk="drawer-write">Write a comment on the whole change</button></div>`}
      ${!ui.composer && (list.length || finish) && !review.finishedAt ? `<p class="drawer-more"><button type="button" class="link" data-act="comment-overall" data-fk="drawer-write">${finish ? 'Add a comment on the whole change first' : 'Write a comment on the whole change'}</button></p>` : ''}
      ${group('Drafts', list.filter((c) => !c.sentAt && c.id !== ui.composer?.editId))}
      ${group('Sent', list.filter((c) => c.sentAt))}
    </div>
    <div class="drawer-foot">${actions}</div>
  </dialog>`;
}
// Hovering or focusing a box on a picture lights its arrows: drawGraphs wires each host (watchGraphs, map.js).
// ---------- atlas and progress ----------
const goalData = (id) => data.atlas.goals.find((g) => g.id === id);
const mobile = () => matchMedia('(max-width: 699px)').matches;
const named = (name, text, code, fk = name) => `<button class="btn small" type="button" data-act="${name}" data-fk="${esc(fk)}"${code || ''}>${text}</button>`;
const rangeParts = (row) => row.ranges.map(([a, b]) => a === b ? `${a}` : `${a}–${b}`);
// At most three line ranges and "+N more" (the full list in its title), never a wall of numbers.
function fileRange(row, limit = 3) {
  const parts = rangeParts(row), shown = parts.length > limit + 1 ? parts.slice(0, limit) : parts;
  const more = parts.length - shown.length;
  return shown.map((range, i) => `<span>${i === 0 && row.side === 'old' ? 'old ' : ''}${range}${i < shown.length - 1 || more ? ',' : ''}</span>`).join(' ')
    + (more ? ` <span class="ranges-more" title="${esc(`${row.side === 'old' ? 'Old lines' : 'Lines'} ${parts.join(', ')}`)}">+${more} more</span>` : '');
}
function compareHtml(x) {
  return x.housekeeping ? '' : `<dl class="goal-compare"><div><dt>Before</dt><dd>${wordText(x.before)}</dd></div><div><dt>Now</dt><dd>${wordText(x.after)}</dd></div></dl>`;
}
function ownership(g) {
  if (!g?.fileCount) return '';
  return `<p class="goal-ownership">${plural(g.exclusive, 'file')} ${g.exclusive === 1 ? 'belongs' : 'belong'} to this goal alone${g.shared ? `; ${g.shared} ${g.shared === 1 ? 'is' : 'are'} shared with other goals` : ''}.</p>`;
}
function activeKeys(s) {
  return [...(s?.opens ?? []), ...(s?.changes ?? []), ...(s?.groups ?? []).flatMap((g) => g.changes)];
}
// Since Round N-1: what each file changed in this round alone, so an unchanged file is not
// opened for nothing.
function roundFileNote(i) {
  const rd = typeof isRoundScope === 'function' && isRoundScope() ? data.files[i]?.roundDiff : null;
  if (!rd || rd.unavailable) return { css: '', html: '' };
  if (rd.status === 'unchanged') return { css: ' is-round-unchanged', html: '<span class="atlas-round muted">unchanged</span>' };
  const additions = rd.additions ?? (rd.sameAsAll ? data.files[i].additions : null), deletions = rd.deletions ?? (rd.sameAsAll ? data.files[i].deletions : null);
  return Number.isFinite(additions) && Number.isFinite(deletions)
    ? { css: ' is-round-changed', html: `<span class="atlas-round" title="${esc(`Since round ${data.delta.previousRound}`)}">${linesDelta(additions, deletions)}</span>` } : { css: '', html: '' };
}
function fileRow(row, covered, evidence, compact = false) {
  const file = data.files[row.file], step = current();
  const flags = row.findings.map(findingById).filter((f) => !review.dismissed[f.id]);
  const flag = flags.find((f) => f.id === step?.finding) ?? flags[0];
  const titles = [...new Set(row.changes.map(changeByKey).map((c) => c.title))].join(' · ');
  const otherGoals = data.atlas.files[row.file].rows.filter((r) => r.intent !== row.intent).map((r) => intentById(r.intent).number).filter(Boolean);
  const specifics = [...flags.map((f) => `${SEVERITY_LABEL[f.severity]} problem${Number.isInteger(f.line) ? `, line ${f.line}` : ''}`), otherGoals.length && `also in ${otherGoals.length === 1 ? 'goal' : 'goals'} ${otherGoals.join(', ')}`].filter(Boolean).join(' · ');
  const active = row.changes.some((k) => covered.has(k)) || row.findings.includes(step?.finding);
  const selectedFile = ui.route.file ?? evidence.marked?.file ?? evidence.change?.files[0];
  const purpose = row.file === selectedFile && (ui.route.file != null || row.intent === evidence.change?.intent);
  const round = roundFileNote(row.file);
  return `<a class="atlas-file atlas-item${active ? ' covers' : ''}${purpose ? ' file-current' : ''}${round.css}" href="${peekHref(row.file)}" data-act="peek" data-goal="${esc(row.intent)}" data-keys="${esc(row.changes.join(' '))}" data-fk="atlas-file-${compact ? 'step-' : ''}${esc(row.intent)}-${row.file}"${ui.route.file === row.file ? ' aria-current="location"' : ''}>
    <span class="atlas-file-line"><span class="atlas-path">${esc(file.path).replaceAll('/', '/<wbr>')}</span><span class="atlas-range" title="${esc(`${row.side === 'old' ? 'Old lines' : 'Lines'} ${rangeParts(row).join(', ')}`)}">${fileRange(row, 2)}</span>${round.html}${flag && !compact ? severityTag(flag.severity) : ''}</span>
    ${!compact && (specifics || titles) ? `<span class="atlas-purpose">${specifics ? `<span>${esc(specifics)}</span>` : ''}${titles ? `<span>${esc(titles)}</span>` : ''}</span>` : ''}
  </a>`;
}
// Side by side only where the code pane really has room: a render measures the pane as it
// was, so check the pane as drawn and draw once more when the two disagree (after a resize).
function settleCompare() {
  const pane = ui.codeView === 'both' ? codePane() : null;
  if (pane?.querySelector('.source-panes') && Boolean(pane.querySelector('.source-panes.paired')) !== compareFits()) render();
}
// Files by goal: every goal's files, a sheet opened with A or from Contents. Layer 3 itself is two
// panes, the goal's own file list and the code.
function atlasHtml(s, evidence) {
  const covered = new Set(activeKeys(s));
  const f = findingById(s?.finding);
  const anchor = f?.row && { file: f.row.file, path: f.path, line: f.line, side: data.files[f.row.file].status === 'deleted' ? 'old' : 'new' };
  const ownStep = s?.kind === 'behaviour' ? { ...s, opens: [...evidence.stops.flatMap((stop) => stop.code), ...(evidence.change ? [evidence.change.key] : [])] } : s;
  const stepFiles = filesInStep(ownStep, data.stepFileRanges, anchor);
  const rows = stepFiles.map((row) => fileRow({ ...row, intent: row.changes[0]?.split('/')[0] ?? s.intent ?? '', findings: [] }, covered, evidence, true));
  const own = s ? `<section class="atlas-step"><h3>In this step</h3>${rows.join('') || '<p>No code linked to this step.</p>'}</section>` : '';
  const entries = data.atlas.goals.map((g) => {
    const x = intentById(g.id), read = goalHref(g.id), flags = goalProblemList(x).open;
    const active = g.id === (s?.intent ?? ui.route.goal);
    const title = x.housekeeping ? 'Housekeeping' : esc(x.title);
    const label = `<span class="atlas-goal-label">${x.number ? `<span class="intent-no" aria-hidden="true">${x.number}</span>` : ''}<span class="atlas-goal-title" title="${title}">${title}</span><small>${plural(g.fileCount, 'file')}</small></span>`;
    const body = g.rows.filter((r) => !r.needs).map((r) => fileRow(r, covered, evidence)).join('')
      + `<a class="link atlas-goal-link atlas-item" href="${read ?? stepHref(null, `goal:${g.id}`)}" data-act="goal">${x.housekeeping ? 'Read the housekeeping' : 'Read this goal'}${flags.length ? ` · ${plural(flags.length, 'problem')}` : ''}</a>`;
    return `<section class="atlas-group${active ? ' active-goal' : ''}">${detailsHtml(`atlas-goal-${g.id}`, label, body, 'atlas-group-disclosure', { initial: active })}</section>`;
  }).join('');
  const ungrouped = data.atlas.files.filter((e) => !e.rows.some((r) => !r.needs));
  return `<aside id="files-by-goal" class="atlas pane" aria-label="Files by goal" tabindex="-1" data-fk="atlas"><header class="atlas-tools"><h2>Files by goal</h2>
      <button class="btn small atlas-close" type="button" data-act="atlas" data-fk="atlas-close">Close</button>
    </header><div class="atlas-body" data-scroll="atlas">${own}${entries}${ungrouped.length ? detailsHtml('other-files', `${plural(ungrouped.length, 'other changed file')}`, ungrouped.map(({ file }) => { const round = roundFileNote(file); return `<a class="atlas-file atlas-item${round.css}" href="${peekHref(file)}" data-act="peek" data-keys=""><span class="atlas-file-line"><span class="atlas-path">${esc(data.files[file].path).replaceAll('/', '/<wbr>')}</span>${round.html}</span></a>`; }).join('')) : ''}</div></aside>`;
}
function reviewLabel(s) {
  return s.kind === 'finding' ? (isPlain() ? plainFindingLabel(findingById(s.finding)) : findingLabel(findingById(s.finding))) : `${s.title}${s.intent && s.kind !== 'housekeeping' ? ` · ${goalLabel(intentById(s.intent))}` : ''}`;
}
function essentialCount(steps) { return steps.filter(essentialStep).length; }
// The summary is Layer 1 at every depth: the brand, the Summary tab and S lead back to it in words.
const summaryHref = () => href('summary', null, null, { depth: 'plain' });
// Layer 2 → Layer 3: the one way into the code, the same calm card on a goal, a problem and an
// Architecture file. `act` makes it a button (Architecture keeps its own place and switches depth).
const ICON_ZOOM = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M6 4.5 2.5 8 6 11.5M10 4.5 13.5 8 10 11.5"></path></svg>';
function zoomCard({ to = null, act = null, title, sub = '', fk, label = null, extra = '' }) {
  const inner = `<span class="zoom-in-icon">${ICON_ZOOM}</span><span class="zoom-in-text"><span class="zoom-in-title">${title}</span>${sub ? `<span class="zoom-in-sub">${sub}</span>` : ''}</span><span class="zoom-in-go" aria-hidden="true">→</span>`;
  const name = label ? ` aria-label="${esc(label)}"` : '';
  return to ? `<a class="zoom-in" href="${to}" data-fk="${esc(fk)}"${name}${extra}>${inner}</a>`
    : `<button type="button" class="zoom-in" data-act="${act}" data-fk="${esc(fk)}"${name}${extra}>${inner}</button>`;
}
// Layer 3 → Layer 2: where the code page zooms out to, said at its top. A goal's code returns to
// the goal's page, a problem's code to the problem, routine edits to the summary.
function layerBack(s) {
  if (!s || isPlain()) return null;
  const x = intentById(s.intent);
  if (s.kind === 'finding') return { to: stepHref(s.id, null, { depth: 'plain' }), label: 'Back to problem', aria: 'Back to the problem in plain words' };
  const plainGoal = x && !x.housekeeping && s.kind !== 'housekeeping' ? goalHref(x.id, 'plain') : null;
  if (plainGoal) return { to: plainGoal, label: x.number ? `Goal ${x.number} · Overview` : 'Goal overview', aria: `Back to the overview of ${goalLabel(x)}` };
  return { to: summaryHref(), label: 'Back to summary', aria: 'Back to the summary in plain words' };
}
function layerNavHtml(s, { phone = false } = {}) {
  const back = layerBack(s);
  const fk = (key) => phone ? `${key}-phone` : key;
  if (!back) return '';
  const x = intentById(s.intent);
  // A problem's code keeps its goal beside the way back: the goal's own code is one click away.
  const goal = s.kind === 'finding' && x?.number ? goalHref(x.id) : null;
  const beside = goal ? `<a class="layer-goal" href="${goal}" data-fk="${fk('layer-goal')}" title="${esc(`${goalLabel(x)}: its code`)}">Goal ${x.number}</a>` : '';
  return `<nav class="layer-nav${phone ? ' is-phone' : ''}" aria-label="Zoom out"><a class="layer-back" href="${back.to}" data-fk="${fk('layer-back')}" aria-label="${esc(back.aria)}" aria-keyshortcuts="D"><span aria-hidden="true">←</span> ${esc(back.label)}</a>${beside}<span class="layer-tag" title="Layer 3: the code. Press D to zoom out.">Code</span></nav>`;
}
const plainStepGroup = (steps, kind) => steps.filter((step) => step.kind === kind);
const plainStepNumber = (s, group) => group.findIndex((step) => step.id === s.id) + 1;
function liveProofButton(stop, media, locationKey) {
  return !isStatic && data.meta.live && stop ? liveButton(stop, media, locationKey) : '';
}
// The top band is the app's navigation: the change, its three areas, then the reading tools.
const MARK = '<svg class="band-mark" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><rect width="20" height="20" rx="5"></rect><path d="M5 13.5 8.5 9l3 3L15 6.5"></path><circle cx="15" cy="6.5" r="1.6"></circle></svg>';
// On a phone the reading tools shrink to icons; their names stay in aria-label.
const ICON_CONTENTS = '<svg class="band-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M5 4h8M5 8h8M5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01"></path></svg>';
const ICON_COMMENTS = '<svg class="band-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"></path></svg>';
const area = () => ui.route.map ? 'arch' : current() ? 'review' : 'summary';
function reviewTabHref(steps) {
  const next = steps.find((x) => !review.visited?.[x.id]) ?? steps[0];
  return stepHref(next?.id);
}
// A step's short name: "Problem 2", "Goal 1"; Code's further steps by their goal. A goal step
// carries its goal's own number (as on the summary), also when the live queue skips a goal.
const codeIndex = (s) => { const x = intentById(s.intent); return s.kind === 'housekeeping' || x?.housekeeping ? 'Housekeeping' : x?.number ? `Goal ${x.number}` : 'Code'; };
// A live problem of a numbered goal whose own step is in the queue: the goal, that step, the
// goal's live problems in order and where this one is among them. Plain opens these from the
// goal's page (they are not steps of the queue there); Code lists them right after the goal.
// null for any other step.
function ownedProblem(s, steps = queue()) {
  if (s?.kind !== 'finding' || review.dismissed[s.finding]) return null;
  const goal = intentById(s.intent);
  const parent = goal?.number && steps.find((x) => x.kind === 'behaviour' && !x.housekeeping && x.intent === s.intent);
  if (!parent) return null;
  const siblings = data.reviewPlan.filter((x) => x.kind === 'finding' && x.intent === s.intent && !review.dismissed[x.finding]);
  return { goal, parent, siblings, index: siblings.findIndex((x) => x.id === s.id) };
}
const ownedName = (a) => `Goal ${a.goal.number} · Problem${a.siblings.length > 1 ? ` ${a.index + 1}` : ''}`;
const looseProblems = (steps) => steps.filter((x) => x.kind === 'finding' && !ownedProblem(x, steps));
function stepName(x, steps) {
  const owned = ownedProblem(x, steps);
  if (owned) return ownedName(owned);
  if (x.kind === 'behaviour' && essentialStep(x) && intentById(x.intent)?.number) return `Goal ${intentById(x.intent).number}`;
  if (x.kind === 'finding') return `Problem ${Math.max(1, plainStepNumber(x, looseProblems(steps)))}`;
  if (essentialStep(x)) return `Goal ${plainStepNumber(x, plainStepGroup(steps.filter(essentialStep), x.kind))}`;
  const goal = intentById(x.intent);
  if (x.kind === 'housekeeping' || goal?.housekeeping) return 'Housekeeping';
  return goal?.number ? `Goal ${goal.number} code` : `Step ${steps.indexOf(x) + 1}`;
}
// Answers the reviewer has not opened the Comments drawer to see yet (kept per browser).
const repliesTotal = () => review.comments.reduce((n, c) => n + c.replies.filter((r) => r.author !== 'reviewer').length, 0);
function repliesSeen(update = false) {
  const key = `patchtour:replies-seen:${reviewId}`;
  try {
    if (update) localStorage.setItem(key, String(repliesTotal()));
    // Stored by this page, but storage can hold anything: a count or nothing.
    const seen = Number(localStorage.getItem(key) ?? 0);
    return Number.isInteger(seen) && seen >= 0 ? seen : 0;
  } catch { return repliesTotal(); }
}
function bandHtml(s, steps, overview) {
  const at = steps.findIndex((x) => x.id === s?.id);
  const group = s && essentialStep(s) ? plainStepGroup(steps.filter(essentialStep), s.kind) : null;
  // A goal's page is "Goal 3 of 6" by the goal's own number; one of its problems is "Goal 3 ·
  // Problem 2 of 3" (Plain opens it from the goal, Code lists it after the goal). A problem
  // outside the goals counts among those: "Problem 1 of 2".
  const goal = s?.kind === 'behaviour' && essentialStep(s) ? intentById(s.intent) : null;
  const owned = ownedProblem(s, steps), loose = looseProblems(steps);
  const position = !s ? '' : goal?.number ? `Goal ${goal.number} of ${data.intents.filter((x) => x.number).length}`
    : owned ? `Goal ${owned.goal.number} · Problem${owned.siblings.length > 1 ? ` ${owned.index + 1} of ${owned.siblings.length}` : ''}`
    : s.kind === 'finding' ? (review.dismissed[s.finding] || at < 0 ? 'Dismissed problem' : `Problem ${plainStepNumber(s, loose)} of ${loose.length}`)
    : at < 0 ? stepName(s, steps)
    : group ? `Goal ${plainStepNumber(s, group)} of ${group.length}`
    : `Remaining<span class="band-position-more"> code</span> ${at + 1 - essentialCount(steps)} of ${steps.length - essentialCount(steps)}`;
  const here = overview ? 'summary' : area();
  const unseen = steps.filter((x) => !review.visited?.[x.id]).length, unsent = drafts().length;
  const unread = Math.max(0, repliesTotal() - repliesSeen());
  // "12 steps to read" before anything is read, then "9 of 12 steps left", then "All read". The
  // title says in a sentence what the steps are: "The review has 12 steps: 6 goals and 6 problems; …".
  const essentials = sections('plain').essential, everything = sections('code').essential;
  const goalsTotal = essentials.filter((x) => x.kind !== 'finding').length, standalone = essentials.filter((x) => x.kind === 'finding').length;
  const left = sumReviewTitle({ problems: standalone, attached: everything.filter((x) => x.kind === 'finding').length - standalone, goals: goalsTotal,
    rest: sections('code').optional.length, unseen, code: !isPlain(), finished: Boolean(review.finishedAt) });
  const plainSummary = here === 'summary' && isPlain();
  // A finished review says so, whatever was left unread.
  const count = !steps.length || (plainSummary && unseen === steps.length && !review.finishedAt) ? '' : review.finishedAt
    ? '<span class="area-count done" aria-hidden="true"><span class="area-check">✓</span> Finished</span>' : unseen
    ? `<span class="area-count" aria-hidden="true"><span class="area-count-long">${sumReviewLeft(unseen, steps.length)}</span><span class="area-count-short">${sumReviewLeft(unseen, steps.length, { short: true })}</span></span>`
    : '<span class="area-count done" aria-hidden="true"><span class="area-check">✓</span> All read</span>';
  const compact = typeof sumIsCompact === 'function' ? sumIsCompact(data, review.dismissed) : { small: false };
  const tab = (key, label, link, extra = '', inner = '', cls = '') => `<a class="area-tab${cls}" href="${link}" data-fk="area-${key}"${here === key ? ' aria-current="page"' : ''}${extra}><span class="area-label">${label}</span>${inner}</a>`;
  // A very small change keeps Architecture quiet, never gone: it is the way to where the change lands.
  const archTab = tab('arch', 'Architecture', href('map'), ' aria-keyshortcuts="M"', '', compact.small && here !== 'arch' ? ' is-quiet' : '');
  const reviewName = !steps.length || position ? '' : ` aria-label="${esc(`Review: ${left}`)}" title="${esc(left)}"`;
  const badge = unsent + unread;
  const commentsName = [unsent ? `${unsent} unsent` : '', unread ? `${unread} new ${unread === 1 ? 'answer' : 'answers'}` : ''].filter(Boolean).join(', ');
  return `<header class="band${here === 'summary' ? ' overview-band' : ''}">
    ${here === 'summary'
      // The summary's own title sits right below as its heading: the band only names the tool.
      ? `<a class="band-brand is-wordmark" href="${summaryHref()}" data-fk="band-brand" aria-label="patchtour: the summary">${MARK}<span class="band-title band-wordmark">patchtour</span></a>`
      : `<a class="band-brand" href="${summaryHref()}" data-fk="band-brand" title="${esc(`${data.meta.title}: back to the summary`)}">${MARK}<span class="band-title">${esc(data.meta.title)}</span></a>`}
    <nav class="area-tabs" aria-label="Areas">
      ${tab('summary', 'Summary', summaryHref(), ' aria-keyshortcuts="S"')}${archTab}${tab('review', 'Review', reviewTabHref(steps), reviewName, position ? `<span class="band-position" role="status">${position}</span>` : count)}
    </nav>
    <div class="band-actions">${data.meta.live && !isStatic ? liveButton() : ''}${plainSummary ? '' : named('steps', `${ICON_CONTENTS}<span class="band-label">Contents</span>`, ` aria-label="Contents" aria-expanded="${ui.overlay === 'steps'}"`)}${named('drawer', `${ICON_COMMENTS}<span class="band-label">Comments</span>${badge ? `<span class="band-badge" aria-hidden="true">${badge}</span>` : ''}`, ` aria-label="${esc(`Comments${commentsName ? `: ${commentsName}` : ''}`)}" aria-expanded="${Boolean(ui.drawer)}"${badge ? ' data-attention' : ''}`, 'drawer-toggle')}</div>
  </header>`;
}
function keysOverlay() {
  const common = [['S or O', 'Summary'], ['M', 'Architecture'], ['U or Esc', 'Architecture: up one level'], ['+ / − / 0', 'Architecture: zoom the picture in, out, or fit it'], ['[ / ]', 'Architecture: hide or show the outline / the details'], ['D', 'Zoom into the code of this goal or problem, or back out to plain words'], ['X', 'Open or close the current screen’s disclosures'], ['N or → / P or ←', 'Review: next / previous goal or problem'], ['Enter on a demo frame', 'Show that frame larger'], ['→ / ← in the demo player', 'Step through the action and result'], ['} / {', 'Review: next / previous goal’s unread part'], ['F', 'Ask the agent to fix this'], ['V', 'Mark a goal as checked (Looks good), or undo it'], ['C', 'Comment on what has focus'], ['⌘ or Ctrl + Enter', isStatic ? 'Copy comments' : 'Send comments'], ['Esc', 'Close the current window'], ['?', 'Show this help']];
  const code = [['J / K', 'Move through the files on the left'], ['A', 'Files by goal: every goal’s files'], ['Enter / Shift+Enter in Files by goal', 'Open file / go to its step'], ['E', 'Switch Code and Proof'], ['B', 'Flip between Original and New code'], ['W', 'Toggle whole file / changed regions'], ['↑ / ↓ on a line number', 'Move between code lines; Tab reaches the line’s comment button']];
  return `<p>The review reads in three layers: the summary, then each goal with its problems in plain words, then the code behind them. Inspect the code on a goal or a problem zooms in; the link at the top of a code page zooms back out, and D does both. Use Contents to jump to any goal or problem. Architecture shows where the change lives, from the whole system down to files and changed lines.</p><p>In Review, Show larger opens a picture, Watch step by step opens a demo, and See it step by step opens a trace: the events of a run without a screen. The code layer adds the recorded lines and Full transcript when available.</p><dl class="keys-list">${[...common, ...(!isPlain() ? code : [])].map(([k, v]) => `<div><dt><kbd>${k}</kbd></dt><dd>${v}</dd></div>`).join('')}</dl>`;
}
// The reviewer's decision on a step as a quiet tag: Checked, Fix requested, Dismissed, Discussion.
// New proof or second-agent checks arrived for a step the reviewer already read.
const LIVE_UPDATED_TAG = '<span class="live-updated" title="New proof arrived since you read this step"><span class="live-updated-dot" aria-hidden="true"></span>Updated</span>';
// Reading alone is not a decision, so an untouched step shows nothing.
function decisionTag(s) {
  const decision = stepDecision(s, review), label = [decisionLabel(decision), partialDecision(s, review)].filter(Boolean).join(' · ');
  return label ? `<span class="decision-tag decision-${decision}">${decision === 'checked' ? '<span aria-hidden="true">✓</span>' : ''}${label}</span>` : '';
}
// A Contents row under its section heading: a problem by its title, a goal's steps by the goal's
// title (the heading and the "Goal 2" beside it already say which part of the goal it is).
function contentsLabel(s) {
  const x = intentById(s.intent);
  if (s.kind === 'finding') return reviewLabel(s);
  if (s.kind === 'housekeeping' && !x?.housekeeping) return 'Routine edits across goals';
  return x?.title ?? s.title;
}
function stepsOverlay(steps) {
  const entry = (s, index, label = contentsLabel(s), name = index) => {
    const decision = [decisionLabel(stepDecision(s, review)), partialDecision(s, review)].filter(Boolean).join(' · ');
    const fresh = !review.finishedAt && ui.liveUpdatedSteps?.has(s.id) && s.id !== ui.route.id;
    const notes = [decision, fresh ? 'new proof since you read it' : ''].filter(Boolean).join(', ');
    return `<a href="${stepHref(s.id)}" data-act="step-list" aria-label="${esc(`${name ? `${name}: ` : ''}${label}${notes ? ` (${notes})` : ''}`)}"${s.id === ui.route.id ? ' aria-current="step"' : ''}>${index ? `<span class="step-index">${index.replace('Housekeeping', 'House&shy;keeping')}</span> ` : ''}${s.severity ? findingSeverity(findingById(s.finding)) : ''} ${wordText(label)}${decisionTag(s)}${roundStepTag(s, data.delta, review)}${fresh ? LIVE_UPDATED_TAG : ''}</a>`;
  };
  const overview = `<li><a href="${stepHref()}" data-act="step-list"${ui.route.id || ui.route.map ? '' : ' aria-current="step"'}>Summary</a></li>`;
  // Goals first: each goal, and nested under it the live problems that belong to it.
  const goals = steps.filter((s) => s.kind === 'behaviour' && !s.housekeeping);
  const owned = (g) => data.reviewPlan.filter((x) => x.kind === 'finding' && x.intent === g.intent && !review.dismissed[x.finding] && ownedProblem(x, steps));
  const goalItem = (g) => {
    const problems = owned(g);
    const sub = problems.length ? `<ul class="step-sublist" aria-label="${esc(`Problems in ${stepName(g, steps)}`)}">${problems.map((f) => `<li>${entry(f, '', contentsLabel(f), stepName(f, steps))}</li>`).join('')}</ul>` : '';
    return `<li>${entry(g, stepName(g, steps))}${sub}</li>`;
  };
  const loose = looseProblems(steps);
  const rest = steps.filter((s) => !essentialStep(s));
  const dismissed = data.reviewPlan.filter((s) => s.kind === 'finding' && review.dismissed[s.finding]);
  // One place to find your way: the review queue, or (in Code) every changed file by goal.
  // Plain has no files: its Contents is the queue alone.
  const tab = !isPlain() && ui.contentsTab === 'files' ? 'files' : 'queue';
  const tabs = isPlain() ? '' : `<div class="contents-switch" role="group" aria-label="Show in Contents">${[['queue', 'Review queue'], ['files', 'Changed files']].map(([key, label]) =>
    named('contents-tab', label, ` data-tab="${key}" aria-pressed="${tab === key}"`, `contents-${key}`)).join('')}</div>`;
  const queueBody = `<ol class="step-list">${overview}</ol>`
    + (goals.length ? `<h3 class="optional-heading">Goals</h3><ol class="step-list is-goals">${goals.map(goalItem).join('')}</ol>` : '')
    + (loose.length ? `<h3 class="optional-heading">${goals.length ? 'Other problems' : 'Problems'}</h3><ol class="step-list">${loose.map((f) => `<li>${entry(f, stepName(f, steps))}</li>`).join('')}</ol>` : '')
    + (isPlain() || !rest.length ? '' : `<h3 class="optional-heading">The rest of the code</h3><ol class="step-list">${rest.map((x) => `<li>${entry(x, codeIndex(x))}</li>`).join('')}</ol>`)
    + (dismissed.length ? `<h3 class="optional-heading">Dismissed problems</h3><ul class="step-list is-dismissed">${dismissed.map((f) => `<li>${entry(f, '')}</li>`).join('')}</ul>` : '');
  return `<nav aria-label="Review contents">${tabs}${tab === 'files' ? contentsFiles() : queueBody}<div data-word-list></div></nav>
    <footer class="contents-foot">${!isPlain() ? named('atlas', 'Files by goal') : ''}${named('help', '? Keyboard shortcuts', ' aria-label="Keyboard shortcuts"')}</footer>`;
}
// Code's Contents: every changed file, by goal, with its size and its open problems; a file
// opens as a peek in place.
function contentsFiles() {
  const fileLink = (i, findings = []) => {
    const file = data.files[i];
    const flags = findings.map(findingById).filter((f) => f && !review.dismissed[f.id]);
    const to = peekHref(i);
    const dots = flags.map((f) => `<span class="contents-dot severity-dot-${f.severity}" aria-hidden="true"></span>`).join('');
    const problems = flags.length ? `<span class="visually-hidden">, ${plural(flags.length, 'problem')}</span>` : '';
    return `<li><a class="contents-file" href="${to}" data-act="peek" data-fk="contents-file-${i}" title="${esc(file.path)}"><span class="contents-file-path">${esc(file.path).replaceAll('/', '/<wbr>')}</span>${roundFileTag(file.path, data.delta)}${dots ? `<span class="contents-dots">${dots}</span>` : ''}${problems}<span class="contents-file-delta">${linesDelta(file.additions, file.deletions)}</span></a></li>`;
  };
  const groups = data.atlas.goals.map((g) => {
    const x = intentById(g.id), rows = g.rows.filter((r) => !r.needs);
    if (!x || !rows.length) return '';
    const heading = x.housekeeping ? houseName() : `Goal ${x.number}: ${x.title}`;
    return `<h3 class="optional-heading contents-goal">${wordText(heading)}</h3><ul class="contents-files">${rows.map((r) => fileLink(r.file, r.findings)).join('')}</ul>`;
  }).join('');
  const other = data.atlas.files.filter((e) => !e.rows.some((r) => !r.needs));
  const rest = other.length ? `<h3 class="optional-heading contents-goal">Other changed files</h3><ul class="contents-files">${other.map(({ file }) => fileLink(file)).join('')}</ul>` : '';
  const lead = `<p class="contents-lead">${plural(data.files.length, 'changed file')}, grouped by goal.</p>`;
  return `<div class="contents-files-view">${lead}${groups}${rest}${roundRemovedFiles(data.delta)}</div>`;
}

// ---------- the claim ----------
const linkedRows = (s) => (s?.rows ?? []).map(({ intent, row }) => intentById(intent).behaviour[row]);
const findingPicture = (f, rows) => storyboardPicture([stopById(f.seen), ...rows.map((r) => stopById(r.seen))], f.diagram, data.media, { includeBefore: true });
const wordText = (text) => `<span data-words>${esc(text)}</span>`;
const wordInline = (text) => `<span data-words>${mdInline(text)}</span>`;
// Inline Markdown for text that sits inside a link of its own: an authored link keeps its words.
const wordInlineUnlinked = (text) => `<span data-words>${mdInline(text, { links: false })}</span>`;
// Plain shows what the author wrote, whole: only code marks and brackets that hold nothing but
// code names, file paths or line references go (plainText). A name or a title shows as written;
// prose that still reads as technical says so (authoredProse). The fallback stands in only for
// text the map does not have.
function authored(text, fallback = '', { links = true } = {}) {
  if (!isPlain()) return links ? wordInline(text) : wordInlineUnlinked(text);
  const copy = plainText(text);
  return copy ? wordText(copy) : esc(fallback);
}
function authoredProse(text, fallback = '') {
  if (!isPlain()) return wordInline(text);
  return plainField(text) || esc(fallback);
}

// Measure visible authored text only, after responsive diagrams and demo captions mount.
// Refresh when the reader opens more detail or changes a picture, not when they scroll.
function refreshWords(root = app) {
  if (!data.terms?.length) return;
  const list = root.querySelector('[data-word-list]');
  if (!list) return;
  const dialog = root.closest('dialog');
  const overview = list.hasAttribute('data-overview-words');
  for (const mark of root.querySelectorAll('.word-mark')) {
    if (mark.closest('dialog') !== dialog) continue;
    const parent = mark.parentNode;
    mark.replaceWith(document.createTextNode(mark.textContent));
    parent.normalize();
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let n; (n = walker.nextNode());) {
    const parent = n.parentElement;
    if (parent.closest('dialog') !== dialog || !parent.closest('[data-words]') || list.contains(parent) || !parent.getClientRects().length) continue;
    nodes.push(n);
  }
  const { marks, used } = screenTerms(data.terms, nodes.map((node) => ({ text: node.data, code: Boolean(node.parentElement.closest('code, pre, kbd')) })));
  if (!overview) nodes.forEach((node, i) => {
    if (!marks[i].length) return;
    const fragment = document.createDocumentFragment();
    let start = 0;
    for (const hit of marks[i]) {
      fragment.append(node.data.slice(start, hit.start));
      const mark = document.createElement('span');
      mark.className = 'word-mark'; mark.textContent = node.data.slice(hit.start, hit.end);
      fragment.append(mark);
      start = hit.end;
    }
    fragment.append(node.data.slice(start));
    node.replaceWith(fragment);
  });
  // Keep the button (and its focus) when the set of visible words does not change.
  const signature = used.map(({ term }) => term).join('\n');
  if (list.dataset.terms === signature) return;
  list.dataset.terms = signature;
  const meanings = used.map(({ term, means }) => `<div><dt>${esc(term)}</dt><dd>${esc(means)}</dd></div>`).join('');
  const definitions = `<dl>${meanings}</dl>`;
  const id = `words-used-${dialog?.id || dialog?.className.replace(/[^\w-]+/g, '-') || 'main'}`;
  const restore = list.contains(document.activeElement);
  const label = list.hasAttribute('data-problem-words') ? 'Words explained' : 'Words used here';
  list.innerHTML = used.length ? detailsHtml(id, `${label} (${used.length})`, definitions, 'words-used', { kind: overview ? 'overview-words' : 'step-words' }) : '';
  if (restore) list.querySelector('button')?.focus({ preventScroll: true });
}
function contradictedHtml(r, f, ownStep = false) {
  const actual = f && !ownStep ? `<div class="capture-claim"><dt>What actually happened</dt><dd><a href="${findingHref(f)}">${authored(f.title, 'Read the problem', { links: false })} ›</a></dd></div>` : '';
  return `<div class="agent-claim"><dt>The agent wrote</dt><dd>${isPlain() ? plainField(r.after) || NO_PLAIN : authored(r.after)}</dd></div>${actual}`;
}
// Plain prose (a case's When, Before and Now, a note, an explanation, a caption) shows what the
// author wrote, whole. When it still reads as technical it says so quietly, as a problem does when
// it borrows its technical detail: the reader knows the author did not write it for them. Only a
// situation after its "When" label starts with a capital (`start`), and only when it is plain.
const NO_PLAIN = 'No plain description was provided.';
const TECHNICAL_NOTE = ' <span class="technical-note">(technical wording)</span>';
const unmarked = (text) => String(text ?? '').trim().replace(/`([^`]*)`/g, '$1');
function plainField(text, { start = false } = {}) {
  const copy = plainText(text), technical = plainTechnical(text);
  if (!copy) return '';
  return wordText(start && !technical ? sentenceStart(copy) : copy) + (technical ? TECHNICAL_NOTE : '');
}
const sameWords = (a, b) => {
  // Only spacing and a final full stop are set aside: "US" is not "us", and "!approved" is not "approved".
  const norm = (t) => plainText(t).replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  return Boolean(norm(a)) && norm(a) === norm(b);
};
// A problem never shows without an explanation: its impact, else the start of its detail
// (`detail: false` where the detail itself is on screen).
// In Plain, an explanation taken from the detail keeps its code names, marked as code.
const problemText = (f, detail = true) => {
  if (f.impact?.trim()) return isPlain() ? plainText(f.impact) : f.impact;
  const lead = detail ? problemLead(f, { plain: isPlain() }) : '';
  return isPlain() ? codeTokens(lead) : lead;
};
function impactHtml(f, label = false, { detail = true, source = false } = {}) {
  const text = problemText(f, detail);
  // Say so when Plain had to borrow the technical detail: the author wrote no plain summary.
  const borrowed = source && isPlain() && !f.impact?.trim() ? '<p class="finding-source">Taken from the technical detail; no plain summary was written.</p>' : '';
  // The impact is the sentence the author wrote for this reader: it shows as written, unmarked,
  // even when it quotes a status or a file name. Only borrowed technical text carries a note.
  return text ? `<p class="finding-impact">${label ? '<strong>What is wrong:</strong> ' : ''}${wordInline(text)}</p>${borrowed}` : '';
}
function findingActions(f, target, dismissed, { primary = true, secondary = true } = {}) {
  if (review.finishedAt) return '';
  const asked = review.comments.some((c) => c.kind === 'change' && c.target?.key === target.key);
  const fix = primary && !asked ? named('finding-fix', 'Ask the agent to fix this', ` data-id="${esc(f.id)}"`, `fix-${f.id}`).replace('btn small', 'btn small primary') : '';
  const more = secondary ? named('finding-dismiss', dismissed ? 'Dismissed · Undo' : 'Not a problem', ` data-id="${esc(f.id)}" aria-pressed="${dismissed}"`, `dismiss-${f.id}`) + commentButton(target) : '';
  return fix || more ? `<div class="finding-actions">${fix}${more}</div>` : '';
}
// A goal's, its code's or the housekeeping's own decision: one press marks it as checked
// ("Looks good"), the next undoes it. A problem decides with its own actions instead.
function checkOperation(step) {
  return { type: 'understood', key: step.id, merged: step.merged, value: !checkedStep(step, review) };
}
function toggleChecked(id) {
  const step = queue().find(s => s.id === id);
  if (step && step.kind !== 'finding') return op(checkOperation(step));
}
// `scope` names what the check covers when a page carries two ("Goal", "Code"); `key` says
// whether V presses this one.
function stepCheck(s, { scope = '', key = true } = {}) {
  if (!s || s.kind === 'finding' || !queue().some(step => step.id === s.id)) return '';
  const checked = checkedStep(s, review);
  const partial = partialDecision(s, review);
  const done = scope ? `${scope} checked` : 'Checked';
  if (review.finishedAt) return checked ? `<span class="step-checked"><span aria-hidden="true">✓</span>${done}</span>` : partial;
  const button = checked ? `${done} <span aria-hidden="true">✓</span>` : `${scope ? `${scope} looks` : 'Looks'} good`;
  const what = scope === 'Code' ? 'this goal’s code' : scope === 'Goal' ? 'this goal’s overview and cases' : 'this';
  const v = key ? ' (V)' : '';
  const title = checked ? `You marked ${what} as checked. Press again to undo${v}` : `Mark ${what} as checked: you read it and it looks right${v}`;
  return (partial ? `<span class="step-checked">${partial}</span>` : '') + named('step-check', button, ` data-id="${esc(s.id)}" aria-pressed="${checked}"${key ? ' aria-keyshortcuts="V"' : ''} title="${title}"`, `check-${s.id}`)
    .replace('btn small', `btn small step-check${checked ? ' is-checked' : ''}`);
}
// Layer 3 of a goal lists every change of the goal, but its Looks good covers the goal's
// overview and cases; the changes' notes and code are its code step's to approve. While that
// step stands on its own (not folded into the goal), the page carries both checks, each named.
function goalCodeStep(s) {
  if (isPlain() || s?.kind !== 'behaviour' || s.housekeeping || s.merged) return null;
  return queue().find((step) => step.kind === 'code' && step.intent === s.intent) ?? null;
}
// The step V marks: on a goal's code page with its own code step, the code.
const checkTarget = (s) => goalCodeStep(s) ?? s;
// A stored file index for a finding that named a path whose line is outside the captured diff.
function findingFile(f) {
  if (!f?.path) return null;
  const i = data.files.findIndex((file) => file.path === f.path);
  return i >= 0 ? i : null;
}
// Layer 2 → Layer 3: one card at the foot of a goal or a problem that zooms into its code (a
// problem's at its line). Plain names no file, line or code name: only how much waits there.
function codeBridge(s) {
  if (!isPlain() || !s) return '';
  const f = findingById(s.finding), x = intentById(s.intent);
  if (f) {
    const files = filesInStep(s, data.stepFileRanges ?? {}, f.row ? { file: f.row.file, path: f.path ?? data.files[f.row.file].path, line: f.line } : null);
    // Only a problem with a stored line promises it; one whose line is outside the stored diff
    // (a path alone) still opens on its code, without saying "right where".
    if (f.row) return zoomCard({ to: stepHref(s.id, `row:${rowKeyOf(f.row)}`, { depth: 'code', view: 'code' }), title: 'See where this happens in the code', sub: 'Opens the code right where the problem is',
      fk: 'code-bridge', label: 'See where this happens in the code: opens this problem’s code' });
    return f.change || findingFile(f) != null || files.length ? zoomCard({ to: stepHref(s.id, null, { depth: 'code', view: 'code' }), title: 'Inspect the related code', sub: 'Opens the code this problem is about',
      fk: 'code-bridge', label: 'Inspect the related code: opens this problem’s code' }) : '';
  }
  // The card counts what the code page lists: the goal's own changes and the files they touch.
  const shown = goalDisplayedChanges(x);
  const touched = new Set(shown.flatMap((c) => c.files ?? []));
  if (!shown.length || !touched.size) return '';
  const size = `${plural(shown.length, 'change')} across ${plural(touched.size, 'file')}`;
  return zoomCard({ to: stepHref(s.id, null, { depth: 'code', view: 'code' }), title: 'Inspect the code', sub: size,
    fk: 'code-bridge', label: `Inspect the code: ${size}, opens this goal’s code` });
}
function goalTools(x, { beforeNow = false, label = isPlain() ? 'Comment' : 'Comment on this goal', check = null, codeCheck = null, extra = '' } = {}) {
  if (!x) return '';
  const target = tIntent(x);
  const checks = codeCheck ? stepCheck(check, { scope: 'Goal', key: false }) + stepCheck(codeCheck, { scope: 'Code' }) : stepCheck(check);
  return `${beforeNow ? compareHtml(x) + ownership(goalData(x.id)) : ''}<div class="claim-tools${check ? ' has-check' : ''}">${checks}${commentButton(target, label)}${extra}</div>${thread(target.key)}`;
}
// A goal's problems, attached to its page: every live one, worst first, with its severity, its
// title, the reviewer's decision, a second agent's dispute and what it means in a sentence or
// two; each opens the problem's own page. Problems the reviewer dismissed wait folded below,
// so a dismissal can be read again or undone from the goal. Nothing on a goal without problems.
// A problem belongs to the goal it names, or to the goal whose cases it holds.
function goalProblemList(x) {
  if (!x) return { open: [], dismissed: [] };
  const mine = data.reviewPlan.filter((s) => s.kind === 'finding' && (s.intent === x.id || s.rows.some((r) => r.intent === x.id))).map((s) => findingById(s.finding)).filter(Boolean)
    .sort((a, b) => data.findings.indexOf(a) - data.findings.indexOf(b));
  return { open: mine.filter((f) => !review.dismissed[f.id]), dismissed: mine.filter((f) => review.dismissed[f.id]) };
}
// Story first: a high or medium problem says what it means in two lines at most, a low one stays
// a compact row, and past the worst two the rest fold, so the goal's own cases stay in view.
const PROBLEM_RANK = { high: 0, medium: 1, low: 2 };
function goalProblemsHtml(x) {
  const { open: listed, dismissed } = goalProblemList(x);
  if (!listed.length && !dismissed.length) return '';
  const open = [...listed].sort((a, b) => (PROBLEM_RANK[a.severity] ?? 3) - (PROBLEM_RANK[b.severity] ?? 3));
  const item = (f) => {
    const step = reviewStep(findingStepId(f.id));
    const title = isPlain() ? plainFindingTitle(f) : f.title;
    // Plain says only what the author wrote for this reader: without an impact, the title alone
    // (the technical detail, with its code names, waits on the problem's page).
    const why = f.severity === 'low' || (isPlain() && !f.impact?.trim()) ? '' : problemText(f);
    const dispute = disputed(f) ? '<span class="goal-problem-dispute">Disputed by a second agent</span>' : '';
    const tags = (step && decisionTag(step)) || roundFindingTag(f.id, data.delta);
    // A card, not one big link: the impact may hold authored links of its own. The title is the
    // link for the keyboard; a click anywhere else on the card follows it too (cardClick).
    const to = findingHref(f);
    return `<li class="goal-problem is-${f.severity}${why ? '' : ' is-compact'}" data-card>
      <span class="goal-problem-head">${findingSeverity(f)}<a class="goal-problem-title" href="${to}" data-fk="goal-problem-${esc(f.id)}" data-card-link>${isPlain() ? wordText(title) : wordInlineUnlinked(title)}</a>${dispute}${tags}</span>
      ${why ? `<span class="goal-problem-impact">${wordInline(why)}</span>` : ''}<span class="goal-problem-go" aria-hidden="true">Open →</span></li>`;
  };
  const gone = dismissed.length ? detailsHtml('goal-dismissed', plural(dismissed.length, 'dismissed problem'),
    `<ul class="goal-dismissed-list">${dismissed.map((f) => `<li><a class="seen-link dismissed-link" href="${findingHref(f)}" data-fk="goal-dismissed-${esc(f.id)}">${findingSeverity(f)} ${wordText(isPlain() ? plainFindingTitle(f) : f.title)} ›</a></li>`).join('')}</ul>`, 'goal-dismissed') : '';
  const shown = open.length > 2 ? 2 : open.length;
  const more = open.length > shown ? detailsHtml(`goal-more-${x.id}`, plural(open.length - shown, 'more problem'),
    `<ol class="goal-problem-list" start="${shown + 1}">${open.slice(shown).map(item).join('')}</ol>`, 'goal-more-problems', { kind: 'goal-more-problems' }) : '';
  const head = open.length ? `<h2 class="goal-problems-h" id="goal-problems-h">${open.length === 1 ? 'A problem in this goal' : 'Problems in this goal'}${open.length > 1 ? ` <span class="sum-subcount">${open.length}</span>` : ''}</h2>` : '';
  return `<section class="goal-problems-panel${open.length ? '' : ' is-quiet'}"${open.length ? ' aria-labelledby="goal-problems-h"' : ' aria-label="Dismissed problems"'}>${head}${open.length ? `<ol class="goal-problem-list">${open.slice(0, shown).map(item).join('')}</ol>` : ''}${more}${gone}</section>`;
}
// Layer 3, a problem in its code: the way back to the problem, what is wrong in a line or two and
// the actions; everything else waits folded, so the code on the right has the reader's attention.
// The technical detail opens by itself only when the problem has no plain explanation to show.
function findingClaim(f, x, s) {
  const target = tFinding(f);
  const dismissed = Boolean(review.dismissed[f.id]);
  const rows = linkedRows(s);
  const capture = plainProof(s)?.kind;
  const trust = trustHtml(f, rows, capture === 'counterproof' ? null : capture, 'phone');
  const explained = Boolean(f.impact?.trim());
  // The chips say what shows it, the tests and the second agent; the notes say how each checked.
  const know = trust.chips + trust.note;
  return `<section class="finding code-layer${dismissed ? ' dismissed' : ''}${disputed(f) ? ' is-disputed' : ''}" id="finding-${esc(f.id)}" data-anchor="${esc(reg(target))}">
    ${layerNavHtml(s)}${stepContextHtml(s, { goal: false })}${trust.dispute}${rowDisputes(s.rows)}
    <div class="finding-head">${findingSeverity(f)}<h1 aria-label="${esc(`Problem: ${f.title}`)}">${wordInline(f.title)}</h1></div>
    ${impactHtml(f, false, { detail: false })}${findingActions(f, target, dismissed)}${thread(target.key)}
    <div class="step-details code-details">
      ${f.detail ? detailsHtml('technical-detail', 'Technical detail', `<div class="prose" data-words>${md(f.detail)}</div>`, '', explained ? {} : { kind: 'technical-detail-only', initial: true }) : ''}
      ${detailsHtml('finding-trust', 'How we know', `<div class="trust-block">${know}</div>`)}
      ${s.rows.length ? detailsHtml('affected-behaviour', `Affected cases (${s.rows.length})`, behaviourRows(s.rows, false, false, true)) : ''}
      ${f.diagram ? detailsHtml('finding-diagram', 'How it happens (diagram)', `<div class="finding-diagram">${diagramHtml(f.diagram)}</div>`) : ''}
      ${x ? detailsHtml('finding-goal', 'Related goal', `<p>${wordText(goalLabel(x))}</p>${goalTools(x)}`) : ''}
    </div></section>`;
}
// The one quiet line above a step's title: the goal a problem belongs to, the part of the
// system the step lands in, and the way to see it on the map.
function stepPlace(s) {
  const f = findingById(s?.finding), x = intentById(s?.intent);
  const own = f && elementById(f.component ?? data.files[f.row?.file]?.component);
  if (own) {
    const parent = own.type === 'component' ? elementById(own.parent) : null;
    return { id: own.id, names: [parent?.name, own.name].filter(Boolean) };
  }
  const home = x && sumGoalHome(x, data);
  return home?.ids.length ? { id: home.ids[0], names: [], mostly: home.names } : null;
}
function stepContextHtml(s, { goal: withGoal = true } = {}) {
  const x = intentById(s?.intent);
  if (!s || !x) return '';
  const place = stepPlace(s);
  const round = data.delta && typeof roundStepTag === 'function' ? roundStepTag(s, data.delta, review) : '';
  // The goal keeps a word label at every width: "Goal 1 · title" (a badge where there is room),
  // "Housekeeping · title"; when narrow it takes a line of its own above the place.
  // A problem of a numbered goal leads back to that goal's page: the problem sits beneath it.
  const up = s.kind === 'finding' && x.number ? goalHref(x.id) : null;
  // Plain's problem page stacks it: "← Goal 1: title" in full, then the place and the map link.
  const stacked = isPlain() && Boolean(up);
  const goalInner = `${up ? '<span class="step-context-back" aria-hidden="true">←</span>' : ''}${x.number && !stacked ? `<span class="intent-no" aria-hidden="true">${x.number}</span>` : ''}<span class="step-context-label">${x.number ? `Goal ${x.number}` : houseName()}${stacked ? ':' : ''}</span>${stacked ? '' : '<span class="step-context-sep" aria-hidden="true">·</span>'}<span class="step-context-title">${wordText(x.title)}</span>`;
  const goal = s.kind !== 'finding' || !withGoal ? '' : up
    ? `<a class="step-context-goal step-context-goal-link is-numbered" href="${up}" data-fk="step-context-goal" title="${esc(`Back to ${goalLabel(x)}`)}" aria-label="${esc(`Back to ${goalLabel(x)}`)}">${goalInner}</a>`
    : `<span class="step-context-goal${x.number ? ' is-numbered' : ''}" title="${esc(goalLabel(x))}">${goalInner}</span>`;
  // Plain names no part of the system above a step: the Architecture tab and Code carry that.
  const where = !place || isPlain() ? '' : place.mostly ? `<span class="step-context-where">Mostly in ${esc(sumList(place.mostly))}</span>`
    : `<span class="step-context-where" title="${esc(place.names.join(' › '))}"><span class="visually-hidden">In </span>${place.names.map((name, i) => i < place.names.length - 1 ? `<span class="step-context-parent">${esc(name)}<span aria-hidden="true"> › </span></span>` : esc(name)).join('')}</span>`;
  const map = place && !isPlain() ? `<a class="step-context-map" href="${href('map', place.id, null, { goal: x.id })}" data-fk="step-context-map">Show on the map</a>` : '';
  return goal || where || round ? `<p class="step-context${stacked ? ' is-stacked' : ''}"><span class="step-context-inner">${goal}${where ? `<span class="step-context-place">${where}${map}</span>` : ''}${round ? `<span class="step-context-round">${round}</span>` : ''}</span></p>` : '';
}
function rowDisputes(rows) {
  return rows.map(({ intent, row }) => {
    const claim = intentById(intent).behaviour[row];
    const t = trustStatement({ row: true, claim });
    return t.dispute ? disputeHtml({ ...t.dispute, sentence: `${readerWho(claim) || 'A second agent'} disagrees with what the agent expected here, not with this problem.`, note: `${claim.when}: ${t.dispute.note || ''}` }) : '';
  }).join('');
}
// A case whose problem the reviewer dismissed: it is back in its goal, and says where it came from.
const fromDismissed = (r) => Boolean(r?.finding && review.dismissed?.[r.finding]);
// What a dismissal moved into this goal (a case from a dismissed problem), or out of it when it was
// undone (a case that belongs to a problem again); otherwise only code moved.
function movedByDismissal(s) {
  const x = s?.intent && intentById(s.intent);
  if (!x) return 'code';
  const scope = review.scopeReason?.[s.id] || review.scopeReason?.[s.merged];
  const rows = scope === 'dismissed' ? [...(s.unpinned ?? []), ...(s.tested ?? [])].map(({ intent, row }) => intentById(intent)?.behaviour[row]) : x.behaviour;
  return rows.some((r) => r?.finding && (scope === 'dismissed') === fromDismissed(r)) ? 'case' : 'code';
}
function behaviourRows(rows, grouped = false, showDisputes = true, compact = false) {
  return rows.map(({ intent, row }) => {
    const x = intentById(intent);
    const r = x.behaviour[row];
    const t = tBehaviour(x, row);
    const f = findingById(r.finding);
    const stop = stopById(r.seen);
    const code = f?.change ?? stop?.code[0] ?? x.changes.find((c) => !c.mechanical)?.key ?? x.changes[0]?.key;
    const trust = trustStatement({ row: true, grouped, capture: Boolean(storyboardPicture([stop], null, data.media, { includeBefore: true })), claim: r, tests: [r.tested] });
    const fk = `claim-${x.id}-${row}`;
    const capture = trust.capture || stop?.exhibit.kind === 'picture' ? `<button type="button" class="link seen-link" data-act="show-stop" data-stop="${esc(stop.id)}" data-fk="seen-${esc(fk)}">${trust.capture || 'Show diagram ›'}</button>` : '';
    const verdict = trust.second && verdictRecord(r)?.note ? detailsHtml(`reader-${fk}`, esc(trust.second), `<p>${wordText(verdictRecord(r).note)}</p>`) : esc(trust.second);
    return `<article class="behaviour-row${compact ? ' compact-behaviour' : ''}${ui.row === fk ? ' selected' : ''}" id="${esc(fk)}" data-anchor="${esc(reg(t))}">
      ${showDisputes ? disputeHtml(trust.dispute) : ''}<button class="claim-row" type="button" data-act="claim-row" data-change="${esc(code ?? '')}" data-stop="${esc(stop?.id ?? '')}" data-fk="${esc(fk)}" aria-label="${esc(`Behaviour: ${r.when}`)}" aria-pressed="${ui.row === fk}">${compact ? '<span class="when-label">When</span>' : ''}${wordInline(r.when)}</button>
      <dl class="row-compare${r.contradicted ? ' contradicted' : ''}"><div><dt>Before</dt><dd>${wordInline(r.before)}</dd></div>${r.contradicted ? contradictedHtml(r, f, current()?.finding === f?.id) : `<div><dt>Now</dt><dd>${wordInline(r.after)}</dd></div>`}</dl>
      <div class="row-tools">${trust.tests ? `<span>${trust.tests}</span>` : ''}${compact ? '' : capture}${f && !r.contradicted && current()?.finding !== f.id ? (fromDismissed(r) ? `<a class="seen-link dismissed-link" href="${findingHref(f)}">From a dismissed problem ›</a>` : `<a class="seen-link" href="${findingHref(f)}">${SEVERITY_LABEL[f.severity]} problem ›</a>`) : ''}${commentButton(t, 'Comment on this case')}</div>
      ${r.test ? `<p class="muted test-note">${wordInline(r.test)}</p>` : ''}${verdict}${thread(t.key)}</article>`;
  }).join('');
}
// `open`: the cases already sit behind one disclosure, so each shows whole, not folded again.
function plainRows(rows, finding = null, { open = false } = {}) {
  return rows.map(({ intent, row }) => {
    const x = intentById(intent), r = x.behaviour[row], t = tBehaviour(x, row);
    const f = findingById(r.finding);
    const stop = stopById(r.seen);
    // "When" is a quiet label beside the situation, as in Code, never glued into a sentence.
    const situation = plainField(r.when.replace(/^When\s+/i, ''), { start: true });
    // A case in a goal because its problem was dismissed says so, leads to it and starts open.
    const origin = !finding && fromDismissed(r);
    const label = `<span class="when-label">When</span> ${situation || wordText('This case')}${origin ? ' <span class="case-origin">From a dismissed problem</span>' : ''}`;
    // Under its problem, a case whose own outcome only says the explanation or the headline again
    // is not printed twice. Anything it says of its own shows, whole.
    const repeats = finding && !r.contradicted && [problemText(finding), plainFindingTitle(finding)].some((text) => sameWords(r.after, text));
    const nowHtml = repeats ? '<span class="muted">As described above.</span>' : plainField(r.after) || NO_PLAIN;
    const comparison = `<dl class="row-compare"><div><dt>Before</dt><dd>${plainField(r.before) || NO_PLAIN}</dd></div>${r.contradicted ? contradictedHtml(r, f, false) : `<div><dt>Now</dt><dd>${nowHtml}</dd></div>`}</dl>`;
    const rowStop = !finding && stop?.exhibit.kind !== 'picture' && stop;
    const tools = [
      rowStop ? `<button type="button" class="link" data-act="show-stop" data-stop="${esc(stop.id)}" data-fk="plain-${esc(intent)}-${row}">See the proof: ${authored(stop.title, 'recording')}</button>` : '',
      origin ? `<a class="seen-link dismissed-link" href="${findingHref(f)}">Read the dismissed problem ›</a>` : '',
    ].filter(Boolean).join('');
    const proof = tools ? `<div class="row-tools">${tools}</div>` : '';
    // Inside a goal's case, the same one line Code shows: test coverage and the second agent.
    const trust = finding ? null : trustStatement({ row: true, capture: Boolean(storyboardPicture([stop], null, data.media, { includeBefore: true })), claim: r, tests: [r.tested] });
    const facts = trust ? [trust.tests, trust.second].filter(Boolean).join(' ') : '';
    const key = `plain-row-${intent}-${row}`;
    const body = comparison + (facts ? `<p class="row-trust">${wordText(facts)}</p>` : '') + proof + thread(t.key);
    const disclosure = origin ? { kind: 'dismissed-case', initial: true } : { kind: `goal-comparison-${row}` };
    return `<article class="behaviour-row" id="claim-${esc(intent)}-${row}" data-anchor="${esc(reg(t))}">${finding || open ? `<h3>${label}</h3>${body}` : detailsHtml(key, label, body, 'plain-compare-disclosure', { ...disclosure, rowStop: rowStop?.id })}</article>`;
  }).join('');
}
// Layer 2, a goal explained: where it sits among the goals, its title, Before and Now, then the
// picture the agent drew of how it works, a few of its cases as situation and outcome ("In
// practice"), its problems (or one quiet line that it has none), and what waits folded: every
// case with its Before and Now and how it was checked, and the passing checks. The decision comes
// last, with the way into the code (Layer 3). A case from a dismissed problem stays in the open,
// whole, so a dismissal never hides it. No file, line or test metadata shows before a fold.
function goalDiagramHtml(x) {
  const d = x.picture;
  if (!d) return '';
  const body = d.type === 'shape' ? shapeHtml(d, { caption: false }) : diagramHtml(d);
  if (!body) return '';
  return `<figure class="goal-diagram goal-diagram-${esc(d.type)}">${d.caption ? `<figcaption>${wordText(d.caption)}</figcaption>` : ''}<div class="goal-diagram-body">${body}</div></figure>`;
}
function goalPracticeHtml(rows) {
  if (!rows.length) return '';
  const item = ({ intent, row }) => {
    const r = intentById(intent).behaviour[row];
    const situation = plainField(r.when.replace(/^When\s+/i, ''), { start: true }) || wordText('This case');
    return `<div><dt>${situation}</dt><dd>${plainField(r.after)}</dd></div>`;
  };
  return `<section class="goal-practice" aria-labelledby="goal-practice-h"><h2 id="goal-practice-h">In practice</h2><dl class="goal-practice-list">${rows.map(item).join('')}</dl></section>`;
}
// The goal's review status, beside its decision: open problems and what a second agent checked
// of the goal's own cases and problems, as two separate facts.
function goalStatusHtml(x, list = goalProblemList(x)) {
  const items = goalReviewStatus({ open: list.open.length, dismissed: list.dismissed.length,
    claims: [...x.behaviour, ...list.open, ...list.dismissed], anyReading: secondReadingDone(data.secondReading, data.findings) });
  return `<dl class="goal-status" aria-label="Review status of this goal">${items.map((i) => `<div class="tone-${i.tone}"><dt>${esc(i.label)}</dt><dd>${esc(i.value)}</dd></div>`).join('')}</dl>`;
}
function plainGoal(s, x, check) {
  const moved = ({ intent, row }) => fromDismissed(intentById(intent).behaviour[row]);
  const rows = [...s.unpinned, ...s.tested].sort((a, b) => a.row - b.row);
  const kept = rows.filter(moved), folded = rows.filter((r) => !moved(r));
  const list = goalProblemList(x);
  const problems = (list.open.length || list.dismissed.length ? goalProblemsHtml(x) : '') + goalStatusHtml(x, list);
  const diagram = goalDiagramHtml(x);
  // Two cases when a picture and open problems already fill the page, three otherwise; only cases
  // said in everyday words, so Layer 2 never says "technical detail" or "(technical wording)": a
  // case in technical wording waits in the fold, with its Before, and in Code.
  const cap = diagram && list.open.length ? 2 : 3;
  const everyday = ({ intent, row }) => { const r = intentById(intent).behaviour[row]; return plainText(r.after) && !plainTechnical(r.when) && !plainTechnical(r.after); };
  const practice = folded.filter(everyday).slice(0, cap);
  // One label, whatever "In practice" shows.
  const compareLabel = `Compare before &amp; after (${plural(folded.length, 'case')})`;
  const cases = folded.length ? detailsHtml('goal-context', compareLabel, `<section class="claim-rows">${plainRows(folded, null, { open: true })}</section>`, 'goal-compare-all', { kind: 'goal-cases' }) : '';
  const checked = check ? detailsHtml('goal-checked', 'How this was checked', check.html(), 'goal-checked', { kind: 'goal-checked' }) : '';
  const total = data.intents.filter((i) => i.number).length;
  const eyebrow = x.number && total > 1 ? `<p class="goal-eyebrow">Goal ${formatNumber(x.number)} of ${formatNumber(total)}</p>` : '';
  return `<div class="plain-reading is-goal${diagram ? ' has-diagram' : ''}">${rowDisputes(rows)}<header class="claim-head">${stepContextHtml(s)}${eyebrow}<h1>${wordText(x.title)}</h1>${compareHtml(x)}</header>
    ${diagram}${goalPracticeHtml(practice)}
    ${kept.length ? `<section class="claim-rows" aria-label="From a dismissed problem">${plainRows(kept)}</section>` : ''}
    ${problems}
    ${cases || checked ? `<div class="step-details goal-details">${cases}${checked}</div>` : ''}
    ${WORD_LIST}${codeBridge(s)}<div class="goal-decision">${goalTools(x, { check: s })}</div></div>`;
}
const WORD_LIST = '<div data-word-list></div>';
const plainStacked = () => matchMedia('(max-width: 759px)').matches;
// `proof` is plainProof(s): a passing check (`inline`) reads in the goal's own column.
function plainClaim(s, found) {
  const x = intentById(s.intent), f = findingById(s.finding);
  const check = found?.inline ? found : null, proof = check ? null : found;
  if (!f) return plainGoal(s, x, check);
  const t = tFinding(f), dismissed = Boolean(review.dismissed[f.id]);
  const rows = linkedRows(s);
  const trust = trustHtml(f, rows, proof?.kind === 'counterproof' ? null : proof?.kind, plainStacked() ? 'below' : 'right');
  const diagram = f.diagram ?? citations(s).find((stop) => stop.exhibit.kind === 'picture')?.exhibit.diagram;
  // An affected case shows right under the explanation only when it says something new: the
  // agent expected one thing and another happened. Otherwise it would repeat the explanation, so
  // it waits with any others under "What was it like before?".
  const inline = rows.length === 1 && Boolean(rows[0].contradicted);
  const before = rows.length ? `<section class="claim-rows${inline ? ' claim-rows-inline' : ''}"${inline ? ' aria-label="The case it affects"' : ''}>${plainRows(s.rows, f)}</section>` : '';
  const drawn = diagram ? diagramHtml(diagram) : '';
  const diagramBody = drawn ? `<div class="finding-diagram">${drawn}</div>` : '';
  const separateDiagram = !proof && !before && diagramBody;
  // The chips already say what shows it, the tests and the second agent: Plain does not say the
  // same three facts again in a sentence below them, only any note the agents left.
  const notes = trust.note + (separateDiagram ? '' : diagramBody);
  const contradictions = rows.filter((r) => r.contradicted);
  const paired = (r) => Boolean(plainText(r.after) && plainText(f.title));
  const expected = (text) => `<p class="contradiction-note">${text}</p>`;
  const contradiction = (contradictions.some(paired) ? expected(inline ? 'The coding agent expected something else: see below.' : 'The coding agent expected something else: see ‘What was it like before?’') : '')
    + contradictions.filter((r) => !paired(r)).map((r) => expected(`The agent expected: ${plainField(r.after) || NO_PLAIN}`)).join('');
  return `<div class="plain-reading finding${dismissed ? ' dismissed' : ''}" id="finding-${esc(f.id)}" data-anchor="${esc(reg(t))}">
    ${trust.dispute}${rowDisputes(s.rows)}${stepContextHtml(s)}<div class="finding-head">${findingSeverity(f)}<h1>${wordText(plainFindingTitle(f))}</h1></div>${impactHtml(f, proof?.kind === 'trace', { source: true })}${contradiction}
    ${inline ? before : ''}${findingActions(f, t, dismissed)}${thread(t.key)}
    <div class="step-details">${detailsHtml('plain-review-notes', 'How do we know this?', trust.chips + notes)}
    ${before && !inline ? detailsHtml('plain-before', `What was it like before? (${plural(rows.length, 'case')})`, before) : ''}
    <div data-word-list data-problem-words></div>
    ${separateDiagram ? detailsHtml('plain-diagram', 'How it happens (diagram)', diagramBody) : ''}</div>${codeBridge(s)}</div>`;
}
// ---------- Layer 3's file list ----------
// A path for the eye: the directory quiet, the file name strong, breaks only after a slash.
function pathHtml(path) {
  const cut = path.lastIndexOf('/') + 1;
  return `${cut ? `<span class="file-dir">${esc(path.slice(0, cut)).replaceAll('/', '/<wbr>')}</span>` : ''}<span class="file-base">${esc(path.slice(cut))}</span>`;
}
const worstSeverity = (flags) => ['high', 'medium', 'low'].find((level) => flags.some((f) => f.severity === level)) ?? null;
const partFlags = (key) => data.findings.filter((f) => f.change === key && !review.dismissed[f.id]);
// The live problems a listed file holds for this page: those of its parts, and the goal's own
// problems that name the file.
function fileFlags(row, reader) {
  const path = data.files[row.file].path;
  const owners = new Set(reader.groups.map((g) => g.intent));
  return data.findings.filter((f) => !review.dismissed[f.id] && (f.row ? f.row.file === row.file : f.path === path)
    && (row.keys.includes(f.change) || (!f.change && owners.has(f.intent))));
}
const FILE_STATUS_WORDS = { added: 'New', deleted: 'Deleted', renamed: 'Renamed' };
const partNumber = (reader, key) => reader.parts.indexOf(key) + 1;
const plainTitle = (text) => String(text ?? '').replace(/`/g, '');
function fileItemHtml(row, reader) {
  const file = data.files[row.file];
  const on = row === reader.row;
  const worst = worstSeverity(fileFlags(row, reader));
  const seen = row.keys.every((key) => !changeByKey(key).mechanical && fileRead(key, row.file));
  const many = !reader.part && row.keys.length > 1 ? plural(row.keys.length, 'part') : '';
  const round = roundFileNote(row.file);
  const word = FILE_STATUS_WORDS[file.status];
  const status = word ? `<span class="chip chip-${file.status === 'deleted' ? 'removed' : file.status}"${file.oldPath ? ` title="${esc(`Renamed from ${file.oldPath}`)}"` : ''}>${word}</span>` : '';
  const size = round.html || (status && file.status !== 'renamed' ? '' : `<span class="file-delta">${linesDelta(file.additions, file.deletions)}</span>`);
  const dot = worst ? `<span class="change-flag severity-dot-${worst}" title="${esc(`${SEVERITY_LABEL[worst]} problem in this file`)}" aria-hidden="true"></span>` : '';
  const name = [file.path, word ? `${word.toLowerCase()} file` : '', round.html ? '' : linesWords(file.additions, file.deletions), worst && `${SEVERITY_LABEL[worst].toLowerCase()} problem`, many, seen && 'read'].filter(Boolean).join(', ');
  // C on a focused row comments on what it opens: the file across parts, or the one part shown.
  const own = reader.part ?? (reader.house && row.keys.length === 1 ? row.keys[0] : null);
  const target = own ? tChange(changeByKey(own), intentById(changeByKey(own).intent)) : tFile(file);
  return `<li class="file-item${on ? ' is-active' : ''}${seen ? ' is-seen' : ''}${round.css}" data-anchor="${esc(reg(target))}"><button class="claim-row file-row" type="button" data-act="code-file" data-file="${row.file}"${row.group ? ` data-group="${esc(row.group)}"` : ''} data-keys="${esc(row.keys.join(' '))}" data-fk="code-file-${row.group ? `${esc(row.group)}-` : ''}${row.file}" aria-pressed="${on}" aria-label="${esc(name)}">
    <span class="file-name">${pathHtml(file.path)}</span><span class="file-side">${dot}${many ? `<span class="file-parts">${many}</span>` : ''}${seen ? '<span class="change-seen" aria-hidden="true">✓</span>' : ''}${status}${size}</span></button></li>`;
}
function fileListHtml(rows, reader) {
  return rows.length ? `<ol class="file-list">${rows.map((row) => fileItemHtml(row, reader)).join('')}</ol>` : '<p class="muted">No changed lines are linked here.</p>';
}
// Show every part's files, or one part's: a select with ‹ › to step part by part, and the chosen
// part's gist under it.
function partFilterHtml(reader) {
  const { parts, part } = reader;
  if (reader.house || parts.length < 2) return '';
  const option = (key, n) => {
    const c = changeByKey(key), worst = worstSeverity(partFlags(key));
    const text = `${n}. ${plainTitle(c.title)} · ${plural(c.files.length, 'file')}${worst ? ` · ${SEVERITY_LABEL[worst].toLowerCase()} problem` : ''}`;
    return `<option value="${esc(key)}"${part === key ? ' selected' : ''} aria-label="${esc(`Part ${text}`)}">${esc(text)}</option>`;
  };
  const step = (dir, label) => `<button type="button" class="part-step" data-act="part-step" data-dir="${dir}" data-fk="part-${dir > 0 ? 'next' : 'prev'}" aria-label="${label}" title="${label}"><span aria-hidden="true">${dir > 0 ? '›' : '‹'}</span></button>`;
  // Once filtered, the part's gist and its way back to all sit under the select, which keeps its width.
  const reset = '<button type="button" class="link quiet part-all" data-act="part" data-key="" data-fk="part-all">All parts</button>';
  const c = part && changeByKey(part), worst = part && worstSeverity(partFlags(part));
  const active = c ? `<div class="part-active" data-anchor="${esc(reg(tChange(c, intentById(c.intent))))}">${c.gist ? `<p class="part-gist">${wordInline(c.gist)}</p>` : ''}${worst ? severityTag(worst) : ''}${reset}</div>` : '';
  return `<div class="part-filter">${step(-1, 'Previous part')}<select class="part-select" data-act="part-select" data-fk="part-select" aria-label="Files of"><option value=""${part ? '' : ' selected'}>All parts (${parts.length})</option>${parts.map((key, i) => option(key, i + 1)).join('')}</select>${step(1, 'Next part')}</div>${active}`;
}
// Over a goal's file read across its parts: the parts in it, each a way to show that part alone.
// One part shown of a goal of several: which one, and a way back to all of them (on a phone the
// file list is a tab away, so the code pane carries its own).
function partStripHtml(reader) {
  const keys = reader.row?.keys ?? [];
  if (!reader.house && reader.part && reader.parts.length > 1) {
    return `<div class="part-context"><span>Part ${partNumber(reader, reader.part)} of ${reader.parts.length}</span><button type="button" class="link quiet part-all" data-act="part" data-key="" data-fk="part-all-code">All parts</button></div>`;
  }
  if ((reader.change && !reader.house) || !keys.length) return '';
  const pill = (key) => {
    const c = changeByKey(key), title = `<span class="part-pill-title">${mdInline(c.title, { links: false })}</span>`;
    if (reader.house) return `<span class="part-pill is-static" title="${esc(plainTitle(c.title))}">${title}</span>`;
    const n = partNumber(reader, key);
    return `<button type="button" class="part-pill" data-act="part" data-key="${esc(key)}" data-fk="part-pill-${esc(key)}" aria-label="${esc(`Show only part ${n}: ${plainTitle(c.title)}`)}" title="${esc(`Show only this part: ${plainTitle(c.title)}`)}"><span class="part-no" aria-hidden="true">${n}</span>${title}</button>`;
  };
  return `<div class="part-strip" role="group" aria-label="${reader.house ? 'Routine edits in this file' : 'Parts in this file'}"><span class="part-strip-label">${reader.house ? 'Edits here' : keys.length === 1 ? 'Part' : 'Parts'}</span>${keys.map(pill).join('')}</div>`;
}
// Below a file read across parts: each part's note and its comments, folded unless it has a thread.
function partNotesHtml(reader) {
  const keys = reader.row?.keys ?? [];
  if (!keys.length) return '';
  const items = keys.map(changeByKey).map((c) => {
    const t = tChange(c, intentById(c.intent)), talk = thread(t.key);
    const n = reader.house ? '' : `<span class="part-no" aria-hidden="true">${partNumber(reader, c.key)}</span>`;
    return { talk, html: `<section class="part-note" data-anchor="${esc(reg(t))}"><h3>${n}${wordInline(c.title)}</h3>${c.note ? `<div class="prose change-note" data-words>${md(c.note)}</div>` : ''}${review.finishedAt ? '' : `<div class="claim-tools">${commentButton(t, 'Comment on this change')}</div>`}${talk}</section>` };
  });
  const label = `${review.finishedAt ? 'Notes' : 'Notes and comments'} (${plural(keys.length, reader.house ? 'edit' : 'part')})`;
  return detailsHtml('part-notes', label, items.map((item) => item.html).join(''), 'part-notes', { kind: 'code-part-notes', initial: items.some((item) => item.talk) });
}
// A goal's problems in Layer 3, folded: each opens its own code; dismissed ones follow, marked.
function codeProblemsFold(x) {
  const { open, dismissed } = goalProblemList(x);
  if (!open.length && !dismissed.length) return '';
  const ranked = [...open].sort((a, b) => (PROBLEM_RANK[a.severity] ?? 3) - (PROBLEM_RANK[b.severity] ?? 3));
  const item = (f, gone = false) => {
    const step = reviewStep(findingStepId(f.id));
    return `<li${gone ? ' class="is-dismissed"' : ''}><a class="code-problem" href="${findingHref(f)}" data-fk="code-problem-${esc(f.id)}">${findingSeverity(f)}<span class="code-problem-title">${wordInlineUnlinked(f.title)}</span></a>${gone ? '<span class="decision-tag">Dismissed</span>' : (step && decisionTag(step)) || ''}</li>`;
  };
  const label = open.length ? `${x.housekeeping ? 'Problems in these edits' : 'Problems in this goal'} (${open.length})${ranked[0] ? ` ${findingSeverity(ranked[0])}` : ''}` : `Dismissed problems (${dismissed.length})`;
  return detailsHtml(`code-problems-${x.id}`, label, `<ul class="code-problem-list">${ranked.map((f) => item(f)).join('')}${dismissed.map((f) => item(f, true)).join('')}</ul>`, 'code-problems', { kind: 'code-goal-problems' });
}
// A goal's cases by how far tests cover them, folded in Layer 3 (Layer 2 tells them in words).
function codeCasesFold(s, x) {
  const unpinned = s.unpinned ?? [], tested = s.tested ?? [];
  const groups = [
    ['No test covers these', unpinned.filter(({ intent, row }) => intentById(intent).behaviour[row].tested !== 'partly')],
    ['Tests cover part of these', unpinned.filter(({ intent, row }) => intentById(intent).behaviour[row].tested === 'partly')],
    ['Covered by tests', tested],
  ].filter(([, list]) => list.length);
  const total = unpinned.length + tested.length;
  if (!total) return '';
  const body = groups.map(([label, list]) => `<section class="claim-rows"><h3>${label}</h3>${behaviourRows(list, true, false)}</section>`).join('');
  return detailsHtml(`code-cases-${x?.id ?? s.id}`, `Cases &amp; test coverage (${total})`, body, 'code-cases', { kind: 'code-goal-cases' });
}
function codeDiagramFold(x) {
  if (!x?.picture) return '';
  const body = x.picture.type === 'shape' ? shapeHtml(x.picture, { caption: false }) : diagramHtml(x.picture);
  return detailsHtml(`goal-picture-${x.id}`, x.picture.caption ? `Goal diagram: ${wordText(x.picture.caption)}` : 'Goal diagram', body, 'goal-picture', { kind: 'code-goal-diagram' });
}
// The quiet line under a Layer 3 title: what this page holds and how large it is.
function codeMetaHtml(parts) {
  const shown = parts.filter(Boolean);
  return shown.length ? `<p class="code-meta">${shown.join('<span class="code-meta-sep" aria-hidden="true">·</span>')}</p>` : '';
}
const goalSize = (x) => x?.files?.length ? `${plural(x.files.length, 'file')} ${linesDelta(x.additions ?? 0, x.deletions ?? 0)}` : '';
function claimHtml(s, steps) {
  if (!s) { const x = intentById(ui.route.goal); return overviewHtml(steps, { peek: true }) + (x ? `<section class="after-claim"><h2>${esc(goalLabel(x))}</h2>${goalTools(x, { beforeNow: true })}</section>` : ''); }
  const x = intentById(s.intent);
  if (s.kind === 'finding') return findingClaim(findingById(s.finding), x, s);
  // Layer 3 for a goal, its remaining code and the routine edits: the way back out, a compact
  // title, the files to read (each opens in the code pane), the rest folded, then the decision.
  const reader = codeReader(s);
  const rows = [...(s.unpinned ?? []), ...(s.tested ?? [])];
  const top = `${layerNavHtml(s)}${stepContextHtml(s)}${rowDisputes(rows)}`;
  const decide = (tools) => tools ? `<div class="code-decision">${tools}</div>` : '';
  if (s.kind === 'housekeeping') {
    // The housekeeping goal's own edits sit under the page title; another goal's routine edits
    // keep that goal's name.
    const house = x?.housekeeping ? x : null;
    const edits = s.groups.reduce((n, g) => n + g.changes.length, 0);
    const groups = s.groups.map((g) => {
      const goal = intentById(g.intent), own = goal?.housekeeping;
      // Another goal's routine edits keep that goal's own comment and its thread; the
      // housekeeping's own sit in the decision below.
      const tools = own ? '' : goalTools(goal, { label: 'Comment on this goal' });
      return `<section class="code-changes house-group${own ? ' is-own' : ''}">${own ? '' : `<h2>${wordText(goalLabel(goal))}</h2>`}${fileListHtml(reader.rows.filter((row) => row.group === g.intent), reader)}${tools}</section>`;
    }).join('');
    const details = (house ? codeProblemsFold(house) : '') + codeCasesFold(s, house);
    const tools = house ? goalTools(house, { label: 'Comment', check: s }) : stepCheck(s) ? `<div class="claim-tools has-check">${stepCheck(s)}</div>` : '';
    // Only edits with no situation and no open problem are "safe to skim". (Without a housekeeping
    // goal the step holds other goals' routine edits; their problems belong to those goals.)
    const skim = !rows.length && !(house && goalProblemList(house).open.length);
    return `<div class="code-layer is-house"><header class="claim-head code-head">${top}<h1>Housekeeping</h1>${codeMetaHtml([house ? wordText(house.title) : '', `${plural(edits, 'routine edit')}${skim ? ', safe to skim' : ''}`])}</header>
      ${groups}${details ? `<div class="step-details code-details">${details}</div>` : ''}${decide(tools)}</div>`;
  }
  // The rest of a goal's code is the changes no problem opens: the goal's whole size would overstate it.
  const meta = s.kind === 'code' ? ['The rest of its code'] : [goalSize(x)];
  const details = codeProblemsFold(x) + (s.kind === 'behaviour' ? codeCasesFold(s, x) + codeDiagramFold(x) : '');
  // The goal's own code step, when it is not folded in, approves what the outline lists: its
  // re-check shows here too, so a changed note never hides under the goal's Checked.
  const code = goalCodeStep(s);
  const codeRecheck = code ? roundRecheckHtml(code, data.delta, review, true).replace('<p class="round-banner">', '<p class="round-banner"><strong>Its code:</strong> ') : '';
  return `<div class="code-layer is-goal"><header class="claim-head code-head">${top}<h1>${wordText(goalLabel(x))}</h1>${codeMetaHtml(meta)}</header>${codeRecheck}
    <section class="code-changes code-files" aria-labelledby="code-files-h"><h2 id="code-files-h">Files <span class="sum-subcount">${reader.rows.length}</span></h2>${partFilterHtml(reader)}${fileListHtml(reader.rows, reader)}</section>
    ${details ? `<div class="step-details code-details">${details}</div>` : ''}${decide(goalTools(x, { label: 'Comment', check: s, codeCheck: code }))}</div>`;
}
// ---------- evidence / file peeks / components ----------
function defaultChange(s) {
  return s?.opens[0] ?? s?.changes?.[0] ?? s?.groups?.[0]?.changes[0] ?? null;
}
function citations(s) {
  if (!s) return [];
  const f = findingById(s.finding);
  const rows = s.rows ?? [...(s.unpinned ?? []), ...(s.tested ?? [])];
  const claims = rows.map(({ intent, row }) => intentById(intent)?.behaviour[row]).filter(Boolean);
  const preferred = f && findingPicture(f, claims)?.stop?.id;
  return [...new Set([preferred, ...claims.filter((r) => r.contradicted).map((r) => r.seen), f?.seen, ...claims.map((r) => r.seen), ...(s.captures ?? [])])].map(stopById).filter(Boolean);
}
// Layer 3 of a goal, its remaining code and the routine edits: one list of the files its parts
// touch, in the order the parts name them. A goal of several parts can show one part's files
// (ui.change) or all of them; the routine edits list each goal's files under that goal. The code
// pane shows one file at a time: every listed part's lines in it, overlapping runs merged once.
const READER_KINDS = new Set(['behaviour', 'code', 'housekeeping']);
function mergedRuns(runs) {
  const out = [];
  for (const run of [...runs].sort((a, b) => a.file - b.file || a.hunk - b.hunk || a.from - b.from)) {
    const last = out.at(-1);
    if (last && last.file === run.file && last.hunk === run.hunk && run.from <= last.to + 1) last.to = Math.max(last.to, run.to);
    else out.push({ ...run });
  }
  return out;
}
// The file list is the step's own: a file peek in the code pane leaves it in place, with the
// peeked file marked when the list has it (evidenceState then gives the pane no reader).
function codeReader(s) {
  if (!s || isPlain() || !READER_KINDS.has(s.kind)) return null;
  const house = s.kind === 'housekeeping';
  const groups = (house ? s.groups.map((g) => ({ intent: g.intent, keys: g.changes }))
    : [{ intent: s.intent, keys: s.kind === 'code' ? s.changes : goalDisplayedChanges(intentById(s.intent)).map((c) => c.key) }])
    .map((g) => ({ ...g, keys: g.keys.filter(changeByKey) }));
  const parts = groups.flatMap((g) => g.keys);
  const asked = ui.allParts ? null : ui.change ?? (ui.route.changeFromRow ? null : ui.route.change);
  // A goal of one part always shows it; the routine edits are listed whole, an asked part only picks the file.
  const focus = parts.includes(asked) ? asked : null;
  const part = house ? null : parts.length === 1 ? parts[0] : focus;
  const rows = [];
  for (const g of groups) for (const key of g.keys) {
    if (part && key !== part) continue;
    for (const file of changeByKey(key).files) {
      let row = rows.find((r) => r.file === file && r.group === (house ? g.intent : null));
      if (!row) rows.push(row = { file, group: house ? g.intent : null, keys: [] });
      if (!row.keys.includes(key)) row.keys.push(key);
    }
  }
  const peek = ui.route.file != null;
  const routeRow = peek ? null : asRow(ui.route.row);
  const picked = ui.codeFile != null && rows.find((r) => r.file === ui.codeFile && (!ui.codeGroup || r.group === ui.codeGroup));
  // A line's address picks the row whose parts show that line (the same file can be listed under
  // two goals' routine edits), else the first row of its file.
  const lineRows = routeRow ? rows.filter((r) => r.file === routeRow.file && (!focus || r.keys.includes(focus))) : [];
  const lineRow = lineRows.find((r) => r.keys.some((key) => changeByKey(key).excerpts.some((run) => showsRow(run, routeRow)))) ?? lineRows[0];
  const row = peek ? rows.find((r) => r.file === ui.route.file) ?? null
    : picked || lineRow || (house && focus && rows.find((r) => r.keys.includes(focus))) || rows[0] || null;
  const runs = row ? mergedRuns(row.keys.flatMap((key) => changeByKey(key).excerpts.filter((run) => run.file === row.file))) : [];
  // The address's line stays marked while the reviewer has not picked another file or part, or
  // while the code on screen still shows it.
  const untouched = ui.codeFile == null && !ui.change && !ui.allParts;
  const marked = routeRow && row?.file === routeRow.file && (untouched || runs.some((run) => showsRow(run, routeRow))) ? routeRow : null;
  const single = part ?? (house && row?.keys.length === 1 ? row.keys[0] : null);
  return { house, groups, parts, part, rows, row, file: row?.file ?? null, runs, marked, change: single ? changeByKey(single) : null };
}
function evidenceState(s) {
  const stops = citations(s);
  const requested = stopById(ui.stop ?? ui.route.stop);
  const preferred = plainProof(s);
  if (preferred && !stops.includes(preferred.stop)) stops.unshift(preferred.stop);
  if (requested && !stops.includes(requested)) stops.unshift(requested);
  const chosen = requested ?? preferred?.stop ?? stops[0];
  const options = [];
  const actualFinding = findingById(s?.finding);
  const explicitChange = ui.change ?? ui.route.change;
  const reader = ui.route.file != null ? null : codeReader(s);
  // A finding with a stored file path outside the diff (no row and no linked change) opens that
  // file rather than falling back to an unrelated change of the goal.
  const fFile = !explicitChange && actualFinding && !defaultChange(s) && !actualFinding.row ? findingFile(actualFinding) : null;
  const change = reader ? reader.change : changeByKey(explicitChange ?? defaultChange(s) ?? (fFile != null ? null : !s ? null : goalStepChange(s.intent)));
  const file = !reader && !change && fFile != null ? fFile : null;
  // A marked line belongs to the change on screen: once the reviewer picks another change, the
  // address's line (or the problem's) stays marked only if that change shows it.
  const shows = (r) => Boolean(r && change?.excerpts.some((run) => showsRow(run, r)));
  const routeRow = asRow(ui.route.row);
  const marked = reader ? reader.marked : routeRow ? (!ui.change || ui.change === ui.route.change || shows(routeRow) ? routeRow : null)
    : (ui.change || ui.route.change) && change?.key !== actualFinding?.change ? null : actualFinding?.row;
  const hasCode = change || marked || file != null || reader?.row || chosen?.code.length;
  if (hasCode || s) options.push('code');
  if (stops.length) options.push('capture');
  // Layer 3 is the code: every step opens on it when it has some. Proof waits a tab away, unless
  // the reviewer chose a proof, or the address names one for a goal (a problem keeps its line).
  // The address's view=code (Inspect the code) is where the page starts: a proof the reviewer
  // then picks (a case with a recording) opens.
  const proofAsked = ui.stop || (ui.route.stop && s?.kind !== 'finding');
  const mode = ui.mode ?? (ui.stop && chosen ? 'capture' : ui.route.codeFirst || ui.route.change || ui.route.row || ui.row ? 'code' : !isPlain() && hasCode && !proofAsked ? 'code' : chosen ? 'capture' : 'code');
  return { stops, stop: chosen, counterproof: chosen === preferred?.stop ? preferred?.counterproof : false, options, mode, marked, file, reader,
    change: reader ? change : change ?? (file != null ? null : changeByKey(chosen?.code[0])) };
}
// The right pane shows the Code or the Proof. On a phone the left pane is a tab of its own: a
// problem, or a goal's outline of its changes.
const modeLabel = { code: 'Code', capture: 'Proof' };
const stepKind = (s) => s?.kind === 'finding' ? 'Problem' : s?.kind === 'behaviour' ? 'Goal' : 'Notes';
const outlineLabel = (s) => s?.kind === 'finding' ? 'Problem' : 'Outline';
function evidenceSwitch(e, phone = false, s = null) {
  const value = (m) => `${phone ? 'phone' : 'ev'}-${m}`;
  return (e.options.length > 1 || phone) ? `<div class="evidence-switch${phone ? ' phone-switch' : ''}" role="group" aria-label="${phone ? 'Workbench panes' : 'Right pane'}">
    ${(phone ? ['claim', ...e.options] : e.options).map((m) => named('mode', modeLabel[m] ?? outlineLabel(s), ` data-mode="${m}" aria-pressed="${(phone ? ui.phone : e.mode) === m}"`, value(m))).join('')}
  </div>` : '';
}
function lineNumber(row) {
  const line = data.files[row.file].hunks[row.hunk].rows[row.row];
  return line[2] ?? line[1];
}
function codePath(row, to) {
  const path = data.files[row.file].path;
  const line = data.files[row.file].hunks[row.hunk].rows[row.row];
  const key = rowKeyOf(row);
  return `<a class="link code-line-link" href="${to(key)}" aria-label="${esc(`Line ${line[2] ?? line[1]} in ${path}`)}">${esc(path)}:${line[2] ?? line[1]}</a>`;
}
function storedCodeFiles({ change, marked, file, reader }) {
  const files = ui.route.file != null ? [ui.route.file] : reader ? [reader.file] : [marked?.file, file, ...(change?.files ?? [])];
  const hasCode = (i) => Boolean(typeof activeCodeFile === 'function' ? activeCodeFile(i).file?.code : data.files[i]?.code);
  return [...new Set(files)].filter(hasCode);
}
// `switcher`: the Code | Proof switch, placed in the code's own header row so the code starts higher.
function codeEvidence(e, switcher = '') {
  const { change, marked, file, reader } = e;
  const targetFile = file != null ? data.files[file] : null;
  const runs = reader ? reader.runs : change?.excerpts ?? (targetFile ? targetFile.hunks.map((h, k) => ({ file, hunk: k, from: 0, to: h.rows.length - 1 })) : []);
  const stored = storedCodeFiles(e);
  const filesInScope = (reader ? [reader.file] : [...new Set([marked?.file, file, ...(change?.files ?? [])])]).filter((i) => Number.isInteger(i) && data.files[i]);
  const round = typeof isRoundScope === 'function' && isRoundScope();
  const key = marked && rowKeyOf(marked);
  const compact = current()?.kind === 'finding';
  // A file read across parts, or a routine edit, is headed by its path: its excerpts need no other.
  const pathHead = Boolean(reader?.row && !marked && (reader.house || !change));
  const path = !pathHead;
  let primary = '';
  const step = { blocks: [], lines: 0 };
  if (round) {
    primary = filesInScope.map((i) => roundFileDiffHtml(i, marked?.file === i ? key : null, { path })).join('');
  } else {
    const source = stored.filter((i) => sourceView(i) !== 'diff');
    const run = marked && runs.find((v) => showsRow(v, marked));
    const markedBlock = marked && !source.includes(marked.file) && typeof replacementBlockAt === 'function'
      && replacementBlockAt(data.files[marked.file].hunks[marked.hunk].rows, marked.row, run);
    const largeReplacement = Boolean(markedBlock && markedBlock.delCount + markedBlock.addCount > CODE_WINDOW);
    // A large replacement opens focused on the marked line; the rest of its run (a merged run can
    // go on past it) still follows, so no edit of the run drops out of the code.
    const focusRun = largeReplacement ? { ...run, from: markedBlock.delStart, to: markedBlock.addEnd } : null;
    const context = marked && !source.includes(marked.file) && !largeReplacement && reviewExcerptRange(data.files, marked, null, runs.filter((v) => v !== run));
    const around = (v, shown) => [
      ...(v.from < shown.from ? [{ ...v, to: shown.from - 1 }] : []),
      ...(v.to > shown.to ? [{ ...v, from: shown.to + 1 }] : []),
    ];
    const shownPart = focusRun ?? context;
    const other = shownPart ? runs.flatMap((v) => v !== run ? [v] : around(v, shownPart)) : runs;
    const classic = other.filter((v) => !source.includes(v.file));
    step.lines = context ? context.to - context.from + 1 : largeReplacement ? CODE_WINDOW : 0;
    primary = largeReplacement ? excerptHtml(focusRun, key, { focus: true, path }) : context ? excerptHtml(context, key, { path }) : '';
    for (const i of source) primary += sourceExcerpt(i, runs.filter((v) => v.file === i), marked?.file === i ? key : null,
      { compact, step, additional: compact && Boolean(primary) });
    for (const group of byFile(classic)) {
      if (!compact) primary += excerptHtml(group, null, { path });
      else for (const item of group) {
        const lines = item.to - item.from + 1;
        if (!primary) { primary = excerptHtml(item); step.lines += lines; }
        else step.blocks.push({ ...item, lines, range: rangeOf(item), body: typeof diffRunHtml === 'function' ? diffRunHtml(item.file, item.hunk, item.from, item.to) : tableHtml(item.file, item.hunk, item.from, item.to) });
      }
    }
  }
  const blocks = stepCodeBlocks(step.lines, step.blocks);
  const location = ({ file, range }) => `${data.files[file].path}${range ? `:${range}` : ''}`;
  const open = blocks.open.map((b) => `<section class="step-code-block" data-source="${b.file}"><h3>${esc(location(b))}</h3>${b.body}</section>`).join('');
  const places = blocks.closed.map((b, i) => detailsHtml(`other-place-${i}`,
    `<span>${esc(b.title || change?.title || 'Code')}</span><small>${esc(location(b))}</small>`, b.body, 'other-code-place')).join('');
  // A goal's file read across its parts belongs to the file; one part's code to that part.
  const shownFile = targetFile ?? (reader?.row ? data.files[reader.file] : null);
  const t = change ? tChange(change, intentById(change.intent)) : shownFile ? tFile(shownFile) : null;
  const notes = change?.note ? `<div class="prose change-note" data-words>${md(change.note)}</div>` : '';
  const actions = t && !(reader && !change) ? `<div class="claim-tools">${commentButton(t, change ? 'Comment on this change' : 'Comment on this file')}</div>` : '';
  const changeInfo = reader && !change ? partNotesHtml(reader)
    : compact && t ? detailsHtml('change-notes', `${notes ? 'Code notes' : 'Code'}${review.finishedAt ? '' : ' and comments'}`, notes + actions) : notes + actions;
  const tools = typeof codeToolsBar === 'function' ? codeToolsBar(stored[0] ?? filesInScope[0] ?? 0, { hasCode: stored.length > 0 }) : (stored.length ? sourceTools(stored[0]) : '');
  const fileLink = (i) => `<a class="code-file-title" href="${peekHref(i)}" data-act="peek" data-fk="code-file-peek" title="Open the whole file" aria-label="${esc(`Peek at file ${data.files[i].path}`)}">${pathHtml(data.files[i].path)}</a>`;
  const heading = marked ? `Code at line ${lineNumber(marked)}` : pathHead ? fileLink(reader.file) : change ? esc(change.title) : shownFile ? esc(shownFile.path) : 'Code';
  return `<section class="evidence-code"${t ? ` data-anchor="${esc(reg(t))}"` : ''}>
    <div class="evidence-code-head${switcher ? ' has-switch' : ''}"><h2>${heading}</h2>${marked ? codePath(marked, (id) => stepHref(ui.route.id, `row:${id}`)) : ''}${switcher}</div>
    ${reader ? partStripHtml(reader) : ''}${tools}
    ${primary || '<p class="muted">No text diff is linked here.</p>'}
    ${open ? `<section class="step-code-blocks" aria-label="Also changed in this step">${open}</section>` : ''}
    ${places ? detailsHtml('more-places', `${open ? 'More changed in this step' : 'Also changed in this step'} (${plural(blocks.closedLines, 'line')})`, places, 'other-code-places') : ''}
    ${changeInfo}${t ? thread(t.key) : ''}
  </section>`;
}
function filePeek(i, key) {
  const file = data.files[i];
  const t = tFile(file);
  const round = typeof isRoundScope === 'function' && isRoundScope();
  const active = typeof activeCodeFile === 'function' ? activeCodeFile(i).file : file;
  const runs = file.hunks.map((h, k) => ({ file: i, hunk: k, from: 0, to: h.rows.length - 1 }));
  const tools = typeof codeToolsBar === 'function' ? codeToolsBar(i, { hasCode: Boolean(active.code) }) : (file.code ? sourceTools(i) : '');
  const meta = round
    ? `Since Round ${esc(data.delta.previousRound)} · ${delta(active.additions, active.deletions)}`
    : `${STATUS_LABEL[file.status] ?? file.status} · ${delta(file.additions, file.deletions)}`;
  const body = round ? roundFileDiffHtml(i, key, { peek: true })
    : file.code && sourceView(i) !== 'diff' ? sourceExcerpt(i, runs, key, { peek: true })
    : file.hunks.map((h, k) => `<section class="excerpt"><div class="excerpt-head"><span class="range">Hunk ${k + 1}</span>${h.context ? `<span class="mono muted">${esc(h.context)}</span>` : ''}</div>${typeof diffRunHtml === 'function' ? diffRunHtml(i, k, 0, h.rows.length - 1, key) : tableHtml(i, k, 0, h.rows.length - 1, key)}</section>`).join('') || '<p class="muted">No text diff to show.</p>';
  return `<section class="file-peek" data-anchor="${esc(reg(t))}"><header class="evidence-code-head"><h2>${esc(file.path)}</h2>${named('return', 'Return to step', ' aria-label="Close file peek and return to step"')}</header>
    <div class="peek-meta">${meta} ${commentButton(t, 'Comment on this file')}</div>${thread(t.key)}
    ${tools}
    ${body}
  </section>`;
}
function shotImage(m, side, r, scale, s, outline = false, overlay = '') {
  const x = m[side];
  const marks = outline ? (m.view?.diff ?? []).map((b) => `<span class="diff-box" style="left:${(b.x - r.x) * scale}px;top:${(b.y - r.y) * scale}px;width:${b.width * scale}px;height:${b.height * scale}px"></span>`).join('') : '';
  const tag = s ? 'div' : 'span';
  return `<${tag} class="shot-crop" style="width:${r.width * scale}px;height:${r.height * scale}px"><img src="${esc(x.src)}" width="${esc(x.width)}" height="${esc(x.height)}" alt="${s ? esc(`${SIDE_NAME[side]}: ${s.title}`) : ''}" style="width:${x.width * scale}px;height:${x.height * scale}px;left:${-r.x * scale}px;top:${-r.y * scale}px">${marks}${overlay}</${tag}>`;
}
function shotsHtml(s, variant = '', part = '') { return `<div data-shots="${esc(s.id)}"${variant ? ` data-preferred-variant="${esc(variant)}"` : ''}${part ? ` data-shot-part="${part}"` : ''}></div>`; }
function positionShots() {
  for (const el of document.querySelectorAll('[data-shots]')) {
    const s = stopById(el.dataset.shots);
    if (el.clientWidth && el.dataset.room !== String(el.clientWidth)) {
      el.dataset.room = String(el.clientWidth);
      el.innerHTML = shotContent(s, el.clientWidth, el.dataset.preferredVariant, el.dataset.shotPart);
    }
  }
}
function shotContent(s, room, preferredVariant, part) {
  const items = s.exhibit.items.map((k) => data.media[k]).filter(Boolean);
  const width = (m) => Math.max(...['before', 'after'].filter((k) => m[k]).map((k) => shotFrame(m, k).width));
  const m = items.find((v) => v.id === (ui.variant.get(s.exhibit.group) ?? (ui.route.stop === s.id && ui.route.media))) ?? (preferredVariant && items.find((v) => v.variant?.toLowerCase() === preferredVariant)) ?? chooseShot(items, room, width);
  if (!m) return '<p class="muted">These screenshots are missing.</p>';
  const preferred = ui.side.get(s.id) ?? (ui.route.stop === s.id && ui.route.side);
  const side = preferred && m[preferred] ? preferred : m.after ? 'after' : 'before';
  const x = m[side];
  const both = m.before && m.after;
  const outline = ui.diff.has(s.id);
  const tool = (name, label, pressed, extra, fk) => named(name, esc(label), ` aria-pressed="${pressed}" ${extra}`, fk);
  const switches = `<div class="capture-tools">
    ${items.length > 1 ? `<div role="group" aria-label="Screen width">${items.map((v) => tool('shot-variant', shotLabel(v), v === m, `data-group="${esc(s.exhibit.group)}" data-id="${esc(v.id)}"`, `var-${s.id}-${v.id}`)).join('')}</div>` : ''}
    ${both ? `<div role="group" aria-label="Version shown">${Object.entries(SIDE_NAME).map(([k, label]) => tool('shot-side', label, k === side, `data-stop="${esc(s.id)}" data-side="${k}"`, `side-${s.id}-${k}`)).join('')}</div>` : ''}
    ${both && m.view?.diff ? tool('shot-diff', 'Show what differs', outline, `data-stop="${esc(s.id)}"`, `diff-${s.id}`) : ''}
  </div>`;
  const tools = part === 'image' ? '' : switches;
  if (!x || !x.src) return `${tools}<p class="muted">${x ? 'The image file is missing.' : side === 'before' ? 'New screen: there was no before.' : 'Removed screen: there is no now.'}</p>`;
  const r = shotFrame(m, side);
  const { scale } = pictureFit(r.width, room, 11);
  const picture = part === 'tools' ? '' : shotImage(m, side, r, scale, s, outline);
  const open = part === 'image' ? '' : shotOpen(m, side, s, scale < 1 && !isPlain() ? 'Show larger at actual size' : 'Show larger', scale < 1 ? `Shown at ${Math.round(scale * 100)}% · ` : '', s.id, part !== 'tools');
  return tools + picture + open;
}
const shapeStop = (s) => s?.exhibit.kind === 'picture' && s.exhibit.diagram.type === 'shape';
function captureEvidence(s, stops, { counterproof = false, compact = false } = {}) {
  if (!s) return '';
  const t = tStop(s), kind = s.exhibit.kind;
  const others = stops.filter((v) => v !== s);
  const say = authoredProse(s.say);
  const caption = `<p class="capture-say">${say}</p>`;
  const otherProof = compact && isPlain() && others.length ? `<section class="other-proofs">${others.map((v, i) => detailsHtml(`proof-${v.id}`, authored(v.title, 'Proof'), captureEvidence(v, [v]), '', { kind: `other-proof-${i}` })).join('')}</section>` : '';
  const titles = otherProof && current()?.kind === 'behaviour' ? others.map((v) => plainText(v.title) || 'Proof') : [];
  const otherLabel = otherProof ? ` · ${plural(others.length, 'more example')}${titles.length ? `: ${titles.join('; ')}` : ''}` : '';
  const run = kind === 'run' && data.media[s.exhibit.id];
  const lineCount = run ? DEMO_SIDES.reduce((n, side) => n + outputLines(run[side]).length, 0) : 0;
  const body = kind === 'demo' ? `<div data-demo-stop="${esc(s.id)}"${compact ? ' data-compact' : ''}></div>`
    : kind === 'shots' && compact && isPlain() ? `${shotsHtml(s, counterproof || '', 'image')}${detailsHtml(`shot-options-${s.id}`, `Screenshot options${esc(otherLabel)}`, caption + shotsHtml(s, counterproof || '', 'tools') + otherProof, '', { kind: 'screenshot-options' })}`
    : kind === 'shots' ? shotsHtml(s, counterproof || '')
    : kind === 'run' && compact && !isPlain() ? runHtml(s, false, true) + detailsHtml(`run-full-${s.id}`, `Full run output (${plural(lineCount, 'line')})`, runHtml(s), '', { kind: 'run-output' })
    // Plain's run says what each side printed; its other proofs follow, each folded by its title.
    : kind === 'run' ? runHtml(s) + (compact ? otherProof : '') : diagramHtml(s.exhibit.diagram);
  const select = !(compact && isPlain()) && others.length ? `<div class="capture-choice"><select aria-label="Choose other proof" data-act="stop-select" data-fk="stop-select"><option value="${esc(s.id)}" selected>${others.length} more</option>${others.map((v) => `<option value="${esc(v.id)}">${esc(v.title)}</option>`).join('')}</select></div>` : '';
  return `<article class="capture-evidence" id="exhibit-${esc(s.id)}" data-anchor="${esc(reg(t))}">
    <header class="proof-head"><h2>${authored(s.title, 'Proof')}</h2>${kind === 'shots' && compact && isPlain() ? liveProofButton(s, null, '-proof') : ''}${select}</header>${counterproof ? '<p class="capture-say"><strong>What the second agent saw.</strong> This screenshot does not support the problem.</p>' : ''}${compact && isPlain() && !shapeStop(s) ? '' : caption}${body}
    ${compact && isPlain() && kind === 'demo' ? `<template data-capture-extra data-label="${esc(otherLabel)}">${caption}${otherProof}</template>` : ''}
    ${isPlain() ? '' : `<div class="claim-tools capture-foot">${s.code[0] ? `<button class="link" type="button" data-act="change" data-key="${esc(s.code[0])}">The code behind this ›</button>` : ''}${commentButton(t, 'Comment on this proof')}</div>`}${thread(t.key)}
  </article>`;
}
function evidenceHtml(s, e) {
  if (ui.route.file != null) return filePeek(ui.route.file, ui.route.row);
  // A goal's step shows everything that was captured for the goal, one under the other,
  // demos first: a capture behind a chooser is a capture nobody looks at.
  const requestedShape = shapeStop(e.stop) && e.stop.id === (ui.stop ?? ui.route.stop);
  const all = s?.kind !== 'finding' && !requestedShape && e.stops.length > 1
    ? [...e.stops].sort((a, b) => (b.exhibit.kind === 'demo') - (a.exhibit.kind === 'demo'))
    : null;
  const KIND = { demo: 'step by step', shots: 'screens', run: 'terminal', picture: 'picture' };
  const index = all ? `<nav class="capture-index" aria-label="Proof for this goal"><p>${all.length} examples for this goal</p><ol>${all.map((v) => `<li><a href="#exhibit-${esc(v.id)}" data-act="capture-jump" data-stop="${esc(v.id)}">${esc(v.title)}</a> <span>${KIND[v.exhibit.kind] ?? ''}</span></li>`).join('')}</ol></nav>` : '';
  const captures = e.mode !== 'code' && e.stop ? (all ? index + all.map((v) => captureEvidence(v, [v])).join('') : captureEvidence(e.stop, e.stops, { counterproof: e.counterproof, compact: s?.kind === 'finding' })) : '';
  return e.mode === 'code' ? codeEvidence(e, evidenceSwitch(e)) : `${evidenceSwitch(e)}${captures}`;
}
// A recorded test run that passed on the new code and failed on neither side: { m, tally }.
function passingCheck(stop) {
  if (stop?.exhibit.kind !== 'run') return null;
  const m = data.media[stop.exhibit.id], now = m?.after;
  if (!now || now.missing || DEMO_SIDES.some((k) => failedSide(m[k]) || (m[k] && !m[k].missing && testTally(m[k].output)?.failed))) return null;
  const t = testTally(now.output);
  // A run that skipped every check proved nothing: it stays in the proof pane to be inspected.
  return t?.total && t.passed > 0 && t.passed + (t.skipped ?? 0) === t.total ? { m, tally: plainRunTally(m) } : null;
}
// Inside "How this was checked": "✓ The presentation rules", then "All 19 automated checks
// passed. Show output" on a line of its own, so the tally never wraps around the title.
function checkStripHtml(stops) {
  return `<ul class="check-strip" aria-label="Checks">${stops.map((stop) => {
    const { tally } = passingCheck(stop);
    return `<li><span class="check-strip-mark" aria-hidden="true">✓</span><span class="check-strip-text"><strong>${authored(stop.title, 'Check')}</strong> <span class="check-strip-tally">${esc(tally.after)} ${largeButton({ stop }, 'Show output', `check-${stop.id}`, `Show output: ${plainText(stop.title) || 'check'}`)}</span></span></li>`;
  }).join('')}</ul>`;
}
function plainProof(s) {
  if (!s) return null;
  const f = findingById(s.finding);
  const stops = citations(s), requested = stopById(ui.stop ?? ui.route.stop);
  const linked = stops.filter((stop) => storyboardPicture([stop], null, data.media, { includeBefore: true }));
  linked.push(...stops.filter((stop) => shapeStop(stop) && (!f || stop === requested)));
  // A current dispute can name an existing screenshot by its capture ID. Show
  // it as counterproof, not as a recording that supports the original claim.
  const counter = disputed(f) ? [...f.verdict.note.matchAll(/\b([\w.-]+)\s+(desktop|phone)\s+capture\b/gi)]
    .map(([, id, device]) => ({ stop: stopById(id), device: device.toLowerCase() }))
    .find(({ stop }) => stop?.exhibit.kind === 'shots' && storyboardPicture([stop], null, data.media)) : null;
  if (counter && !linked.includes(counter.stop)) linked.unshift(counter.stop);
  const stop = linked.find((item) => item.id === (ui.stop ?? ui.route.stop)) ?? counter?.stop ?? linked[0];
  if (stop) {
    const counterproof = stop === counter?.stop && counter.device;
    // A goal proved only by passing checks reads them as one line under its Before and Now; the
    // proof pane stays for what has to be seen: screens, demos, diagrams and failed runs.
    if (!f && !counterproof && linked.every(passingCheck)) return { stop, kind: 'check', inline: true, html: () => checkStripHtml(linked) };
    return { stop, counterproof, kind: counterproof ? 'counterproof' : stop.exhibit.frames === 'text' ? 'trace' : stop.exhibit.kind, html: () => captureEvidence(stop, linked, { counterproof, compact: true }) };
  }
  return null;
}
// ---------- navigation, rendering and events ----------
let lastRender = null, returnFocus = null, pendingOps = Promise.resolve();
function markOpened(key) {
  if (review.finishedAt || !key || review.opened?.[key] || changeByKey(key)?.mechanical) return;
  const operation = { type: 'opened', key };
  applyReviewOp(review, operation);
  op(operation, { quiet: true });
}
// Whether a part's lines in file i were read: the whole part, or that file of it. The records
// live in the review (by path), so the file list, Finish and a reload all agree.
const fileRead = (key, i) => Boolean(review.opened?.[key] || (data.files[i] && review.filesRead?.[fileReadKey(key, data.files[i].path)]));
// One file of a part was on screen: the part counts as opened once each of its files was. A
// finished review is history and records nothing new.
function markFileRead(key, i) {
  const c = changeByKey(key);
  if (review.finishedAt || !c || c.mechanical || review.opened?.[key] || !data.files[i]) return;
  if (c.files.every((file) => file === i || fileRead(key, file))) return markOpened(key);
  if (fileRead(key, i)) return;
  const operation = { type: 'opened', key, file: data.files[i].path };
  applyReviewOp(review, operation);
  op(operation, { quiet: true });
}
// "Since Round N" over a file with nothing to show (unchanged, or its earlier round not stored)
// shows a notice, not the file's code: nothing in it was read.
const codeOnScreen = (i) => !(typeof isRoundScope === 'function' && isRoundScope() && activeCodeFile(i).roundEmpty);
// Layer 3 shows one file at a time: each listed part's lines in it were read.
function markShown(e) {
  const row = e.reader?.row;
  if (row) {
    if (!codeOnScreen(row.file)) return;
    for (const key of row.keys) markFileRead(key, row.file);
    return;
  }
  const change = e.change;
  if (!change) return;
  const files = change.files;
  if (!files.length) return markOpened(change.key);
  const visible = files.filter((i) => codeOnScreen(i));
  if (!visible.length) return;
  if (visible.length === files.length) return markOpened(change.key);
  for (const i of visible) markFileRead(change.key, i);
}
function noteVisit(s) {
  if (!s) return;
  ui.liveUpdatedSteps?.delete(s.id);
  if (!review.finishedAt && !review.visited?.[s.id]) {
    const operation = { type: 'review.visit', id: s.id, keys: [] };
    applyReviewOp(review, operation);
    op(operation, { quiet: true });
  }
}
const validDepth = (d) => d === 'plain' || d === 'code';
// The code is a layer the reviewer zooms into from a goal or a problem, never a mode that sticks:
// an address carries its depth, and one without it (a fresh review, an old bookmark) opens in
// words. Earlier versions remembered Code per browser; that memory is cleared, not obeyed.
function forgetRememberedDepth() {
  // Each store on its own: one that throws (a file export, blocked storage) still clears the other.
  try { sessionStorage.removeItem('patchtour:depth'); } catch { /* nothing was stored */ }
  try { localStorage.removeItem('patchtour:depth'); } catch { /* nothing was stored */ }
}
function depthHash(hash, depth) {
  const [path, ...query] = (hash || '#/').split('?');
  const params = new URLSearchParams(query.join('?'));
  params.set('depth', depth);
  return `${path}?${params}`;
}
function setDepth(depth) {
  if (depth === ui.depth) return;
  const s = current();
  const focus = document.activeElement?.dataset.fk;
  ui.depthFocus = String(focus || '').startsWith('depth-') ? `depth-${ui.depth}` : null;
  // D again returns to the Code step Plain could not show, while the reviewer stays where Plain put them.
  const back = ui.depthReturn;
  ui.depthReturn = null;
  if (back && depth === 'code' && location.hash === back.at) return navigate(back.to);
  if (s && !essentialStep(s) && depth === 'plain') {
    const routine = s.kind === 'housekeeping' || intentById(s.intent)?.housekeeping;
    // Routine edits always zoom out to the summary, matching their ← Back to summary link.
    // A goal's code opens on the goal's own Plain step (else its first problem).
    const own = routine ? null : goalOwnStep(s.intent, 'plain') ?? sections().essential.find((item) => item.intent === s.intent);
    const to = own ? stepHref(own.id, null, { depth }) : summaryHref();
    const note = own ? '' : `${routine ? 'Routine edits are' : `${stepName(s, queue())} is`} shown only in the code, so zooming out opens the summary. Press D to go back.`;
    ui.depthReturn = { at: to, to: location.hash || '#/', note };
    return navigate(to);
  }
  const hash = depthHash(location.hash, depth);
  return navigate(hash);
}
function navigate(hash) {
  if (location.hash === hash) onRoute(); else location.hash = hash;
}
function neighbours(s, steps) {
  if (!s) return { next: steps[0] };
  const live = steps.findIndex((x) => x.id === s.id);
  // Plain opens a goal's problems from the goal's page: from one of them, Back and Next walk
  // the goal's other problems, then return to the goal or go on to the next goal.
  const owned = live < 0 && ownedProblem(s, steps);
  if (owned) return { prev: owned.siblings[owned.index - 1] ?? owned.parent, next: owned.siblings[owned.index + 1] ?? steps[steps.indexOf(owned.parent) + 1] };
  if (live >= 0) return { prev: steps[live - 1], next: steps[live + 1] };
  const at = data.reviewPlan.findIndex((x) => x.id === s.id);
  const index = (x) => data.reviewPlan.findIndex((v) => v.id === x.id);
  return { prev: steps.findLast((x) => index(x) < at), next: steps.find((x) => index(x) > at) };
}
// Where Back and Next (and N, P and the arrows) go: a goal or a problem always opens in plain
// words, Layer 2, so each starts calm and the reviewer chooses when to zoom into its code; a step
// only the code shows (a goal's remaining code, the routine edits) stays in the code; before the
// first step is the summary, Layer 1.
const opensInPlain = (step) => step.kind === 'finding' || (step.kind === 'behaviour' && !step.housekeeping);
function walkHref(step) {
  if (!step) return summaryHref();
  return stepHref(step.id, null, { depth: opensInPlain(step) ? 'plain' : 'code' });
}
function move(direction) {
  const steps = queue(), s = current(), { prev, next } = neighbours(s, steps);
  if (direction < 0 && s) return navigate(walkHref(prev));
  if (direction <= 0) return undefined;
  // On the summary, N goes where its primary action does: start, continue, or finish.
  const action = !s && !ui.route.map && sumStartAction(steps, review.visited, { finished: Boolean(review.finishedAt) });
  if (action?.finish) { openLayer('finish'); return focusWithKey('drawer-finish'); }
  const to = action?.step ? steps.find((x) => x.id === action.step) ?? reviewStep(action.step) : next;
  return to ? navigate(walkHref(to)) : undefined;
}
function moveGoal(direction) {
  const groups = data.atlas.goals;
  const start = groups.findIndex((g) => g.id === current()?.intent);
  for (let i = start < 0 ? (direction > 0 ? 0 : groups.length - 1) : start + direction; i >= 0 && i < groups.length; i += direction) {
    const s = queue().find((x) => x.intent === groups[i].id && !review.visited?.[x.id]);
    if (s) return navigate(stepHref(s.id));
  }
}
function footerHtml(s, steps) {
  if (!s) return '';
  const { prev, next } = neighbours(s, steps);
  // A goal's steps are named by the goal; a problem's by its title.
  const title = (x) => x.kind === 'finding' ? reviewLabel(x) : intentById(x.intent)?.title ?? x.title;
  const back = prev ? `${stepName(prev, steps)}: ${title(prev)}` : 'the summary';
  const ahead = next ? `<a class="btn small foot-next" href="${walkHref(next)}" aria-label="${esc(`Next: ${stepName(next, steps)}: ${title(next)}`)}" title="${esc(title(next))}" data-fk="foot-next">Next: ${esc(stepName(next, steps))} →</a>`
    // The last step ends the review: one button opens the drawer in its finish state.
    : `<span class="foot-end"><a class="link quiet" href="${summaryHref()}" data-fk="foot-summary">Back to the summary</a>${review.finishedAt ? ''
      : '<button type="button" class="btn small foot-next" data-act="finish-open" data-fk="foot-finish">Finish review…</button>'}</span>`;
  // Back names where it goes, as Next does ("← Problem 1", "← Summary"), on a phone too.
  return `<footer class="workbench-foot" aria-label="Review navigation">
    <a class="btn small foot-back" href="${walkHref(prev)}" aria-label="${esc(`Back: ${back}`)}" title="${esc(`Back: ${back}`)}" data-fk="foot-back"><span aria-hidden="true">←</span> <span class="foot-dest">${esc(prev ? stepName(prev, steps) : 'Summary')}</span></a>${ahead}</footer>`;
}
function overlayHtml(title, body, css = '') {
  return `<dialog class="overlay ${css}" aria-label="${esc(title)}"><header class="overlay-head"><h2>${esc(title)}</h2>${named('close-overlay', 'Close')}</header><div class="overlay-body" data-scroll="overlay">${body}</div></dialog>`;
}
function ensureMarkedVisible({ classic = false } = {}) {
  const pane = app.querySelector('.evidence-pane');
  if (!pane?.clientHeight) return;
  const target = pane.querySelector('.source-side[data-source-side="after"] .review-anchor')
    ?? pane.querySelector(classic ? '.review-anchor' : '.source-side .review-anchor');
  if (!target?.getClientRects().length) return;
  const scroller = target.closest('.source-window') ?? pane;
  const bounds = scroller.getBoundingClientRect(), paneBounds = pane.getBoundingClientRect();
  const top = Math.max(bounds.top, paneBounds.top), bottom = Math.min(bounds.bottom, paneBounds.bottom);
  const height = bottom - top, row = target.getBoundingClientRect();
  if (row.top < top) scroller.scrollTop += row.top - top - 16;
  else if (scroller !== pane) {
    // Keep the mark and as much of the following block as the first screen can hold.
    const end = target.closest('table').getBoundingClientRect().bottom;
    const lead = Math.min(48, Math.max(8, height - (end - row.top) - 12));
    scroller.scrollTop += Math.max(0, Math.min(end - bottom + 8, row.top - top - lead));
  } else if (row.bottom > bottom - 8) scroller.scrollTop += Math.min(row.bottom - bottom + 16, row.top - top - 12);
}
function positionEvidence(e) {
  const pane = app.querySelector('.evidence-pane');
  if (!pane) return;
  const code = pane.querySelector('.evidence-code');
  for (const el of pane.querySelectorAll('.term-out[data-end]')) el.scrollTop = el.scrollHeight;
  if (code && !code.hidden && (!mobile() || ui.phone !== 'claim')) markShown(e);
}
function render({ reset = false, resetEvidence = false } = {}) {
  if (review.finishedAt && ui.composer && !composerSave && !ui.composer.finished && !ui.composer.reopen) {
    ui.composer.finished = true;
    if (ui.composer.text) showComposerInDrawer();
    else ui.composer = null;
  } else if (!review.finishedAt && ui.composer?.finished) {
    delete ui.composer.finished;
  }
  if (!ui.pendingLivePayload) ui.pendingLiveRefresh = false;
  const active = document.activeElement?.dataset?.fk;
  const editor = active === 'composer-text' ? document.activeElement : null;
  const selection = editor && [editor.selectionStart, editor.selectionEnd, editor.selectionDirection];
  const saved = reset ? new Map() : new Map([...app.querySelectorAll('[data-scroll]')].map((el) => [el.dataset.scroll, [el.scrollTop, el.scrollLeft]]));
  const steps = queue(), s = current(), e = evidenceState(s), plain = isPlain();
  const previous = lastRender;
  const layer = ui.help || ui.drawer || ui.overlay;
  const arch = ui.route.map;
  const atlasDialog = !plain && !layer && ui.atlas;
  const peek = !plain && (ui.route.file != null || (!s && Boolean(e.stop)));
  const overview = !s && !peek && !arch;
  targets.clear();
  storyImages.length = 0;
  largePictures.length = 0;
  resetGraphs();
  // Files by goal is a sheet over the page, never a column of its own.
  const atlas = atlasDialog ? `<dialog class="atlas-sheet" aria-label="Files by goal">${atlasHtml(s, e)}</dialog>` : '';
  const found = plain ? plainProof(s) : null;
  // A passing check sits inline in the goal's own column; only a proof to look at takes a pane.
  const proof = found?.inline ? null : found;
  const wordsInEvidence = !plain && mobile() && ui.phone !== 'claim';
  app.dataset.depth = ui.depth;
  archPanEnd();
  archLazyWatch?.disconnect();
  // Only a token computed the way this version computes it can say that the review changed.
  const changed = changedAfterFinish(review, data.meta?.decisionToken);
  const codeResizer = !plain && !overview && !arch && Boolean(s);
  app.innerHTML = `${bandHtml(s, steps, overview)}${typeof enrichBannerHtml === 'function' ? enrichBannerHtml(data.meta?.enriching, data.meta?.mapUpdating) : ''}${changed ? '<p class="notice" role="status">This review changed after you finished. Your decisions refer to the version you reviewed.</p>' : ''}${ui.notice && !ui.drawer ? ui.notice === liveRetryNotice ? liveRetryNoticeHtml() : `<p class="notice" role="status">${esc(ui.notice)}</p>` : ui.depthReturn?.note ? `<p class="notice is-quiet" role="status">${esc(ui.depthReturn.note)}</p>` : ''}
    ${!plain && !overview && !arch && ui.route.file == null ? `<div class="phone-head">${layerNavHtml(s, { phone: true })}${evidenceSwitch(e, true, s)}</div>` : ''}
    <main class="workbench${arch ? ' is-arch' : overview ? ' is-overview' : !s ? ' has-peek' : plain ? ` plain-workbench${proof ? ' has-proof' : ''}` : ' code-workbench'}${ui.codeView === 'both' && !plain && !overview && !arch ? ' compare-room' : ''}${codeResizer && ui.sidebarWidth ? ' has-sidebar-width' : ''}"${codeResizer && ui.sidebarWidth ? ` style="--code-sidebar:${ui.sidebarWidth}px"` : ''} data-step="${esc(arch ? 'architecture' : s?.id ?? 'overview')}" data-phone="${ui.phone}"${plain && s ? ' data-scroll="plain"' : ''}>
      ${arch ? `<section class="pane arch-pane" aria-label="Architecture" data-fk="arch" data-scroll="arch-${esc(arch)}" tabindex="-1">${archHtml(arch)}<div data-word-list></div></section>`
      : overview ? `<section class="pane story-pane" aria-label="Summary" data-fk="claim" data-scroll="claim" tabindex="-1">${recoveredText ? `<p>This tab now shows a different review. Your unsent text was kept here so you can copy it.</p><textarea readonly aria-label="Unsent text from the previous review">
${esc(recoveredText)}</textarea>` : ''}${overviewHtml(steps)}${ui.route.goal ? goalTools(intentById(ui.route.goal)) : ''}</section>` : `
      <section class="pane claim-pane" aria-label="${stepKind(s)} step" tabindex="-1" data-fk="claim" data-scroll="claim">${roundRecheckHtml(s, data.delta, review, steps.some(step => step.id === s?.id), movedByDismissal(s))}${plain ? plainClaim(s, found) : claimHtml(s, steps) + (s && !wordsInEvidence ? WORD_LIST : '')}</section>
      ${codeResizer ? `<div class="pane-resizer" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize sidebar (double-click to reset)" tabindex="0" data-fk="pane-resizer"${ui.sidebarWidth ? ` aria-valuenow="${ui.sidebarWidth}"` : ''}></div>` : ''}
      ${plain && !proof ? '' : `<section class="pane evidence-pane${s?.kind === 'finding' ? ' finding-evidence' : ''}" aria-label="${plain ? 'Proof' : 'Code or proof'}" tabindex="-1" data-fk="evidence" data-scroll="evidence">${plain ? proof.html() : evidenceHtml(s, e)}${wordsInEvidence ? WORD_LIST : ''}</section>`}`}
    </main>${arch ? '' : footerHtml(s, steps)}
    ${atlasDialog ? atlas : ''}
    ${ui.help ? overlayHtml('Keyboard shortcuts', keysOverlay()) : ui.drawer ? drawerHtml() : ui.overlay === 'steps' ? overlayHtml('Contents', stepsOverlay(steps)) : ''}`;
  const reader = app.querySelector('.arch-stage[data-code-pane]');
  if (reader) reader.innerHTML = archWholeStage(ui.route.mapFile);
  const dialog = app.querySelector('.drawer, .overlay, .atlas-sheet');
  if (dialog && !dialog.open) dialog.showModal();
  positionStoryImages();
  positionShots();
  mountVisibleDemos();
  positionDiagrams();
  const evidencePane = app.querySelector('.evidence-pane');
  if (evidencePane) positionSourcePanes(evidencePane, saved);
  positionEvidence(e);
  for (const el of app.querySelectorAll('[data-scroll]')) {
    const pos = saved.get(el.dataset.scroll);
    if (pos && !(resetEvidence && el.dataset.scroll === 'evidence')) { el.scrollTop = pos[0]; el.scrollLeft = pos[1]; }
  }
  if (!plain && (reset || resetEvidence)) ensureMarkedVisible();
  if (arch) archMounted();
  refreshWords();
  if (dialog) refreshWords(dialog);
  lineStops();
  lineAddFor((active?.startsWith('line-add-') && app.querySelector(`tr[data-row="${CSS.escape(active.slice(9))}"]`)) || app.querySelector('table.diff tr.review-anchor[data-row]'));
  if (active && (!dialog || previous === dialog.className)) {
    const el = app.querySelector(`[data-fk="${CSS.escape(active)}"]`);
    if (el && (!dialog || dialog.contains(el))) {
      el.focus({ preventScroll: true });
      if (selection) el.setSelectionRange(...selection);
    }
  }
  lastRender = dialog?.className ?? null;
  // Agent-authored labels (including Markdown links and diagram nodes) can start with a number.
  for (const el of app.querySelectorAll('a, button, h1, h2, h3, h4, summary, option, [aria-label]')) {
    const label = el.getAttribute('aria-label') ?? el.textContent.trim();
    if (/^\d/.test(label)) el.setAttribute('aria-label', `${el.matches('h1,h2,h3,h4') ? 'Section' : el.matches('option') ? 'Proof' : 'Open'}: ${label}`);
  }
}
function focusAnchor({ focus, row, claim }) {
  let selector = null;
  if (focus?.startsWith('comment:')) selector = `#comment-${CSS.escape(focus.slice(8))}`;
  else if (focus === 'round-resolved') selector = '#round-resolved';
  else if (focus === 'summary-problems') selector = '#summary-problems';
  else if (row) selector = `tr[data-row="${row}"]`;
  else if (claim) selector = `#claim-${CSS.escape(claim.intent)}-${claim.row}`;
  if (!selector) return;
  let el = app.querySelector(selector);
  if (!el) return;
  // A thread in a folded Architecture inspector (or its hidden narrow-screen tab) shows it first.
  const hidden = el.closest?.('#arch-inspector') && (el.closest('#arch-inspector[data-folded]') || (archState.tab !== 'details' && !matchMedia('(min-width: 1100px)').matches));
  if (hidden) {
    archRevealInspector();
    render();
    el = app.querySelector(selector);
    if (!el) return;
  }
  revealAncestors(el);
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  el.classList.add('flash');
  el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
  setTimeout(() => el.classList.remove('flash'), 1600);
}
let initialRoute = true;
function onRoute({ refresh = false } = {}) {
  const hash = location.hash;
  const requested = new URLSearchParams(hash.split('?').slice(1).join('?')).get('depth');
  const legacyCode = /^#\/?(?:file|files)(?:[\/\?]|$)/.test(hash) || /(?:[?&]file=|[?&]at=(?:row|change)(?::|%3A))/.test(hash);
  const depthBefore = ui.depth;
  ui.depth = validDepth(requested) ? requested : legacyCode ? 'code' : 'plain';
  // Zooming in or out is a new page: it opens at its top, never at the old layer's scroll.
  const depthChanged = !initialRoute && depthBefore !== ui.depth;
  if (requested !== ui.depth) history.replaceState(null, '', depthHash(hash, ui.depth));
  const r = parseRoute(location.hash);
  if (ui.depthReturn && location.hash !== ui.depthReturn.at) ui.depthReturn = null;
  const same = r.id === ui.route.id;
  const returned = same && ui.route.file != null && r.file == null && !ui.pendingFile && ui.peekBack?.from === (location.hash || '#/') ? ui.peekBack : null;
  if (ui.route.file != null && r.file == null) ui.peekBack = null;
  ui.route = r;
  archState.revealRow = !refresh && r.map ? r.row : null;
  // A component's comment thread lives in the inspector, which Plain (and a narrow screen) folds.
  if (!refresh && r.map && r.focus?.startsWith('comment:')) archState.revealInsp = true;
  if (refresh) {
    if (ui.composer?.target?.type === 'line' && (ui.composer.target.round !== liveRound(data) || !lineMatchesView(ui.composer.target))) showComposerInDrawer();
    // Live enrichment / map refresh: keep the reviewer's current selection, scroll, and open composer.
    if (ui.change && !changeByKey(ui.change)) ui.change = null;
    if (ui.stop && !stopById(ui.stop)) ui.stop = null;
    if (!data?.delta) ui.diffScope = 'all';
  } else {
    ui.mode = null; ui.change = null; ui.stop = null; ui.row = null;
    const picked = ui.pendingFile; ui.pendingFile = null;
    ui.allParts = false; ui.codeFile = picked?.file ?? null; ui.codeGroup = picked?.group ?? null;
    const line = asRow(r.row);
    // A line "Since Round N" does not list opens in All changes, where it is.
    if (line && (r.focus?.startsWith('comment:') || (ui.diffScope === 'round' && !roundShowsLine(line.file, rowKeyOf(line))))) ui.diffScope = 'all';
    ui.source = new Map();
    // The code opens as a Diff, which shows a removed line too; a comment on the Original keeps it.
    ui.codeView = r.originalSide ? 'before' : null;
    ui.lastCodeSide = null;
    ui.phone = isPlain() ? 'claim' : r.file != null || r.change || r.row || r.codeFirst || picked ? 'code'
      : r.stop && (!r.side || r.focus?.startsWith('comment:')) ? 'capture' : 'claim';
    ui.help = false;
    ui.overlay = r.steps ? 'steps' : null;
    if (r.contentsTab) ui.contentsTab = r.contentsTab;
    ui.atlas = r.atlas;
    ui.drawer = false;
    if (ui.composer?.text || ui.composer?.editId) {
      if (!composerSave) showComposerInDrawer();
    } else ui.composer = null;
  }
  if (r.drawerThread) { ui.overlay = null; ui.drawer = true; }
  if (returned) Object.assign(ui, returned.state);
  if (!refresh) noteVisit(current());
  render({ reset: (!same || depthChanged) && !refresh, resetEvidence: !refresh });
  if (returned) {
    const evidence = app.querySelector('.evidence-pane');
    if (evidence) evidence.scrollTop = returned.top;
    if (returned.focus) {
      const selector = `[data-fk="${CSS.escape(returned.focus)}"]`;
      focusWithKey(app.querySelector(selector)?.getClientRects().length ? returned.focus : 'atlas');
    }
  }
  if (ui.depthFocus) { focusWithKey(ui.depthFocus); ui.depthFocus = null; }
  else if (!refresh && !lastRender && !initialRoute && !returned) {
    const target = app.querySelector(r.file != null || ui.phone !== 'claim' ? '.evidence-code-head h2, .capture-evidence h2' : '.claim-pane h1, .story-pane h1, .arch-pane h1');
    target?.setAttribute('tabindex', '-1'); target?.focus({ preventScroll: true });
  }
  initialRoute = false;
  if (!refresh) focusAnchor(r);
}
function clipText(text, done) {
  const finish = () => { ui.notice = done; render(); };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(finish, fallback);
  else fallback();
  function fallback() {
    const box = document.createElement('textarea');
    box.value = text;
    box.setAttribute('aria-label', 'Comments to copy');
    const parent = app.querySelector('dialog[open] .drawer-foot, dialog[open]') ?? app;
    parent.appendChild(box);
    box.select();
    if (document.execCommand('copy')) { box.remove(); finish(); }
  }
}
const feedbackText = finished => formatFeedback(review, { comments: review.comments, replies: reviewerReplies(review).filter((r) => !r.sentAt), copied: true, finished }, outlineOf(data), null);
function showComposerInDrawer() {
  ui.composer.inDrawer = true;
  ui.composer.fromInline = false;
  ui.help = false;
  ui.overlay = null;
  ui.drawer = true;
}
function openComposer(target, preset = {}) {
  if (!target || (review.finishedAt && !preset.reopen) || composerSave || finishing) return;
  if (ui.composer?.text || ui.composer?.editId) {
    showComposerInDrawer();
    render();
    return focusWithKey('composer-text');
  }
  ui.composer = { key: target.key, target, parentId: preset.parentId, kind: preset.kind ?? 'change', text: preset.text ?? '', editId: preset.editId ?? null, inDrawer: Boolean(ui.drawer || preset.inDrawer), reopen: Boolean(preset.reopen) };
  render();
  const box = app.querySelector('dialog[open] .composer textarea, .composer textarea');
  if (box) { revealAncestors(box, true); box.focus(); box.scrollIntoView({ block: 'nearest' }); }
}
function escapeComposer() {
  if (composerSave || finishing) return;
  if (ui.composer?.text.trim() && !window.confirm('Discard this unsaved comment?')) return;
  closeComposer();
}
function closeComposer() {
  if (composerSave || finishing) return;
  const { key, parentId } = ui.composer || {};
  ui.composer = null;
  render();
  if (parentId) return focusWithKey(`reply-${parentId}`);
  const fk = key?.startsWith('line:') ? `line-${key.slice(5)}` : `cb-${key}`;
  app.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus({ preventScroll: true });
}
let composerSave = null;
function saveComposer(send = false) {
  if (composerSave) return composerSave;
  const c = ui.composer;
  if (!c?.text.trim()) {
    ui.notice = 'Enter comment text or cancel the edit.';
    render();
    return false;
  }
  const sendNow = Boolean(send || (c.parentId && c.reopen && !c.editId && !isStatic));
  const parent = review.comments.find((item) => item.id === c.parentId);
  const previousIds = new Set(parent?.replies.map((r) => r.id));
  const operation = c.parentId ? (c.editId
    ? { type: 'reply.edit', id: c.parentId, replyId: c.editId, text: c.text }
    : { type: 'reply.add', id: c.parentId, text: c.text, send: sendNow, ...(c.reopen ? { reopen: true } : {}) })
    : c.editId ? { type: 'comment.edit', id: c.editId, text: c.text, kind: c.kind }
    : { type: 'comment.add', target: c.target, text: c.text, kind: c.kind };
  const owner = ui;
  savingText = c.text;
  composerSave = op(operation, { quiet: true }).then((confirmed) => {
    if (ui !== owner) return false;
    savingText = '';
    composerSave = null;
    const thread = confirmed?.comments?.find((item) => item.id === c.parentId);
    const stored = c.parentId ? thread?.replies.find((r) => r.author === 'reviewer' && (c.editId ? r.id === c.editId : !previousIds.has(r.id)) && r.text === operation.text.trim() && Boolean(r.sentAt) === sendNow)
      : c.editId ? confirmed?.comments?.find((item) => item.id === c.editId) : confirmed?.comments?.at(-1);
    const target = stored?.target;
    const sameLine = c.target.type === 'line' && target?.type === 'line' && target.round === c.target.round
      && target.path === c.target.path && target.side === c.target.side && target.snippet === c.target.snippet
      && (target.originalLine ?? target.line) === (c.target.originalLine ?? c.target.line);
    if (stored?.id && stored.text === operation.text.trim() && (c.parentId || ((sameLine || target.key === c.target.key) && stored.kind === operation.kind))) {
      c.editId = stored.id;
      c.savedForSend = finishing;
      if (!finishing && ui.composer === c) ui.composer = null;
      ui.notice = '';
      render();
      if (c.parentId && !finishing) focusWithKey(`reply-${c.parentId}`);
      return confirmed;
    }
    if (confirmed) ui.notice = 'The saved comment could not be confirmed.';
    ui.composer = c;
    showComposerInDrawer();
    render();
    return false;
  });
  render();
  return composerSave;
}
let finishing = false;
async function deliverFeedback(finish = false) {
  if (finishing || review.finishedAt) return;
  const shown = finish && (ui.finishDecisions ?? finishDecisions(prospectiveReview()));
  const owner = ui;
  const round = data?.meta?.round ?? data?.delta?.round ?? 1;
  const decisionToken = data?.meta?.decisionToken, scope = dismissalScope(review);
  sendingText = ui.composer?.text || savingText;
  finishing = true;
  try {
    const composer = ui.composer;
    let confirmed = review;
    if (composerSave) confirmed = await composerSave;
    else if (composer?.editId || composer?.text.trim()) {
      const stored = (composer.parentId ? reviewerReplies(review) : review.comments).find((c) => c.id === composer.editId);
      if (!composer.savedForSend || !stored || stored.text !== composer.text.trim() || (!composer.parentId && stored.kind !== composer.kind)) {
        confirmed = await saveComposer();
      }
    }
    if (!confirmed || ui !== owner) return;
    if (!isStatic) {
      const pending = drafts(confirmed);
      if (!finish && !pending.length) {
        if (composer?.savedForSend && ui.composer === composer) ui.composer = null;
        return;
      }
      let decisionDigest;
      if (finish) {
        // A new draft acquires its server ID when the composer is saved.
        const bytes = new TextEncoder().encode(JSON.stringify(finishClaim(shown, composer?.editId)));
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        if (ui !== owner) return;
        decisionDigest = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      }
      const sent = await op({ type: 'send', finish, decisionDigest }, { quiet: true, round, decisionToken, scope });
      if (!sent || ui !== owner) return;
      const sentIds = new Set([...sent.comments, ...reviewerReplies(sent)].filter((item) => item.sentAt).map((item) => item.id));
      if ((finish && !sent.finishedAt) || pending.some((item) => !sentIds.has(item.id))) {
        ui.notice = 'Sending the comments could not be confirmed.';
        return;
      }
      ui.notice = '';
      if (!finish && ui.drawer === 'finish') ui.drawer = true;
    }
    if (ui.composer === composer) ui.composer = null;
  } finally {
    if (ui === owner) { finishing = false; sendingText = ''; render(); }
  }
  if (isStatic) clipText(feedbackText(finish), 'Comments copied. Paste them into your agent.');
}
function selectChange(key, { phone = true } = {}) {
  if (!changeByKey(key)) return;
  if (ui.route.file != null) return navigate(stepHref(ui.route.id, `change:${key}`));
  ui.change = key; ui.allParts = false; ui.codeFile = null; ui.codeGroup = null; ui.mode = 'code'; if (phone) ui.phone = 'code';
  render({ resetEvidence: true });
}
// Layer 3's file list: a file opens in the code pane (on a phone, its Code tab).
function selectFile(i, group = null, { phone = true } = {}) {
  if (!data.files[i]) return;
  // From a file peek, the step's own code pane comes back with the picked file.
  if (ui.route.file != null) { ui.pendingFile = { file: i, group: group || null }; ui.peekBack = null; return navigate(stepHref(ui.route.id)); }
  ui.codeFile = i; ui.codeGroup = group || null; ui.mode = 'code';
  if (phone) ui.phone = 'code';
  render({ resetEvidence: true });
}
// Show one part's files, or every part's (null). The file on screen stays when the new list
// has it; otherwise the list's first file opens.
function selectPart(key) {
  const part = key && changeByKey(key) ? key : null;
  if (ui.route.file != null) {
    const file = ui.route.file;
    const inTarget = part ? changeByKey(part)?.files.includes(file)
      : codeReader(current())?.parts.some((k) => changeByKey(k)?.files.includes(file));
    ui.pendingFile = inTarget ? { file, group: null } : null;
    ui.peekBack = null;
    return navigate(stepHref(ui.route.id, part ? `change:${part}` : null));
  }
  const was = codeReader(current());
  ui.change = part; ui.allParts = !part; ui.codeFile = null; ui.codeGroup = null; ui.mode = 'code';
  const keep = was?.row && codeReader(current())?.rows.find((r) => r.file === was.row.file && r.group === was.row.group);
  if (keep) { ui.codeFile = keep.file; ui.codeGroup = keep.group; }
  render({ resetEvidence: true });
}
// ‹ and › step through All parts, then each part in turn, and around.
function stepPart(direction) {
  const reader = codeReader(current());
  if (!reader || reader.parts.length < 2) return;
  const ring = [null, ...reader.parts];
  selectPart(ring[(ring.indexOf(reader.part) + direction + ring.length) % ring.length]);
}
function selectStop(id, { phone = true } = {}) {
  const s = stopById(id);
  if (!s) return;
  ui.stop = id; ui.mode = 'capture';
  if (phone && !isPlain()) ui.phone = ui.mode;
  render({ resetEvidence: true });
  if (isPlain() && phone) focusWithKey('evidence');
}
function selectMode(mode) {
  ui.phone = mode;
  if (mode !== 'claim') ui.mode = mode;
  if (ui.route.file != null) return closePeek();
  render({ resetEvidence: true });
}
function closePeek() {
  if (ui.peekBack?.to === location.hash) history.back(); else navigate(stepHref(ui.route.id));
}
function focusWithKey(key) {
  if (!key) return;
  const selector = `[data-fk="${CSS.escape(key)}"]`;
  const el = (ui.drawer && app.querySelector(`dialog.drawer ${selector}`)) || app.querySelector(selector);
  el?.focus({ preventScroll: true });
  el?.scrollIntoView({ block: 'nearest' });
}
function openLayer(layer, el) {
  const focus = el?.dataset?.fk ?? document.activeElement?.dataset?.fk;
  if (layer === 'help') {
    ui.help = true;
    ui.helpFocus = focus;
    return render();
  }
  // From the Comments drawer to its finish state, focus still returns to what opened the drawer.
  if (!(ui.drawer && layer === 'finish')) returnFocus = focus ?? (layer === 'atlas' ? 'atlas' : null);
  if (layer === 'drawer' || layer === 'finish') {
    ui.drawer = layer === 'finish' ? 'finish' : true;
    if (ui.composer && !ui.composer.inDrawer) {
      ui.composer.inDrawer = true;
      ui.composer.fromInline = true;
    }
    repliesSeen(true);
  } else if (layer === 'atlas') ui.atlas = true;
  else ui.overlay = layer;
  render();
}
function closeLayer() {
  if (ui.help) {
    ui.help = false;
    render();
    return focusWithKey(ui.helpFocus);
  }
  if (ui.drawer) {
    ui.drawer = false;
    if (ui.composer?.fromInline) ui.composer.inDrawer = false;
  } else if (ui.overlay) { if (ui.route.steps) return navigate(stepHref(ui.route.id)); ui.overlay = null; }
  else if (ui.atlas) ui.atlas = false;
  else return;
  render(); focusWithKey(returnFocus ?? 'claim'); returnFocus = null;
}
function focusAtlas() {
  if (!ui.atlas) openLayer('atlas');
  const here = app.querySelector('.atlas-file[aria-current], .atlas-step .atlas-item, .atlas-group.active-goal .disclosure') ?? app.querySelector('.atlas .disclosure');
  here?.focus();
}
function chooseClaim(el, fromKeys = false) {
  if (el.dataset.act === 'change') return selectChange(el.dataset.key, { phone: !fromKeys });
  if (el.dataset.act === 'code-file') return selectFile(Number(el.dataset.file), el.dataset.group, { phone: !fromKeys });
  ui.row = el.dataset.fk;
  ui.change = el.dataset.change || null;
  if (ui.change) { ui.allParts = false; ui.codeFile = null; ui.codeGroup = null; }
  ui.stop = el.dataset.stop || null;
  ui.mode = null;
  if (!fromKeys && mobile()) ui.phone = ui.stop ? 'capture' : 'code';
  render({ resetEvidence: true });
}
function onAction(event) {
  const el = event.target.closest('[data-act]');
  if (!el || el.matches('form, input, select') || event.defaultPrevented) return;
  const d = el.dataset;
  if (el.tagName === 'A' && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button)) return;
  switch (d.act) {
    case 'capture-jump': {
      event.preventDefault();
      const target = document.getElementById(`exhibit-${d.stop}`);
      if (target) { target.scrollIntoView({ block: 'start' }); target.querySelector('h2')?.setAttribute('tabindex', '-1'); target.querySelector('h2')?.focus({ preventScroll: true }); }
      return undefined;
    }
    case 'live': return openLiveWorkspace(el, stopById(d.stop), d.media);
    case 'depth': return setDepth(d.depth);
    case 'round-files': event.preventDefault(); ui.contentsTab = 'files'; return openLayer('steps', el);
    case 'round-resolved': event.preventDefault(); return focusAnchor({ focus: 'round-resolved' });
    case 'steps': return ui.overlay ? closeLayer() : openLayer('steps', el);
    case 'help': return openLayer('help', el);
    case 'atlas': {
      if (ui.atlas) return closeLayer();
      ui.overlay = null;
      openLayer('atlas', { dataset: { fk: 'steps' } });
      return focusAtlas();
    }
    case 'close-overlay': return closeLayer();
    case 'drawer': return ui.drawer ? closeLayer() : openLayer('drawer', el);
    case 'goal':
      if (location.hash === el.getAttribute('href')) { event.preventDefault(); ui.atlas = false; render(); focusWithKey('claim'); }
      return;
    case 'peek': {
      event.preventDefault();
      const { change, stop, row, mode, phone, codeView, lastCodeSide, diffScope, source, atlas, allParts, codeFile, codeGroup } = ui;
      const to = el.getAttribute('href');
      if (to === location.hash) return;
      ui.peekBack = { from: location.hash || '#/', to, state: { change, stop, row, mode, phone, codeView, lastCodeSide, diffScope, source, atlas, allParts, codeFile, codeGroup }, top: app.querySelector('.evidence-pane')?.scrollTop ?? 0, focus: el.dataset.fk };
      return navigate(to);
    }
    case 'return': return closePeek();
    case 'step-list':
      if (location.hash === el.getAttribute('href')) { event.preventDefault(); closeLayer(); }
      return;
    case 'mode': return selectMode(d.mode);
    case 'code-view': case 'code-jump': case 'code-expand': case 'code-whole': case 'code-gap': case 'diff-scope': case 'diff-expand': return sourceAction(d.act, d);
    case 'change': case 'claim-row': case 'code-file': return chooseClaim(el);
    case 'part': return selectPart(d.key || null);
    case 'part-step': return stepPart(Number(d.dir));
    case 'step': return d.row ? navigate(stepHref(ui.route.id, `row:${d.row}`)) : selectChange(d.changes.split(' ')[0]);
    case 'show-stop': return selectStop(d.stop);
    case 'shot-variant': ui.variant.set(d.group, d.id); return render();
    case 'shot-side': ui.side.set(d.stop, d.side); return render();
    case 'shot-full': return showFull(d.media, d.side, d.stop || null);
    case 'picture-full': return showPictureLarge(largePictures[d.id]);
    case 'transcript': return showTranscript(d.media, d.side);
    case 'shot-diff': if (ui.diff.has(d.stop)) ui.diff.delete(d.stop); else ui.diff.add(d.stop); return render();
    case 'unfold': ui.unfold.add(d.key); return render();
    case 'comment': return openComposer(targets.get(d.key));
    case 'line-comment': return openComposer(tLine(el.closest('tr').dataset.row, el.closest('tr').dataset.side));
    case 'composer-cancel': return closeComposer();
    case 'reply-draft': return saveComposer();
    case 'reply-delete': return op({ type: 'reply.delete', id: d.id, replyId: d.replyId });
    case 'comment-reply':
    case 'reply-edit': {
      const c = review.comments.find((item) => item.id === d.id);
      const r = c?.replies.find((item) => item.id && item.id === d.replyId);
      if (c) openComposer(c.target, { parentId: c.id, editId: r?.id, text: r?.text, reopen: Boolean(review.finishedAt && !r && !isStatic) });
      return;
    }
    case 'comment-edit': { const c = review.comments.find((x) => x.id === d.id); return c ? openComposer(c.target, { kind: c.kind, text: c.text, editId: c.id }) : undefined; }
    case 'comment-delete': return op({ type: 'comment.delete', id: d.id });
    case 'finding-fix': {
      const target = tFinding(findingById(d.id));
      return op({ type: 'comment.add', kind: 'change', target, text: 'Please fix this.' }).then(() => focusWithKey(isPlain() ? 'plain-review-notes' : `dismiss-${d.id}`));
    }
    case 'finding-dismiss': return op({ type: 'dismiss', id: d.id, value: !review.dismissed[d.id] });
    case 'step-check': return toggleChecked(d.id);
    case 'contents-tab': ui.contentsTab = d.tab === 'files' ? 'files' : 'queue'; render(); return focusWithKey(`contents-${ui.contentsTab}`);
    case 'follow-comment': event.preventDefault(); return navigate(el.getAttribute('href'));
    case 'send': return deliverFeedback();
    case 'finish': return deliverFeedback(true);
    case 'reopen': return op({ type: 'reopen' }).then((ok) => {
      if (ok && ui.drawer === 'finish') ui.drawer = true;
      if (ok) render();
    });
    case 'finish-close': return op({ type: 'finish.close' }).then((ok) => {
      if (ok) { ui.listening = false; render(); }
    });
    case 'finish-open': openLayer('finish', el); return focusWithKey('drawer-finish');
    case 'comment-overall': return openComposer(tOverall(), { inDrawer: true });
    case 'copy-feedback': return deliverFeedback();
    case 'copy-listen': return clipText(d.text, 'Copied. Paste it into your agent.');
    case 'arch': return archAction(el, event);
  }
}
function revealAncestors(el, remember = false) {
  let revealed = false;
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    if (!parent.matches('.disclosure-body[hidden]')) continue;
    setDisclosure(parent.previousElementSibling, true, remember);
    revealed = true;
  }
  if (revealed) afterDisclosures(el.closest('dialog') ?? app);
}
function discloseClick(event, root = app) {
  const button = event.target.closest('[data-disclosure]');
  if (!button) return;
  const open = button.getAttribute('aria-expanded') === 'false';
  setDisclosure(button, open);
  if (open && button.dataset.rowStop && !plainStacked()) return selectStop(button.dataset.rowStop, { phone: false });
  afterDisclosures(button.closest('dialog') ?? root);
}
app.addEventListener('click', onAction);
app.addEventListener('click', (event) => discloseClick(event));
app.addEventListener('cancel', (event) => { event.preventDefault(); closeLayer(); }, true);
app.addEventListener('change', (event) => {
  const el = event.target;
  if (el.name === 'kind' && ui.composer) {
    ui.composer.kind = el.value;
    el.closest('form').querySelectorAll('.seg').forEach((seg) => seg.classList.toggle('on', seg.contains(el)));
    refreshFinishSummary();
  }
  if (el.dataset.act === 'stop-select') selectStop(el.value);
  if (el.dataset.act === 'part-select') selectPart(el.value || null);
});
app.addEventListener('input', (event) => {
  if (event.target.name === 'text' && ui.composer) {
    ui.composer.text = event.target.value;
    const send = app.querySelector('[data-fk="drawer-send"]');
    if (send) send.disabled = !drafts().length && !ui.composer.text.trim();
    refreshFinishSummary();
  }
  if (event.target.matches('[data-arch-filter]')) archFilterInput(event.target);
});
// The pointer moves the comment button only while the keyboard is not on a line: a focused line
// number (or the button itself) keeps it on that row until focus leaves the line controls.
function lineFocusHeld() {
  const el = document.activeElement;
  if (!el?.matches?.('.line-link, button.line-add') || !el.closest('table.diff tr[data-row]')) return false;
  try { return el.matches(':focus-visible'); } catch { return true; }
}
app.addEventListener('pointerover', (event) => { const row = event.target.closest?.('tr[data-row]'); if (row && !lineFocusHeld()) lineAddFor(row); });
app.addEventListener('focusin', (event) => { if (event.target.matches?.('.line-link')) lineAddFor(event.target.closest('tr[data-row]')); });
app.addEventListener('submit', (event) => { event.preventDefault(); return saveComposer(Boolean(ui.composer?.parentId && !ui.composer.editId && !isStatic)); });
// Layer 3's sidebar can be dragged narrower (more code) or wider (long file names).
const SIDEBAR_STORAGE_KEY = 'patchtour:code-sidebar';
const SIDEBAR_MIN = 220;
function readSidebarWidth() {
  try {
    const n = Number(localStorage.getItem(SIDEBAR_STORAGE_KEY));
    return Number.isFinite(n) && n >= SIDEBAR_MIN && n <= 1600 ? Math.round(n) : null;
  } catch { return null; }
}
function saveSidebarWidth(width) {
  try {
    if (width == null) localStorage.removeItem(SIDEBAR_STORAGE_KEY);
    else localStorage.setItem(SIDEBAR_STORAGE_KEY, String(Math.round(width)));
  } catch { /* storage may be unavailable from file:// */ }
}
function sidebarBounds(workbench) {
  const total = workbench?.clientWidth || 1200;
  const minCode = workbench?.classList?.contains('compare-room') ? 801 : total < 1100 ? 340 : 360;
  return { min: SIDEBAR_MIN, max: Math.max(SIDEBAR_MIN, total - minCode) };
}
function applySidebarWidth(width, { persist = false } = {}) {
  const workbench = app.querySelector('.workbench.code-workbench');
  const resizer = workbench?.querySelector?.('.pane-resizer');
  if (width == null) {
    ui.sidebarWidth = null;
    if (workbench) { workbench.classList?.remove('has-sidebar-width'); workbench.style?.removeProperty('--code-sidebar'); }
    resizer?.removeAttribute?.('aria-valuenow');
  } else {
    const { min, max } = sidebarBounds(workbench);
    const clamped = Math.round(Math.min(max, Math.max(min, width)));
    ui.sidebarWidth = clamped;
    if (workbench) { workbench.classList?.add('has-sidebar-width'); workbench.style?.setProperty('--code-sidebar', `${clamped}px`); }
    if (resizer) {
      resizer.setAttribute?.('aria-valuemin', String(min));
      resizer.setAttribute?.('aria-valuemax', String(max));
      resizer.setAttribute?.('aria-valuenow', String(clamped));
    }
  }
  if (persist) { saveSidebarWidth(ui.sidebarWidth); settleCompare(); }
}
function resizeSidebarByKey(resizer, key, shift) {
  if (key === 'Home' || key === 'Enter' || key === '0') { applySidebarWidth(null, { persist: true }); return; }
  const workbench = resizer.closest?.('.workbench.code-workbench') ?? app.querySelector('.workbench.code-workbench');
  const currentWidth = ui.sidebarWidth ?? Math.round(workbench?.querySelector?.('.claim-pane')?.getBoundingClientRect().width ?? 360);
  const step = shift ? 64 : 24;
  applySidebarWidth(currentWidth + (key === 'ArrowRight' ? step : -step), { persist: true });
}
let sidebarDrag = null;
app.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  const resizer = event.target.closest?.('.pane-resizer');
  const workbench = resizer?.closest?.('.workbench.code-workbench');
  if (!resizer || !workbench) return;
  event.preventDefault();
  sidebarDrag = { pointerId: event.pointerId, resizer, left: workbench.getBoundingClientRect().left };
  resizer.setPointerCapture?.(event.pointerId);
  resizer.classList?.add('is-dragging');
  document.body?.classList?.add('is-resizing-sidebar');
});
window.addEventListener('pointermove', (event) => {
  if (!sidebarDrag || (sidebarDrag.pointerId != null && event.pointerId != null && event.pointerId !== sidebarDrag.pointerId)) return;
  applySidebarWidth(event.clientX - sidebarDrag.left);
});
function endSidebarDrag(event) {
  if (!sidebarDrag || (sidebarDrag.pointerId != null && event.pointerId != null && event.pointerId !== sidebarDrag.pointerId)) return;
  const { resizer, pointerId } = sidebarDrag;
  sidebarDrag = null;
  resizer.classList?.remove('is-dragging');
  try { if (pointerId != null && resizer.hasPointerCapture?.(pointerId)) resizer.releasePointerCapture(pointerId); } catch { /* capture already released */ }
  document.body?.classList?.remove('is-resizing-sidebar');
  saveSidebarWidth(ui.sidebarWidth);
  settleCompare();
}
window.addEventListener('pointerup', endSidebarDrag);
window.addEventListener('pointercancel', endSidebarDrag);
app.addEventListener('dblclick', (event) => {
  if (event.target.closest?.('.pane-resizer')) applySidebarWidth(null, { persist: true });
});
function moveRow(direction, inAtlas) {
  const rows = [...app.querySelectorAll(inAtlas ? '.atlas-item, .atlas .disclosure' : '.claim-pane .claim-row')].filter((el) => el.getClientRects().length);
  const at = rows.indexOf(document.activeElement);
  const next = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? (direction > 0 ? 0 : rows.length - 1) : at + direction))];
  if (!next) return;
  next.focus();
  if (!inAtlas) chooseClaim(next, true);
  focusWithKey(next.dataset.fk);
}
document.addEventListener('keydown', (event) => {
  if (document.querySelector('.live-workspace[open]')) return;
  const lightbox = document.querySelector('.lightbox[open]');
  if (lightbox) {
    if (event.key === 'x' && !event.target.matches?.('textarea, input, select, [contenteditable]') && !event.altKey && !event.metaKey && !event.ctrlKey) toggleDisclosures(lightbox);
    return;
  }
  const el = event.target;
  const key = event.key;
  if (key === 'Escape') {
    if (ui.composer?.parentId && el.closest?.('.composer')) { event.preventDefault(); return escapeComposer(); }
    if (lastRender) { event.preventDefault(); return closeLayer(); }
    if (ui.route.map && (archState.menu || archState.keyOpen || archSheetOpen())) { event.preventDefault(); return archUp(el); }
    if (ui.composer) { event.preventDefault(); return escapeComposer(); }
    if (ui.route.map) { const up = archUp(el); event.preventDefault(); if (up) navigate(up); return; }
    if (ui.route.file != null) { event.preventDefault(); return closePeek(); }
    return;
  }
  const inAtlas = Boolean(el.closest?.('.atlas'));
  if (key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    if (ui.help || (lastRender && !ui.drawer) || (ui.composer?.inDrawer && !ui.drawer)) return;
    event.preventDefault();
    if (!isStatic && ui.composer?.parentId && !ui.composer.editId && el.closest?.('.composer')) return saveComposer(true);
    return deliverFeedback();
  }
  if (el.matches?.('textarea, input, select, [contenteditable]') || event.metaKey || event.ctrlKey || event.altKey) return;
  if (el.matches?.('.pane-resizer') && ['ArrowLeft', 'ArrowRight', 'Home', 'Enter', '0'].includes(key)) { event.preventDefault(); return resizeSidebarByKey(el, key, event.shiftKey); }
  if ((key === 'ArrowDown' || key === 'ArrowUp') && el.matches?.('.line-link') && moveLineFocus(el, key === 'ArrowDown' ? 1 : -1)) { event.preventDefault(); return; }
  if (key === '?' && (!lastRender || ui.drawer || ui.overlay === 'steps')) { event.preventDefault(); if (!ui.help) openLayer('help'); return; }
  if (ui.help) return;
  if (key === 'x') { event.preventDefault(); return toggleDisclosures(app.querySelector('dialog[open]') ?? app.querySelector('main')); }
  if (lastRender) {
    if (key === 'c' && ui.drawer) {
      event.preventDefault();
      return ui.composer ? focusWithKey('composer-text') : openComposer(tOverall(), { inDrawer: true });
    }
    if (!inAtlas || !['Enter', 'j', 'k'].includes(key)) return;
  }
  if (key === 'Enter' && event.shiftKey && el.matches?.('.atlas-file')) {
    event.preventDefault();
    const keys = el.dataset.keys.split(' ').filter(Boolean);
    const s = keys.map((key) => stepForChange(key)).find(Boolean) ?? goalStep(el.dataset.goal);
    return s ? navigate(stepHref(s.id)) : undefined;
  }
  if (key === 'c') {
    const step = current(), f = findingById(step?.finding);
    event.preventDefault();
    // Architecture shows only some threads: comment on the focused target there, else on this level's.
    if (ui.route.map) return openComposer(archCommentTarget(el));
    if (isPlain()) return openComposer(f ? tFinding(f) : step ? tIntent(intentById(step.intent)) : tOverall());
    const row = el.closest?.('tr[data-row]');
    const a = row ? tLine(row.dataset.row, row.dataset.side) : targets.get(el.dataset.key ?? el.closest?.('[data-anchor]')?.dataset.anchor);
    return openComposer(a ?? (f ? tFinding(f) : !step ? tOverall() : null));
  }
  if (key.toLowerCase() === 'd') { event.preventDefault(); return setDepth(isPlain() ? 'code' : 'plain'); }
  if (key === 'n' || key === 'p' || (!event.shiftKey && ['ArrowLeft', 'ArrowRight'].includes(key) && !el.closest?.('.code-scroll, .source-outline, .term-out, .graph, .seq-scroll, .lanes-scroll'))) {
    event.preventDefault(); return move(key === 'n' || key === 'ArrowRight' ? 1 : -1);
  }
  if (key === 'o' || key === 's') { event.preventDefault(); return navigate(summaryHref()); }
  if (key === 'm') { event.preventDefault(); return navigate(href('map')); }
  if (key === 'u' && ui.route.map) { const up = archUp(); event.preventDefault(); return up ? navigate(up) : undefined; }
  if (ui.route.map && archKey(key, el)) { event.preventDefault(); return; }
  if (key === '}' || key === '{') { event.preventDefault(); return moveGoal(key === '}' ? 1 : -1); }
  if (!isPlain() && key === 'a') { event.preventDefault(); return focusAtlas(); }
  if (!isPlain() && (key === 'j' || key === 'k')) { event.preventDefault(); return moveRow(key === 'j' ? 1 : -1, inAtlas); }
  if (!isPlain() && key === 'e') {
    const e = evidenceState(current());
    const mode = mobile() ? ui.phone : e.mode;
    if (e.options.length) { event.preventDefault(); return selectMode(e.options[(e.options.indexOf(mode) + 1) % e.options.length]); }
  }
  if (!isPlain() && !lastRender && (key === 'b' || key === 'w') && sourceShortcut(key)) { event.preventDefault(); return; }
  if (key === 'v') {
    const s = current();
    if (s && s.kind !== 'finding' && !ui.route.map && !review.finishedAt) { event.preventDefault(); return toggleChecked(checkTarget(s).id); }
  }
  if (key === 'f') { const f = findingById(current()?.finding); if (f) { event.preventDefault(); return openComposer(tFinding(f), { text: 'Please fix this.' }); } }
});

window.addEventListener('hashchange', onRoute);
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    render();
    settleCompare();
    const largeDemo = document.querySelector('.lightbox[open] .demo-player');
    if (largeDemo) demoResize.get(largeDemo)?.();
  }, 100);
});

// ---------- boot and live updates ----------
// pulse() and the rest of the live updates are in live-sync.js.
async function boot() {
  try {
    if (isStatic) {
      const body = JSON.parse(document.getElementById('patchtour-data').textContent);
      data = body.data; review = body.review; reviewId = data.meta.reviewId;
      exportRevision = body.revision; exportBaseline = { comments: structuredClone(review.comments) };
      // Storage can hold anything: use it only when it still has the shape of a review.
      try {
        const saved = localStorage.getItem(`patchtour:review:${reviewId}`) ?? localStorage.getItem(`changemap:review:${reviewId}`);
        if (saved) review = restoreExportReview(JSON.parse(saved), review, exportRevision);
      } catch { /* storage may be unavailable or invalid from file:// */ }
      review.finishedAt = null;
    } else {
      const body = await liveResponse('data');
      data = body.data; review = body.review; rev = body.rev; mapRev = body.mapRev; reviewId = body.reviewId; generation = body.generation;
    }
  } catch (err) { app.innerHTML = `<p class="boot">Could not load the review: ${esc(err.message)}</p>`; return; }
  initReview();
  if (!isStatic && typeof pulse === 'function') schedulePulse();
}
function initReview() {
  let storage;
  try { storage = sessionStorage; } catch { /* file exports may not have storage */ }
  ui.disclosures = disclosureState(storage, reviewId);
  ui.sidebarWidth = readSidebarWidth();
  forgetRememberedDepth();
  document.title = `${data.meta.title} · patchtour`;
  onRoute();
}
boot();
