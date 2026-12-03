// Summary: the management summary of the change (route #/). Owns the overview page
// (`overviewHtml`) and its storyboard pictures. Everything shared (targets, disclosures,
// trust sentences, comments, routing helpers) lives in app.js and is called from here.
const storyImages = [];
function picturePanel(pic, limit) {
  if (!pic) return '';
  if (pic.kind === 'shots' || pic.kind === 'demo') {
    const i = storyImages.push(pic) - 1;
    return `<div class="story-picture story-shot" data-story="${i}"><div class="story-frame"></div></div>`;
  }
  if (pic.kind === 'run') {
    const { run, side } = pic;
    // Code only: the Plain Summary is one calm card per goal and shows no proof, so a run is
    // read in Plain on its goal's page (runHtml), never as a glance here.
    const failed = failedSide(run[side]);
    return `<div class="story-picture story-terminal"${failed ? ' data-failed' : ''}><div class="story-terminal-head"><strong>${SIDE_NAME[side]}</strong> <span>${esc(terminalStatus(run[side], run))}</span></div>
      <pre>${terminalExcerpt(run, limit, side).map((l) => `<span>${esc(l) || ' '}</span>`).join('')}</pre>${largeButton({ stop: pic.stop })}</div>`;
  }
  if (isPlain()) return '';
  if (pic.diagram.type === 'shape') return shapeHtml(pic.diagram, { changesOnly: true });
  const body = compactDiagram(pic.diagram, 5);
  return body ? `<div class="story-picture story-diagram">${body}${largeButton({ diagram: pic.diagram })}</div>` : '';
}
function positionStoryImages() {
  for (const pre of app.querySelectorAll('.story-terminal pre')) {
    const failed = pre.parentElement.hasAttribute('data-failed');
    while (pre.scrollHeight > pre.clientHeight && pre.childElementCount > 1) {
      (failed ? pre.firstElementChild : pre.lastElementChild).remove();
    }
  }
  for (const el of app.querySelectorAll('[data-story]')) {
    const pic = storyImages[el.dataset.story], frame = el.querySelector('.story-frame');
    const room = frame.clientWidth, height = frame.clientHeight;
    if (!room || !height) continue;
    const { side } = pic;
    // The storyboard shows the widest capture (the full layout), cut to the part that shows the change.
    const m = [...pic.items].sort((a, b) => shotFrame(b, side).width - shotFrame(a, side).width)[0];
    const r = storyboardCrop(m, room, height, side);
    frame.innerHTML = shotImage(m, side, r, r.scale, pic.stop);
    const demo = pic.kind === 'demo';
    if (!el.querySelector('.picture-open')) {
      const open = demo ? `<p class="picture-open">${largeButton({ stop: pic.stop }, 'Watch step by step', `story-demo-${el.dataset.story}`, `Watch step by step: ${pic.stop.title}`)}${liveProofButton(pic.stop, m.id, '-story')}</p>`
        : shotOpen(m, side, pic.stop, 'Show larger', '', `story-${el.dataset.story}`);
      el.insertAdjacentHTML('beforeend', open);
    }
  }
}
const sentences = (text) => [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text.trim())].map(({ segment }) => segment.trim()).filter(Boolean);
function overviewFiles(x) {
  const rows = goalData(x.id)?.rows.filter((row) => !row.needs) ?? [];
  if (!rows.length) return '';
  return `<ul class="story-files" aria-label="Files">${rows.map((row) => {
    const path = data.files[row.file].path;
    return `<li><a href="${peekHref(row.file)}" data-act="peek" data-fk="story-file-${esc(x.id)}-${row.file}">${esc(path).replaceAll('/', '/<wbr>')}</a><span>${fileRange(row)}</span></li>`;
  }).join('')}</ul>`;
}
// ---------- the management summary ----------
// One page, read top to bottom, goals first. Plain is the fifteen-second story: the title, why
// the change exists, one primary action with one short note, then each goal's Before and Now,
// any problem outside the goals, what it does not do (folded), the routine edits in one line and
// who wrote it. Nothing about parts, sizes or severities: a goal's problems wait on the goal's
// own page, the system's parts on the Architecture tab. Code adds the source line, the four fact
// cards, each goal's files and proof, all problems ranked, the whole-change picture and where the
// change lands with its size meters.
// The change meter, status chip and kinds bar are shared with Architecture (app.js).
const sumSep = '<span class="sum-sep" aria-hidden="true">·</span>';
// Live problems that belong to no numbered goal: a routine edit's, or one outside every goal.
const sumLooseProblems = (live) => live.filter((f) => !intentById(f.intent)?.number);
// A goal's number as a badge that still reads "goal 2" to a screen reader.
const sumBadge = (n, word = 'goal') => `<span class="visually-hidden">${word} </span><span class="intent-no">${n}</span>`;
function sumFactsHtml(facts, steps) {
  const { size, goals, problems, checked } = facts;
  const tile = (key, label, value, body, link = '', css = '') => {
    const inner = `<span class="sum-fact-label">${label}</span>${value ? `<span class="sum-fact-value">${value}</span>` : ''}${body}`;
    return `<li class="sum-fact sum-fact-${key}${css}">${link ? `<a class="sum-fact-box" ${link} data-fk="fact-${key}">${inner}</a>` : `<div class="sum-fact-box">${inner}</div>`}</li>`;
  };
  // Code's four fact cards: the file kinds under the size, the second agent under Tested.
  const kinds = size.kinds.length ? `${size.kinds.length > 1 ? kindsBarHtml(size.kinds) : ''}
    <span class="sum-fact-note sum-list">${size.kinds.map((k) => `<span class="sum-kind"><span class="sum-dot kind-${k.kind}" aria-hidden="true"></span>${formatNumber(k.files)} ${k.label}</span>`).join('')}</span>` : '';
  const sizeTile = tile('size', 'Size', sumCount(size.files, 'file'),
    `<span class="sum-fact-text">${linesDelta(size.additions, size.deletions)}<span aria-hidden="true"> lines</span></span>${kinds}`, `href="${href('map')}"`);
  const goalsTile = tile('goals', 'Goals', goals.count ? sumCount(goals.count, 'goal') : 'Housekeeping',
    goals.count && goals.housekeeping ? '<span class="sum-fact-text">plus housekeeping (routine edits)</span>' : '');
  const severities = problems.severities.map(({ severity, count }) => `<span class="sum-kind"><span class="sum-dot sum-sev-${severity}" aria-hidden="true"></span>${formatNumber(count)} ${severity}</span>`).join('');
  const dismissed = data.findings.length - problems.count;
  const problemsTile = tile('problems', 'Problems found', problems.count ? sumCount(problems.count, 'problem') : 'None',
    `<span class="sum-fact-text${problems.count ? ' sum-list' : ''}">${problems.count ? severities : dismissed ? `You dismissed ${dismissed === data.findings.length && dismissed > 1 ? 'all ' : ''}${sumCount(dismissed, 'problem')}` : 'The agent reported no problems'}</span>`,
    problems.count ? `href="${href('summary', null, 'summary-problems')}"` : '', problems.loud ? ' is-loud' : '');
  const words = sumTestedWords(checked);
  const reader = `<span class="sum-fact-note">${esc(checked.reader)}</span>`;
  const tested = words
    ? `<span class="sum-fact-text">${words.text}</span>${words.partly ? `<span class="sum-fact-sub">${words.partly}</span>` : ''}${reader}`
    : `<span class="sum-fact-text sum-fact-only">${esc(checked.reader)}</span>`;
  const checkedTile = tile('checked', words ? 'Tested' : 'Checked', words ? words.value : '', tested);
  return `<ul class="sum-facts" aria-label="At a glance">${sizeTile}${goalsTile}${problemsTile}${checkedTile}</ul>`;
}

// A goal's live problems as one quiet pill, toned by the worst of them, and saying so in words
// when one is high: "2 problems", "1 high problem", "3 problems · 1 high".
function sumProblemPill(problems) {
  if (!problems.length) return '';
  const worst = SUM_SEVERITIES.find((sev) => problems.some((f) => f.severity === sev));
  const high = problems.filter((f) => f.severity === 'high').length;
  const text = !high ? sumCount(problems.length, 'problem') : high === problems.length ? sumCount(problems.length, 'high problem')
    : `${sumCount(problems.length, 'problem')} ${sumSep} ${formatNumber(high)} high`;
  return `<span class="sum-goal-problems tone-${worst}" title="${esc(sumSeverities(problems).map(({ severity, count }) => `${formatNumber(count)} ${severity}`).join(', '))}">${text}</span>`;
}
function sumGoalCard(x, steps, { quick = false } = {}) {
  const read = goalHref(x.id);
  const problems = typeof goalProblemList === 'function' ? goalProblemList(x).open : liveFindings(x);
  const compare = `<dl class="sum-compare"><div><dt>Before</dt><dd>${wordText(x.before)}</dd></div><div><dt>Now</dt><dd>${wordText(x.after)}</dd></div></dl>`;
  const current = ui.route.goal === x.id;
  // Once the reviewer has decided something on the goal, a quiet tag says what; untouched rows stay as they were.
  const ownStep = goalOwnStep(x.id);
  const own = ownStep && (ownStep.kind !== 'housekeeping' || x.housekeeping) ? steps.find(step => step.id === ownStep.id) : null;
  const tags = (own && decisionTag(own)) || roundGoalTag(x.id, data.delta, own ? review : {}, own?.id);
  // A small change's only goal also goes straight to its code: the whole change is a few files.
  const code = quick && x.files?.length ? goalHref(x.id, 'code') : null;
  const inspect = code ? `<a class="link sum-code-link" href="${code}" data-fk="sum-code-${esc(x.id)}" aria-label="${esc(`Inspect the code (${sumCount(x.files.length, 'file')}): opens this goal’s code`)}">Inspect code <span aria-hidden="true">→</span></a>` : '';
  if (isPlain()) {
    // One card per goal: its title, Before and Now, and how many problems wait on its page. The
    // whole card opens the goal (sumCardClick); its title is the link for the keyboard. A goal
    // with nothing Plain can show (no cases, captures or problems: only its changes) opens its
    // code, and says so, as the routine edits do.
    const inCode = read ? null : goalHref(x.id, 'code');
    const to = read ?? inCode;
    const name = to ? `<a class="sum-goal-link" href="${to}" data-fk="sum-goal-${esc(x.id)}">${wordText(x.title)}</a>` : `<span>${wordText(x.title)}</span>`;
    const go = inCode ? '<span class="sum-goal-go is-code"><span class="visually-hidden">opens </span>in the code <span aria-hidden="true">→</span></span>'
      : read ? '<span class="sum-goal-go" aria-hidden="true">→</span>' : '';
    const title = `<h3 class="sum-goal-title">${sumBadge(x.number)}${name}${tags}${sumProblemPill(problems)}${go}</h3>`;
    const links = inspect && !inCode ? `<p class="sum-goal-links">${inspect}</p>` : '';
    return `<li class="sum-goal is-card${to ? ' is-link' : ''}${current ? ' is-current' : ''}"${current ? ' aria-current="true"' : ''}>${title}${compare}${links}</li>`;
  }
  const stops = x.behaviour.map((r) => stopById(r.seen)), show = stopById(x.show);
  const shape = x.picture?.type === 'shape' ? shapeHtml(x.picture, { changesOnly: true }) : '';
  const picture = shape ? null : storyboardPicture(stops, x.picture, data.media, { show });
  const flags = problems.map((problem) => `<p class="story-problem"><a href="${findingHref(problem)}">${authored(problem.title, 'Read the problem', { links: false })}</a></p>`).join('');
  const visual = picture?.kind === 'trace' ? `<div data-demo-stop="${esc(picture.stop.id)}" data-compact></div>` : picturePanel(picture, 6);
  const links = `<p class="sum-goal-links">${read ? `<a class="link story-goal-link" href="${read}">Read this goal →</a>` : ''}${inspect}<a class="link sum-map-link" href="${href('map', null, null, { goal: x.id })}">Show on the map</a></p>`;
  const home = sumGoalHome(x, data);
  const where = home.names.length ? `<span class="sum-where">Mostly in ${esc(sumList(home.names))}</span>` : '';
  const heat = problems.length ? `<span class="sum-heat">${sumCount(problems.length, 'problem')}</span>` : '';
  const meta = (items) => `<p class="sum-goal-meta">${items.filter(Boolean).map((item, i) => `<span class="sum-meta-item">${i ? sumSep : ''}${item}</span>`).join('')}</p>`;
  const title = `<h3 class="sum-goal-title">${sumBadge(x.number)}<span>${wordText(x.title)}</span>${tags}</h3>`;
  const body = `<div class="goal-preview">${overviewFiles(x)}${flags ? `<div>${flags}</div>` : ''}${shape}${visual ? detailsHtml(`story-proof-${x.id}`, 'Goal proof', visual) : ''}${links}</div>`;
  const more = detailsHtml(`story-${x.id}`, 'Details', body, 'sum-goal-more', { initial: current });
  return `<li class="sum-goal${current ? ' is-current' : ''}"${current ? ' aria-current="true"' : ''}>
    ${title}${compare}${meta([where, sumCount(x.files.length, 'file'), linesDelta(x.additions, x.deletions), heat])}${more}</li>`;
}

// A card (a Plain goal card, a problem on its goal's page) opens on a click anywhere in it, its
// text included; a press that moved (a drag selecting text) or a click on a link or button
// inside does not. The card's title link stays for the keyboard.
let sumRowPress = null;
function sumCardClick(event) {
  const card = event.target.closest?.('.sum-goal.is-card.is-link, [data-card]');
  const press = sumRowPress;
  sumRowPress = null;
  if (!card || event.button || event.detail > 1 || event.target.closest('a, button, input, textarea, summary')) return;
  if (event.detail && press?.moved) return;
  card.querySelector('.sum-goal-link, [data-card-link]')?.click();
}
document.addEventListener?.('pointerdown', (event) => { sumRowPress = { x: event.clientX, y: event.clientY }; });
document.addEventListener?.('pointerup', (event) => {
  if (sumRowPress) sumRowPress.moved = Math.hypot(event.clientX - sumRowPress.x, event.clientY - sumRowPress.y) > 4;
});
document.addEventListener?.('click', sumCardClick);

function sumRoutine(x) {
  const problems = typeof goalProblemList === 'function' ? goalProblemList(x).open : liveFindings(x);
  // Plain already lists the problems no numbered goal owns under Other problems: the routine
  // edits line does not count them again.
  const counted = isPlain() ? problems.filter((f) => !sumLooseProblems([f]).length) : problems;
  const heat = counted.length ? `<span class="sum-heat">${sumCount(counted.length, 'problem')}</span>` : '';
  if (isPlain()) {
    // The entire routine edits row opens the corresponding Code step.
    const code = goalHref(x.id, 'code');
    const inner = `<span class="sum-routine-label">Routine edits:</span> <span class="sum-routine-title">${wordText(x.title)}</span>${heat ? `<span class="sum-routine-meta"> ${sumSep} ${heat}</span>` : ''}`;
    return code
      ? `<p class="sum-routine is-line"><a class="sum-routine-row" href="${code}" data-fk="sum-routine-code" title="${esc(x.title)}">${inner}<span class="sum-routine-go"><span class="visually-hidden">opens </span>in the code <span aria-hidden="true">→</span></span></a></p>`
      : `<p class="sum-routine is-line"><span class="sum-routine-row" title="${esc(x.title)}">${inner}</span></p>`;
  }
  const meta = ` ${sumSep} ${sumCount(x.files.length, 'file')}${heat ? ` ${sumSep} ${heat}` : ''}`;
  const label = `<span class="sum-routine-label">Housekeeping:</span> ${wordText(x.title)}<span class="sum-routine-meta">${meta}</span>`;
  const read = goalHref(x.id);
  const flags = problems.map((problem) => `<p class="story-problem"><a href="${findingHref(problem)}">${authored(problem.title, 'Read the problem', { links: false })}</a></p>`).join('');
  const body = `<div class="goal-preview">${overviewFiles(x)}${flags ? `<div>${flags}</div>` : ''}${read ? `<p class="sum-goal-links"><a class="link story-goal-link" href="${read}">Read the housekeeping →</a></p>` : ''}</div>`;
  return detailsHtml(`story-${x.id}`, label, body, 'sum-routine overview-housekeeping');
}

// A problem as one ranked row: severity, title, decision, and the goal it belongs to.
function sumProblemRow(f) {
  const x = intentById(f.intent);
  const title = isPlain() ? wordText(plainFindingLabel(f)) : wordInlineUnlinked(findingLabel(f));
  const why = problemText(f);
  return `<li><a class="sum-problem" href="${findingHref(f)}" data-fk="sum-problem-${esc(f.id)}"${why ? ` title="${esc(why.replace(/[`*]/g, ''))}"` : ''}>${findingSeverity(f)}<span class="sum-problem-title">${title}${decisionTag(reviewStep(findingStepId(f.id))) || roundFindingTag(f.id, data.delta)}</span>${sumGoalName(x) ? `<span class="sum-problem-goal">${sumGoalName(x, houseName())}</span>` : ''}</a></li>`;
}
// Plain: the problems no numbered goal owns, so none is ever out of reach. Code: every live
// problem, disputed ones first and then by severity, below the goals instead of beside them.
function sumProblemsHtml(live) {
  if (isPlain()) {
    const loose = sumLooseProblems(live);
    if (!loose.length) return '';
    const heading = data.intents.some((x) => x.number) ? 'Other problems' : 'Problems';
    return `<section class="sum-section sum-loose" id="summary-problems" aria-labelledby="summary-problems-h"><h3 id="summary-problems-h" class="sum-loose-h">${heading} <span class="sum-subcount">${formatNumber(loose.length)}</span></h3><ul class="sum-problems">${loose.map(sumProblemRow).join('')}</ul></section>`;
  }
  if (!live.length) return '';
  // Every disputed problem first (a second agent doubts it), then the rest, each worst first.
  const disputedNow = (f) => verdictStatus(f) === 'disputed';
  const ranked = [...live.filter(disputedNow), ...live.filter((f) => !disputedNow(f))];
  const severities = sumSeverities(ranked).map(({ severity, count }) => `${formatNumber(count)} ${severity}`).join(', ');
  return `<section class="sum-section sum-all-problems" id="summary-problems" aria-labelledby="summary-problems-h"><header class="sum-section-head"><h2 id="summary-problems-h" class="sum-goals-h">All problems <span class="sum-subcount">${formatNumber(ranked.length)}</span></h2></header>
    <p class="sum-section-lead">${esc(severities)}</p><ul class="sum-problems">${ranked.map(sumProblemRow).join('')}</ul></section>`;
}

function sumPartsHtml() {
  const { changed, unchanged, largest } = sumParts(data, review.dismissed);
  if (!changed.length && !unchanged.length) return '';
  const start = elementById(data.start);
  const compact = sumIsCompact(data, review.dismissed);
  const layout = sumPartsLayout(changed.length, { small: compact.small, start: Boolean(start) });
  // Code only (Plain leaves the parts to Architecture): each part's goals, problems and size.
  const { cols, single, lead } = layout;
  const grid = (parts) => `<ul class="sum-part-grid${single ? ' is-single' : ''}" style="--cols: ${cols}">${parts.map((p) => tile(p)).join('')}</ul>`;
  const total = data.intents.filter((x) => x.number).length;
  // Only New and Removed earn a chip: when everything shown changed, "Changed" is noise.
  const tile = (p, goals = sumPartGoals(p.goals, total, p.housekeeping, houseName())) => `<li><a class="sum-part" href="${href('map', p.id)}" data-fk="part-${esc(p.id)}">
      <span class="sum-part-head"><span class="sum-part-name">${esc(p.name)}</span>${p.status === 'changed' ? '' : chipHtml(p.status)}</span>
      ${p.technology ? `<span class="sum-part-tech">${esc(p.technology)}</span>` : ''}
      ${meterHtml(p.additions, p.deletions, largest, { files: p.files, title: false, unit: ' lines' })}
      <span class="sum-part-foot">${goals ? `<span class="sum-all-goals">${goals}</span>` : ''}${p.problems ? `<span class="sum-heat">${sumCount(p.problems, 'problem')}</span>` : ''}</span>
    </a></li>`;
  const LIMIT = 8, rest = changed.slice(LIMIT);
  // One part is a single strip; more fill rows without a lonely last tile (sumPartsLayout).
  return `<section class="sum-section sum-parts" id="summary-parts" aria-labelledby="summary-parts-h">
    <header class="sum-section-head"><h2 id="summary-parts-h">Where the change lands</h2><a class="sum-head-link" href="${href('map')}" data-fk="sum-explore">${compact.small ? 'Open map' : 'Explore the architecture'} →</a></header>
    ${lead ? `<p class="sum-section-lead">${lead}</p>` : ''}
    ${changed.length ? grid(changed.slice(0, LIMIT)) : ''}
    ${rest.length ? detailsHtml('summary-parts', `Show ${rest.length} more ${rest.length === 1 ? 'part' : 'parts'}`, grid(rest), 'sum-more') : ''}
    ${unchanged.length ? `<p class="sum-unchanged">${sumCount(unchanged.length, 'part')} ${unchanged.length === 1 ? 'was' : 'were'} not changed: ${esc(sumList(unchanged))}</p>` : ''}
  </section>`;
}

function overviewHtml(steps, { peek = false } = {}) {
  const overall = tOverall(), goals = data.intents.filter((x) => !x.housekeeping);
  const housekeeping = data.intents.find((x) => x.housekeeping);
  const plain = isPlain(), depth = plain ? 'plain' : 'code';
  const live = liveFindings();
  // A small, single-goal change: its goal also links straight to the code.
  const compact = sumIsCompact(data, review.dismissed), quick = compact.singleGoal && data.files.length <= 4;
  const decisions = reviewDecisions(data, review, depth);
  // Plain counts the goals only once checking begins; the list itself shows how many there are.
  const goalCount = decisions.checked ? `${decisions.checked} of ${sumCount(decisions.goals, 'goal')} checked` : plain ? '' : sumCount(goals.length, 'goal');
  const problemList = sumProblemsHtml(live);
  const goalSection = goals.length || (housekeeping && !plain) || (plain && problemList) ? `<section class="sum-section sum-goals" id="summary-goals" aria-labelledby="summary-goals-h"><h2 id="summary-goals-h" class="sum-goals-h">What this change does${goals.length && goalCount ? ` <span class="sum-subcount">${goalCount}</span>` : ''}</h2>
        ${goals.length ? `<ol class="sum-goal-list">${goals.map((x) => sumGoalCard(x, steps, { quick })).join('')}</ol>` : ''}${housekeeping && !plain ? sumRoutine(housekeeping) : ''}${plain ? problemList : ''}</section>` : '';
  // What it does not do: one click away in Plain, open in Code.
  const limitList = `<ul>${data.limits.map((l) => `<li>${wordText(l)}</li>`).join('')}</ul>`;
  const limits = !data.limits.length ? '' : plain
    ? `<section class="sum-section sum-limits is-folded" aria-label="What it does not do">${detailsHtml('summary-limits', `What it does not do (${formatNumber(data.limits.length)})`, limitList, 'sum-limits-fold')}</section>`
    : `<section class="sum-section sum-limits" aria-labelledby="summary-limits-h"><h2 id="summary-limits-h">What it does not do</h2>${limitList}</section>`;
  const why = data.why.trim(), lead = sentences(why).slice(0, 2).join(' ') || data.whyLead || '';
  const tail = why.replace(/\s+/g, ' ').slice(lead.replace(/\s+/g, ' ').length).trim();
  const source = plain ? [] : sumSource(data.meta);
  const changePicture = !plain && data.picture ? `<figure class="overview-picture sum-picture"><figcaption>${wordText(data.picture.caption)}</figcaption>${data.picture.type === 'shape' ? shapeHtml(data.picture, { caption: false }) : diagramHtml(data.picture)}</figure>` : '';
  // The page's one primary action, with what awaits beside it, goals first.
  const essential = steps.filter(essentialStep);
  const goalSteps = essential.filter((s) => s.kind === 'behaviour'), owners = new Set(goalSteps.map((s) => s.intent));
  const problemSteps = essential.filter((s) => s.kind === 'finding');
  const awaits = sumStartNote({ goals: goalSteps.length, problems: problemSteps.filter((s) => owners.has(s.intent)).length,
    others: problemSteps.filter((s) => !owners.has(s.intent)).length, rest: steps.length - essential.length });
  // It follows the reader's progress: start, continue at the first unread step, then finish.
  // Plain says what awaits in a few words: the goals and the problems to check.
  const facts = summaryFacts(data, review.dismissed);
  const plainNote = sumPlainNote({ goals: goals.length, problems: facts.problems.count, high: facts.problems.severities.find((s) => s.severity === 'high')?.count ?? 0, housekeeping: Boolean(housekeeping) });
  const action = sumStartAction(steps, review.visited, { finished: Boolean(review.finishedAt), awaits: plain ? plainNote : awaits });
  // A review under way still names its high problems while any is open: "4 of 7 steps left · 1 high problem".
  const high = facts.problems.severities.find((sev) => sev.severity === 'high')?.count ?? 0;
  if (action?.label === 'Continue the review' && high) action.note = `${action.note.replace(/\.$/, '')} · ${sumCount(high, 'high problem')}`;
  const primary = !action ? '' : action.finish
    ? `<button type="button" class="btn primary" data-act="finish-open" data-fk="start-review">${esc(action.label)}</button>`
    : `<a class="btn primary" href="${stepHref(action.step)}" data-fk="start-review">${esc(action.label)} →</a>`;
  const explore = plain || compact.small ? '' : `<a class="btn" href="${href('map')}" data-fk="start-arch">Explore the architecture</a>`;
  const startRow = primary || explore ? `<div class="sum-start">${primary}${explore}${action?.note ? `<p class="sum-start-note">${esc(action.note)}</p>` : ''}</div>` : '';
  const roundLinks = {
    files: href('contents', 'files'), resolved: stepHref(null, 'round-resolved'),
    goal: id => goalHref(id) ?? goalHref(id, 'code'),
    finding: id => findingById(id) && findingHref(findingById(id)),
  };
  const byline = `A coding agent wrote this change and this explanation of it. ${secondReaderStatus(data.secondReading, data.findings)}`;
  const context = `<p class="review-byline">${byline}</p>${commentButton(overall, 'Comment on the change')}`;
  // Plain: the routine edits as one quiet line, then who wrote it and the comment, in the open.
  const routine = plain && housekeeping ? sumRoutine(housekeeping) : '';
  const foot = plain ? `<div class="sum-foot-line"><p class="review-byline">${byline}</p>${commentButton(overall, 'Comment on the change')}</div>` : detailsHtml('byline', 'Who wrote and checked this', context);
  return `<div class="storyboard summary${plain ? ' is-plain' : ''}${peek ? ' overview-peek' : ''}">
    <header class="sum-hero">${plain ? '' : `<p class="sum-eyebrow"><span>Change summary</span>${sumSep}<span class="sum-byline">written and explained by a coding agent</span>${source.map((s) => `${sumSep}<span class="sum-source">${esc(s)}</span>`).join('')}</p>`}
      <h1 tabindex="-1">${wordText(data.meta.title)}</h1><p class="overview-why">${authoredProse(lead)}</p>
      ${tail ? detailsHtml('summary-more', `More (${plural(sentences(tail).length, 'sentence')})`, `<p class="overview-why">${authoredProse(tail)}</p>`) : ''}
      ${startRow}
    </header>${roundBannerHtml(data.delta, review, roundLinks)}
    ${plain ? '' : sumFactsHtml(facts, steps)}
    <div class="sum-body">
      ${goalSection}
      ${plain ? '' : problemList}
      ${limits}
      ${routine}
    </div>
    ${changePicture}
    ${plain ? '' : sumPartsHtml()}
    <footer class="sum-foot">
      ${foot}${thread(overall.key)}
      <div data-word-list data-overview-words></div>
    </footer>${plain ? (data.problems.errors.length ? '<p class="sum-incomplete">This explanation is incomplete. Switch to Code to see what is missing.</p>' : '') : problemsHtml()}</div>`;
}
