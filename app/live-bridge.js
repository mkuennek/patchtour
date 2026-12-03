function liveBridge(origins) {
  if (window === parent || parent !== top) return;
  const origin = origins.find((value) => new URL(value).hostname === location.hostname);
  if (!origin) return;
  const channel = 'patchtour-live-v1';
  const control = 'button, input, select, textarea, form, a[href], summary, [role], [tabindex], [contenteditable]';
  const store = '__patchtour_live_navigation';
  const current = () => location.pathname + location.search + location.hash;
  // Previously reviewed applications may still use the original privacy marker.
  const trustedTarget = (target) => target instanceof Element && !target.closest('input[type="password"], input[type="file"], [data-patchtour-private], [data-changemap-private]');
  const shallowPath = (value) => typeof value === 'string' && /^\/(?!\/)[^\\\x00-\x1f]*$/.test(value);
  const send = (message) => parent.postMessage({ channel, ...message }, origin);
  let number = 0, replay = false, action = null, keyTimer, clickSubmit, scrollTimer, lastScroll;
  const ignoredScroll = new WeakMap();
  const prefix = Math.random().toString(36).slice(2);
  function remember(id, expected = null) {
    action = { id, expected, until: Date.now() + 3000 };
    try { sessionStorage.setItem(store, JSON.stringify(action)); } catch { /* optional across page loads */ }
  }
  let prior;
  try { prior = JSON.parse(sessionStorage.getItem(store)); sessionStorage.removeItem(store); } catch { /* optional */ }
  let previousPath = current();
  const cause = () => action?.until > Date.now() ? action.id : null;
  send({ kind: 'ready', path: previousPath, cause: prior?.until > Date.now() && (!prior.expected || prior.expected === previousPath) ? prior.id : null });
  function navigation() {
    const path = current();
    if (path === previousPath) return;
    previousPath = path;
    send({ kind: 'navigate', path, cause: cause() });
  }
  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function (...args) { const result = original.apply(this, args); navigation(); return result; };
  }
  addEventListener('popstate', navigation);
  addEventListener('hashchange', navigation);
  addEventListener('pageshow', (e) => { if (e.persisted) send({ kind: 'ready', path: current(), cause: cause() }); });
  function report(type, el, fields) {
    const id = `${prefix}:${++number}`;
    if (type !== 'scroll') remember(id);
    send({ kind: 'action', id, type, target: el && describeLiveTarget(el), ...fields });
  }
  const own = (event) => event.isTrusted && !replay && trustedTarget(event.target);
  addEventListener('click', (event) => {
    if (!own(event) || event.button || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    clearTimeout(keyTimer);
    const el = event.target.closest(control) ?? event.target;
    if (el.matches('a') && (el.hasAttribute('download') || (el.target && el.target !== '_self') || new URL(el.href, location.href).origin !== location.origin)) return;
    if (el.matches('label') || event.target.closest('label') && !el.matches(control)) return; // the native control receives a click next
    report('click', el);
    if (el.form && el.type === 'submit') {
      clickSubmit = el.form;
      setTimeout(() => { clickSubmit = null; }, 0);
    }
  }, true);
  for (const type of ['input', 'change']) addEventListener(type, (event) => {
    const el = event.target;
    if (!own(event) || event.isComposing || !el.matches('input, textarea, select, [contenteditable]')) return;
    const value = el.multiple && el.options ? [...el.selectedOptions].map((option) => option.value) : el.isContentEditable ? el.textContent : el.value;
    if (typeof value === 'string' && value.length > 25_000) return;
    report(type, el, { value, checked: el.matches('input[type="checkbox"], input[type="radio"]') ? el.checked : null });
  }, true);
  addEventListener('submit', (event) => {
    if (!own(event)) return;
    clearTimeout(keyTimer);
    if (event.target !== clickSubmit) report('submit', event.target, { submitter: event.submitter ? describeLiveTarget(event.submitter) : null });
  }, true);
  addEventListener('keydown', (event) => {
    if (!own(event) || !['Enter', 'Escape'].includes(event.key) || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const el = event.target.closest(control) ?? event.target;
    // Native Enter activation generates a click or submit; don't mirror both.
    if (event.key === 'Enter') keyTimer = setTimeout(() => report('key', el, { key: event.key }), 0);
    else report('key', el, { key: event.key });
  }, true);
  function position(el) { return el === window ? [scrollX, scrollY] : [el.scrollLeft, el.scrollTop]; }
  addEventListener('scroll', (event) => {
    if (replay) return;
    const el = event.target === document ? window : event.target;
    if (el !== window && !trustedTarget(el)) return;
    const was = ignoredScroll.get(el), [x, y] = position(el);
    if (was) {
      ignoredScroll.delete(el);
      if (Math.abs(was[0] - x) < 2 && Math.abs(was[1] - y) < 2) return;
    }
    lastScroll = el;
    if (!scrollTimer) scrollTimer = setTimeout(() => {
      scrollTimer = null;
      const [x, y] = position(lastScroll);
      report('scroll', lastScroll === window ? null : lastScroll, { x, y });
    }, 120);
  }, { passive: true, capture: true });

  function find(target, within = document) {
    if (!target) return null;
    const visible = (el) => trustedTarget(el) && el.getClientRects().length && !el.matches(':disabled') && getComputedStyle(el).visibility === 'visible';
    const exact = target.id && document.getElementById(target.id);
    if (exact && within.contains(exact) && visible(exact) && matchLiveTarget(target, [describeLiveTarget(exact)])) return exact;
    if (!/^[a-z][a-z0-9-]*$/.test(target.tag)) return null;
    const candidates = [...within.querySelectorAll(`${control}, ${target.tag}`)].filter(visible).map((el) => ({ ...describeLiveTarget(el), el }));
    return matchLiveTarget(target, candidates)?.el ?? null;
  }
  addEventListener('message', (event) => {
    const msg = event.data;
    if (event.source !== parent || event.origin !== origin || msg?.channel !== channel) return;
    if (msg.kind === 'hello') { send({ kind: 'present', path: current() }); return; }
    if (msg.kind === 'go') {
      if (!shallowPath(msg.path) || msg.path === current()) return;
      remember(msg.id, msg.path);
      location.assign(msg.path);
      return;
    }
    if (msg.kind !== 'replay') return;
    replay = true;
    let found = false;
    try {
      if (msg.type === 'scroll') {
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
        const el = msg.target ? find(msg.target) : window;
        if (!el) return;
        clearTimeout(scrollTimer); scrollTimer = null;
        el.scrollTo({ left: msg.x, top: msg.y, behavior: 'instant' });
        ignoredScroll.set(el, position(el));
        found = true;
      } else {
        const el = find(msg.target);
        if (!el) return;
        remember(msg.id);
        if (msg.type === 'click') {
          if (el.matches('a') && (el.hasAttribute('download') || (el.target && el.target !== '_self') || new URL(el.href, location.href).origin !== location.origin)) return;
          el.click();
        }
        else if (['input', 'change'].includes(msg.type)) {
          if (typeof msg.checked === 'boolean' && el.checked === msg.checked) { found = true; return; }
          if (typeof msg.checked === 'boolean') el.checked = msg.checked;
          else if (Array.isArray(msg.value) && el.multiple && el.options) {
            if (msg.value.some((v) => ![...el.options].some((option) => option.value === v))) return;
            for (const option of el.options) option.selected = msg.value.includes(option.value);
          } else if (typeof msg.value === 'string' && el.isContentEditable) el.textContent = msg.value;
          else if (typeof msg.value === 'string' && 'value' in el) {
            if (el.options && ![...el.options].some((option) => option.value === msg.value)) return;
            const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
            if (setter) setter.call(el, msg.value); else el.value = msg.value;
          } else return;
          el.dispatchEvent(new Event(msg.type, { bubbles: true, composed: true }));
        } else if (msg.type === 'submit' && el.localName === 'form') {
          const submitter = find(msg.submitter, el);
          HTMLFormElement.prototype.requestSubmit.call(el, submitter ?? undefined);
        } else if (msg.type === 'key' && ['Enter', 'Escape'].includes(msg.key)) {
          const allowed = el.dispatchEvent(new KeyboardEvent('keydown', { key: msg.key, bubbles: true, cancelable: true, composed: true }));
          const dialog = allowed && msg.key === 'Escape' && el.closest('dialog[open]');
          if (dialog) {
            if (dialog.requestClose) dialog.requestClose();
            else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
          }
        } else return;
        found = true;
      }
    } finally {
      replay = false;
      if (msg.type !== 'scroll') send({ kind: 'result', id: msg.id, found });
    }
  });
}
