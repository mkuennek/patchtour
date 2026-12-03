// Live updates from `patchtour serve`: poll, then change as little of the page as possible.
// Enrichment progress patches its bar in place; a new map waits while the reviewer is
// selecting text or watching a recording; steps already read are marked when new proof or
// second-agent checks arrive for them.

// The map without the fields that only describe progress.
function liveContent(view) {
  if (!view || typeof view !== 'object') return '';
  const meta = { ...(view.meta ?? {}) };
  delete meta.enriching;
  delete meta.mapUpdating;
  return JSON.stringify({ ...view, meta });
}
const liveBannerState = (view) => JSON.stringify([view?.meta?.enriching ?? null, Boolean(view?.meta?.mapUpdating)]);

// Replace, insert or remove the enrichment bar where render() puts it: right after the band.
function patchEnrichBar(meta = data?.meta) {
  const html = typeof enrichBannerHtml === 'function' ? enrichBannerHtml(meta?.enriching, meta?.mapUpdating) : '';
  const bar = app.querySelector('.enrich-bar');
  if (bar) {
    if (html) bar.outerHTML = html; else bar.remove();
    return;
  }
  if (!html) return;
  const band = app.querySelector('.band');
  if (band) band.insertAdjacentHTML('afterend', html);
  else app.insertAdjacentHTML('afterbegin', html);
}

// What a reviewer would lose if the page were painted again now.
function liveRefreshBlocked() {
  let selection = null;
  try { selection = window.getSelection?.(); } catch { /* no selection API */ }
  const text = selection && !selection.isCollapsed ? String(selection.toString() ?? '').trim() : '';
  if (text && (!selection.anchorNode || typeof app.contains !== 'function' || app.contains(selection.anchorNode))) return true;
  return [...app.querySelectorAll('video')].some((v) => !v.paused && !v.ended);
}

const liveRetryNotice = 'Could not refresh this review. Retrying…';
// One failed poll is usually a hiccup: the notice waits for a second failure in a row, and
// shows as a toast over the page, never pushing the review down.
const LIVE_FAILURES_BEFORE_NOTICE = 2;
let liveFailures = 0;
const liveRetryNoticeHtml = () => `<p class="notice is-toast" role="status">${liveRetryNotice}</p>`;
let liveListening = false;
let livePoll = null;
function listenForLiveFlush() {
  if (liveListening) return;
  liveListening = true;
  document.addEventListener('selectionchange', flushLiveRefresh);
  app.addEventListener('pause', flushLiveRefresh, true);
  app.addEventListener('ended', flushLiveRefresh, true);
}
// A poll may overtake a queued visit. Replay only operations still in flight for this view.
function withPendingHistory(incoming, view, gen) {
  const pending = [...ui.pendingHistory.entries()].filter(([, scope]) => scope.generation === gen
    && scope.round === liveRound(view) && scope.decisionToken === view.meta?.decisionToken);
  if (!pending.length) return incoming;
  const result = { ...incoming, visited: { ...incoming.visited }, opened: { ...incoming.opened }, filesRead: { ...incoming.filesRead } };
  for (const [operation] of pending) applyReviewOp(result, operation);
  return result;
}
function applyStagedLive() {
  const staged = ui.pendingLivePayload;
  if (!staged) return { applied: false, full: false };
  ui.pendingLivePayload = null;
  if (staged.kind === 'data') {
    const { body, full, listening } = staged;
    const before = full ? liveSignatures() : null;
    if (body.generation !== generation || liveRound(body.data) !== liveRound(data) || body.rev >= rev) {
      review = withPendingHistory(body.review, body.data, body.generation);
      rev = body.rev;
    }
    data = body.data; mapRev = body.mapRev; reviewId = body.reviewId; generation = body.generation;
    if (before) markLiveUpdatedSteps(before);
    ui.listening = listening;
    if (ui.notice === liveRetryNotice) ui.notice = '';
    return { applied: true, full };
  }
  if (staged.kind === 'review') {
    const { body, listening } = staged;
    if (body.rev > rev) {
      review = withPendingHistory(body.review, data, generation);
      rev = body.rev;
    }
    ui.listening = listening;
    if (ui.notice === liveRetryNotice) ui.notice = '';
    return { applied: true, full: false };
  }
  if (staged.kind === 'state') {
    ui.listening = staged.listening;
    if (ui.notice === liveRetryNotice) ui.notice = '';
    return { applied: true, full: false };
  }
  return { applied: false, full: false };
}
function flushLiveRefresh() {
  if (!ui.pendingLiveRefresh || liveRefreshBlocked()) return;
  ui.pendingLiveRefresh = false;
  const { full } = applyStagedLive();
  if (full) onRoute({ refresh: true });
  else render();
}

// The proof and second-agent checks a step shows, small enough to compare on every update.
function liveStepSignature(s) {
  try {
    const stops = citations(s);
    const media = stops.flatMap(({ exhibit }) => exhibit?.items ?? (exhibit?.kind === 'run' ? [exhibit.id] : []));
    const f = findingById(s.finding);
    const claims = (s.rows ?? [...(s.unpinned ?? []), ...(s.tested ?? [])]).map(({ intent, row }) => intentById(intent)?.behaviour?.[row]).filter(Boolean);
    return JSON.stringify({
      stops: stops.map((stop) => ({ id: stop.id, exhibit: stop.exhibit ?? null, picture: stop.picture ?? null, diagram: stop.diagram ?? null, note: stop.note ?? null })),
      media: data.proofHashes ? stops.map(stop => data.proofHashes[stop.id]) : media.map((id) => [id, data.media?.[id] ?? null]),
      verdicts: [f, ...claims].map((claim) => [verdictStatus(claim) ?? null, claim?.verdict?.note ?? null, claim?.verdict?.by ?? null]),
    });
  } catch { return ''; }
}
function liveSignatures() {
  return new Map((data?.reviewPlan ?? []).map((s) => [s.id, liveStepSignature(s)]));
}
function markLiveUpdatedSteps(before) {
  ui.liveUpdatedSteps ??= new Set();
  for (const s of data.reviewPlan ?? []) {
    if (s.id === ui.route.id || !review.visited?.[s.id] || !before.has(s.id)) continue;
    if (before.get(s.id) !== liveStepSignature(s)) ui.liveUpdatedSteps.add(s.id);
  }
}

async function schedulePulse() {
  await pulse();
  setTimeout(schedulePulse, 3000);
}

const liveRound = view => view?.meta?.round ?? view?.delta?.round ?? 1;
async function refreshAfterConflict(owner) {
  if (livePoll) await livePoll;
  if (owner === ui) await pulse(true);
}
function pulse(forceData = false) {
  livePoll ??= pollReview(forceData).finally(() => { livePoll = null; });
  return livePoll;
}

const liveRecord = x => x !== null && typeof x === 'object' && !Array.isArray(x);
function liveReviewValid(r) {
  return liveRecord(r) && ['understood', 'opened', 'dismissed', 'visited'].every(k => liveRecord(r[k]))
    && Array.isArray(r.comments) && r.comments.every(c => typeof c?.id === 'string' && liveRecord(c.target) && typeof c.text === 'string' && (c.target.context == null || typeof c.target.context === 'string')
      && Array.isArray(c.replies) && c.replies.every(reply => typeof reply?.text === 'string'));
}
const liveList = (v, check) => Array.isArray(v) && v.every(check);
const liveStrings = v => liveList(v, x => typeof x === 'string');
const liveRows = v => liveList(v, r => typeof r?.intent === 'string' && Number.isSafeInteger(r.row) && r.row >= 0);
function liveStepValid(s) {
  if (typeof s?.id !== 'string' || !liveStrings(s.opens)) return false;
  switch (s.kind) {
    case 'finding': return typeof s.finding === 'string' && liveRows(s.rows);
    case 'behaviour': return typeof s.intent === 'string' && liveRows(s.unpinned) && liveRows(s.tested) && (s.captures == null || liveStrings(s.captures));
    case 'code': return typeof s.intent === 'string' && liveStrings(s.changes);
    case 'housekeeping': return liveList(s.groups, g => typeof g?.intent === 'string' && liveStrings(g.changes));
    default: return false;
  }
}
function liveHunks(hunks) {
  return liveList(hunks, h => liveList(h?.rows, row => Array.isArray(row) && ['ctx', 'add', 'del'].includes(row[0])
    && [row[1], row[2]].every(n => n === null || Number.isSafeInteger(n)) && typeof row[3] === 'string'));
}
function livePicture(p) {
  if (!p) return true;
  switch (p.type) {
    case 'shape': return liveList(p.fields, f => liveRecord(f) && (f.changed ? liveRecord(f.before) && liveRecord(f.now) : liveRecord(f.now ?? f.before)));
    case 'structure': return liveStrings(p.show);
    case 'sequence': return liveList(p.actors, liveRecord) && liveList(p.steps, liveRecord);
    case 'flow': return liveList(p.steps, liveRecord) && (!p.lanes || ['before', 'now', 'columns'].every(k => liveList(p.lanes[k], liveRecord)));
    default: return false;
  }
}
function liveStatuses(record, allowed) {
  return liveRecord(record) && Object.values(record).every(value => allowed.includes(value));
}
function liveDelta(d) {
  return d == null || (Number.isSafeInteger(d.round) && Number.isSafeInteger(d.previousRound)
    && liveStatuses(d.fileStatus, ['added', 'removed', 'changed', 'unchanged', 'uncompared'])
    && liveStatuses(d.goalStatus, ['added', 'updated', 'unchanged', 'uncompared'])
    && liveStatuses(d.findingStatus, ['added', 'carried', 'resolved'])
    && ['changedFindings', 'uncomparedFindings', 'uncomparedGoals', 'uncomparedFiles', 'recheckSteps'].every(k => d[k] == null || liveStrings(d[k]))
    && (d.goalReasons == null || liveRecord(d.goalReasons) && liveStrings(Object.values(d.goalReasons)))
    && (d.earlierVerdicts == null || liveStatuses(d.earlierVerdicts, ['confirmed', 'disputed', 'unclear']))
    && ['added', 'removed', 'changed'].every(k => liveStrings(d.files?.[k]))
    && ['added', 'updated', 'unchanged'].every(k => liveStrings(d.goals?.[k]))
    && (d.revertedFiles == null || liveList(d.revertedFiles, f => typeof (f?.path ?? f) === 'string'))
    && (d.removedFiles == null || liveStrings(d.removedFiles))
    && liveStrings(d.findings?.added) && liveList(d.findings.resolved, f => typeof f?.title === 'string'));
}
function liveExhibit(e) {
  switch (e?.kind) {
    case 'shots': case 'demo': return liveStrings(e.items);
    case 'run': return typeof e.id === 'string';
    case 'picture': return Boolean(e.diagram) && livePicture(e.diagram);
    default: return false;
  }
}
function liveMedia(m) {
  switch (m?.kind) {
    case 'run': return ['before', 'after'].every(side => m[side] == null || typeof m[side].output === 'string');
    case 'shots': return ['before', 'after'].every(side => m[side] == null || liveRecord(m[side]));
    case 'demo': return liveList(m.steps, liveRecord) && (m.frames === 'text' || liveList(m.viewport, Number.isFinite));
    default: return false;
  }
}
function liveFile(f) {
  const rd = f?.roundDiff;
  return typeof f?.path === 'string' && liveHunks(f.hunks)
    && (!f.code || ['before', 'after'].every(side => f.code[side] == null || typeof f.code[side] === 'string'))
    && (rd == null || liveRecord(rd) && ['added', 'changed', 'unchanged', 'uncompared'].includes(rd.status)
      && ['additions', 'deletions'].every(k => Number.isSafeInteger(rd[k]) && rd[k] >= 0)
      && ['sameAsAll', 'unavailable'].every(k => rd[k] == null || typeof rd[k] === 'boolean')
      && (rd.before == null || typeof rd.before === 'string')
      && (rd.diffStatus == null || ['added', 'modified', 'deleted'].includes(rd.diffStatus))
      && (rd.hunks == null ? rd.sameAsAll === true : liveHunks(rd.hunks)));
}
function liveViewValid(v) {
  if (!liveRecord(v?.meta) || typeof v.meta.title !== 'string' || typeof v.why !== 'string'
    || !['files', 'intents', 'findings', 'tour', 'reviewPlan', 'elements', 'relations', 'terms', 'limits', 'uncovered'].every(k => Array.isArray(v[k]))
    || !['atlas', 'views', 'stepFileRanges', 'media', 'problems'].every(k => liveRecord(v[k]))) return false;

  const fileAt = i => Number.isSafeInteger(i) && Boolean(v.files[i]);
  const rowAt = (file, hunk, row) => fileAt(file) && Number.isSafeInteger(hunk) && Number.isSafeInteger(row) && Boolean(v.files[file]?.hunks?.[hunk]?.rows?.[row]);
  const excerpt = r => r && rowAt(r.file, r.hunk, r.from) && rowAt(r.file, r.hunk, r.to);
  const ranges = r => fileAt(r?.file) && liveList(r.ranges, pair => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isSafeInteger));
  const goals = new Map(v.intents.map(x => [x?.id, x]));
  const findings = new Set(v.findings.map(f => f?.id));
  const changes = new Set(v.intents.flatMap(x => Array.isArray(x?.changes) ? x.changes.map(c => c?.key) : []));
  const elements = new Set(v.elements.map(e => e?.id));
  const known = (ids, index) => liveList(ids, id => typeof id === 'string' && index.has(id));
  const atlasRow = r => ranges(r) && goals.has(r.intent) && known(r.changes, changes) && known(r.findings, findings);
  const step = s => liveStepValid(s) && (!s.intent || goals.has(s.intent)) && (!s.finding || findings.has(s.finding))
    && known(s.opens, changes) && (s.changes == null || known(s.changes, changes))
    && (s.groups == null || s.groups.every(g => goals.has(g.intent) && known(g.changes, changes)))
    && [s.rows, s.unpinned, s.tested].every(rows => !rows || rows.every(r => goals.get(r.intent)?.behaviour?.[r.row]));
  const change = c => typeof c?.key === 'string' && liveList(c.excerpts, excerpt) && liveList(c.files, fileAt);
  const goal = x => typeof x?.id === 'string' && liveList(x.files, fileAt) && liveStrings(x.findings)
    && liveList(x.changes, change) && liveList(x.behaviour, liveRecord) && livePicture(x.picture);
  const stop = s => typeof s?.id === 'string' && liveStrings(s.code) && liveStrings(s.findings) && liveRows(s.citedBy) && liveExhibit(s.exhibit);
  return Object.values(v.media).every(liveMedia) && liveDelta(v.delta) && livePicture(v.picture) && liveList(v.problems.errors, liveRecord)
    && v.files.every(liveFile) && v.uncovered.every(excerpt) && v.reviewPlan.every(step) && v.intents.every(goal) && v.tour.every(stop)
    && v.findings.every(f => typeof f?.id === 'string' && (!f.row || rowAt(f.row.file, f.row.hunk, f.row.row)) && livePicture(f.diagram))
    && v.elements.every(e => typeof e?.id === 'string' && liveStrings(e.children) && liveList(e.files, fileAt) && liveStrings(e.findings))
    && v.relations.every(liveRecord) && v.terms.every(t => typeof t?.term === 'string' && typeof t.means === 'string') && liveStrings(v.limits)
    && Object.values(v.views).every(w => liveList(w?.nodes, n => elements.has(n?.id)) && liveList(w.edges, e => elements.has(e?.from) && elements.has(e?.to)))
    && Object.values(v.stepFileRanges).every(list => liveList(list, ranges))
    && liveList(v.atlas.files, entry => fileAt(entry?.file) && liveList(entry.rows, atlasRow))
    && liveList(v.atlas.goals, entry => goals.has(entry?.id) && liveList(entry.rows, atlasRow));
}
async function liveResponse(kind) {
  const response = await fetch('/api/' + kind);
  if (!response.ok) throw new Error('Invalid response');
  const body = await response.json();
  if (!liveRecord(body) || typeof body.reviewId !== 'string' || !body.reviewId || !Number.isSafeInteger(body.rev) || body.rev < 0
    || (kind !== 'review' && (typeof body.generation !== 'string' || !(typeof body.mapRev === 'string' || Number.isSafeInteger(body.mapRev))))
    || (kind === 'pulse' && typeof body.listening !== 'boolean')
    || (kind !== 'pulse' && !liveReviewValid(body.review))
    || (kind === 'data' && !liveViewValid(body.data))) throw new Error('Invalid response');
  return body;
}

async function pollReview(forceData) {
  const owner = ui;
  let failed = false;
  try {
    const p = await liveResponse('pulse');
    if (owner !== ui) return;
    const baseData = ui.pendingLivePayload?.kind === 'data' ? ui.pendingLivePayload.body.data : data;
    const baseRev = ui.pendingLivePayload?.body?.rev ?? rev;
    const baseMapRev = ui.pendingLivePayload?.kind === 'data' ? ui.pendingLivePayload.body.mapRev : mapRev;
    const baseGen = ui.pendingLivePayload?.kind === 'data' ? ui.pendingLivePayload.body.generation : generation;
    let changed = false, full = false;
    let incoming = null;
    const mapChanged = p.reviewId !== reviewId || p.mapRev !== baseMapRev || p.generation !== baseGen;
    if (mapChanged || forceData) {
      const body = await liveResponse('data');
      if (owner !== ui) return;
      if (body.reviewId !== p.reviewId || body.generation !== p.generation) return;
      const switched = body.reviewId !== reviewId;
      // A restarted server is the truth even when its revision is lower than the one shown.
      if (!switched && body.generation === baseGen && body.rev < Math.max(baseRev, body.generation === generation ? rev : 0)) return;
      if (switched) {
        data = body.data; review = body.review; rev = body.rev; mapRev = body.mapRev; reviewId = body.reviewId; generation = body.generation;
        recoveredText = ui.composer?.text || savingText || sendingText || recoveredText;
        composerSave = null; savingText = ''; sendingText = ''; finishing = false;
        pendingOps = Promise.resolve();
        for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
        history.replaceState(null, '', depthHash('#/', ui.depth));
        archState = { ...freshArchState(), wired: archState.wired };
        ui = freshUi();
        ui.listening = p.listening;
        initReview();
        return;
      }
      const sameMap = liveContent(body.data) === liveContent(baseData);
      const banner = liveBannerState(body.data) !== liveBannerState(baseData);
      if (sameMap && !ui.pendingLivePayload) {
        // Only the progress changed: keep this map, its DOM and the reviewer's place.
        data.meta = { ...data.meta, enriching: body.data?.meta?.enriching, mapUpdating: body.data?.meta?.mapUpdating };
        if (!body.data?.meta?.enriching) delete data.meta.enriching;
        if (!body.data?.meta?.mapUpdating) delete data.meta.mapUpdating;
        if (body.rev !== rev || body.generation !== generation) {
          if (liveRefreshBlocked()) incoming = { kind: 'data', body, full: false, listening: p.listening };
          else { review = withPendingHistory(body.review, body.data, body.generation); changed = true; }
        }
        if (!incoming) { rev = body.rev; mapRev = body.mapRev; generation = body.generation; }
        if (banner) patchEnrichBar(body.data?.meta);
      } else {
        full = forceData || !sameMap || Boolean(ui.pendingLivePayload?.full);
        incoming = { kind: 'data', body, full, listening: p.listening };
      }
    } else if (p.rev > baseRev) {
      const body = await liveResponse('review');
      if (owner !== ui || body.reviewId !== reviewId) return;
      if (body.rev === p.rev && body.rev > baseRev) {
        if (ui.pendingLivePayload?.kind === 'data') {
          ui.pendingLivePayload.body = { ...ui.pendingLivePayload.body, review: body.review, rev: body.rev };
          ui.pendingLivePayload.listening = p.listening;
        } else {
          incoming = { kind: 'review', body, listening: p.listening };
        }
        changed = true;
      }
    }
    const noticeCleared = ui.notice === liveRetryNotice;
    if (p.listening !== ui.listening || noticeCleared) changed = true;
    if (incoming) {
      if (liveRefreshBlocked()) {
        ui.pendingLivePayload = incoming;
        ui.pendingLiveRefresh = true;
        listenForLiveFlush();
        if (incoming.kind === 'data') patchEnrichBar(incoming.body.data?.meta);
        return;
      }
      ui.pendingLivePayload = incoming;
      ui.pendingLiveRefresh = false;
      const res = applyStagedLive();
      if (res.full) onRoute({ refresh: true }); else render();
      return;
    }
    if (ui.pendingLiveRefresh) {
      if (liveRefreshBlocked()) return;
      flushLiveRefresh();
      return;
    }
    if (changed) {
      if (liveRefreshBlocked()) {
        ui.pendingLivePayload = { kind: 'state', listening: p.listening };
        ui.pendingLiveRefresh = true;
        listenForLiveFlush();
        return;
      }
      ui.listening = p.listening;
      if (noticeCleared) ui.notice = '';
      render();
    }
  } catch {
    // Keep the current DOM, including any draft, until a complete response arrives.
    failed = true;
    liveFailures++;
    if (owner === ui && !ui.notice && liveFailures >= LIVE_FAILURES_BEFORE_NOTICE) {
      ui.notice = liveRetryNotice;
      app.querySelector('.band')?.insertAdjacentHTML('afterend', liveRetryNoticeHtml());
    }
  } finally {
    if (!failed) liveFailures = 0;
  }
}

// Static exports at one URL share browser storage. Only an identical embedded baseline
// can inherit decisions. Recover earlier conversations away from potentially moved lines.
function restoreExportReview(saved, embedded, revision) {
  if (saved?.revision === revision && revision) return restoreReview(saved.review, embedded);
  const prior = restoreReview(saved?.review ?? saved, null);
  if (!prior) return embedded;
  const baseline = restoreReview(saved?.baseline, null);
  const current = structuredClone(embedded);
  const signature = c => JSON.stringify([c.id, c.kind, c.text, c.target, c.replies]);
  const embeddedCopy = restoreReview(embedded, embedded);
  current.nextId = embeddedCopy.nextId;
  const known = new Set([...(baseline?.comments ?? []), ...embeddedCopy.comments].map(signature));
  for (const comment of prior.comments) {
    if (known.has(signature(comment))) continue;
    const original = baseline?.comments.find(c => c.id === comment.id);
    if (original && signature({ ...comment, kind: original.kind }) === signature(original)) {
      const index = embeddedCopy.comments.findIndex(c => signature(c) === signature(original));
      if (index >= 0 && !current.comments[index].sentAt) {
        current.comments[index].kind = comment.kind;
        continue;
      }
    }
    const prefix = 'Written against an earlier version.';
    current.comments.push({ ...comment, id: 'c' + current.nextId++, target: comment.target.detached ? comment.target : { type: 'overall', key: 'overall' },
      text: comment.text.startsWith(prefix) ? comment.text : prefix + '\n' + comment.text,
      replies: comment.replies.map(reply => reply.author === 'reviewer' ? { ...reply, id: 'r' + current.nextId++ } : reply) });
  }
  return current;
}
