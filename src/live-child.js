// The IPC pipe is a lease: if the CLI/review server dies, even without a signal
// handler running, this supervisor still kills the app's process group.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

process.once('message', ({ command, cwd, side, tree, dataDir }) => {
  const child = spawn('/bin/sh', ['-c', command], {
    cwd, detached: true, stdio: ['ignore', 'inherit', 'inherit'],
    // A stored live recipe can invoke an existing app that reads the old names.
    env: { ...process.env, PATCHTOUR_SIDE: side, PATCHTOUR_TREE: tree, CHANGEMAP_SIDE: side, CHANGEMAP_TREE: tree },
  });
  const kill = () => {
    if (child.pid) try { process.kill(-child.pid, 'SIGKILL'); } catch { /* group already gone */ }
  };
  process.once('exit', () => {
    kill();
    if (dataDir) {
      try {
        fs.rmSync(dataDir, { recursive: true, force: true });
        fs.rmdirSync(path.dirname(dataDir));
      } catch { /* the other side still has data, or the parent cleaned it up */ }
    }
  });
  process.once('disconnect', kill);
  if (!process.connected) kill();
  child.on('error', (err) => { console.error(err.message); process.exitCode = 1; });
  child.once('close', (code, signal) => {
    kill();
    console.error(`Command exited (${signal ?? code}).`);
    if (process.connected) process.disconnect();
    process.exitCode = code ?? 1;
  });
});
