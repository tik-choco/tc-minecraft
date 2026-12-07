// Real implementations of the replaceable parts used by the commands.
// Tests pass fakes with the same shape instead.

import { spawn } from 'node:child_process';
import { readFileSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline/promises';

/** Run a command (no shell) and collect its output. Never throws. */
export function runCommand(cmd, args, { timeoutMs = 30_000, cwd } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      resolve({ code: null, stdout: '', stderr: '', error });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr, error });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

/** Start the Minecraft server with piped stdio so we can send "stop" on exit. */
export function spawnServer(cmd, args, { cwd }) {
  return spawn(cmd, args, {
    cwd,
    shell: false,
    stdio: ['pipe', 'pipe', 'pipe'],
    // On Linux/macOS keep Ctrl+C away from Java so that we can stop it cleanly with "stop".
    detached: process.platform !== 'win32',
  });
}

/** True if nothing is listening on 127.0.0.1:port. Briefly opens and closes a listener. */
export function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once('error', () => resolve(false));
    srv.listen({ host: '127.0.0.1', port, exclusive: true }, () => srv.close(() => resolve(true)));
  });
}

export function readText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

export function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Create a new file. Fails (returns false) if it already exists; never overwrites. */
export function createFile(path, content) {
  try {
    writeFileSync(path, content, { flag: 'wx' });
    return true;
  } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  }
}

export function makeDir(path) {
  mkdirSync(path, { recursive: true });
}

export function onSignal(handler) {
  const signals = ['SIGINT', 'SIGTERM', process.platform === 'win32' ? 'SIGBREAK' : 'SIGHUP'];
  for (const s of signals) process.on(s, handler);
  return () => {
    for (const s of signals) process.off(s, handler);
  };
}

export async function prompt(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

export function realDeps() {
  return {
    run: runCommand,
    spawnServer,
    isPortFree,
    readText,
    isFile,
    createFile,
    makeDir,
    onSignal,
    prompt,
    canPrompt: Boolean(process.stdin.isTTY),
    stdin: process.stdin,
    print: (...lines) => process.stdout.write(`${(lines.length ? lines : ['']).join('\n')}\n`),
    write: (chunk) => process.stdout.write(chunk),
    writeErr: (chunk) => process.stderr.write(chunk),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
  };
}
