// Lives outside #app: changing depth, replying, or polling review state never reloads a preview.
let liveWorkspace;
const liveButton = (stop = null, media = null, locationKey = '') => !data.meta.live || isStatic ? '' : stop
  ? `<button type="button" class="link live-entry" data-act="live" data-stop="${esc(stop.id)}" data-media="${esc(media ?? '')}" data-fk="live-${esc(stop.id + locationKey)}">Try it yourself</button>`
  : named('live', 'Try both versions', ' aria-haspopup="dialog"');

function openLiveWorkspace(opener, stop, mediaId) {
  if (!data.meta.live || isStatic) return;
  liveWorkspace ??= createLiveWorkspace();
  const items = stop?.exhibit.kind === 'demo' ? stop.exhibit.items.map((id) => data.media[id]).filter(Boolean) : [];
  const chosen = items.find((m) => m.id === mediaId) ?? items.find((m) => m.id === ui.variant.get(`demo:${stop?.exhibit.group}`)) ?? items[0];
  liveWorkspace.open(opener, chosen?.steps ?? []);
}

function createLiveWorkspace() {
  const channel = 'patchtour-live-v1';
  const dialog = document.createElement('dialog');
  dialog.className = 'live-workspace';
  dialog.setAttribute('aria-labelledby', 'live-heading');
  dialog.innerHTML = `
    <span tabindex="0" class="visually-hidden" data-live-first></span>
    <header class="live-head">
      <div><h2 id="live-heading">Try both versions</h2><p data-live-label hidden></p></div>
      <button type="button" class="btn" data-live-close autofocus>Close</button>
    </header>
    <div class="live-controls">
      <div class="live-tools">
        <div class="depth-switch" role="group" aria-label="Preview width">
          <button type="button" class="btn" data-width="phone">Phone</button><button type="button" class="btn" data-width="desktop">Desktop</button>
        </div>
        <button type="button" class="link" data-live-single hidden>One at a time</button>
        <div class="depth-switch" role="group" aria-label="Version shown" data-live-sides hidden>
          <button type="button" class="btn" data-version="before">Before</button><button type="button" class="btn" data-version="after">Now</button>
        </div>
        <label class="live-mirror"><input type="checkbox" data-live-mirror checked> Mirror what I do</label>
        <button type="button" class="btn" data-live-reset disabled>Start over</button>
      </div>
      <form class="live-path">
        <label for="live-path">Path</label><input id="live-path" value="/" required spellcheck="false" autocapitalize="off" disabled>
        <button class="btn" type="submit" disabled>Go</button>
      </form>
    </div>
    <div class="live-line">
      <p role="status" data-live-status></p><span data-live-scale></span>
    </div>
    <div class="live-body">
      <div class="live-error" role="region" aria-label="Preview could not start" hidden>
        <p data-live-error></p><div data-live-output></div><button class="btn primary" type="button" data-live-retry>Try again</button>
      </div>
      <div class="live-stage" hidden>
        <div class="live-panes" data-live-panes>${DEMO_SIDES.map((side) => `<section class="live-side" data-live-side="${side}"><h3>${SIDE_NAME[side]}</h3><div class="live-window"><iframe title="${SIDE_NAME[side]} app" sandbox="allow-scripts allow-same-origin allow-forms" tabindex="0"></iframe></div></section>`).join('')}</div>
        <aside class="live-steps" hidden><details open><summary>The recorded steps</summary><ol></ol></details></aside>
      </div>
    </div>
    <footer class="live-foot"><button type="button" class="link" data-live-comment disabled>Comment on what I see</button></footer>
    <span tabindex="0" class="visually-hidden" data-live-last></span>`;
  document.body.append(dialog);
  const get = (selector) => dialog.querySelector(selector);
  const stage = get('.live-stage'), panes = get('.live-panes'), pathField = get('#live-path');
  const status = get('[data-live-status]'), mirror = get('[data-live-mirror]'), reset = get('[data-live-reset]');
  const retry = get('[data-live-retry]'), comment = get('[data-live-comment]');
  const errorBox = get('.live-error'), close = get('[data-live-close]'), scaleLabel = get('[data-live-scale]');
  const versions = Object.fromEntries(DEMO_SIDES.map((side) => {
    const section = get(`[data-live-side="${side}"]`);
    return [side, { section, frame: section.querySelector('iframe'), window: section.querySelector('.live-window'), ready: false }];
  }));
  const alternate = (side) => side === 'before' ? 'after' : 'before';
  const small = matchMedia('(max-width: 1099px)');
  let opener, width = 'phone', selected = 'after', single = false, urls = null, generation, pathNow = '/', busy = false, timer, healthTimer, boot;
  let actionNumber = 0;
  const pending = new Map(), relayed = new Map(), history = [];
  const tell = (text) => { if (status.textContent !== text) status.textContent = text; };
  const safePath = (p) => typeof p === 'string' && p.length < 4000 && /^\/(?!\/)[^\\\x00-\x1f]*$/.test(p);
  const setPath = (value) => { pathNow = value; if (document.activeElement !== pathField) pathField.value = value; };
  const send = (side, msg) => { if (urls) versions[side].frame.contentWindow?.postMessage({ channel, ...msg }, urls[side]); };
  const remember = (id, source = null) => {
    relayed.set(id, source);
    if (relayed.size > 150) relayed.delete(relayed.keys().next().value);
  };
  const verbal = (m) => {
    const t = m.target ?? {};
    const label = String(t.text || t.label || t.name || '').slice(0, 150);
    const row = String(t.row?.key || '').slice(0, 150);
    const where = row ? ` in the ${row} ${t.row?.tag === 'article' ? 'card' : 'row'}` : '';
    if (m.type === 'click') return `Pressed ${label || 'a control'}${where}`;
    if (m.type === 'key') return `Pressed ${m.key}${label ? ` in ${label}` : ''}${where}`;
    if (m.type === 'submit') return `Submitted ${label || 'a form'}${where}`;
    return `Changed ${label || 'a field'}${where}`;
  };
  const addHistory = (line, id) => {
    const entry = history.find((a) => a.id === id);
    if (entry) entry.line = line;
    else { history.push({ id, line }); if (history.length > 3) history.shift(); }
    if (history.at(-1)?.id === id) tell(line);
  };
  const finishHistory = (line, id) => {
    if (history.some((a) => a.id === id)) addHistory(line, id);
  };
  function layout() {
    if (!dialog.open) return;
    const one = small.matches || (width === 'desktop' && single);
    const size = width === 'phone' ? 390 : 1280;
    const actual = width === 'desktop' && single;
    const desktopSingle = get('[data-live-single]');
    desktopSingle.hidden = width !== 'desktop';
    desktopSingle.textContent = actual ? 'Fit to window' : small.matches ? 'Actual size' : 'One at a time';
    get('[data-live-sides]').hidden = !one;
    for (const el of dialog.querySelectorAll('[data-width]')) el.setAttribute('aria-pressed', el.dataset.width === width);
    for (const el of dialog.querySelectorAll('[data-version]')) el.setAttribute('aria-pressed', el.dataset.version === selected);
    panes.classList.toggle('live-one', one);
    panes.classList.toggle('live-actual', actual);
    for (const side of DEMO_SIDES) {
      const { section } = versions[side];
      const away = one && side !== selected;
      section.toggleAttribute('data-away', away);
      section.inert = away;
    }
    if (stage.hidden) { scaleLabel.textContent = ''; return; }
    const available = (panes.clientWidth - (one ? 0 : parseFloat(getComputedStyle(panes).columnGap))) / (one ? 1 : 2);
    const scale = actual ? 1 : Math.min(1, Math.max(1, available) / size);
    const px = Math.round(size * scale);
    panes.style.setProperty('--live-pane', `${px}px`);
    for (const { frame, window } of Object.values(versions)) {
      frame.style.width = `${size}px`;
      frame.style.height = `${Math.max(1, Math.floor(window.clientHeight / scale))}px`;
      frame.style.transform = `scale(${scale})`;
    }
    scaleLabel.textContent = `${size} pixels wide · ${scale === 1 ? 'actual size' : `shown at ${Math.round(scale * 100)}%`}`;
  }
  new ResizeObserver(layout).observe(panes);
  small.addEventListener('change', layout);

  function problem(message, output = {}) {
    urls = null;
    stage.hidden = true;
    scaleLabel.textContent = '';
    tell('');
    errorBox.hidden = false;
    get('[data-live-error]').textContent = message;
    const evidence = get('[data-live-output]');
    evidence.replaceChildren();
    for (const side of DEMO_SIDES) if (output[side]) {
      const h = document.createElement('h3'), pre = document.createElement('pre');
      h.textContent = `${SIDE_NAME[side]} output`;
      pre.textContent = output[side];
      evidence.append(h, pre);
    }
    reset.disabled = pathField.disabled = pathField.form.querySelector('button').disabled = comment.disabled = true;
  }
  async function api(action) {
    const state = await fetch(`/api/live/${action}`, action === 'status' ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    return state.json();
  }
  const announceBridge = () => {
    clearTimeout(boot);
    boot = setTimeout(() => {
      if (dialog.open && urls && !DEMO_SIDES.every((s) => versions[s].ready) && !history.length) tell('One version is not connected to mirroring. You can still try it on its own.');
    }, 4300);
  };
  function mountFrames(result, reload) {
    const changed = reload || !urls || generation !== result.generation;
    generation = result.generation;
    urls = Object.fromEntries(DEMO_SIDES.map((side) => [side, location.hostname === 'localhost' ? result.urls[side].replace('127.0.0.1', 'localhost') : result.urls[side]]));
    if (changed) {
      pending.clear(); relayed.clear(); history.length = 0;
      for (const [side, version] of Object.entries(versions)) {
        version.ready = false;
        version.path = null;
        version.frame.src = urls[side] + pathNow;
      }
    }
    stage.hidden = false;
    layout();
    reset.disabled = pathField.disabled = pathField.form.querySelector('button').disabled = false;
    comment.disabled = Boolean(review.finishedAt);
    tell(history.at(-1)?.line ?? (mirror.checked ? 'Actions are mirrored when the other version has the same control.' : 'Mirroring is off.'));
    for (const side of DEMO_SIDES) send(side, { kind: 'hello' });
    announceBridge();
  }
  async function start(restart = false) {
    if (busy) return;
    busy = true;
    errorBox.hidden = true;
    reset.disabled = pathField.disabled = pathField.form.querySelector('button').disabled = comment.disabled = true;
    const focusReset = document.activeElement === reset || document.activeElement === retry;
    if (focusReset) close.focus();
    if (restart) {
      stage.hidden = true;
      setPath('/');
      history.length = 0;
      pending.clear();
      urls = null;
      for (const v of Object.values(versions)) v.frame.removeAttribute('src');
    }
    if (stage.hidden) { scaleLabel.textContent = ''; tell(restart ? 'Starting over with fresh data…' : 'Starting Before and Now…'); }
    try {
      const result = await api(restart ? 'restart' : 'start');
      if (result.state !== 'running') problem(result.error || 'The two versions stopped. Try starting them again.', result.output);
      else mountFrames(result, restart);
    } catch { problem('Could not reach the review server. Check that it is running, then try again.'); }
    finally { busy = false; if (focusReset && dialog.open && document.activeElement === close) (errorBox.hidden ? reset : retry).focus(); }
  }
  function updatePath(side, m) {
    if (!safePath(m.path)) return;
    const here = versions[side];
    const earlier = here.path;
    here.path = m.path;
    if (m.kind === 'present') return;
    if (!relayed.has(m.cause) || relayed.get(m.cause) === side) setPath(m.path);
    // A replayed click/submit may navigate differently. Let each app show its own result.
    if (earlier && earlier !== m.path && !m.cause && mirror.checked && versions[alternate(side)].path !== m.path) {
      const id = `path:${++actionNumber}`;
      remember(id);
      send(alternate(side), { kind: 'go', path: m.path, id });
      addHistory(`Opened ${m.path} on both sides`, id);
    }
  }
  window.addEventListener('message', ({ data: m, origin, source }) => {
    if (!dialog.open || !urls || m?.channel !== channel) return;
    const side = DEMO_SIDES.find((s) => urls[s] === origin && versions[s].frame.contentWindow === source);
    if (!side) return;
    if (m.kind === 'ready' || m.kind === 'navigate' || m.kind === 'present') {
      versions[side].ready = true;
      return updatePath(side, m);
    }
    if (m.kind === 'result') {
      const p = pending.get(m.id);
      if (!p || p.to !== side) return;
      clearTimeout(p.timer);
      pending.delete(m.id);
      finishHistory(`${p.words} · ${m.found ? 'done on both sides' : `no such control in the ${side === 'before' ? 'old' : 'new'} version`}`, m.id);
      return;
    }
    if (!mirror.checked || m.kind !== 'action' || !['click', 'input', 'change', 'submit', 'key', 'scroll'].includes(m.type) || typeof m.id !== 'string') return;
    const to = alternate(side);
    if (m.type === 'scroll') { send(to, { kind: 'replay', type: m.type, target: m.target, x: m.x, y: m.y }); return; }
    if (m.type === 'key' && !['Enter', 'Escape'].includes(m.key)) return;
    if (versions[side].path) setPath(versions[side].path);
    const words = verbal(m);
    remember(m.id, side);
    addHistory(`${words} · trying the other side…`, m.id);
    const timer = setTimeout(() => {
      if (!pending.delete(m.id)) return;
      finishHistory(`${words} · the other side did not respond`, m.id);
    }, 1600);
    pending.set(m.id, { origin: side, to, words, timer });
    send(to, { ...m, kind: 'replay' });
  });
  dialog.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.width) { width = button.dataset.width; layout(); }
    if (button.dataset.version) { selected = button.dataset.version; layout(); }
    if (button.matches('[data-live-single]')) { single = !single; layout(); }
    if (button === close) dialog.close();
    if (button === reset) start(true);
    if (button === retry) start();
    if (button === comment && !review.finishedAt) {
      const target = { ...tOverall(), live: { path: pathNow, width: `${width === 'phone' ? 'Phone (390 pixels)' : 'Desktop (1280 pixels)'}`, actions: history.map((a) => a.line) } };
      dialog.close('comment');
      openLayer('drawer', opener?.isConnected ? opener : app.querySelector('[data-fk="live"]'));
      openComposer(target, { kind: 'note', inDrawer: true });
    }
  });
  mirror.addEventListener('change', () => tell(mirror.checked ? 'Mirroring is on.' : 'Mirroring is off.'));
  pathField.addEventListener('blur', () => { if (!pathField.validity.customError && !pathField.value.trim()) pathField.value = pathNow; });
  pathField.addEventListener('input', () => pathField.setCustomValidity(''));
  pathField.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = pathField.value.trim();
    const next = raw.startsWith('/') ? raw : `/${raw}`;
    if (!safePath(next)) { pathField.setCustomValidity('Enter a path on the apps, such as /items.'); pathField.reportValidity(); return; }
    const id = `path:${++actionNumber}`;
    remember(id);
    for (const side of DEMO_SIDES) {
      if (versions[side].ready) send(side, { kind: 'go', path: next, id });
      else if (urls) versions[side].frame.src = urls[side] + next;
    }
    pathField.value = next;
    setPath(next);
    addHistory(`Opened ${next} on both sides`, id);
  });
  dialog.addEventListener('cancel', (e) => { if (document.activeElement?.matches('iframe')) e.preventDefault(); });
  get('[data-live-first]').addEventListener('focus', () => {
    [...dialog.querySelectorAll('button, input, summary')].filter((el) => !el.disabled && el.getClientRects().length).at(-1)?.focus();
  });
  get('[data-live-last]').addEventListener('focus', () => close.focus());
  dialog.addEventListener('close', () => {
    clearInterval(healthTimer); clearTimeout(boot);
    if (dialog.returnValue !== 'comment') (opener?.isConnected ? opener : app.querySelector('[data-fk="live"]'))?.focus();
  });
  return {
    open(trigger, steps) {
      opener = trigger;
      dialog.returnValue = '';
      const label = get('[data-live-label]');
      label.textContent = data.meta.live.label || '';
      label.hidden = !label.textContent;
      const notes = get('.live-steps');
      notes.hidden = !steps.length;
      notes.querySelector('details').open = !small.matches;
      notes.querySelector('ol').innerHTML = steps.map((step) => `<li>${esc(plainText(step.action) || step.action)}</li>`).join('');
      if (!dialog.open) dialog.showModal();
      close.focus();
      layout();
      start();
      clearInterval(healthTimer);
      healthTimer = setInterval(async () => {
        if (busy || !urls) return;
        try {
          const state = await api('status');
          if (dialog.open && !busy && state.state !== 'running') problem(state.error || 'The apps stopped while they were idle. Start them again with fresh data.', state.output);
        } catch { if (dialog.open) problem('The review server stopped.'); }
      }, 3500);
    },
  };
}
