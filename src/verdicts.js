// Only the second-reader file supplies verdicts. Hash a fixed projection of the claim,
// not the map, so editing an unrelated summary or change note does not invalidate it.
import { createHash } from 'node:crypto';

export const VERDICTS = ['confirmed', 'disputed', 'unclear'];
export const findingRef = (id) => `finding:${id}`;
export const rowRef = (intent, index) => `row:${intent}/${index + 1}`;

function rowClaim({ when, before, after, tested, test, seen, finding, contradicted }) {
  return { when, before, after, tested, test, seen, finding, contradicted };
}

export function findingClaim(f, intents) {
  const { title, detail, impact, verified, severity, path, line, seen, diagram, intent, component, change } = f;
  const affected = intents.flatMap(g => g.behaviour.filter(row => row.finding === f.id).map(row => [g.id, rowClaim(row)]));
  return { title, detail, impact, verified, severity, path, line, seen, diagram, intent, component, change, affected };
}

export function claimsOf({ findings, intents }) {
  return new Map([
    ...findings.map(f => [findingRef(f.id), findingClaim(f, intents)]),
    ...intents.flatMap(x => x.behaviour.map((row, i) => [rowRef(x.id, i), rowClaim(row)])),
  ]);
}

export const claimHash = (claim) => createHash('sha256').update(JSON.stringify(claim)).digest('hex');

export function validVerdict(record) {
  return record && VERDICTS.includes(record.verdict)
    && typeof record.hash === 'string' && /^[a-f0-9]{64}$/.test(record.hash)
    && ['note', 'by', 'at'].every((key) => typeof record[key] === 'string' && record[key].trim());
}

const counts = (total = 0) => ({ total, confirmed: 0, disputed: 0, unclear: 0, stale: 0, unchecked: total });
export const emptySecondReading = () => ({ findings: counts(), rows: counts() });

export function applyVerdicts(analysis, records, warn, rounds = [], info = () => {}) {
  const claims = claimsOf(analysis);
  for (const ref of Object.keys(records)) {
    if (claims.has(ref)) continue;
    const resolved = ref.startsWith('finding:') && rounds.findLast(r => r.findings.some(f => findingRef(f.id) === ref));
    if (resolved) info(`verdicts.json ${ref}`, `finding resolved after round ${resolved.round}; its earlier verdict is no longer shown`);
    else warn(`verdicts.json ${ref}`, 'claim no longer exists; the verdict is not shown');
  }
  const add = (ref, target, tally) => {
    if (!Object.hasOwn(records, ref) || !validVerdict(records[ref])) return;
    const record = records[ref];
    const stale = record.hash !== claimHash(claims.get(ref));
    if (stale && ref.startsWith('finding:')) {
      const { title, detail, verified, severity, path, line, seen } = target;
      if (record.hash === claimHash({ title, detail, verified, severity, path, line, seen })) {
        target.earlierVerdict = { verdict: record.verdict, note: record.note, by: record.by, at: record.at };
        warn(`verdicts.json ${ref}`, 'The earlier check covered fewer details. Check the problem and the case it affects before recording a new reading.');
        return;
      }
    }
    target.verdict = { verdict: record.verdict, note: record.note, by: record.by, at: record.at, stale };
    tally[stale ? 'stale' : record.verdict]++;
    tally.unchecked--;
    if (stale) warn(`verdicts.json ${ref}`, 'stale: the claim changed after it was checked');
  };
  const findings = counts(analysis.findings.length);
  const rows = counts(analysis.intents.reduce((n, x) => n + x.behaviour.length, 0));
  for (const f of analysis.findings) add(findingRef(f.id), f, findings);
  for (const x of analysis.intents) x.behaviour.forEach((row, index) => add(rowRef(x.id, index), row, rows));
  return { findings, rows };
}
