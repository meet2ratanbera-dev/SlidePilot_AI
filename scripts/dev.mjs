import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const apiProc = spawn(process.execPath, [resolve(root, 'server/index.js')], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
});

const viteBin = resolve(root, 'node_modules/vite/bin/vite.js');
const viteArgs = process.env.REMOTE_LAN_ENABLED === 'false' ? ['--host', '127.0.0.1'] : ['--host'];
const viteProc = spawn(process.execPath, [viteBin, ...viteArgs], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
});

function shutdown(signal) {
  apiProc.kill(signal);
  viteProc.kill(signal);
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

viteProc.on('exit', code => {
  apiProc.kill();
  process.exit(code ?? 0);
});
