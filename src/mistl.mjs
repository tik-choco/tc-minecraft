// The only place in this repository that knows the MISTL CLI: its arguments and its output.
// The start helpers run these arguments with the general runner in system.mjs, because they
// show MISTL's output to the user. The measurement uses runMistl below, which discards it.
//
// MISTL is used as an external command through its public CLI (`mistl network ...`,
// `mistl tunnel ...`). Nothing here reads MISTL's source, internal files or APIs,
// and nothing here knows about Minecraft: callers pass plain port numbers.
//
// Every builder returns a fresh argv array. Arguments are never joined into a
// shell string, and the command is always started with shell: false.

import { spawn } from 'node:child_process';

export class MistlArgError extends Error {}

function port(value, name) {
  const s = String(value ?? '').trim();
  const n = Number(s);
  if (!/^\d{1,5}$/.test(s) || n < 1 || n > 65535) {
    throw new MistlArgError(`${name} must be a number from 1 to 65535`);
  }
  return n;
}

// Rooms, request IDs and entry names are passed as one argv entry each.
// Reject values that could be read as an option or that contain spaces or control characters.
function token(value, name) {
  const s = String(value ?? '').trim();
  if (s === '') throw new MistlArgError(`${name} is empty`);
  if (s.startsWith('-')) throw new MistlArgError(`${name} must not start with "-"`);
  if (s.length > 1024 || /[\s\u0000-\u001f\u007f]/.test(s)) {
    throw new MistlArgError(`${name} contains characters that are not allowed`);
  }
  return s;
}

export const mistlArgs = {
  networkOn: () => ['network', 'on'],
  networkOff: () => ['network', 'off'],
  networkStatus: () => ['network', 'status'],
  tunnelStart: () => ['tunnel', 'start'],
  tunnelStop: () => ['tunnel', 'stop'],
  tunnelRoom: () => ['tunnel', 'room'],
  tunnelStatus: () => ['tunnel', 'status'],
  tunnelList: () => ['tunnel', 'ls'],
  tunnelServe: (servePort) => ['tunnel', 'serve', String(port(servePort, 'port'))],
  tunnelConnect: (room, localPort, remotePort) => [
    'tunnel',
    'connect',
    token(room, 'room'),
    `${port(localPort, 'local port')}:${port(remotePort, 'remote port')}`,
  ],
  tunnelApprove: (id, { remember = false } = {}) => [
    'tunnel',
    'approve',
    token(id, 'request id'),
    ...(remember ? ['--remember'] : []),
  ],
  tunnelDeny: (id) => ['tunnel', 'deny', token(id, 'request id')],
  tunnelTrustRevoke: (id) => ['tunnel', 'trust', '--revoke', token(id, 'id')],
  tunnelRemove: (entry) => ['tunnel', 'rm', token(entry, 'entry')],
};

/**
 * Read the network state from `mistl network status` output.
 * Accepts JSON ({"state":"on"}) or text such as "state: on".
 * @returns {'on' | 'off' | 'unknown'}
 */
export function parseNetworkState(text) {
  const s = String(text ?? '');
  try {
    const obj = JSON.parse(s);
    if (obj && typeof obj.state === 'string') return normalizeState(obj.state);
  } catch {
    // not JSON
  }
  const m = s.match(/\bstate\b["']?\s*[:=]\s*["']?([A-Za-z_-]+)/i);
  return m ? normalizeState(m[1]) : 'unknown';
}

function normalizeState(v) {
  const s = v.toLowerCase();
  if (s === 'on') return 'on';
  if (s === 'off') return 'off';
  return 'unknown';
}

/**
 * Run `mistl <args>`. Never throws and never returns MISTL's output: it can contain
 * rooms, Node IDs or DIDs, which must not end up in reports.
 *
 * @returns {Promise<{code: number|null, timedOut: boolean, error: string|null}>}
 */
export function runMistl(args, { bin = 'mistl', timeoutMs = 30000, spawnImpl = spawn } = {}) {
  if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) {
    throw new MistlArgError('args must be an array of strings');
  }
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnImpl(bin, args, { shell: false, windowsHide: true, stdio: 'ignore' });
    } catch (e) {
      resolve({ code: null, timedOut: false, error: e?.code === 'ENOENT' ? 'not_found' : 'spawn_failed' });
      return;
    }
    let timedOut = false;
    let settled = false;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // ignore
      }
      settle({ code: null, timedOut: true, error: 'timeout' });
    }, timeoutMs);
    child.on('error', (e) => settle({ code: null, timedOut, error: e?.code === 'ENOENT' ? 'not_found' : 'spawn_failed' }));
    child.on('close', (code) => settle({ code, timedOut, error: code === 0 ? null : 'exit_nonzero' }));
  });
}
