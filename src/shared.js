// Load the browser's plain-script review logic so server and page share one implementation.
import fs from 'node:fs';
import { claimHash } from './verdicts.js';

const source = fs.readFileSync(new URL('../app/shared.js', import.meta.url), 'utf8');
const api = new Function(`${source}\nreturn { applyReviewOp, finishClaim, finishDecisions, structureClaim, dismissalScope, snapshotFinish, finishedFeedback, pendingDelivery, markDelivered, formatFeedback, liveSteps, liveReviewQueue, outlineOf, reviewExcerptRange, summaryFindings, reviewSections, goalDisplayedChanges, termPattern, plainWordIssue, plainTermsWarning, traceCopyWarnings, restoreReview, stepDecision, reviewDecisions, changedAfterFinish, unpairedRun };`)();

const { finishClaim, finishDecisions } = api;
export const { applyReviewOp, structureClaim, dismissalScope, snapshotFinish, finishedFeedback, pendingDelivery, markDelivered, formatFeedback, liveSteps, liveReviewQueue, outlineOf, reviewExcerptRange, summaryFindings, reviewSections, goalDisplayedChanges, termPattern, plainWordIssue, plainTermsWarning, traceCopyWarnings, restoreReview, stepDecision, reviewDecisions, changedAfterFinish, unpairedRun } = api;

export const finishDigest = review => claimHash(finishClaim(finishDecisions(review)));
