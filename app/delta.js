// Round annotations use the same decision keys as the review queue.
function roundTag(label, tone = '') {
  return label ? `<span class="round-tag ${tone}">${esc(label)}</span>` : '';
}

function roundGoalKeys(id, stepId) {
  return stepId ? [stepId] : [`behaviour-${id}`, `code-${id}`];
}

function roundGoalTag(id, delta, review, stepId) {
  if (!delta) return '';
  if (delta.goalStatus[id] === 'uncompared') return roundTag(`Not compared with round ${delta.previousRound}`, 'round-recheck');
  const keys = roundGoalKeys(id, stepId);
  if (keys.some(k => review.recheck?.[k] === delta.round && !review.understood?.[k])) return roundTag(delta.goalStatus[id] === 'updated' ? `Changed in round ${delta.round}` : 'Please re-check', 'round-recheck');
  if (delta.goalStatus[id] === 'updated') return roundTag(`Updated in round ${delta.round}`);
  if (delta.goalStatus[id] === 'added') return roundTag(`New in round ${delta.round}`);
  return keys.some(k => review.understood?.[k]) ? roundTag('Unchanged', 'round-muted') : '';
}

function roundFindingTag(id, delta) {
  if (delta?.uncomparedFindings?.includes(id)) return roundTag(`Not compared with round ${delta.previousRound}`, 'round-recheck');
  if (delta?.changedFindings?.includes(id)) return roundTag(`Problem changed in round ${delta.round}`);
  if (delta?.findingStatus[id] === 'added') return roundTag(`New in round ${delta.round}`);
  return Object.hasOwn(delta?.earlierVerdicts ?? {}, id) ? roundTag('Check this wording', 'round-recheck') : '';
}

function roundFileTag(path, delta) {
  const status = delta?.fileStatus[path];
  return roundTag(status === 'uncompared' ? 'Could not be compared' : status === 'changed' ? 'Changed' : status === 'added' ? 'New' : '');
}

function roundStepTag(step, delta, review) {
  const pending = delta && step.merged && review.recheck?.[step.merged] === delta.round && !review.understood?.[step.merged];
  return step.finding ? roundFindingTag(step.finding, delta) : roundGoalTag(step.intent, delta, review, pending ? step.merged : step.id);
}

// `moved` says what a dismissal moved into a goal, or out of it when it was undone: a case, or
// only code. The note speaks of a goal and its cases, as the page does.
function roundRecheckHtml(step, delta, review, inQueue = true, moved = 'case') {
  if (review.finishedAt) return '';
  const scope = step && (review.scopeReason?.[step.id] || review.scopeReason?.[step.merged]);
  const goal = step?.kind !== 'code', what = moved === 'case' ? 'case' : 'code';
  const scopeNote = scope === 'added' ? 'Proof was added. Please check this step again.'
    : scope === 'unverified' ? 'The earlier proof could not be verified. Please check this step again.'
    : scope === 'proof' ? 'The proof changed. Please check this step again.'
    : scope === 'dismissed' ? (goal ? `This goal now includes ${what === 'case' ? 'a case' : 'code'} from a dismissed problem. Please check the goal again.`
      : 'This step now includes code from a dismissed problem. Please check it again.')
    : scope ? (goal ? `Restoring a dismissed problem moved its ${what} out of this goal. Please check the goal again.`
      : 'Restoring a dismissed problem moved its code out of this step. Please check it again.') : '';
  const problem = step?.kind === 'finding';
  const uncompared = problem ? delta?.uncomparedFindings?.includes(step.finding)
    : step && (step.groups ?? [step]).some(g => delta?.goalStatus[g.intent] === 'uncompared');
  const earlier = problem && Object.hasOwn(delta?.earlierVerdicts ?? {}, step.finding) && delta.earlierVerdicts[step.finding];
  if (uncompared || earlier) {
    const round = esc(delta.previousRound), noun = problem ? 'problem' : 'goal';
    const reason = uncompared ? `Round ${round} did not record enough detail to compare this ${noun}. ` : '';
    const judgment = { disputed: 'disagreed', confirmed: 'agreed', unclear: 'could not tell' }[earlier];
    const note = judgment ? `A second agent ${judgment} in an earlier round and has not checked the current wording. ` : '';
    const recheckDismissal = problem && review.recheck?.[step.id] === delta.round && !review.dismissed?.[step.finding];
    const checked = problem ? review.dismissed?.[step.finding] : checkedStep(step, review);
    const action = checked || (!inQueue && !problem) ? '' : recheckDismissal ? 'Check whether the earlier dismissal still fits this problem and its case.'
      : problem ? 'Check the problem and the case it affects.' : 'Check this goal again.';
    return `<p class="round-banner">${reason}${note}${inQueue && scopeNote || action}</p>`;
  }
  if (!inQueue && !problem) return '';
  if (scopeNote) return `<p class="round-banner">${scopeNote}</p>`;
  if (delta && step?.finding && review.recheck?.[step.id] === delta.round && !review.dismissed?.[step.finding]) {
    if (delta.changedFindings?.includes(step.finding)) return '<p class="round-banner">Please re-check the earlier dismissal. The problem changed.</p>';
    return '<p class="round-banner">Please re-check the earlier dismissal. Its earlier claim could not be verified.</p>';
  }
  if (step && delta && review.recheck?.[step.id] === delta.round && !review.understood?.[step.id] &&
    (step.groups ?? [step]).every(g => delta.goalStatus[g.intent] !== 'updated')) {
    return '<p class="round-banner">The earlier check could not be verified. Please re-check this goal.</p>';
  }
  const reason = step && (step.groups ?? [step]).map(g => delta?.goalReasons?.[g.intent]).find(Boolean);
  return delta && step && review.recheck?.[step.id] === delta.round && !review.understood?.[step.id]
    ? `<p class="round-banner">Changed since round ${esc(delta.previousRound)} — previously checked, please re-check.${reason ? ` ${esc(reason)}` : ''}</p>` : '';
}

function roundBannerHtml(delta, review, links = {}) {
  if (!delta) return '';
  const kept = (typeof queue === 'function' ? checkedGoals(queue(), review) : [])
    .map(step => step.intent).filter(id => delta.goals.unchanged.includes(id));
  const counts = [];
  function count(n, noun, action, attrs = '') {
    if (!n) return;
    const label = `${n} ${noun}${n === 1 ? '' : 's'} ${action}`;
    counts.push(attrs ? `<a ${attrs}>${label}</a>` : label);
  }
  for (const status of ['changed', 'added', 'removed']) {
    count(delta.files[status].length, 'file', status, links.files ? `href="${esc(links.files)}" data-act="round-files" data-fk="round-files-${status}"` : '');
  }
  for (const status of ['updated', 'added']) {
    const id = delta.goals[status][0];
    const to = id && links.goal?.(id);
    count(delta.goals[status].length, 'goal', status, to ? `href="${esc(to)}"` : '');
  }
  count(delta.findings.resolved.length, 'problem', 'resolved', links.resolved ? `href="${esc(links.resolved)}" data-act="round-resolved"` : '');
  const first = delta.findings.added.find(id => links.finding?.(id));
  count(delta.findings.added.length, 'problem', 'added', first ? `href="${esc(links.finding(first))}"` : '');
  count(delta.changedFindings?.length, 'problem', 'changed');
  count(delta.uncomparedFiles?.length, 'file', 'could not be compared');
  const uncompared = [];
  for (const [ids, noun, link] of [[delta.uncomparedGoals, 'goal', links.goal], [delta.uncomparedFindings, 'problem', links.finding]]) {
    if (!ids?.length) continue;
    const label = `${ids.length} ${noun}${ids.length === 1 ? '' : 's'}`, to = link?.(ids[0]);
    uncompared.push(to ? `<a href="${esc(to)}">${label}</a>` : label);
  }
  if (uncompared.length) counts.push(`${uncompared.join(' and ')} not compared with round ${esc(delta.previousRound)}`);
  const checked = kept.length && links.goal?.(kept[0]);
  count(kept.length, 'checked goal', 'unchanged', checked ? `href="${esc(checked)}"` : '');
  const resolved = delta.findings.resolved.map(f => esc(f.title)).join(' · ');
  const reverted = roundRevertedHtml(delta);
  return `<section class="round-banner"><strong>Round ${esc(delta.round)}</strong> <span>Updated since round ${esc(delta.previousRound)}: ${counts.join(' · ') || 'No changes'}</span>${resolved ? `<p id="round-resolved" tabindex="-1">Resolved since round ${esc(delta.previousRound)}: ${resolved}</p>` : ''}${reverted}</section>`;
}

// Files the previous round changed that are back to their original: named, not linked,
// so the banner stays one quiet line however many there are.
const REVERTED_NAMED = 3;
function roundRevertedPaths(delta) {
  const list = delta?.revertedFiles ?? delta?.removedFiles ?? delta?.files?.removed ?? [];
  return list.map(entry => typeof entry === 'string' ? entry : entry?.path).filter(Boolean);
}
function roundRevertedHtml(delta) {
  const paths = roundRevertedPaths(delta);
  if (!paths.length) return '';
  const named = paths.slice(0, REVERTED_NAMED).map(path => `<span class="round-reverted-path" title="${esc(path)}">${esc(path.split('/').pop())}</span>`).join(' · ');
  const more = paths.length > REVERTED_NAMED ? ` and ${paths.length - REVERTED_NAMED} more` : '';
  return `<p class="round-reverted">Reverted since round ${esc(delta.previousRound)}: ${named}${more}</p>`;
}

function roundRemovedFiles(delta) {
  if (!delta?.files.removed.length) return '';
  const paths = delta.files.removed.map(path => `<li>${esc(path)}</li>`).join('');
  return `<h3 class="optional-heading">Removed since round ${esc(delta.previousRound)}</h3><ul class="round-removed">${paths}</ul>`;
}

const ENRICH_LABELS = {
  captures: 'Recording screenshots and demos…',
  screenshots: 'Recording screenshots…',
  demos: 'Recording demos…',
  runs: 'Running verification commands…',
  'second-agent': 'Checking claims with a second agent…',
  verdicts: 'Checking claims with a second agent…',
  live: 'Preparing live preview…',
};

function enrichLabel(entry) {
  if (entry?.message) return entry.message;
  return ENRICH_LABELS[entry?.phase] ?? `Updating ${entry?.phase || 'review'}…`;
}

// `mapUpdating`: the server is between two valid review maps and still shows the last one.
function enrichBannerHtml(enriching, mapUpdating = false) {
  const entries = [...(Array.isArray(enriching) ? enriching : []), ...(mapUpdating ? [{ message: 'Updating review map…' }] : [])];
  if (!entries.length) return '';
  const items = entries.map((entry) => `<span class="enrich-item"><span class="enrich-dot" aria-hidden="true"></span>${esc(enrichLabel(entry))}</span>`).join('');
  return `<div class="enrich-bar" role="status" aria-live="polite"><span class="enrich-items">${items}</span><span class="enrich-note">Updates arrive live — you can read and comment now.</span></div>`;
}
