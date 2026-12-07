// Reading and checking Minecraft's server.properties / eula.txt.
// Only the small subset of the Java .properties format that Minecraft writes is supported.

export const DEMO_PORT = 25565;

export const SAFE_SETTINGS = Object.freeze({
  'server-ip': '127.0.0.1',
  'server-port': String(DEMO_PORT),
  'online-mode': 'true',
  'white-list': 'true',
  'enforce-whitelist': 'true',
});

export const EULA_URL = 'https://aka.ms/MinecraftEULA';

/** Parse .properties text into a Map. Later keys override earlier ones. */
export function parseProperties(text) {
  const map = new Map();
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/^[\s﻿]+/, '');
    if (line === '' || line.startsWith('#') || line.startsWith('!')) continue;
    let key = '';
    let i = 0;
    for (; i < line.length; i++) {
      const c = line[i];
      if (c === '\\' && i + 1 < line.length) {
        key += line[++i];
        continue;
      }
      if (c === '=' || c === ':' || c === ' ' || c === '\t') break;
      key += c;
    }
    const value = line
      .slice(i)
      .replace(/^[ \t]*[=:]?[ \t]*/, '')
      .replace(/\\(.)/g, '$1');
    map.set(key, value);
  }
  return map;
}

/**
 * Check server.properties for settings that would expose the server or weaken login checks.
 * Returns a list of findings: { level: 'error' | 'warn', key, message, fix }.
 */
export function checkServerProperties(props) {
  const findings = [];
  const add = (level, key, message) =>
    findings.push({ level, key, message, fix: `${key}=${SAFE_SETTINGS[key]}` });

  const ip = props.get('server-ip');
  if (ip === undefined || ip === '') {
    add('error', 'server-ip', 'server-ip is empty, so the server would listen on every network interface (LAN / internet).');
  } else if (ip !== '127.0.0.1') {
    add('error', 'server-ip', `server-ip is ${JSON.stringify(ip)}. Only 127.0.0.1 keeps the server off your LAN and the internet.`);
  }

  // Minecraft treats anything other than "true" as false; a missing key defaults to true.
  const online = props.get('online-mode');
  if (online !== undefined && online.trim().toLowerCase() !== 'true') {
    add('error', 'online-mode', 'online-mode is not true, so player accounts would not be verified.');
  }

  const port = props.get('server-port');
  if (port !== undefined && port.trim() !== String(DEMO_PORT)) {
    add('error', 'server-port', `server-port is ${JSON.stringify(port)}. This demo uses ${DEMO_PORT}.`);
  }

  for (const key of ['white-list', 'enforce-whitelist']) {
    const v = props.get(key);
    if (v === undefined || v.trim().toLowerCase() !== 'true') {
      add('warn', key, `${key} is not true, so anyone who reaches the server could join.`);
    }
  }
  return findings;
}

/** @returns {'missing' | 'accepted' | 'not-accepted'} */
export function eulaStatus(text) {
  if (text === null || text === undefined) return 'missing';
  const v = parseProperties(text).get('eula');
  return v !== undefined && v.trim().toLowerCase() === 'true' ? 'accepted' : 'not-accepted';
}
