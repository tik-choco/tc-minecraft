// Player: connect to the host's room through the MISTL tunnel and show the address for Minecraft.

import { minecraftAddress } from './commands.mjs';
import { checkMistl, turnNetworkOn } from './checks.mjs';
import { mistlArgs } from './mistl.mjs';
import { DEMO_PORT } from './properties.mjs';
import { InputError, parsePort, validateRoom } from './validate.mjs';

export function suggestPort(port) {
  return port < 65535 ? port + 1 : DEMO_PORT + 1;
}

export async function runJoin(opts, deps) {
  let room = opts.room;
  if (room === undefined) {
    if (!deps.canPrompt) {
      deps.print('No room given. Run `npm run join` in a terminal and paste the room when asked, or pass --room <room>.');
      return 1;
    }
    room = await deps.prompt('Paste the room from the host: ');
  }

  let localPort;
  try {
    room = validateRoom(room);
    localPort = parsePort(opts.localPort ?? DEMO_PORT, '--local-port');
  } catch (e) {
    if (e instanceof InputError) {
      deps.print(e.message);
      return 1;
    }
    throw e;
  }

  const m = await checkMistl(opts.mistlCmd, deps);
  if (!m.found) {
    deps.print(m.item.label, `-> ${m.item.next}`);
    return 1;
  }
  if (opts.networkOn) {
    if (!(await turnNetworkOn(opts.mistlCmd, deps, opts.networkWait))) return 1;
  } else if (m.state === 'off') {
    deps.print('The MISTL network is off. Run `mistl network on` yourself, or run again with --network-on.');
    return 1;
  } else if (m.state !== 'on') {
    deps.print('Note: could not read the MISTL network state. If connecting fails, check `mistl network status`.');
  }

  if (!(await deps.isPortFree(localPort))) {
    const alt = suggestPort(localPort);
    deps.print(
      `localhost:${localPort} is already in use on this computer (maybe your own Minecraft server).`,
      `-> Run again with --local-port ${alt} and connect Minecraft to localhost:${alt}.`,
    );
    return 1;
  }

  const args = mistlArgs.tunnelConnect(room, localPort, DEMO_PORT);
  deps.print(`Connecting through the MISTL tunnel (local port ${localPort} -> host port ${DEMO_PORT})...`);
  const r = await deps.run(opts.mistlCmd, args, { timeoutMs: 60_000 });
  const out = r.error ? r.error.message : `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (r.error || r.code !== 0 || r.timedOut) {
    deps.print('Could not connect.');
    if (out) deps.print(out);
    deps.print(
      'What to check:',
      '  - The room was copied exactly as the host sent it.',
      `  - The host's server is running and published (\`mistl tunnel serve ${DEMO_PORT}\`).`,
      '  - The host approved your request (`mistl tunnel approve <id>` on the host side).',
      '  - `mistl network status` shows state on and `mistl tunnel status` shows no errors.',
    );
    return 1;
  }
  if (out) deps.print(out);
  const address = minecraftAddress(localPort);
  deps.print(
    '',
    'Tunnel ready. If the host has not approved you yet, ask them to approve your request.',
    `In Minecraft Java Edition: Multiplayer > Direct Connection > Server Address:  ${address}`,
    'Your player name must be on the host\'s whitelist.',
    '',
    'When you are done: find the entry with `mistl tunnel ls`, remove it with `mistl tunnel rm <entry>`,',
    'and run `mistl tunnel stop` if you no longer need the tunnel.',
  );
  return 0;
}
