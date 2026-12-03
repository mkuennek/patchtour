// Local review server: serves the app, owns review.json, and hands feedback to `patchtour wait`.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { pipeline } from 'node:stream';
import { MIME, mediaStamp, openMediaFile } from './evidence.js';
import { liveManager, readLive } from './live.js';
import { decisionClaims, reconcileMap } from './delta.js';
import { analyze, buildView } from './model.js';
import { buildPage } from './page.js';
import { authoritativeMap, loadReview, loadStatus, remapLine, loadSession, paths, reviewIdentity, saveReview, withOfflineReview, withFileLock } from './session.js';
import { applyReviewOp, dismissalScope, finishDigest, finishedFeedback, formatFeedback, markDelivered, outlineOf, snapshotFinish, pendingDelivery, reviewSections } from './shared.js';

const PULSE_GRACE_MS = 90_000;

export function startServer(dir, { port = 0, idleMs = 6 * 60 * 60 * 1000, pulseGraceMs = PULSE_GRACE_MS, liveIdleMs, liveReadyMs, log = () => {} } = {}) {
  const p = paths(dir);
  const reviewId = reviewIdentity(p.dir, JSON.parse(fs.readFileSync(p.skeleton, 'utf8')).createdAt);
  let round = JSON.parse(fs.readFileSync(p.skeleton)).round ?? 1;
  let roundsStamp = stampFile(p.rounds);
  let review = loadReview(p);
  // Older review files have no counter. Their last write supplies a stable baseline.
  let rev = review.rev ?? Math.ceil(fs.statSync(p.review, { throwIfNoEntry: false })?.mtimeMs ?? 1);
  const generation = randomUUID();
  let lastSeen = Date.now();
  let lastPulse = Date.now();
  let cache = { stamp: null, view: null };
  let claims, refreshClaims;
  let lastGoodView = null;
  const waiters = new Set();
  let shuttingDown;
  const live = liveManager({ dir: p.dir, idleMs: liveIdleMs, readyMs: liveReadyMs, origins: () => [
    `http://127.0.0.1:${server.address().port}`, `http://localhost:${server.address().port}`,
  ], recipe: () => {
    const { recipe, error } = readLive(p.live);
    if (!recipe) throw new Error(error ?? 'No live recipe is registered for this review.');
    return recipe;
  } });

  function stampFile(file) {
    try {
      const s = fs.statSync(file);
      return `${s.ino}:${s.mtimeMs}:${s.size}`;
    } catch { return '-'; }
  }
  const mapStamp = () => [...[p.map, p.verdicts, p.code, p.live, p.status, p.skeleton, p.rounds].map(stampFile), mediaStamp(p.dir), JSON.stringify(loadStatus(p).map(s => s.phase))].join('/');
  function refreshRound() {
    const stamp = stampFile(p.rounds);
    if (stamp === roundsStamp) return;
    round = JSON.parse(fs.readFileSync(p.skeleton)).round ?? 1;
    review = loadReview(p);
    rev = Math.max(rev + 1, review.rev ?? 0);
    roundsStamp = stamp;
    lastGoodView = null;
    cache = { stamp: null, view: null };
  }
  function withCurrentRound(action) {
    return withFileLock(p.rounds, () => {
      if (shuttingDown) throw new Error('The review server is stopping.');
      refreshRound();
      return action();
    });
  }
  const view = (retry = false) => {
    const stamp = mapStamp();
    if (cache.stamp !== stamp || (retry && cache.view?.meta.mapUpdating)) {
      const session = loadSession(dir);
      const analysis = analyze(session.map, session.files, session);
      const usable = authoritativeMap(session, analysis);
      if (!usable && lastGoodView && lastGoodView.roundsStamp === roundsStamp) {
        cache = { stamp, view: { ...lastGoodView.view, meta: { ...lastGoodView.view.meta, mapUpdating: true } } };
        return cache.view;
      }
      const { recipe } = readLive(p.live);
      refreshClaims = () => {
        if (!usable || review.finishedAt) { claims = decisionClaims(analysis, session.files, review.dismissed); return false; }
        const result = reconcileMap(review, analysis, session.files, round);
        claims = result.claims;
        return result.changed;
      };
      if (refreshClaims()) persist();
      const next = buildView({ ...session, review }, 'serve', analysis);
      next.meta.round = round;
      next.meta.decisionToken = claims.mapToken;
      if (recipe) next.meta.live = { label: recipe.label ?? null };
      if (usable) lastGoodView = { roundsStamp, view: next };
      cache = { stamp, view: next };
    }
    return cache.view;
  };
  const persist = () => { review.rev = ++rev; saveReview(p, review); };

  const deliver = () => withCurrentRound(() => {
    if (!waiters.size) return;
    const delivery = pendingDelivery(review);
    if (delivery) {
      const text = finishedFeedback(delivery, round) ?? formatFeedback(review, delivery, outlineOf(view()), p.dir);
      const status = delivery.finished ? 'finished' : 'open';
      markDelivered(review, delivery);
      persist();
      const [waiter] = waiters;
      waiter.done({ status, text });
    }
    if (review.finishedAt && review.finishDeliveredAt) {
      const closed = Boolean(review.closedAt) || Date.now() - lastPulse > pulseGraceMs;
      const reason = review.closedAt ? 'closed' : closed ? 'page-closed' : null;
      for (const waiter of waiters) {
        if (!waiter.followUp) waiter.done({ status: 'delivered' });
        else if (closed) waiter.done({ status: 'delivered', closed: true, reason });
      }
    }
  });

  const json = (res, code, body) => {
    const data = JSON.stringify(body);
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(data);
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 2_000_000) { reject(new Error('request too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('invalid JSON')); }
    });
    req.on('error', reject);
  });

  const server = http.createServer(async (req, res) => {
    const address = server.address();
    const allowed = [`127.0.0.1:${address.port}`, `localhost:${address.port}`];
    // Reject DNS rebinding and cross-site requests, even when Origin is omitted.
    if (req.headers['sec-fetch-site'] === 'cross-site') return json(res, 403, { error: 'forbidden' });
    if (!allowed.includes(req.headers.host ?? '')) return json(res, 403, { error: 'forbidden' });
    const origin = req.headers.origin;
    if (origin && !allowed.some((h) => origin === `http://${h}`)) return json(res, 403, { error: 'forbidden' });
    if (req.method !== 'GET' && !(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, 415, { error: 'send JSON' });

    const expected = req.headers['x-patchtour-generation'] ?? req.headers['x-changemap-generation'];
    if (expected && expected !== generation) return json(res, 409, { error: 'The review server changed.' });
    lastSeen = Date.now();
    const url = new URL(req.url, `http://${req.headers.host}`);
    const route = `${req.method} ${url.pathname}`;
    try {
      if (shuttingDown) return json(res, 503, { error: 'The review server is stopping.' });
      refreshRound();
      switch (route) {
        case 'GET /': {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
          return res.end(buildPage({ data: null }));
        }
        case 'GET /api/data': {
          const payload = retry => withCurrentRound(() => ({ reviewId, generation, data: view(retry), review, rev, mapRev: cache.stamp }));
          let result = payload(false);
          if (result.data.meta.mapUpdating) {
            await new Promise(resolve => setTimeout(resolve, 120));
            result = payload(true);
          }
          return json(res, 200, result);
        }
        case 'GET /api/pulse':
          lastPulse = Date.now();
          return json(res, 200, { reviewId, generation, rev, mapRev: mapStamp(), listening: waiters.size > 0 });
        case 'GET /api/review':
          return json(res, 200, { reviewId, review, rev });
        case 'POST /api/op': {
          lastPulse = Date.now();
          const op = await readBody(req);
          if (Object.hasOwn(op, 'reviewId') && op.reviewId !== reviewId) {
            res.writeHead(409, { 'content-type': 'text/plain; charset=utf-8' });
            return res.end('This tab now shows a different review.');
          }
          if (op.type === 'reply') return json(res, 400, { error: 'replies come from the agent' });
          const accepted = withCurrentRound(() => {
            const decision = op.type === 'understood' || op.type === 'dismiss' || (op.type === 'send' && op.finish);
            const history = op.type === 'review.visit' || op.type === 'opened';
            const lifecycle = op.type === 'reopen' || op.type === 'finish.close' || (op.type === 'reply.add' && op.reopen && review.finishedAt);
            if ((decision || history) && review.finishedAt) return 'finished';
            if (lifecycle && (op.round ?? 1) !== round) return false;
            let current;
            if (decision || history) {
              if ((op.round ?? 1) !== round) return false;
              current = view();
              if (op.type === 'understood' && op.value) {
                if (!Object.hasOwn(claims.understood, op.key) || op.key.startsWith('finding-')) return false;
                if (op.merged) {
                  const { essential, optional } = reviewSections(current, review.dismissed, 'code');
                  if (![...essential, ...optional].some(s => s.id === op.key && s.merged === op.merged)) return false;
                }
              }
              if (op.type === 'send' && op.finish && op.decisionDigest !== finishDigest(review)) return 'decisions';
              if (op.dismissalScope != null && op.dismissalScope !== dismissalScope(review)) return false;
              if (op.decisionToken && op.decisionToken !== current.meta.decisionToken) return false;
            }
            if (op.type === 'comment.add' && op.target?.type === 'line' && (op.target.round ?? op.round ?? 1) !== round) {
              op.target = remapLine(op.target, view().files, op.round ?? 1);
            }
            const outline = op.type === 'send' && op.finish ? outlineOf(current) : null;
            applyReviewOp(review, op, undefined, op.type === 'dismiss' ? current.reviewPlan : undefined);
            if (outline) snapshotFinish(review, outline, p.dir, round, claims.mapToken);
            const field = op.type === 'understood' ? 'understood' : op.type === 'dismiss' ? 'dismissed' : null;
            if (field && op.value) {
              review.claims ??= {};
              const id = op.key ?? op.id;
              for (const key of [id, field === 'understood' && op.merged].filter(Boolean)) {
                (review.claims[field] ??= {})[key] = claims[field][key] ?? null;
              }
            }
            if (op.type === 'dismiss') refreshClaims();
            persist();
            return true;
          });
          if (accepted === 'decisions') return json(res, 409, { error: 'The decisions changed. Please confirm them again.' });
          if (accepted === 'finished') return json(res, 409, { error: 'This review has finished.' });
          if (!accepted) return json(res, 409, { roundChanged: true });
          if (op.type === 'send' || op.type === 'finish.close' || (op.type === 'reply.add' && op.send)) deliver();
          return json(res, 200, { reviewId, review, rev, round, generation });
        }
        case 'POST /api/reply': {
          const body = await readBody(req);
          withCurrentRound(() => { applyReviewOp(review, { type: 'reply', id: body.id, text: body.text }); persist(); });
          return json(res, 200, { ok: true });
        }
        case 'GET /api/wait': {
          const timeout = Math.min(Math.max(Number(url.searchParams.get('timeout')) || 540, 1), 3600) * 1000;
          const waiter = { followUp: url.searchParams.get('followUp') === '1' };
          const finish = (body) => {
            if (!waiters.delete(waiter)) return;
            clearTimeout(waiter.timer);
            json(res, 200, body);
          };
          waiter.done = finish;
          waiter.timer = setTimeout(() => finish({ status: 'pending' }), timeout);
          req.on('close', () => { if (waiters.delete(waiter)) clearTimeout(waiter.timer); });
          waiters.add(waiter);
          return deliver();
        }
        case 'GET /api/live/status':
          return json(res, 200, live.status());
        case 'POST /api/live/start':
        case 'POST /api/live/restart': {
          const result = await live.start({ restart: route.endsWith('/restart') });
          return json(res, result.state === 'error' ? 422 : 200, result);
        }
        case 'POST /api/live/stop':
          return json(res, 200, await live.stop());
        case 'POST /api/stop': {
          const body = await readBody(req);
          if (body.generation && body.generation !== generation) return json(res, 409, { error: 'The review server changed.' });
          return shutdown(res);
        }
        default: {
          // Only captured images, recordings and logs in the session's media folder.
          const name = req.method === 'GET' && url.pathname.startsWith('/media/') ? decodeURIComponent(url.pathname.slice(7)) : null;
          const fd = openMediaFile(p.dir, name);
          if (fd !== null) {
            const stream = options => pipeline(fs.createReadStream(null, { fd, ...options }), res, err => {
              if (err) log(`media/${name}: ${err.message}`);
            });
            const ext = name.split('.').pop();
            const type = MIME[ext === 'jpg' ? 'jpeg' : ext];
            const size = fs.fstatSync(fd).size;
            const headers = { 'content-type': type, 'content-length': size, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' };
            if (type.startsWith('video/')) {
              headers['accept-ranges'] = 'bytes';
              const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
              if (range && (range[1] || range[2])) {
                const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
                const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
                if (start > end) { fs.closeSync(fd); res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
                res.writeHead(206, { ...headers, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}` });
                return stream({ start, end });
              }
            }
            res.writeHead(200, headers);
            return stream();
          }
          return json(res, 404, { error: 'not found' });
        }
      }
    } catch (err) {
      log(`${route}: ${err.stack ?? err}`);
      return json(res, 400, { error: err.message });
    }
  });

  const shutdown = (res) => {
    if (shuttingDown) return shuttingDown;
    clearInterval(timer);
    for (const w of waiters) w.done({ status: 'pending' });
    shuttingDown = live.stop().finally(() => {
      try { if (JSON.parse(fs.readFileSync(p.server)).generation === generation) fs.unlinkSync(p.server); } catch { /* already gone */ }
      if (res) {
        res.setHeader('connection', 'close');
        res.once('close', () => server.closeAllConnections?.());
        json(res, 200, { ok: true });
      }
      server.close();
      if (!res) server.closeAllConnections?.();
    });
    return shuttingDown;
  };
  server.on('close', () => { void shutdown(); });

  const checkMs = Math.min(15_000, Math.max(25, Math.floor(pulseGraceMs / 2)));
  const timer = setInterval(() => {
    const now = Date.now();
    refreshRound();
    const done = review.finishedAt && review.finishDeliveredAt;
    if (done && now - lastPulse > pulseGraceMs) {
      if (waiters.size) deliver();
      if (!waiters.size) { log('review finished and page closed; stopping'); shutdown(); }
    } else if (!waiters.size && now - lastSeen > idleMs) { log('idle; stopping'); shutdown(); }
  }, checkMs);
  timer.unref();

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const info = { generation, pid: process.pid, port: server.address().port, url: `http://127.0.0.1:${server.address().port}/`, startedAt: new Date().toISOString() };
      try {
        withOfflineReview(p, () => {
          refreshRound();
          review = loadReview(p);
          rev = Math.max(rev, review.rev ?? 0);
          // Publish a complete record only if no writer has claimed this session.
          const temp = p.server + '.' + generation;
          fs.writeFileSync(temp, JSON.stringify(info) + '\n', { flag: 'wx' });
          try { fs.linkSync(temp, p.server); } finally { fs.unlinkSync(temp); }
        });
      } catch (err) {
        server.close();
        reject(err);
        return;
      }
      log(`serving ${p.dir} at ${info.url}`);
      resolve({ info, server, shutdown: () => shutdown() });
    });
  });
}
