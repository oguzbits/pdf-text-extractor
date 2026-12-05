import { spawn } from 'node:child_process';
import path from 'node:path';

const binDir = path.resolve('node_modules/.bin');
const api = spawn(path.join(binDir, 'tsx'), ['watch', 'src/server/index.ts'], { stdio: 'inherit' });
const web = spawn(path.join(binDir, 'vite'), [], { stdio: 'inherit' });

let shuttingDown = false;

function stopChildren(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  if (api.exitCode === null) api.kill(signal);
  if (web.exitCode === null) web.kill(signal);
}

// In an interactive terminal, Ctrl+C delivers SIGINT directly to every process in the group.
// Wait for children instead of double-signaling tsx watch (which triggers "Force killing...").
process.once('SIGINT', () => {
  shuttingDown = true;
  const fallback = setTimeout(() => {
    if (api.exitCode === null) api.kill('SIGTERM');
    if (web.exitCode === null) web.kill('SIGTERM');
  }, 500);
  fallback.unref();
});

process.once('SIGTERM', () => stopChildren('SIGTERM'));

let remaining = 2;
const onChildExit = (code) => {
  remaining -= 1;
  if (!shuttingDown) {
    stopChildren('SIGTERM');
    process.exitCode = code ?? 1;
  }
  if (remaining === 0) {
    process.exit(process.exitCode ?? 0);
  }
};

api.once('exit', onChildExit);
web.once('exit', onChildExit);
