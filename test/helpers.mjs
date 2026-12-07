// Fakes for the replaceable parts. No real Java, mistl, Minecraft, network or listening ports.

import { EventEmitter } from 'node:events';
import { join } from 'node:path';

export const SAFE_PROPS = [
  'server-ip=127.0.0.1',
  'server-port=25565',
  'online-mode=true',
  'white-list=true',
  'enforce-whitelist=true',
  '',
].join('\n');

const enoent = () => ({ code: null, stdout: '', stderr: '', error: Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }) });

/**
 * @param {object} o
 * @param {Record<string, object|'ENOENT'|Array<object>>} o.commands  key: "cmd arg arg", value: result or list of results
 * @param {Record<string, string>} o.files  path -> content
 * @param {number[]} o.busyPorts
 */
export function fakeDeps({ commands = {}, files = {}, busyPorts = [], promptAnswer, canPrompt = false } = {}) {
  const calls = [];
  const output = [];
  const raw = [];
  const created = {};
  const signalHandlers = new Set();
  let clock = 0;
  const deps = {
    calls,
    output,
    raw,
    created,
    files,
    text: () => output.join('\n'),
    run: async (cmd, args) => {
      const key = [cmd, ...args].join(' ');
      calls.push(key);
      let r = commands[key];
      if (Array.isArray(r)) r = r.length > 1 ? r.shift() : r[0];
      if (r === undefined) return enoent();
      if (r === 'ENOENT') return enoent();
      return { code: 0, stdout: '', stderr: '', ...r };
    },
    isPortFree: async (port) => !busyPorts.includes(port),
    readText: (p) => (p in files ? files[p] : null),
    isFile: (p) => p in files,
    createFile: (p, content) => {
      if (p in files) return false;
      files[p] = content;
      created[p] = content;
      return true;
    },
    makeDir: () => {},
    onSignal: (h) => {
      signalHandlers.add(h);
      return () => signalHandlers.delete(h);
    },
    signal: () => [...signalHandlers].forEach((h) => h()),
    signalHandlerCount: () => signalHandlers.size,
    prompt: async () => promptAnswer,
    canPrompt,
    stdin: null,
    print: (...lines) => output.push(...(lines.length ? lines : [''])),
    write: (c) => raw.push(String(c)),
    writeErr: (c) => raw.push(String(c)),
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
  };
  return deps;
}

/** A fake Minecraft server process. */
export function fakeServer() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.written = [];
  child.killed = [];
  child.stdin = Object.assign(new EventEmitter(), {
    destroyed: false,
    write: (d) => child.written.push(String(d)),
  });
  child.kill = (sig) => child.killed.push(sig);
  child.say = (line) => child.stdout.emit('data', Buffer.from(`${line}\n`));
  return child;
}

export function readyHostFiles(dir) {
  return {
    [join(dir, 'server.jar')]: 'jar',
    [join(dir, 'eula.txt')]: '#By changing the setting below to TRUE you are indicating your agreement\neula=true\n',
    [join(dir, 'server.properties')]: SAFE_PROPS,
  };
}

export const tick = () => new Promise((r) => setImmediate(r));
