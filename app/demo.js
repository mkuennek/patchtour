// The filmstrip compares results. The large view can also step through actions,
// results and recordings using the original full-frame player.
const demoPositions = new Map();
const demoResume = new WeakMap();
const demoResize = new WeakMap();
const demoLabel = (m) => m.label || (m.variant ? m.variant[0].toUpperCase() + m.variant.slice(1) : `${m.viewport[0]} px`);

function traceObservation(side) {
  return side.missing ? `<span class="trace-missing"><span aria-hidden="true">— </span>${side.note}</span>` : wordText(side.note);
}

function traceRowHtml(row) {
  if (row.shared && !row.ending) return `<tr class="trace-same" role="row"><td colspan="3" role="cell">Same in both: ${wordText(row.action)} — ${traceObservation(row.sides.before)}</td></tr>`;
  const cells = row.shared ? `<td colspan="2" role="cell">Same as before: ${traceObservation(row.sides.before)}</td>` : DEMO_SIDES.map((side) => {
    const observation = row.sides[side];
    return `<td role="cell"><span class="trace-side" aria-hidden="true">${SIDE_NAME[side]}</span>${traceObservation(observation)}${observation.text ? `<pre class="trace-lines"><span>${esc(observation.text)}</span></pre>` : ''}</td>`;
  }).join('');
  return `<tr${row.ending ? ' class="trace-ending"' : ''} role="row"><th scope="row" role="rowheader">${wordText(row.action)}</th>${cells}</tr>`;
}

const TRACE_ENDING = 'How it ends: before and now';
function traceEndingHtml(row) {
  if (!row) return '';
  const result = row.shared ? `<p><strong>Same as before:</strong> ${traceObservation(row.sides.before)}</p>` : `<dl class="goal-compare">${DEMO_SIDES.map((side) => `<div><dt>${SIDE_NAME[side]}</dt><dd>${traceObservation(row.sides[side])}</dd></div>`).join('')}</dl>`;
  return `<section class="trace-result"><h3>${TRACE_ENDING}</h3>${result}</section>`;
}

function mountTrace(root, stop, preferred = null, compact = false) {
  const items = stop.exhibit.items.map((id) => data.media[id]).filter(Boolean);
  if (!items.length) { root.textContent = 'This trace is missing.'; return; }
  const group = `demo:${stop.exhibit.group}`;
  const selected = preferred ?? ui.variant.get(group) ?? (ui.route.stop === stop.id && ui.route.media);
  const renderTrace = (trace) => {
    const plain = isPlain();
    const select = items.length < 2 ? '' : `<label class="capture-tools">Recording <select data-trace-take>${items.map((item) => `<option value="${esc(item.id)}"${item === trace ? ' selected' : ''}>${esc(item.label || item.variant || item.title)}</option>`).join('')}</select></label>`;
    const logs = plain ? '' : DEMO_SIDES.filter((side) => trace.transcripts?.[side]?.src).map((side) => `<button type="button" class="link" data-act="transcript" data-media="${esc(trace.id)}" data-side="${side}" data-fk="log-${esc(stop.id)}-${side}">Full transcript: ${SIDE_NAME[side]}</button>`).join('');
    const table = `${select}${logs ? `<div class="capture-tools trace-log-links">${logs}</div>` : ''}<table class="trace-table" role="table" aria-label="${esc(stop.title)}: recorded events">
      <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">What happens</th>${DEMO_SIDES.map((side) => `<th scope="col" role="columnheader">${SIDE_NAME[side]}</th>`).join('')}</tr></thead>
      <tbody role="rowgroup">${traceRows(trace, plain).map(traceRowHtml).join('')}</tbody></table>`;
    const extra = root.parentElement.querySelector('[data-capture-extra]');
    const count = trace.steps.length - 1;
    const tryIt = liveProofButton(stop, trace.id, '-trace');
    root.innerHTML = (tryIt ? `<div class="capture-tools live-demo-entry">${tryIt}</div>` : '') + (!compact ? table : detailsHtml(`trace-steps-${stop.id}`, `${plural(count, 'earlier step')} · ${plain ? 'Show full trace' : 'Show trace and recorded lines'}${esc(extra?.dataset.label ?? '')}`, `${extra?.innerHTML ?? ''}${table}`, 'trace-disclosure', { kind: 'trace-steps' }) + traceEndingHtml(traceRows(trace).at(-1)));
  };
  renderTrace(items.find((item) => item.id === selected) ?? items[0]);
  root.addEventListener('change', (event) => {
    if (!event.target.matches('[data-trace-take]')) return;
    const trace = items.find((item) => item.id === event.target.value);
    if (!trace) return;
    ui.variant.set(group, trace.id);
    renderTrace(trace);
    root.querySelector('[data-trace-take]').focus();
    refreshWords(root.closest('dialog') ?? app);
  });
}

function pointerRing(y, height, number) {
  return `<span class="strip-pointer" aria-hidden="true" style="top:${Math.max(10, Math.min(height - 10, y))}px">${number}</span>`;
}

function mountDemo(root, stop, { large = false, preferred = null, start = null, compact = false } = {}) {
  if (stop.exhibit.frames === 'text') return mountTrace(root, stop, preferred, compact);
  const items = stop.exhibit.items.map((id) => data.media[id]).filter(Boolean);
  if (!items.length) { root.textContent = 'This demo is missing.'; return; }
  const selected = preferred ?? ui.variant.get(`demo:${stop.exhibit.group}`) ?? (ui.route.stop === stop.id && ui.route.media);
  const defaultDemo = mobile() ? chooseShot(items, window.innerWidth, (m) => m.viewport[0]) : items[0];
  let demo = items.find((m) => m.id === selected) ?? defaultDemo;
  let mode = start ? 'steps' : 'strip', timer = null;
  const positionKey = () => `${stop.id}:${demo.id}:${demo.capturedAt}`;
  let at = demoPositions.get(positionKey()) ?? 0;
  let side = ui.side.get(`demo:${stop.id}`) ?? (ui.route.stop === stop.id && ui.route.side) ?? 'after';
  if (!DEMO_SIDES.includes(side)) side = 'after';
  const button = (id, text, attrs = '') => `<button type="button" class="btn small" data-demo-control="${id}" data-fk="demo-${esc(stop.id)}-${id}" ${attrs}>${text}</button>`;
  root.classList.add('demo-player');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', `Demo: ${stop.title}`);
  root.tabIndex = -1;
  root.dataset.fk = `demo-${stop.id}`;
  const player = `<div class="capture-tools demo-tools">
    <div role="group" aria-label="Screen width"${items.length < 2 ? ' hidden' : ''}>${items.map((m, i) => button(`variant-${i}`, esc(demoLabel(m)), `data-variant="${i}"`)).join('')}</div>
    <div role="group" aria-label="Version shown" data-demo-sides>${DEMO_SIDES.map((k) => button(k, SIDE_NAME[k])).join('')}</div>
    <span class="demo-scale" data-demo-scale></span>${large ? '<button type="button" class="link" data-demo-control="strip" hidden>Back to filmstrip</button>' : `<button type="button" class="link" data-demo-control="large" data-fk="demo-${esc(stop.id)}-large">Show larger</button>`}
  </div>
  <div data-demo-strip></div>
  <div class="demo-nav" role="group" aria-label="Demo steps" data-demo-nav>
    ${button('previous', 'Previous step', 'aria-label="Previous demo step"')}
    ${button('next', 'Next step', 'aria-label="Next demo step"')}
    ${button('play', 'Play', 'aria-label="Play demo steps"')}
    <span class="demo-position" data-demo-position></span>
  </div>
  <div data-demo-steps>
    <div class="demo-frames" data-demo-frames></div>
    <div class="demo-caption" aria-live="polite" aria-atomic="true" data-demo-caption></div>
  </div>
  <div data-demo-videos hidden></div>
  <div class="demo-recording-tools" data-demo-recordings hidden>
    <button type="button" class="link" data-demo-control="recording">Watch the recording</button>
  </div>
  <p class="demo-hint" data-demo-omitted hidden>Recordings were left out of this export to keep the file smaller. All steps are available.</p>`;
  const extra = root.parentElement.querySelector('[data-capture-extra]');
  const compactLabel = () => `Show all ${plural(demo.steps.length, 'step')}${esc(extra?.dataset.label ?? '')}`;
  const tryIt = liveProofButton(stop, null, large ? '-large-demo' : '-demo');
  root.innerHTML = (tryIt ? `<div class="capture-tools live-demo-entry">${tryIt}</div>` : '') + (compact ? `${detailsHtml(`demo-steps-${stop.id}`, compactLabel(), (extra?.innerHTML ?? '') + player, 'demo-disclosure', { kind: 'demo-steps' })}<div data-demo-result></div>` : player);
  const find = (attr) => root.querySelector(`[data-demo-${attr}]`);
  const control = (key) => root.querySelector(`[data-demo-control="${key}"]`);
  const frames = find('frames'), caption = find('caption'), videos = find('videos');
  const lazyVideo = () => [...videos.querySelectorAll('video')];
  const widthOf = (m) => m.crop?.width ?? Math.max(...m.steps.flatMap((s) => DEMO_SIDES.map((k) => s[k]?.width ?? 0)));
  const hasFrames = (k) => demo.steps.some((s) => s[k]);
  let timeline, stripDemo, stripSize, stripReturn;
  const chooseDemo = () => {
    timeline = demoTimeline(demo);
    const live = root.querySelector('[data-act="live"]');
    if (live) live.dataset.media = demo.id;
    at = Math.min(at, timeline.length - 1);
    items.forEach((m, i) => control(`variant-${i}`).setAttribute('aria-pressed', m === demo));
    find('recordings').hidden = !Object.values(demo.recordings ?? {}).some((v) => v?.src);
    find('omitted').hidden = !demo.recordingsOmitted;
    if (compact) root.querySelector('.demo-disclosure > button > span').innerHTML = compactLabel();
    if (!hasFrames(side) && hasFrames(side === 'before' ? 'after' : 'before')) side = side === 'before' ? 'after' : 'before';
  };
  const showing = () => root.isConnected && root.getClientRects().length && !root.closest('dialog:not([open])');
  function updatePlay() {
    control('play').textContent = timer !== null ? 'Pause' : 'Play';
    control('play').setAttribute('aria-label', `${timer !== null ? 'Pause' : 'Play'} demo steps`);
  }
  function pause() { clearTimeout(timer); timer = null; updatePlay(); }
  demoResume.set(root, () => {
    demo = items.find((m) => m.id === ui.variant.get(`demo:${stop.exhibit.group}`)) ?? demo;
    at = demoPositions.get(positionKey()) ?? 0;
    side = ui.side.get(`demo:${stop.id}`) ?? side;
    chooseDemo(); update({ moveCamera: true });
  });
  demoResize.set(root, () => update());
  function renderStrip(strip, preview = false) {
    const count = demo.steps.length;
    // The preview starts at the last step both versions have: that is where they can be
    // compared. Steps only one version needs after it follow, so "one more press" is visible.
    const common = demo.steps.findLastIndex((step) => step.before && step.after);
    const first = preview ? (common >= 0 ? common : count - 1) : 0;
    const shown = count - first;
    if (large) root.style.setProperty('--strip-width', `${count * 390 + (count - 1) * DEMO_STRIP_GAP}px`);
    const room = strip.clientWidth;
    // Most screens are made of rows: a cut that shows only the button, or only the name,
    // hides half of what happened. When the sequence has one common trim, show each step as
    // a band across the whole content width, Before above Now, so a row reads from its name
    // to its buttons and the two versions sit right under each other.
    const bandScale = demo.crop ? Math.min(1, (room - 85) / demo.crop.width) : 0;
    const bands = !large && bandScale >= .55;
    const layout = bands ? 'bands' : preview ? 'stack' : demoStripLayout(room, shown);
    const height = bands ? Math.max(96, Math.min(150, Math.floor((window.innerHeight - 330) / (shown * 2) - 34))) : layout === 'columns' && shown === 2 && window.innerHeight >= 800 ? 213 : 177;
    const size = `${room}:${height}`;
    if (!room || (preview ? strip.dataset.variant === demo.id && strip.dataset.size === size : stripDemo === demo && stripSize === size)) return;
    if (preview) { strip.dataset.variant = demo.id; strip.dataset.size = size; }
    else { stripDemo = demo; stripSize = size; }
    const divisor = layout === 'columns' ? shown : layout === 'rows' ? 2 : 1;
    const width = Math.floor((room - (divisor - 1) * DEMO_STRIP_GAP) / divisor) - 23;
    const rings = Object.fromEntries(DEMO_SIDES.map((k) => [k, new Map()]));
    for (let i = 1; i < count; i++) {
      const action = demoStepAt(demo, i, 'action');
      for (const k of DEMO_SIDES) if (action.sides[k].pointer) {
        const prior = demo.steps.slice(0, i).findLastIndex((s) => s[k]);
        rings[k].set(prior, [action.sides[k].pointer, action.n]);
      }
    }
    const active = document.activeElement?.dataset.fk;
    let marked = false;
    strip.innerHTML = `<ol role="list" class="demo-strip ${layout}" style="--strip-count:${shown};--strip-gap:${DEMO_STRIP_GAP}px">${demo.steps.slice(first).map((step, offset) => {
      const i = first + offset;
      const result = demoStepAt(demo, i, 'result');
      return `<li class="strip-step"><h3>${step.n}. ${authored(step.action)}</h3>${DEMO_SIDES.map((k) => {
        const name = SIDE_NAME[k], frame = step[k] ?? (preview ? result.sides[k].frame : null);
        const sideName = `<span class="strip-side">${name}</span>`;
        const note = authoredProse(result.sides[k].note);
        if (!frame?.src) return `<div class="strip-cell strip-empty">${sideName}<span>${frame ? 'Frame file missing.' : note}</span></div>`;
        const frameStep = step[k] ? i : demo.steps.slice(0, i).findLastIndex((v) => v[k]);
        let r = demoStripFrame(demo, frameStep, k, width, height);
        if (bands) {
          const cut = demo.strip?.[k]?.[frameStep], focus = cut?.focus ?? cut ?? { y: 0, height: frame.height };
          const h = Math.min(frame.height, Math.round(height / bandScale));
          const y = Math.max(0, Math.min(frame.height - h, Math.round(focus.y + focus.height / 2 - h / 2)));
          r = { x: demo.crop.x, y, width: demo.crop.width, height: h, scale: bandScale };
        }
        const target = rings[k].get(i);
        let ring = '';
        if (target) {
          const [p, n] = target, x = (p[0] * frame.width / demo.viewport[0] - r.x) * r.scale, y = (p[1] * frame.height / demo.viewport[1] - r.y) * r.scale;
          if (x >= 0 && y >= 0 && x <= r.width * r.scale && y <= r.height * r.scale) {
            marked = true;
            ring = pointerRing(y, r.height * r.scale, n);
          }
        }
        // The caption names the visual result; don't announce the same image twice.
        const image = `<span class="demo-visual">${shotImage({ [k]: frame }, k, r, r.scale, null)}${ring}</span>`;
        if (preview) return `<div class="strip-cell">${sideName}${image}<span class="strip-sees">${note}</span></div>`;
        return `<button type="button" class="strip-cell" data-demo-control="cell" data-index="${i}" data-side="${k}" data-fk="demo-${esc(stop.id)}-${i}-${k}" aria-label="${esc(`Open step ${step.n}, ${name}: ${isPlain() ? plainText(step.action) : step.action}. ${isPlain() ? plainText(result.sides[k].note) : result.sides[k].note}${ring ? ` The ring marks the row used in step ${target[1]}.` : ''}`)}">${sideName}${image}<span class="strip-sees">${note}</span></button>`;
      }).join('')}</li>`;
    }).join('')}</ol>${preview ? '' : `<p class="demo-hint">Open a frame to see it full size.${marked ? ' A numbered ring sits beside the row used in that step.' : ''}</p>`}`;
    if (active) strip.querySelector(`[data-fk="${CSS.escape(active)}"]`)?.focus({ preventScroll: true });
  }
  function update({ moveCamera = false } = {}) {
    queueMicrotask(() => { if (root.isConnected) refreshWords(root.closest('dialog') ?? app); });
    const inStrip = mode === 'strip', recording = mode === 'recording';
    root.classList.toggle('is-strip', inStrip);
    root.classList.toggle('is-recording', recording);
    if (mode === 'steps') root.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight');
    else root.removeAttribute('aria-keyshortcuts');
    find('strip').hidden = !inStrip;
    find('steps').hidden = mode !== 'steps';
    find('nav').hidden = mode !== 'steps';
    root.querySelector('.demo-tools').hidden = recording;
    if (large) control('strip').hidden = mode !== 'steps';
    if (inStrip) {
      find('sides').hidden = true;
      find('scale').textContent = '';
      if (compact) renderStrip(find('result'), true);
      renderStrip(find('strip'));
      return;
    }
    if (recording) return;
    const { index, phase } = timeline[at];
    const step = demoStepAt(demo, index, phase);
    const parent = root.parentElement;
    const inset = large ? getComputedStyle(parent) : null;
    const room = inset ? parent.clientWidth - parseFloat(inset.paddingLeft) - parseFloat(inset.paddingRight) : root.clientWidth;
    const both = room >= widthOf(demo) * 2 + 12 && !mobile() && hasFrames('before') && hasFrames('after');
    const shown = both ? DEMO_SIDES : [side];
    root.style.setProperty('--demo-width', `${widthOf(demo) * shown.length + (both ? 12 : 0)}px`);
    const paneWidth = Math.floor((room - (both ? 12 : 0)) / shown.length);
    const scale = large ? 1 : Math.min(1, Math.max(1, paneWidth) / widthOf(demo));
    find('sides').hidden = both;
    find('scale').textContent = scale < 1 ? `Shown at ${Math.round(scale * 100)}%` : '';
    for (const k of DEMO_SIDES) control(k).setAttribute('aria-pressed', k === side);
    control('previous').setAttribute('aria-disabled', at === 0);
    control('next').setAttribute('aria-disabled', at === timeline.length - 1);
    const actionBack = timeline[at - 1]?.index === index;
    control('previous').textContent = actionBack ? 'Show action' : 'Previous step';
    control('previous').setAttribute('aria-label', actionBack ? 'Show action of this step' : 'Previous demo step');
    const resultNext = phase === 'action';
    control('next').textContent = resultNext ? 'Show result' : 'Next step';
    control('next').setAttribute('aria-label', resultNext ? 'Show result of this step' : 'Next demo step');
    find('position').textContent = `Step ${step.n} of ${demo.steps.length}`;
    const previousScroll = Object.fromEntries([...frames.querySelectorAll('.demo-window')].map((el) => [el.dataset.view, [el.scrollLeft, el.scrollTop]]));
    const previousFocus = document.activeElement?.dataset?.view;
    frames.classList.toggle('paired', both);
    frames.innerHTML = shown.map((k) => {
      const { frame, missing, pointer } = step.sides[k];
      const r = frame && shotFrame({ [k]: frame, view: { crop: demo.crop } }, k);
      const y = r && pointer ? (pointer[1] * frame.height / demo.viewport[1] - r.y) * scale : -1;
      const ring = y >= 0 && y <= r.height * scale ? pointerRing(y, r.height * scale, step.n) : '';
      const image = frame?.src ? `<div class="demo-visual">${shotImage({ [k]: frame }, k, r, scale, { title: `${demo.title}, ${phase === 'action' || missing ? 'preceding frame' : 'result'}` })}${ring}</div>` : '';
      return `<section class="demo-side"><strong class="demo-side-name">${SIDE_NAME[k]}</strong>
        ${image ? `<div class="demo-window${missing ? ' demo-held' : ''}" data-view="${k}" role="region" aria-label="${SIDE_NAME[k]} frame">${image}</div>` : `<p class="demo-empty">${frame ? 'Frame file missing.' : 'No frame for this side.'}</p>`}</section>`;
    }).join('');
    caption.innerHTML = `<p class="demo-action"><strong>${step.n}. ${authored(step.action)}</strong><span>${phase === 'action' ? 'Before the action' : 'Result'}</span></p>
      <dl class="demo-sees">${DEMO_SIDES.map((k) => `<div${step.sides[k].missing ? ' class="demo-missing"' : ''}><dt>${SIDE_NAME[k]}</dt><dd>${authoredProse(step.sides[k].note)}</dd></div>`).join('')}</dl>`;
    for (const el of frames.querySelectorAll('.demo-window')) {
      const k = el.dataset.view;
      const frame = step.sides[k].frame;
      const crop = demo.crop ?? { x: 0, y: 0 };
      const other = k === 'before' ? 'after' : 'before';
      // A known target on the other version can guide the scroll, but never draws a ring here.
      const target = step.sides[k].target ?? step.sides[other].target;
      const scrolls = el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
      if (scrolls) el.tabIndex = 0;
      if (moveCamera && target) {
        el.scrollLeft = (target[0] * frame.width / demo.viewport[0] - crop.x) * scale - el.clientWidth / 2;
        el.scrollTop = (target[1] * frame.height / demo.viewport[1] - crop.y) * scale - el.clientHeight / 2;
      } else if (!moveCamera || step.n > 1) {
        [el.scrollLeft, el.scrollTop] = previousScroll[k] ?? [0, 0];
      }
      if (previousFocus === k) (scrolls ? el : root).focus({ preventScroll: true });
    }
  }
  function go(next) {
    if (next < 0 || next >= timeline.length || next === at) return;
    at = next;
    demoPositions.set(positionKey(), at);
    update({ moveCamera: true });
  }
  function tick() {
    timer = setTimeout(() => {
      if (!showing() || (!large && document.querySelector('.lightbox[open]'))) { pause(); return; }
      go(at + 1);
      if (at >= timeline.length - 1) pause(); else tick();
    }, timeline[at].phase === 'action' ? 550 : timeline[at + 1]?.phase === 'action' ? 950 : 1500);
    updatePlay();
  }
  let preRecording;
  function recordingView(on) {
    if (on) preRecording = mode;
    mode = on ? 'recording' : preRecording;
    pause();
    lazyVideo().forEach((v) => v.pause());
    videos.hidden = !on;
    control('recording').textContent = on ? (preRecording === 'strip' ? 'Back to filmstrip' : 'Back to demo steps') : 'Watch the recording';
    update();
    if (!on) { videos.replaceChildren(); return; }
    videos.innerHTML = `<p class="demo-hint">Unsynchronised real time. The two versions may finish at different times.</p>
      <div class="demo-recordings">${DEMO_SIDES.map((k) => {
        const rec = demo.recordings?.[k];
        return `<section><strong class="demo-side-name">${SIDE_NAME[k]}</strong>${rec?.src ? `<video preload="metadata" playsinline muted aria-label="${SIDE_NAME[k]} recording" src="${esc(rec.src)}"></video>` : '<p class="demo-empty">No recording.</p>'}</section>`;
      }).join('')}</div><div class="demo-nav">${button('video', 'Play recordings')}<span role="status" data-demo-video-status></span></div>`;
    const play = control('video');
    const refresh = () => { play.textContent = lazyVideo().some((v) => !v.paused && !v.ended) ? 'Pause recordings' : 'Play recordings'; };
    for (const v of lazyVideo()) for (const event of ['play', 'pause', 'ended']) v.addEventListener(event, refresh);
    control('video').focus();
  }
  root.addEventListener('click', (event) => {
    const el = event.target.closest('[data-demo-control]');
    if (!el) return;
    const cmd = el.dataset.demoControl;
    if (el.dataset.variant !== undefined) {
      const chosen = items[Number(el.dataset.variant)];
      if (chosen === demo) return;
      pause(); demo = chosen;
      ui.variant.set(`demo:${stop.exhibit.group}`, demo.id);
      at = demoPositions.get(positionKey()) ?? 0;
      chooseDemo(); update({ moveCamera: true });
    } else if (cmd === 'cell') {
      const cell = { index: Number(el.dataset.index), side: el.dataset.side };
      if (!large) { showPictureLarge({ stop, demoId: demo.id, demoStart: cell }); return; }
      openCell(cell);
      control('strip').focus();
    } else if (cmd === 'strip') {
      pause(); mode = 'strip'; update();
      (stripReturn && root.querySelector(`[data-fk="${CSS.escape(stripReturn)}"]`) || find('strip').querySelector('button'))?.focus();
    } else if (DEMO_SIDES.includes(cmd)) {
      side = cmd; ui.side.set(`demo:${stop.id}`, side); update({ moveCamera: true });
    } else if (cmd === 'previous' || cmd === 'next') { pause(); go(at + (cmd === 'next' ? 1 : -1)); }
    else if (cmd === 'play') {
      if (timer !== null) { pause(); return; }
      if (at === timeline.length - 1) go(0);
      tick(); // No mount, navigation or preference ever starts playback; only this button.
    } else if (cmd === 'large') { pause(); showPictureLarge({ stop, demoId: demo.id }); }
    else if (cmd === 'recording') recordingView(mode !== 'recording');
    else if (cmd === 'video') {
      const all = lazyVideo();
      if (all.some((v) => !v.paused && !v.ended)) all.forEach((v) => v.pause());
      else for (const v of all) {
        if (v.ended) v.currentTime = 0;
        v.play().catch(() => { if (find('video-status')) find('video-status').textContent = 'A recording could not play in this browser.'; });
      }
    }
  });
  root.addEventListener('keydown', (event) => {
    if (mode !== 'steps' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.stopPropagation();
    // A focused scroll surface uses native arrow panning; elsewhere arrows step the demo.
    if (event.target.matches('.demo-window')) return;
    event.preventDefault(); pause(); go(at + (event.key === 'ArrowRight' ? 1 : -1));
  });
  function openCell({ index, side: chosen }) {
    mode = 'steps'; side = chosen;
    stripReturn = `demo-${stop.id}-${index}-${chosen}`;
    at = timeline.findIndex((s) => s.index === index && s.phase === 'result');
    demoPositions.set(positionKey(), at);
    ui.side.set(`demo:${stop.id}`, side);
    update({ moveCamera: true });
  }
  chooseDemo();
  if (start) openCell(start); else update({ moveCamera: true });
}
