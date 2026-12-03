import { SIDES } from './evidence.js';
import { claimHash } from './verdicts.js';

function imageClaim(image) {
  if (!image) return null;
  return [image.width, image.height, image.pixelHash ?? image.hash ?? image.file];
}

function captureClaim({ capturedAt, ...capture }, rawOutput) {
  if (capture.kind === 'run') {
    return SIDES.map(side => {
      if (!capture[side]) return null;
      const { exit, signal, missing, timedOut, cut, output } = capture[side];
      const outcome = [exit, signal, !!missing, !!timedOut];
      return rawOutput ? [...outcome, cut, output] : outcome;
    });
  }
  if (capture.kind === 'shots') {
    for (const side of SIDES) capture[side] = imageClaim(capture[side]);
  } else if (capture.kind === 'demo' && capture.frames !== 'text') {
    capture.steps = capture.steps.map(step => ({ ...step, before: imageClaim(step.before), after: imageClaim(step.after) }));
  }
  return capture;
}

// Match checks saved with the previous digest against the same capture before
// migrating them. That digest included the file metadata and the command.
function previousCaptureClaim({ capturedAt, ...capture }) {
  if (capture.kind === 'run') for (const side of SIDES) {
    if (!capture[side]) continue;
    const { ms, ...result } = capture[side];
    capture[side] = result;
  }
  const oldImage = (image, demo) => {
    if (!image) return image;
    const { pixelHash, ...old } = image;
    if (demo) delete old.hash;
    return old;
  };
  if (capture.kind === 'shots') for (const side of SIDES) capture[side] = oldImage(capture[side]);
  if (capture.kind === 'demo' && capture.frames !== 'text') capture.steps = capture.steps.map(step =>
    ({ ...step, before: oldImage(step.before, true), after: oldImage(step.after, true) }));
  return capture;
}

export function stopProofHashes(stops, media, format) {
  // Older versioned hashes can be verified when they used the raw transcript.
  const project = format === 'original' ? previousCaptureClaim : m => captureClaim(m, format === 'raw');
  const hashes = new Map(Object.values(media).map(m => [m.id, claimHash(project(m))]));
  return Object.fromEntries(stops.map(({ id, title, say, exhibit }) => [
    id, claimHash([title, say, exhibit, (exhibit.items ?? [exhibit.id]).map(key => hashes.get(key))]),
  ]));
}
