#!/usr/bin/env node
/**
 * Runs the Socket.io sync server and the Next.js dev server together.
 * Cross-platform replacement for `a & b` (which runs sequentially on Windows cmd).
 * Ctrl+C stops both; if either exits, the other is stopped too.
 */
const { spawn } = require('child_process');
const os = require('os');

const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';

const procs = [
  { name: 'socket', color: '\x1b[35m', args: ['run', 'dev:socket'] },
  { name: 'next  ', color: '\x1b[36m', args: ['run', 'dev'] },
].map(({ name, color, args }) => {
  const child = spawn(npm, args, { stdio: ['inherit', 'pipe', 'pipe'], shell: isWin });
  const prefix = `${color}[${name}]\x1b[0m `;
  const pipe = (stream, out) =>
    stream.on('data', (buf) => {
      const text = buf.toString().replace(/\n(?!$)/g, `\n${prefix}`);
      out.write(prefix + text);
    });
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  return child;
});

// Phones on the same Wi-Fi: a hostname works better than the raw IP (YouTube blocks some
// songs on IP-address pages), so print <ip>.nip.io links that resolve to this machine.
setTimeout(() => {
  const ips = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
  if (!ips.length) return;
  console.log('\n\x1b[32m📱 Open on your phone (same Wi-Fi):\x1b[0m');
  for (const ip of ips) console.log(`   http://${ip.replace(/\./g, '-')}.nip.io:3000`);
  console.log('   (If your Windows firewall asks, allow Node.js on private networks.)\n');
}, 4000);

let shuttingDown = false;
function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const p of procs) {
    if (p.exitCode === null) {
      if (isWin) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
      else p.kill('SIGTERM');
    }
  }
  setTimeout(() => process.exit(code), 300);
}

for (const p of procs) p.on('exit', (code) => shutdown(code ?? 0));
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
// If our own output pipe closes (terminal gone), stop the children instead of orphaning them.
process.stdout.on('error', () => shutdown(0));
