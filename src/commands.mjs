// Argument arrays for java and mistl. Every function returns a fresh array;
// nothing here is ever joined into a shell command.

import { DEMO_PORT } from './properties.mjs';
import { parsePort, validateRoom } from './validate.mjs';

export const mistl = {
  networkOn: () => ['network', 'on'],
  networkStatus: () => ['network', 'status'],
  tunnelStart: () => ['tunnel', 'start'],
  tunnelRoom: () => ['tunnel', 'room'],
  tunnelServe: (port = DEMO_PORT) => ['tunnel', 'serve', String(parsePort(port))],
  tunnelConnect: (room, localPort = DEMO_PORT, remotePort = DEMO_PORT) => [
    'tunnel',
    'connect',
    validateRoom(room),
    `${parsePort(localPort, 'local port')}:${parsePort(remotePort, 'remote port')}`,
  ],
  tunnelRemove: (port = DEMO_PORT) => ['tunnel', 'rm', `tcp:${parsePort(port)}`],
  tunnelStop: () => ['tunnel', 'stop'],
  tunnelStatus: () => ['tunnel', 'status'],
  tunnelList: () => ['tunnel', 'ls'],
};

export function javaArgs({ jar, memory = '2G' }) {
  return [`-Xmx${memory}`, '-jar', jar, 'nogui'];
}

/** Address to type into Minecraft (Multiplayer > Direct Connection). */
export function minecraftAddress(localPort = DEMO_PORT) {
  return Number(localPort) === DEMO_PORT ? 'localhost' : `localhost:${localPort}`;
}

/** Human-readable command line, for messages only. */
export function formatCommand(cmd, args) {
  return [cmd, ...args].map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : JSON.stringify(a))).join(' ');
}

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
