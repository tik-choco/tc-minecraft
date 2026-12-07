// Command-line entry: check / init / host / join.

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { formatReport, hostPreflight } from './checks.mjs';
import { runHost } from './host.mjs';
import { runInit } from './init.mjs';
import { runJoin } from './join.mjs';
import { InputError, validateMemory } from './validate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TEMPLATE_PATH = join(ROOT, 'templates', 'server.properties');

const HELP = {
  main: `tc-minecraft: share an unmodified Minecraft Java Edition server through the MISTL TCP tunnel.
Unofficial. Not approved by or associated with Mojang or Microsoft.

Usage:
  npm run init  [-- --dir server]          create server/server.properties from the safe template
  npm run check [-- options]               check Java, mistl, the jar, eula.txt, server.properties, port 25565
  npm run host  [-- options]               check, start the server, show how to share it
  npm run join  [-- --room <room>]         connect to a host and show the address for Minecraft

Add --help after a command for details, for example: npm run host -- --help`,

  init: `npm run init -- [--dir <server folder>]

Creates <server folder>/server.properties from templates/server.properties
(server-ip=127.0.0.1, server-port=25565, online-mode=true, white-list=true, enforce-whitelist=true).
An existing server.properties is never overwritten; unsafe lines are listed for you to edit.

Options:
  --dir <path>   server folder (default: server)`,

  check: `npm run check -- [options]

Checks without changing anything: Java, mistl and the MISTL network state, the server jar,
eula.txt, server.properties (server-ip, online-mode, server-port, whitelist) and whether port 25565 is free.

Options:
  --dir <path>     server folder (default: server)
  --jar <path>     server jar (default: <dir>/server.jar)
  --java <path>    java command (default: java)
  --mistl <path>   mistl command (default: mistl)`,

  host: `npm run host -- [options]

Runs the checks, starts your server jar in the server folder and prints how to share it.
Type Minecraft console commands (for example: whitelist add <player>) in this terminal.
Ctrl+C sends "stop" to the server and waits until the world is saved.

Nothing is opened to other people unless you ask:
  --network-on     run \`mistl network on\` and wait until the state is on
  --publish        when the server is ready, run \`mistl tunnel start\`, \`mistl tunnel serve 25565\`
                   and show the room (\`mistl tunnel room\`); on exit run \`mistl tunnel rm tcp:25565\`
Approve or deny friends yourself with \`mistl tunnel approve <id>\` / \`mistl tunnel deny <id>\`.

Options:
  --dir <path>     server folder (default: server)
  --jar <path>     server jar (default: <dir>/server.jar)
  --memory <size>  Java max memory, e.g. 2G or 2048M (default: 2G)
  --java <path>    java command (default: java)
  --mistl <path>   mistl command (default: mistl)`,

  join: `npm run join -- [options]

Connects to the host's room with \`mistl tunnel connect <room> <local-port>:25565\`
and shows the address to type into Minecraft (localhost, or localhost:<local-port>).
Without --room you are asked to paste it, so it does not stay in your shell history.
The room is never written to a file.

Options:
  --room <room>          room from the host
  --local-port <port>    port on this computer (default: 25565; use 25566 if 25565 is in use)
  --network-on           run \`mistl network on\` first and wait until the state is on
  --mistl <path>         mistl command (default: mistl)`,
};

const OPTIONS = {
  init: { dir: { type: 'string' } },
  check: {
    dir: { type: 'string' },
    jar: { type: 'string' },
    java: { type: 'string' },
    mistl: { type: 'string' },
  },
  host: {
    dir: { type: 'string' },
    jar: { type: 'string' },
    memory: { type: 'string' },
    java: { type: 'string' },
    mistl: { type: 'string' },
    publish: { type: 'boolean' },
    'network-on': { type: 'boolean' },
  },
  join: {
    room: { type: 'string' },
    'local-port': { type: 'string' },
    mistl: { type: 'string' },
    'network-on': { type: 'boolean' },
  },
};

function serverPaths(values, cwd) {
  const dir = resolve(cwd, values.dir ?? 'server');
  const jar = values.jar ? resolve(cwd, values.jar) : join(dir, 'server.jar');
  return { dir, jar };
}

export async function main(argv, deps, { cwd = process.cwd() } = {}) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    deps.print(HELP.main);
    return 0;
  }
  if (!OPTIONS[command]) {
    deps.print(`Unknown command: ${command}`, '', HELP.main);
    return 1;
  }

  let values;
  try {
    ({ values } = parseArgs({
      args: rest,
      options: { ...OPTIONS[command], help: { type: 'boolean', short: 'h' } },
      strict: true,
      allowPositionals: false,
    }));
  } catch (e) {
    deps.print(e.message, `Run: npm run ${command} -- --help`);
    return 1;
  }
  if (values.help) {
    deps.print(HELP[command]);
    return 0;
  }

  const javaCmd = values.java ?? 'java';
  const mistlCmd = values.mistl ?? 'mistl';

  if (command === 'init') {
    return runInit({ dir: serverPaths(values, cwd).dir, templatePath: TEMPLATE_PATH }, deps);
  }

  if (command === 'check') {
    const { dir, jar } = serverPaths(values, cwd);
    const pre = await hostPreflight({ dir, jar, javaCmd, mistlCmd }, deps);
    for (const line of formatReport(pre.items)) deps.print(line);
    deps.print(
      '',
      pre.ok
        ? 'Ready. Start the server with `npm run host`.'
        : 'Not ready yet. Follow the -> lines for the items marked [FAIL], then run `npm run check` again.',
    );
    return 0;
  }

  if (command === 'host') {
    let memory;
    try {
      memory = validateMemory(values.memory ?? '2G');
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
      deps.print(e.message);
      return 1;
    }
    return runHost(
      {
        ...serverPaths(values, cwd),
        memory,
        javaCmd,
        mistlCmd,
        publish: Boolean(values.publish),
        networkOn: Boolean(values['network-on']),
        stopTimeoutMs: 120_000,
      },
      deps,
    );
  }

  return runJoin(
    {
      room: values.room,
      localPort: values['local-port'],
      mistlCmd,
      networkOn: Boolean(values['network-on']),
    },
    deps,
  );
}
