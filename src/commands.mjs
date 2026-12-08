// Java arguments and text for messages. Commands for mistl are in mistl.mjs.

import { DEMO_PORT } from './properties.mjs';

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
