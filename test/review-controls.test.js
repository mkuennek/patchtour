import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { applyReviewOp, finishDigest, formatFeedback, stepDecision, reviewDecisions } from '../src/shared.js';
import { buildView } from '../src/model.js';
import { emptyReview } from '../src/session.js';

// Drive the delegated page handlers. Replace painting, network and clipboard at their boundaries.
function page(exported = false, storage = { getItem: () => null, setItem() {} }) {
  const handlers = {};
  const events = {}, lead = {}, primary = {}, summary = { lastElementChild: {} };
  const app = {
    dataset: {},
    querySelectorAll: () => [],
    addEventListener(type, fn) { events[type] = fn; },
    querySelector(selector) {
      if (selector === '.drawer-decisions') return summary;
      if (selector === '.drawer-finish-lead') return lead;
      if (selector === '[data-fk="drawer-finish"]') return primary;
      return null;
    },
  };
  const document = { getElementById: (id) => id === 'app' || exported ? app : null, addEventListener: (type, fn) => { handlers[type] = fn; }, querySelector: () => null, querySelectorAll: () => [] };
  const source = ['md', 'shared', 'presentation', 'map', 'summary-model', 'summary', 'arch', 'delta', 'live-sync', 'app'].map((name) => fs.readFileSync(new URL(`../app/${name}.js`, import.meta.url), 'utf8')).join('\n').replace(/\nboot\(\);\s*$/, '');
  const state = emptyReview();
  const location = { hash: '' };
  let sentDigest;
  let reject, omit, gate, revision = 0, generation = 'run-one';
  let serverId = 'first', prompts = 0;
  const ops = [];
  async function fetch(url, request) {
    if (url === '/api/pulse') return { ok: true, json: async () => ({ reviewId: serverId, generation, rev: revision, mapRev: 0, listening: false }) };
    if (url === '/api/data') return { ok: true, json: async () => ({ reviewId: serverId, generation, rev: revision, mapRev: 0, review: structuredClone(state),
      data: { ...liveView(), delta: { round: 2, previousRound: 1, fileStatus: {}, findingStatus: {}, goalStatus: {}, files: { added: [], removed: [], changed: [] }, goals: { added: [], updated: [], unchanged: [] }, findings: { added: [], resolved: [] } }, meta: { session: serverId, title: serverId }, intents: [], findings: [], reviewPlan: [], files: [], tour: [] } }) };
    assert.equal(url, '/api/op');
    const operation = JSON.parse(request.body);
    ops.push(operation.type);
    if (operation.finish) sentDigest = operation.decisionDigest;
    if (gate) await gate;
    if (operation.reviewId !== serverId) return { ok: false, status: 409 };
    if (reject === operation.type) {
      reject = null;
      return { ok: false, json: async () => ({ error: 'save failed' }) };
    }
    if (omit !== operation.type) applyReviewOp(state, operation);
    else omit = null;
    return { ok: true, json: async () => ({ rev: ++revision, review: structuredClone(state) }) };
  }
  const api = new Function('document', 'window', 'state', 'location', 'matchMedia', 'fetch', 'CSS', 'localStorage', 'sessionStorage', 'history', source + `
    review = state; reviewId = 'first'; generation = 'run-one';
    data = { files: [], tour: [], meta: { session: 'test' }, intents: [{ id: 'one', changes: [{ key: 'one/file', files: [] }] }], findings: [], reviewPlan: [
      { kind: 'finding', finding: 'first', id: 'first', intent: 'one', opens: [], rows: [] },
      { kind: 'code', id: 'file', intent: 'one', opens: [], changes: ['one/file'] },
    ] };
    ui.depth = 'code'; ui.route = { id: 'first' };
    ui.disclosures = disclosureState(null, 'test');
    const paint = render;
    render = () => { lastRender = ui.help || ui.overlay ? 'overlay' : ui.drawer ? 'drawer' : ui.atlas ? 'atlas-sheet' : null; };
    let copied;
    clipText = (value) => { copied = value; };
    return { ui, drawerHtml, thread, repliesTotal, drawerFinishState, restoreReview, pulse, repliesSeen,
      bootExport(id) {
        app.textContent = JSON.stringify({ data: { ...data, meta: { session: 'self', reviewId: id } }, review: state });
        return boot();
      },
      ahead() { review = structuredClone(review); rev = 20; },
      addGoal() {
        data.reviewPlan.push({ kind: 'behaviour', id: 'behaviour-one', intent: 'one', unpinned: [{ intent: 'one', row: 0 }], tested: [], opens: [] });
        ui.depth = 'plain';
      },
      activeUi: () => ui, recovered: () => recoveredText, copied: () => copied, review: () => review,
      renderSummary() {
        // Paint the real workbench, including its conditional drawer. Omit unrelated panels.
        bandHtml = overviewHtml = footerHtml = () => '';
        render = paint;
        location.hash = '#/?depth=plain';
        onRoute();
      },
      drawer() { openLayer('finish'); },
      action(act, fields = {}) {
        const el = { dataset: { act, ...fields }, matches: () => false };
        return onAction({ target: { closest: () => el } });
      },
    };`)(document, { addEventListener() {}, innerWidth: 850, confirm() { prompts++; return false; } }, state, location, () => ({ matches: false }), fetch, { escape: String }, storage, storage, { replaceState(_a, _b, hash) { location.hash = hash; } });
  return { ...api, state, location, app, lead, primary, summary, ops,
    sentDigest: () => sentDigest,
    omit(type) { omit = type; },
    restart() { generation = 'run-two'; },
    replaceServer() { serverId = 'second'; },
    prompts: () => prompts,
    fail(type) { reject = type; },
    delay() {
      let release;
      gate = new Promise((resolve) => { release = resolve; });
      return () => { release(); gate = null; };
    },
    submit() { return events.submit({ preventDefault() {} }); },
    kind(value) {
      events.change({ target: { name: 'kind', value, dataset: {}, closest: () => ({ querySelectorAll: () => [] }) } });
    },
    type(value) { events.input({ target: { name: 'text', value, matches: () => false } }); },
    key(key, { shiftKey = false, ctrlKey = false, text = false, file = false } = {}) {
      const target = { matches: (selector) => (file && selector === '.atlas-file') || (text && selector.includes('textarea')), closest: (selector) => (text && selector === '.composer') || (file && selector === '.atlas') ? {} : null, dataset: { keys: 'one/file', goal: 'one' } };
      return handlers.keydown({ key, shiftKey, ctrlKey, target, preventDefault() {} });
    },
  };
}

test('finish saves the open composer and sends once, including after a failed save or finish', async () => {
  const p = page();
  p.drawer();
  p.key('c');
  assert.equal(p.ui.composer.inDrawer, true);
  p.ui.composer.text = 'Keep the draft';
  p.fail('comment.add');
  await p.action('finish');
  assert.equal(p.ui.composer.text, 'Keep the draft');
  p.fail('send');
  await Promise.all([p.action('finish'), p.action('finish')]);
  assert.equal(p.state.finishedAt, null);
  await Promise.all([p.action('finish'), p.action('finish')]);
  assert.deepEqual(p.ops, ['comment.add', 'comment.add', 'send', 'send']);
  assert.equal(p.state.comments[0].text, 'Keep the draft');
  assert.ok(p.state.comments[0].sentAt && p.state.finishedAt);
});

test('the Comments drawer finishes only through the finish confirmation, never from a key', async () => {
  const p = page();
  await p.action('drawer');
  assert.equal(p.ui.drawer, true);
  assert.match(p.drawerHtml(), /<button type="button" class="btn primary" data-act="finish-open" data-fk="drawer-finish-open">Finish review…<\/button>/);
  assert.doesNotMatch(p.drawerHtml(), /data-act="finish"/, 'no button in the ordinary drawer ends the review');
  applyReviewOp(p.state, { type: 'comment.add', target: { type: 'overall' }, text: 'A draft' });
  await p.key('Enter', { ctrlKey: true });
  assert.ok(p.state.comments[0].sentAt, 'Ctrl+Enter sends the comments');
  assert.equal(p.state.finishedAt, null, 'and does not finish');
  let focused = false;
  Object.assign(p.primary, { focus() { focused = true; }, scrollIntoView() {} });
  await p.action('finish-open');
  assert.equal(p.ui.drawer, 'finish');
  assert.ok(focused, 'the confirmation takes focus, as from Summary');
  assert.match(p.drawerHtml(), /aria-label="Finish the review"[^]*data-act="finish" data-fk="drawer-finish">Finish now<\/button><button type="button" class="link quiet" data-act="drawer" data-fk="drawer-keep">Keep reviewing<\/button>/);
  await p.key('Enter', { ctrlKey: true });
  assert.equal(p.state.finishedAt, null, 'the confirmation is a button, not a key');
  await p.action('finish');
  assert.ok(p.state.finishedAt);
});

test('the export copy action includes the open composer', async () => {
  const p = page(true);
  p.drawer();
  p.key('c');
  p.type('Include this draft');
  p.submit();
  await p.action('copy-feedback');
  assert.match(p.copied(), /Include this draft/);
  assert.match(p.copied(), /review: open/);
  await p.action('finish');
  assert.match(p.copied(), /The review is over/);
  assert.deepEqual(p.review().comments.map((c) => c.text), ['Include this draft']);
});

test('file keyboard navigation uses Code steps, opens Files by goal as a sheet and respects modal and modified keys', () => {
  const p = page();
  let focused;
  p.app.querySelector = (selector) => ({ focus() { focused = selector; } });
  p.key('a');
  assert.equal(p.ui.atlas, true, 'A opens Files by goal over the page; Layer 3 has no file column to unfold');
  assert.match(focused, /atlas-file/);
  p.key('ArrowRight', { shiftKey: true });
  assert.equal(p.location.hash, '');
  p.key('Enter', { shiftKey: true, file: true });
  assert.equal(p.location.hash, '#/review/file?depth=code');
  p.drawer();
  p.key('n');
  p.key('d');
  assert.equal(p.ui.depth, 'code');
  assert.equal(p.location.hash, '#/review/file?depth=code');
});

test('Finish waits for a submitted save and leaves its failed draft available for retry', async () => {
  const p = page();
  p.drawer();
  p.action('comment-overall');
  p.type('Retry me');
  const release = p.delay();
  p.fail('comment.add');
  p.submit();
  await Promise.resolve();
  const finish = p.action('finish');
  release();
  await finish;
  assert.deepEqual(p.ops, ['comment.add']);
  assert.equal(p.state.finishedAt, null);
  assert.equal(p.state.comments.length, 0);
  assert.match(p.drawerHtml(), /save failed/);
  assert.match(p.drawerHtml(), /Retry me<\/textarea>/);
  await p.action('finish');
  assert.equal(p.state.comments.length, 1);
  assert.ok(p.state.comments[0].sentAt && p.state.finishedAt);
});

test('Comments shows the inline draft and its target before drawer shortcuts can send it', async () => {
  const p = page();
  p.ui.route = {};
  p.key('c');
  p.type('Inline feedback');
  p.action('drawer');
  p.key('c');
  assert.match(p.drawerHtml(), /Comment on the change/);
  assert.match(p.drawerHtml(), /Inline feedback<\/textarea>/);
  await p.key('Enter', { ctrlKey: true });
  assert.equal(p.state.comments.length, 1);
  assert.equal(p.state.comments[0].text, 'Inline feedback');
  assert.equal(p.state.comments[0].target.key, 'overall');
  assert.ok(p.state.comments[0].sentAt);
  assert.equal(p.state.finishedAt, null);
});

test('the Finish button carries the checks it displayed through a composer save', async () => {
  const p = page();
  p.addGoal();
  p.state.understood['behaviour-one'] = true;
  p.drawer();
  p.action('comment-overall');
  p.type('Save my request');
  const shown = structuredClone(p.state);
  assert.match(p.drawerHtml(), /1 of 1 goal checked/);
  delete p.state.understood['behaviour-one'];
  await p.action('finish');
  assert.equal(p.sentDigest(), finishDigest({ ...shown, comments: p.state.comments }));
  assert.notEqual(p.sentDigest(), finishDigest(p.state));
});

test('finish text tracks a new comment while typing and counts an edit once', async () => {
  const p = page();
  p.drawer();
  p.action('comment-overall');
  p.type('  ');
  assert.match(p.lead.textContent, /no unsent comments/);
  p.type('First');
  assert.match(p.lead.textContent, /1 unsent comment/);
  assert.equal(p.primary.textContent, 'Send 1 comment and finish');
  p.submit();
  await new Promise((resolve) => setImmediate(resolve));
  p.action('comment-edit', { id: p.state.comments[0].id });
  p.type('Revised');
  assert.match(p.lead.textContent, /1 unsent comment/);
  await p.action('finish');
  assert.deepEqual(p.state.comments.map((c) => c.text), ['Revised']);
  assert.ok(p.state.comments[0].sentAt && p.state.finishedAt);
});

test('Finish counts the pending kind and text, and drops deleted drafts', async () => {
  const p = page();
  p.drawer();
  p.action('comment-overall');
  p.type('Please revise the slip');
  assert.equal(p.summary.lastElementChild.textContent, '1 fix request');
  p.type(' ');
  assert.ok(p.summary.hidden);
  p.type('Please revise the slip');
  await p.submit();
  p.action('comment-edit', { id: 'c1' });
  p.kind('note');
  assert.ok(p.summary.hidden);
  p.kind('question');
  assert.equal(p.summary.lastElementChild.textContent, '1 question');
  await p.submit();
  await p.action('comment-delete', { id: 'c1' });
  assert.match(p.drawerHtml(), /class="drawer-decisions" hidden/);
  assert.equal(p.drawerFinishState().primary, 'Finish now');
});

test('help opens from Contents and Comments and preserves an active text field', () => {
  for (const action of ['steps', 'drawer']) {
    const p = page();
    p.action(action);
    p.key('?');
    assert.ok(p.ui.help);
    p.key('Escape');
    assert.equal(p.ui.help, false);
    assert.equal(action === 'steps' ? p.ui.overlay : p.ui.drawer, action === 'steps' ? 'steps' : true);
    p.key('?', { text: true });
    assert.equal(p.ui.help, false);
  }
});

test('Send and the keyboard shortcut deliver the edited wording once', async () => {
  for (const keyboard of [false, true]) {
    const p = page();
    p.ui.route = {};
    p.key('c');
    p.type('old wording');
    p.submit();
    await new Promise((resolve) => setImmediate(resolve));
    p.action('comment-edit', { id: p.state.comments[0].id });
    p.type('corrected wording');
    p.action('drawer');
    const deliver = () => keyboard ? p.key('Enter', { ctrlKey: true }) : p.action('send');
    p.type(' ');
    await deliver();
    assert.deepEqual(p.ops, ['comment.add']);
    p.type('corrected wording');
    await Promise.all([deliver(), deliver()]);
    assert.deepEqual(p.ops, ['comment.add', 'comment.edit', 'send']);
    assert.deepEqual(p.state.comments.map((c) => c.text), ['corrected wording']);
    assert.ok(p.state.comments[0].sentAt);
    assert.equal(p.state.finishedAt, null);
  }
});

test('a failed pending save stops Send and renders the recovered target and textarea on Summary', async () => {
  const p = page();
  const target = { type: 'finding', key: 'finding:first', label: 'Missing rollback' };
  applyReviewOp(p.state, { type: 'comment.add', target, kind: 'note', text: 'original' });
  p.action('comment-edit', { id: p.state.comments[0].id });
  p.type('Retry this correction');
  const release = p.delay();
  p.fail('comment.edit');
  p.submit();
  p.action('drawer');
  const send = p.action('send');
  p.renderSummary();
  assert.doesNotMatch(p.app.innerHTML, /<textarea/);
  release();
  await send;
  assert.deepEqual(p.ops, ['comment.edit']);
  assert.match(p.app.innerHTML, /<dialog class="drawer"[\s\S]*?Comment on [^<]*Missing rollback[\s\S]*?<textarea[^>]*>Retry this correction<\/textarea>/);
  assert.match(p.app.innerHTML, /save failed/);
});

test('opening another composer and navigating preserve the original draft in Comments', () => {
  const p = page();
  p.ui.route = {};
  p.key('c');
  p.type('Keep my wording');
  const original = p.ui.composer;
  p.action('comment-overall');
  assert.equal(p.ui.composer, original);
  p.renderSummary();
  assert.match(p.app.innerHTML, /<dialog class="drawer"[\s\S]*?<textarea[^>]*>Keep my wording<\/textarea>/);
  p.state.finishedAt = new Date().toISOString();
  p.renderSummary();
  assert.match(p.app.innerHTML, /<textarea readonly[^>]*>Keep my wording<\/textarea>/);
  assert.doesNotMatch(p.app.innerHTML, /type="submit"/);
});

test('copying an edited export draft uses the corrected text', async () => {
  const p = page(true);
  p.action('drawer');
  p.action('comment-overall');
  p.type('old wording');
  p.submit();
  await new Promise((resolve) => setImmediate(resolve));
  p.action('comment-edit', { id: p.review().comments[0].id });
  p.type('corrected wording');
  await p.action('copy-feedback');
  assert.match(p.copied(), /corrected wording/);
  assert.doesNotMatch(p.copied(), /old wording/);
});

test('Escape closes Files by goal over a draft, then asks about the draft alone', () => {
  const p = page();
  p.ui.route = {};
  p.key('c');
  p.type('Keep me');
  p.action('atlas');
  p.key('Escape');
  assert.equal(p.ui.atlas, false);
  assert.equal(p.ui.composer.text, 'Keep me');
  assert.equal(p.prompts(), 0);
  p.key('Escape');
  assert.equal(p.prompts(), 1);
});

test('Escape closes a whitespace-only inline composer without asking', () => {
  const p = page();
  p.ui.route = {};
  p.key('c');
  p.type('  \n ');
  p.key('Escape');
  assert.equal(p.prompts(), 0);
  assert.equal(p.ui.composer, null);
});

for (const first of ['pulse', '409']) {
  test(`a replacement detected by ${first} detaches the pending save and queued send`, async () => {
    const p = page();
    p.ui.route = {};
    p.key('c');
    p.type('Old review only');
    p.action('drawer');
    const release = p.delay();
    const send = p.action('send');
    await Promise.resolve();
    const queued = p.action('finding-dismiss', { id: 'first' });
    p.replaceServer();
    if (first === 'pulse') await p.pulse();
    release();
    await Promise.all([send, queued]);
    assert.equal(p.recovered(), 'Old review only');
    assert.equal(p.activeUi().composer, null);
    assert.equal(p.activeUi().drawer, false);
    assert.equal(p.location.hash, '#/?depth=code');
    assert.deepEqual(p.ops, ['comment.add']);
    assert.deepEqual(p.review().comments, []);
  });
}

test('Send uses its own save response even when a newer revision is already displayed', async () => {
  const p = page();
  p.ahead();
  p.action('comment-overall');
  p.type('Use the acknowledged draft');
  await p.action('send');
  assert.deepEqual(p.ops, ['comment.add', 'send']);
  assert.ok(p.state.comments[0].sentAt);
  assert.equal(p.ui.composer, null);
});

test('a generation change refreshes the same review and preserves the open composer', async () => {
  const p = page();
  p.action('comment-overall');
  p.type('Still typing');
  p.ui.mode = 'capture';
  p.ui.diffScope = 'round';
  const composer = p.ui.composer;
  p.restart();
  await p.pulse();
  assert.equal(p.activeUi(), p.ui);
  assert.notEqual(p.review(), p.state);
  assert.equal(p.ui.mode, 'capture');
  assert.equal(p.ui.diffScope, 'round');
  assert.equal(p.ui.composer, composer);
  assert.equal(p.ui.composer.text, 'Still typing');
  await p.action('drawer');
  await p.key('Enter', { ctrlKey: true });
  assert.ok(p.state.comments[0].sentAt);
});

test('unconfirmed save and send responses keep the composer available for retry', async () => {
  const p = page();
  p.action('comment-overall');
  p.type('Keep until sent');
  p.omit('comment.add');
  await p.action('finish');
  assert.deepEqual(p.ops, ['comment.add']);
  assert.equal(p.ui.composer.text, 'Keep until sent');
  p.omit('send');
  await p.action('finish');
  assert.equal(p.ui.composer.text, 'Keep until sent');
  await p.action('finish');
  assert.equal(p.state.comments.length, 1);
  assert.ok(p.state.comments[0].sentAt && p.state.finishedAt);
  assert.equal(p.ui.composer, null);
});

test('same-named exports isolate saved comments, read answers and folded panes on reload', async () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  const open = async (id) => {
    const p = page(true, storage);
    await p.bootExport(id);
    return p;
  };
  const a = await open('identity A');
  a.action('comment-overall');
  a.type('Export A only');
  await a.action('copy-feedback');
  a.review().comments[0].replies.push({ text: 'Answer' });
  a.action('drawer');
  a.ui.disclosures.set('review-files-pane', false);
  const b = await open('identity B');
  await b.action('copy-feedback');
  assert.doesNotMatch(b.copied(), /Export A only/);
  assert.equal(b.repliesSeen(), 0);
  assert.equal(b.ui.disclosures.open('review-files-pane', true), true);
  const again = await open('identity A');
  await again.action('copy-feedback');
  assert.match(again.copied(), /Export A only/);
  assert.equal(again.repliesSeen(), 1);
  assert.equal(again.ui.disclosures.open('review-files-pane', true), false);
});

test('follow-ups stay in the active thread and can be sent individually or with saved drafts', async () => {
  const p = page();
  const target = { type: 'overall', key: 'overall' };
  applyReviewOp(p.state, { type: 'comment.add', target, text: 'Original question' });
  applyReviewOp(p.state, { type: 'send' });
  applyReviewOp(p.state, { type: 'reply', id: 'c1', text: 'First answer' });
  applyReviewOp(p.state, { type: 'comment.add', target, text: 'Unrelated draft' });
  const reply = () => p.action('comment-reply', { id: 'c1' });
  reply();
  assert.match(p.thread('overall'), /Reply to the agent…/);
  assert.doesNotMatch(p.thread('overall'), /data-act="comment-reply"|radiogroup/);
  p.type('Immediate follow-up');
  await p.key('Enter', { ctrlKey: true, text: true });
  assert.ok(p.review().comments[0].replies[1].sentAt);
  assert.equal(p.review().comments[1].sentAt, null);
  assert.equal(p.repliesTotal(), 1);

  p.drawer();
  reply();
  assert.match(p.drawerHtml(), /Send reply/);
  assert.doesNotMatch(p.thread('overall'), /<form/);
  p.type('Draft follow-up');
  await p.action('reply-draft');
  assert.match(p.drawerHtml(), /2 unsent/);
  assert.equal(p.drawerFinishState().primary, 'Send 2 comments and finish');
  const replyId = p.review().comments[0].replies.at(-1).id;
  await p.action('reply-edit', { id: 'c1', replyId });
  p.type('Edited <draft>');
  assert.equal(p.drawerFinishState().primary, 'Send 2 comments and finish');
  assert.equal(p.summary.lastElementChild.textContent, '2 fix requests');
  assert.match(p.drawerHtml(), /Save reply/);
  await p.submit();
  assert.match(p.drawerHtml(), /Edited &lt;draft&gt;/);
  const state = structuredClone(p.review());
  state.nextId = 1;
  const restored = p.restoreReview(state, null);
  assert.deepEqual(restored.comments, state.comments);
  assert.equal(restored.nextId, Number(replyId.slice(1)) + 1);
  await p.action('reply-delete', { id: 'c1', replyId });
  assert.doesNotMatch(p.drawerHtml(), /Edited &lt;draft&gt;/);
  reply();
  p.type('Send on finish');
  p.fail('send');
  await p.action('finish');
  assert.ok(p.ui.composer);
  await p.action('finish');
  assert.ok(p.review().finishedAt);
  assert.ok(p.review().comments[0].replies.at(-1).sentAt);
  assert.equal(p.review().comments[0].replies.length, 3);
  assert.equal(p.repliesTotal(), 1);
});

test('static reply shortcut saves the thread and copies its context', async () => {
  const p = page(true);
  applyReviewOp(p.state, { type: 'comment.add', text: 'Which line?', target: { type: 'overall', key: 'overall' } });
  applyReviewOp(p.state, { type: 'send' });
  applyReviewOp(p.state, { type: 'reply', id: 'c1', text: 'The first line.' });
  applyReviewOp(p.state, { type: 'reply.add', id: 'c1', text: 'Already sent follow-up', send: true });
  applyReviewOp(p.state, { type: 'reply', id: 'c1', text: 'Second answer.' });
  p.action('comment-reply', { id: 'c1' });
  assert.match(p.thread('overall'), /Add reply/);
  assert.doesNotMatch(p.thread('overall'), /Save draft|Send reply/);
  p.type('Please explain why.\nWith a second line.');
  await p.key('Escape', { text: true });
  assert.equal(p.prompts(), 1);
  await p.key('Enter', { ctrlKey: true, text: true });
  assert.match(p.copied(), /## Follow-ups \(1\)[\s\S]+Reviewer: Which line\?\n    Agent: The first line\.\n    Reviewer: Already sent follow-up\n    Agent: Second answer\.\n    New follow-up — Reviewer: Please explain why\.\n      With a second line\./);
});

test('each review step has one decision: a problem by its actions, a goal by Looks good, else by reading', () => {
  const review = emptyReview();
  const problem = { id: 'finding-a', kind: 'finding', finding: 'a', intent: 'g' };
  const goal = { id: 'behaviour-g', kind: 'behaviour', intent: 'g', unpinned: [], tested: [] };
  const code = { id: 'code-g', kind: 'code', intent: 'g', changes: ['g/core'] };
  const house = { id: 'housekeeping', kind: 'housekeeping', intent: 'h', groups: [{ intent: 'other', changes: ['other/docs'] }] };
  assert.deepEqual([problem, goal, code, house, undefined].map((s) => stepDecision(s, review)), ['unread', 'unread', 'unread', 'unread', 'unread']);
  applyReviewOp(review, { type: 'review.visit', id: 'finding-a' });
  applyReviewOp(review, { type: 'review.visit', id: 'behaviour-g' });
  assert.deepEqual([problem, goal].map((s) => stepDecision(s, review)), ['visited', 'visited']);
  applyReviewOp(review, { type: 'comment.add', kind: 'question', text: 'Why?', target: { type: 'finding', key: 'finding:a', id: 'a', label: 'A' } });
  applyReviewOp(review, { type: 'comment.add', kind: 'note', text: 'Docs', target: { type: 'change', key: 'change:other/docs', id: 'other/docs', label: 'Docs' } });
  assert.deepEqual([problem, goal, house].map((s) => stepDecision(s, review)), ['discussion', 'visited', 'discussion']);
  applyReviewOp(review, { type: 'dismiss', id: 'a', value: true });
  assert.equal(stepDecision(problem, review), 'dismissed');
  applyReviewOp(review, { type: 'comment.add', kind: 'change', text: 'Fix it', target: { type: 'finding', key: 'finding:a', id: 'a', label: 'A' } });
  assert.equal(stepDecision(problem, review), 'fix', 'a fix request outranks dismissing');
  applyReviewOp(review, { type: 'comment.add', kind: 'change', text: 'Rename', target: { type: 'behaviour', key: 'behaviour:g:0', id: 'g', row: 0, label: 'When' } });
  assert.deepEqual([goal, code].map((s) => stepDecision(s, review)), ['fix', 'fix']);
  applyReviewOp(review, { type: 'understood', key: 'behaviour-g', value: true });
  applyReviewOp(review, { type: 'understood', key: 'housekeeping', value: true });
  assert.deepEqual([goal, code, house].map((s) => stepDecision(s, review)), ['checked', 'fix', 'checked']);
  assert.deepEqual(reviewDecisions([problem, goal, { ...goal, id: 'behaviour-h', intent: 'h' }, { ...goal, id: 'behaviour-x', housekeeping: true }, code, house], review),
    { fixes: 2, questions: 1, dismissed: 1, checked: 1, goals: 2, more: 1 });
  applyReviewOp(review, { type: 'understood', key: 'behaviour-g', value: false });
  assert.equal(stepDecision(goal, review), 'fix');
  for (const key of ['__proto__', 'intent:g', '', undefined]) assert.throws(() => applyReviewOp(review, { type: 'understood', key, value: true }), /invalid review step/);
  assert.deepEqual(Object.keys(review.understood), ['housekeeping']);
});

test('Looks good and V toggle a goal step, never a problem, and Contents switches to the changed files', async () => {
  const p = page();
  p.addGoal();
  await p.action('step-check', { id: 'behaviour-one' });
  assert.equal(p.state.understood['behaviour-one'], true);
  await p.action('step-check', { id: 'behaviour-one' });
  assert.equal(p.state.understood['behaviour-one'], undefined);
  p.key('v');
  await p.action('step-check', { id: 'nonsense' });
  assert.deepEqual(p.ops, ['understood', 'understood'], 'neither a problem nor an unknown step accepts a check');
  p.action('contents-tab', { tab: 'files' });
  assert.equal(p.ui.contentsTab, 'files');
  p.action('contents-tab', { tab: 'anything' });
  assert.equal(p.ui.contentsTab, 'queue');
});

test('the finished feedback tells the agent which goals the reviewer checked', () => {
  const review = emptyReview();
  const outline = { intents: [{ key: 'g', number: 1, title: 'Saves notes', changes: [] }, { key: 'h', number: 2, title: 'Lists notes', changes: [] }], findings: [] };
  applyReviewOp(review, { type: 'understood', key: 'behaviour-g', value: true });
  const text = formatFeedback(review, { comments: [], replies: [], finished: true }, outline, null);
  assert.match(text, /Goals the reviewer marked as checked: 1 "Saves notes"\./);
  assert.doesNotMatch(formatFeedback(emptyReview(), { comments: [], replies: [], finished: true }, outline, null), /marked as checked/);
});

// ---------- live updates (live-sync.js) ----------
// A page whose DOM is just enough to watch what a live update touches: the enrichment bar,
// the band it sits under, playing videos and the reviewer's text selection.
function livePage(view, { visited = {}, route = { id: 'other' }, realRoute = false } = {}) {
  const docEvents = {}, appEvents = {};
  let bar = null, inserted = [], selected = '', videos = [];
  const band = { insertAdjacentHTML(where, html) { inserted.push([where, html]); bar = { html, get outerHTML() { return this.html; }, set outerHTML(v) { this.html = v; }, remove() { bar = null; } }; } };
  const app = {
    dataset: {},
    addEventListener(type, fn) { appEvents[type] = fn; },
    querySelector(selector) { return selector === '.enrich-bar' ? bar : selector === '.band' ? band : null; },
    querySelectorAll(selector) { return selector === 'video' ? videos : []; },
    contains: () => true,
  };
  const document = { getElementById: (id) => (id === 'app' ? app : null), addEventListener(type, fn) { docEvents[type] = fn; }, querySelector: () => null, querySelectorAll: () => [] };
  const window = { addEventListener() {}, innerWidth: 1400, getSelection: () => ({ isCollapsed: !selected, toString: () => selected, anchorNode: {} }) };
  const server = { data: structuredClone(view), rev: 0, mapRev: 0 };
  async function fetch(url) {
    if (url === '/api/pulse' && server.pulseError) return { ok: false, status: 502, json: async () => ({ error: 'down' }) };
    if (url === '/api/pulse') return { ok: true, json: async () => ({ reviewId: 'r', generation: 'g', rev: server.rev, mapRev: server.mapRev, listening: false }) };
    if (url === '/api/op' && server.visit) return server.visit;
    if (url === '/api/review') return { ok: true, json: async () => ({ reviewId: 'r', rev: server.rev, review: server.review ?? emptyReview() }) };
    if (url === '/api/data' && server.response) return server.response();
    if (url === '/api/data') return { ok: true, json: async () => ({ reviewId: 'r', generation: 'g', rev: server.rev, mapRev: server.mapRev, review: server.review ?? { ...emptyReview(), visited }, data: structuredClone(server.data) }) };
    return { ok: true, status: 200, json: async () => ({ rev: server.rev, review: { ...emptyReview(), visited } }) };
  }
  const source = ['md', 'shared', 'presentation', 'highlight', 'code', 'layout', 'map', 'code-reader', 'demo', 'summary-model', 'summary', 'arch-model', 'arch', 'delta', 'live-sync', 'app'].map((name) => fs.readFileSync(new URL(`../app/${name}.js`, import.meta.url), 'utf8')).join('\n').replace(/\nboot\(\);\s*$/, '');
  const api = new Function('document', 'window', 'view', 'visited', 'route', 'location', 'matchMedia', 'fetch', 'CSS', 'localStorage', 'sessionStorage', 'history', 'realRoute', source + `
    data = structuredClone(view); review = { ...emptyState(), visited: { ...visited } }; reviewId = 'r'; generation = 'g';
    ui.depth = 'code'; ui.route = route; ui.disclosures = disclosureState(null, 'test');
    const calls = { render: 0, refresh: 0 };
    if (!realRoute) {
      render = () => { calls.render++; };
      onRoute = ({ refresh = false } = {}) => { if (refresh) calls.refresh++; };
    }
    return { pulse, calls, paint: () => render(), settled: () => pendingOps, html: () => app.innerHTML, save: () => { review.comments.push({ text: 'local' }); rev++; }, review: () => review, ui: () => ui, data: () => data, noteVisit: (id) => noteVisit(reviewStep(id)), stepsOverlay: () => stepsOverlay(queue()) };
  `.replace('emptyState()', '{ dismissed: {}, comments: [], opened: {}, understood: {}, recheck: {} }'))(document, window, view, visited, route, { hash: '' }, () => ({ matches: false }), fetch, { escape: String }, { getItem: () => null, setItem() {} }, { getItem: () => null, setItem() {} }, { replaceState() {} }, realRoute);
  return {
    ...api, server, docEvents, appEvents,
    bar: () => bar, inserted: () => inserted,
    select(text) { selected = text; },
    video(state) { const v = { paused: false, ended: false, ...state }; videos = [v]; return v; },
  };
}

const liveView = () => ({
  why: 'Live review', meta: { title: 'Live', session: 'live' }, elements: [], relations: [], terms: [], limits: [], uncovered: [],
  atlas: { files: [], goals: [] }, views: {}, stepFileRanges: {}, problems: { errors: [] }, delta: null, findings: [], files: [],
  intents: [{ id: 'one', number: 1, title: 'Saves notes', files: [], findings: [], changes: [], behaviour: [{ when: 'A note is saved', seen: 'shot' }] }],
  tour: [{ id: 'shot', findings: [], citedBy: [], exhibit: { kind: 'shots', group: 'shot', items: ['m1'] }, code: [] }],
  media: { m1: { kind: 'shots', after: { src: 'one.png' } } },
  reviewPlan: [
    { id: 'behaviour-one', kind: 'behaviour', intent: 'one', title: 'Saves notes', unpinned: [{ intent: 'one', row: 0 }], tested: [], opens: [] },
    { id: 'other', kind: 'code', intent: 'one', title: 'Other', opens: [], changes: [] },
  ],
});

test('malformed round annotations are rejected', () => {
  const script = fs.readFileSync(new URL('../app/live-sync.js', import.meta.url), 'utf8');
  const valid = new Function(script + '\nreturn liveViewValid;')();
  const delta = { round: 2, previousRound: 1, fileStatus: {}, findingStatus: {}, goalStatus: {}, files: { added: [], changed: [], removed: [] },
    goals: { added: [], updated: [], unchanged: [] }, findings: { added: [], resolved: [] } };
  assert.equal(valid({ ...liveView(), delta }), true);
  for (const key of ['changedFindings', 'uncomparedFindings', 'uncomparedFiles', 'uncomparedGoals', 'earlierVerdicts', 'goalReasons']) {
    assert.equal(valid({ ...liveView(), delta: { ...delta, [key]: { f: 42 } } }), false, key);
  }
});

test('a failed or malformed data response preserves the visible map and composer', async () => {
  for (const response of [{ ok: false, json: async () => ({ error: 'temporary' }) }, { ok: true, json: async () => ({ reviewId: 'other', data: {}, review: {} }) }]) {
    const p = livePage(liveView());
    p.ui().composer = { text: 'draft' };
    p.server.mapRev++;
    p.server.response = () => response;
    await p.pulse();
    assert.deepEqual(p.data(), liveView());
    assert.equal(p.ui().composer.text, 'draft');
  }
});

test('missing behaviour rows preserve the good view and draft', async () => {
  const p = livePage(liveView());
  p.ui().composer = { text: 'draft' };
  delete p.server.data.reviewPlan[0].tested;
  p.server.mapRev++;
  await p.pulse();
  assert.deepEqual(p.data(), liveView());
  assert.equal(p.ui().composer.text, 'draft');
});

test('a refresh notice waits for a second failure in a row and floats instead of pushing the page', async () => {
  const p = livePage(liveView());
  p.server.pulseError = true;
  await p.pulse();
  assert.equal(p.ui().notice ?? '', '', 'one failed poll is a hiccup');
  assert.deepEqual(p.inserted(), []);
  p.server.pulseError = false;
  await p.pulse();
  p.server.pulseError = true;
  await p.pulse();
  assert.equal(p.ui().notice ?? '', '', 'a success in between starts the count again');
  await p.pulse();
  assert.equal(p.ui().notice, 'Could not refresh this review. Retrying…');
  assert.deepEqual(p.inserted(), [['afterend', '<p class="notice is-toast" role="status">Could not refresh this review. Retrying…</p>']]);
  p.server.pulseError = false;
  await p.pulse();
  assert.equal(p.ui().notice, '', 'the next good poll clears it');
});

test('flushing a staged map preserves a newer save', async () => {
  const p = livePage(liveView());
  p.select('selected');
  p.server.mapRev++;
  p.server.data.meta.title = 'Updated';
  await p.pulse();
  p.save();
  p.select('');
  p.docEvents.selectionchange();
  assert.equal(p.review().comments[0]?.text, 'local');
  assert.equal(p.data().meta.title, 'Updated');
});

test('a staged map in the same round keeps a visit that is still being saved', async () => {
  const p = livePage(liveView());
  let release;
  p.server.visit = new Promise(resolve => { release = resolve; });
  p.select('selected');
  p.noteVisit('behaviour-one');
  p.server.mapRev++;
  p.server.data.meta.title = 'More proof';
  await p.pulse();
  p.server.rev++;
  await p.pulse();
  p.select('');
  p.docEvents.selectionchange();
  assert.equal(p.review().visited['behaviour-one'], true);
  const review = { ...emptyReview(), visited: { 'behaviour-one': true } };
  release({ ok: true, json: async () => ({ rev: 2, review }) });
  await p.settled();
  assert.deepEqual(p.review().visited, review.visited);
});

for (const conflict of ['older', 'malformed', 'current']) test('a staged round and pending visit preserve the thread and draft on conflict refetch (' + conflict + ')', async () => {
  const files = [{ path: 'sample.js', status: 'added', additions: 1, deletions: 0, hunks: [{ rows: [['add', null, 1, 'original']] }] }];
  const map = { title: 'Round test', intents: [{ id: 'one', title: 'Save', changes: [{ id: 'write', title: 'Write', refs: ['sample.js:1'] }],
    behaviour: [{ when: 'Saving', before: 'Wait', after: 'Done', tested: 'no' }] }] };
  const view = buildView({ id: 'test', paths: { dir: '/sample' }, skeleton: {}, map, files });
  const p = livePage(view, { realRoute: true, route: { file: 0, row: '0:0:0' } });
  const target = { type: 'line', key: 'line:0:0:0', path: 'sample.js', round: 1, line: 1, snippet: 'original' };
  p.ui().depth = 'code';
  p.ui().composer = { target, text: 'unsaved words', kind: 'note' };
  p.paint();
  assert.match(p.html(), /data-row="0:0:0"/);
  // One control per line: its number, which focus and Esc return to; no idle comment button per row.
  assert.match(p.html(), /<a class="line-link" href="[^"]+" tabindex="-1" data-fk="line-0:0:0" aria-label="Line 1 in sample\.js">1<\/a>/);
  assert.doesNotMatch(p.html(), /class="line-add"/);
  assert.match(p.html(), /unsaved words/);
  p.select('original');
  let release;
  p.server.visit = new Promise(resolve => { release = resolve; });
  p.noteVisit('behaviour-one');
  p.server.data.meta.round = 2;
  p.server.data.files[0].hunks[0].rows[0][3] = 'different';
  p.server.mapRev++;
  p.server.rev++;
  await p.pulse();
  p.server.review = emptyReview();
  p.server.review.comments.push({ id: 'c1', kind: 'note', text: 'thread reply', replies: [], target: { ...target, key: 'detached:' + target.key, detached: true } });
  p.server.rev++;
  await p.pulse();
  let requests = 0;
  p.server.response = () => {
    requests++;
    const data = structuredClone(p.server.data);
    if (conflict === 'malformed') delete data.reviewPlan[0].tested;
    return { ok: true, json: async () => ({ reviewId: 'r', generation: 'g', rev: conflict === 'older' ? 1 : 2, mapRev: 1,
      data, review: conflict === 'current' ? p.server.review : emptyReview() }) };
  };
  release({ status: 409, json: async () => ({ roundChanged: true }) });
  await p.settled();
  assert.equal(requests, 1);
  assert.equal(p.data().meta.round, undefined, 'selection keeps its displayed round');
  p.select('');
  p.docEvents.selectionchange();
  assert.equal(p.data().meta.round, 2);
  assert.deepEqual(p.review().visited, {});
  assert.equal(p.ui().composer.text, 'unsaved words');
  assert.match(p.html(), /thread reply/);
  assert.match(p.html(), /unsaved words/);
});

test('overlapping ticks share a slow map request', async () => {
  const p = livePage(liveView());
  p.server.mapRev++;
  let requests = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  p.server.response = async () => { requests++; await gate; return { ok: true, json: async () => ({ ...p.server, reviewId: 'r', generation: 'g', review: emptyReview(), data: { ...liveView(), meta: { title: 'Updated' } } }) }; };
  const first = p.pulse();
  await new Promise(resolve => setImmediate(resolve));
  const second = p.pulse();
  release();
  await Promise.all([first, second]);
  assert.equal(requests, 1);
  assert.equal(p.data().meta.title, 'Updated');
});

test('enrichment progress alone patches its bar in place instead of painting the page', async () => {
  const p = livePage(liveView());
  p.server.data.meta.enriching = [{ phase: 'captures' }];
  p.server.mapRev = 1;
  await p.pulse();
  assert.deepEqual(p.calls, { render: 0, refresh: 0 }, 'no render, no route refresh');
  assert.equal(p.inserted()[0][0], 'afterend', 'the bar goes right after the band');
  assert.match(p.bar().outerHTML, /class="enrich-bar" role="status"[\s\S]*Recording screenshots and demos/);
  p.server.data.meta.mapUpdating = true;
  p.server.mapRev = 2;
  await p.pulse();
  assert.match(p.bar().outerHTML, /Updating review map…/);
  assert.equal(p.data().meta.mapUpdating, true);
  delete p.server.data.meta.enriching;
  delete p.server.data.meta.mapUpdating;
  p.server.mapRev = 3;
  await p.pulse();
  assert.equal(p.bar(), null, 'the bar leaves when nothing is running');
  assert.deepEqual(p.calls, { render: 0, refresh: 0 });
  p.server.data.intents[0].title = 'Saves notes safely';
  p.server.mapRev = 4;
  await p.pulse();
  assert.equal(p.calls.refresh, 1, 'a changed map still refreshes the page');
});

test('a live refresh waits for a text selection or a playing recording, then catches up', async () => {
  const p = livePage(liveView());
  p.select('the reviewer is copying this');
  p.server.data.intents[0].title = 'Changed';
  p.server.data.meta.enriching = [{ phase: 'second-agent' }];
  p.server.mapRev = 1;
  await p.pulse();
  assert.equal(p.calls.refresh, 0);
  assert.equal(p.ui().pendingLiveRefresh, true);
  assert.equal(p.data().intents[0].title, 'Saves notes', 'old page keeps matching data until flush');
  assert.match(p.bar().outerHTML, /Checking claims with a second agent/, 'progress still shows at once');
  p.docEvents.selectionchange();
  assert.equal(p.calls.refresh, 0, 'still selecting');
  p.select('');
  p.docEvents.selectionchange();
  assert.equal(p.calls.refresh, 1);
  assert.equal(p.ui().pendingLiveRefresh, false);
  assert.equal(p.data().intents[0].title, 'Changed', 'staged data lands on flush');

  const video = p.video({ paused: false });
  p.server.data.intents[0].title = 'Changed again';
  p.server.mapRev = 2;
  await p.pulse();
  assert.equal(p.calls.refresh, 1, 'a playing recording holds the refresh');
  assert.equal(p.data().intents[0].title, 'Changed', 'data waits while recording plays');
  p.appEvents.pause();
  assert.equal(p.calls.refresh, 1, 'the event alone does not flush while it still plays');
  video.paused = true;
  p.appEvents.pause();
  assert.equal(p.calls.refresh, 2);
  assert.equal(p.data().intents[0].title, 'Changed again');
  video.paused = false; video.ended = true;
  p.server.data.intents[0].title = 'Ended';
  p.server.mapRev = 3;
  await p.pulse();
  assert.equal(p.calls.refresh, 3, 'an ended recording does not hold anything');
});

test('a step already read is marked when new proof or checks arrive, and clears on a revisit', async () => {
  const p = livePage(liveView(), { visited: { 'behaviour-one': true } });
  p.server.data.media.m1.after.src = 'two.png';
  p.server.mapRev = 1;
  await p.pulse();
  assert.deepEqual([...p.ui().liveUpdatedSteps], ['behaviour-one']);
  const contents = p.stepsOverlay();
  assert.match(contents, /class="live-updated"[^>]*>.*Updated<\/span>/);
  assert.match(contents, /aria-label="[^"]*new proof since you read it\)"/);
  p.noteVisit('behaviour-one');
  assert.equal(p.ui().liveUpdatedSteps.size, 0);
  assert.doesNotMatch(p.stepsOverlay(), /live-updated/);

  p.server.data.intents[0].behaviour[0].verdict = { verdict: 'disputed', note: 'No.' };
  p.server.mapRev = 2;
  await p.pulse();
  assert.ok(p.ui().liveUpdatedSteps.has('behaviour-one'), 'a second-agent verdict counts as new');
  p.noteVisit('behaviour-one');
  p.server.data.intents[0].behaviour[0].verdict = { verdict: 'disputed', note: 'Updated explanation.' };
  p.server.mapRev = 3;
  await p.pulse();
  assert.ok(p.ui().liveUpdatedSteps.has('behaviour-one'), 'an updated dispute note also counts');

  const fresh = livePage(liveView(), { visited: {} });
  fresh.server.data.media.m1.after.src = 'two.png';
  fresh.server.mapRev = 1;
  await fresh.pulse();
  assert.equal(fresh.ui().liveUpdatedSteps.size, 0, 'an unread step needs no mark');
  const here = livePage(liveView(), { visited: { 'behaviour-one': true }, route: { id: 'behaviour-one' } });
  here.server.data.media.m1.after.src = 'two.png';
  here.server.mapRev = 1;
  await here.pulse();
  assert.equal(here.ui().liveUpdatedSteps.size, 0, 'the open step updates in front of the reviewer');
});

test('the round banner names up to three reverted files', () => {
  const banner = new Function(['md', 'delta'].map((name) => fs.readFileSync(new URL(`../app/${name}.js`, import.meta.url), 'utf8')).join('\n') + '\nreturn roundBannerHtml;')();
  const base = { round: 2, previousRound: 1, files: { changed: [], added: [], removed: [] }, goals: { updated: [], added: [], unchanged: [] }, findings: { resolved: [], added: [] } };
  assert.doesNotMatch(banner(base, {}), /Reverted/);
  const reverted = ['a/one.js', 'b/two.js', 'c/three.js', 'd/four.js'].map((path) => ({ path, prevAdditions: 1, prevDeletions: 0 }));
  const html = banner({ ...base, revertedFiles: reverted }, {});
  assert.match(html, /Reverted since round 1: <span[^>]*title="a\/one\.js">one\.js<\/span> · [\s\S]*three\.js<\/span> and 1 more/);
  assert.doesNotMatch(html, /four\.js<|<button|<a /);
  assert.match(banner({ ...base, files: { ...base.files, removed: ['x/gone.js'] } }, {}), /Reverted since round 1: [\s\S]*gone\.js/, 'falls back to the removed files');
});

test('finished live reviews allow post-finish replies, Continue reviewing, and All done', async () => {
  const p = page();
  Object.assign(p.primary, { focus() {}, scrollIntoView() {} });
  const target = { type: 'overall', key: 'overall' };
  applyReviewOp(p.state, { type: 'comment.add', kind: 'question', target, text: 'Why this default?' });

  // Finish confirmation with unsent comments also offers Send and keep reviewing.
  p.drawer();
  assert.match(p.drawerHtml(), /data-act="send" data-fk="drawer-send">Send and keep reviewing<\/button>/);
  await p.action('send');
  assert.equal(p.state.finishedAt, null);
  assert.equal(p.ui.drawer, true, 'sending from Finish returns to the normal Comments drawer');

  // Finish the review and receive an agent answer.
  await p.action('finish-open');
  await p.action('finish');
  for (const r of [p.state, p.review()]) {
    r.finishDeliveredAt = new Date().toISOString();
    applyReviewOp(r, { type: 'reply', id: 'c1', text: 'It matches existing callers.' });
  }
  p.ui.listening = true;

  // Finished drawer offers Continue reviewing and All done while the agent is waiting for follow-up.
  const finishedDrawer = p.drawerHtml();
  assert.match(finishedDrawer, /data-act="reopen" data-fk="drawer-reopen">Continue reviewing<\/button>/);
  assert.match(finishedDrawer, /data-act="finish-close" data-fk="drawer-finish-close">All done<\/button>/);
  assert.match(finishedDrawer, /Agent ready for follow-up/);

  // Sent threads still show Reply; opening and canceling leaves the review finished.
  assert.match(p.thread('overall'), /data-act="comment-reply"/);
  await p.action('comment-reply', { id: 'c1' });
  assert.match(p.drawerHtml(), /Sending reopens this review\./);
  assert.doesNotMatch(p.drawerHtml(), /data-act="reply-draft"/);
  await p.action('composer-cancel');
  assert.ok(p.state.finishedAt, 'canceling a post-finish reply keeps the review finished');

  // Submitting a post-finish reply reopens the review and sends the follow-up.
  await p.action('comment-reply', { id: 'c1' });
  p.type('Could we make it configurable?');
  await p.submit();
  assert.equal(p.state.finishedAt, null);
  assert.equal(p.state.comments[0].replies.at(-1).text, 'Could we make it configurable?');
  assert.ok(p.state.comments[0].replies.at(-1).sentAt);

  // Finishing again and choosing All done sets closedAt and clears ui.listening; Continue reviewing reopens.
  await p.action('finish-open');
  await p.action('finish');
  for (const r of [p.state, p.review()]) r.finishDeliveredAt = new Date().toISOString();
  p.ui.listening = true;
  await p.action('finish-close');
  assert.ok(p.state.closedAt);
  assert.equal(p.ui.listening, false);
  assert.doesNotMatch(p.drawerHtml(), /data-act="finish-close"/);

  await p.action('reopen');
  assert.equal(p.state.finishedAt, null);
  assert.equal(p.state.finishDeliveredAt, null);
  assert.equal(p.state.closedAt, null);
  assert.match(p.drawerHtml(), /data-act="finish-open"/);
});

test('reopening before Finish is delivered drops the stale finish snapshot without losing sent comments', () => {
  const review = emptyReview();
  applyReviewOp(review, { type: 'comment.add', kind: 'question', target: { type: 'overall', key: 'overall' }, text: 'One question' });
  applyReviewOp(review, { type: 'send', finish: true });
  review.finishes = [{ round: 1, at: review.finishedAt, text: 'finished', ids: ['c1'] }];
  applyReviewOp(review, { type: 'reopen' });
  assert.equal(review.finishedAt, null);
  assert.deepEqual(review.finishes, []);
  assert.ok(review.comments[0].sentAt && !review.comments[0].deliveredAt);
});
