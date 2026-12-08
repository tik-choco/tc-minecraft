// Host: check, start the user's server jar, optionally publish it through the MISTL tunnel,
// and stop it cleanly (world saved) on Ctrl+C.

import { formatCommand, javaArgs } from './commands.mjs';
import { formatReport, hostPreflight, turnNetworkOn } from './checks.mjs';
import { mistlArgs } from './mistl.mjs';
import { DEMO_PORT, EULA_URL } from './properties.mjs';

export const READY_RE = /\bDone \(\d/;

/** Suggest what to do when the server exits on its own. */
export function diagnoseServerExit(log) {
  const s = String(log ?? '');
  if (/agree to the EULA/i.test(s)) {
    return `The server needs the EULA. Read ${EULA_URL} and, only if you agree, set eula=true in eula.txt yourself.`;
  }
  if (/FAILED TO BIND TO PORT/i.test(s)) {
    return `Port ${DEMO_PORT} is in use. Stop the other program (for example another Minecraft server) and try again.`;
  }
  if (/UnsupportedClassVersionError|compiled by a more recent version of the Java Runtime/i.test(s)) {
    return 'Your Java is too old for this server jar. Install a newer Java runtime, or pass --java <path-to-java>.';
  }
  if (/Invalid or corrupt jarfile|Unable to access jarfile/i.test(s)) {
    return 'Java could not open the server jar. Download it again and check the --jar path.';
  }
  if (/OutOfMemoryError|Could not reserve enough space/i.test(s)) {
    return 'Java ran out of memory. Try a different --memory value (for example --memory 1G).';
  }
  return 'Check the server output above and logs/latest.log in the server folder.';
}

function hostGuide({ published }) {
  const lines = ['', `The server is ready on 127.0.0.1:${DEMO_PORT}. It is not reachable from your network directly.`];
  let n = 1;
  if (!published) {
    lines.push(
      `${n++}. To share it, run in another terminal (or restart with --publish):`,
      '     mistl network on        (wait until `mistl network status` shows state on)',
      '     mistl tunnel start',
      `     mistl tunnel serve ${DEMO_PORT}`,
      '     mistl tunnel room       (send the room privately to the friends you invite)',
    );
  }
  lines.push(
    `${n++}. Add every player, including yourself, to the whitelist by typing here:  whitelist add <player>`,
    `${n++}. When a friend connects, in another terminal:`,
    '     mistl tunnel status                    (see the connection requests)',
    '     mistl tunnel approve <id>              (add --remember to trust that device next time)',
    '     mistl tunnel deny <id>',
    `${n++}. You can play too: Minecraft > Multiplayer > Direct Connection > localhost`,
    'Stop: press Ctrl+C or type  stop  here. The world is saved before the server exits.',
    '',
  );
  return lines;
}

async function publish(opts, deps) {
  const run = (args) => deps.run(opts.mistlCmd, args, { timeoutMs: 30_000 });
  const show = (r) => {
    const out = r.error ? r.error.message : `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
    if (out) deps.print(out);
  };

  deps.print('Publishing the server through the MISTL tunnel (requested with --publish)...');
  const start = await run(mistlArgs.tunnelStart());
  if (start.error || start.code !== 0) {
    deps.print(`Note: \`${formatCommand('mistl', mistlArgs.tunnelStart())}\` did not succeed (it may already be running):`);
    show(start);
  }
  const serve = await run(mistlArgs.tunnelServe(DEMO_PORT));
  if (serve.error || serve.code !== 0) {
    deps.print(`Could not run \`${formatCommand('mistl', mistlArgs.tunnelServe(DEMO_PORT))}\`:`);
    show(serve);
    deps.print('The server keeps running. Check `mistl tunnel status` and publish it by hand.');
    return false;
  }
  const room = await run(mistlArgs.tunnelRoom());
  if (room.error || room.code !== 0) {
    deps.print('Published, but could not read the room. Run `mistl tunnel room` in another terminal.');
    show(room);
  } else {
    deps.print('Room (send it privately to the friends you invite; it is not saved anywhere):');
    deps.print(`  ${String(room.stdout).trim()}`);
  }
  return true;
}

export async function runHost(opts, deps) {
  deps.print('Checking before starting the server...');
  const pre = await hostPreflight(opts, deps);
  for (const line of formatReport(pre.items)) deps.print(line);
  if (!pre.ok) {
    deps.print('', 'Fix the items marked [FAIL] and run again. Nothing was started.');
    return 1;
  }

  if (opts.networkOn) {
    if (!(await turnNetworkOn(opts.mistlCmd, deps, opts.networkWait))) return 1;
  } else if (opts.publish && pre.networkState !== 'on') {
    deps.print('Note: the MISTL network is not on, so friends cannot reach you yet. Run `mistl network on` or add --network-on.');
  }

  const args = javaArgs({ jar: opts.jar, memory: opts.memory });
  deps.print('', `Starting: ${formatCommand(opts.javaCmd, args)}`, `(in ${opts.dir})`, '');
  return superviseServer(opts, args, deps);
}

function superviseServer(opts, args, deps) {
  return new Promise((resolve) => {
    const child = deps.spawnServer(opts.javaCmd, args, { cwd: opts.dir });
    let ready = false;
    let stopping = false;
    let finished = false;
    let published = false;
    let publishing = Promise.resolve();
    let stopTimer;
    const tail = [];

    const send = (text) => {
      try {
        if (child.stdin && !child.stdin.destroyed) child.stdin.write(text);
      } catch {
        // the server may already be gone
      }
    };
    child.stdin?.on?.('error', () => {});

    const onLine = (line) => {
      tail.push(line);
      if (tail.length > 80) tail.shift();
      if (!ready && READY_RE.test(line)) {
        ready = true;
        publishing = (async () => {
          if (opts.publish && !stopping) published = await publish(opts, deps);
          for (const l of hostGuide({ published })) deps.print(l);
        })();
      }
    };
    const lineReader = () => {
      const state = { rest: '' };
      state.feed = (chunk) => {
        const parts = (state.rest + chunk.toString()).split(/\r?\n/);
        state.rest = parts.pop();
        for (const p of parts) onLine(p);
      };
      return state;
    };
    const outLines = lineReader();
    const errLines = lineReader();
    child.stdout.on('data', (c) => {
      deps.write(c);
      outLines.feed(c);
    });
    child.stderr.on('data', (c) => {
      deps.writeErr(c);
      errLines.feed(c);
    });

    const forward = (d) => {
      if (!stopping) send(d);
    };
    deps.stdin?.on?.('data', forward);

    const stop = () => {
      if (finished) return;
      if (stopping) {
        deps.print('Still stopping. Waiting for the world to be saved...');
        return;
      }
      stopping = true;
      deps.print('', 'Stopping the server (sending "stop") and waiting for the world to be saved...');
      send('stop\n');
      stopTimer = setTimeout(() => {
        deps.print(`The server did not stop within ${Math.round(opts.stopTimeoutMs / 1000)} seconds. Asking it to terminate.`);
        child.kill('SIGTERM');
      }, opts.stopTimeoutMs);
    };
    const unregister = deps.onSignal(stop);

    const finish = async (code, message) => {
      if (finished) return;
      finished = true;
      clearTimeout(stopTimer);
      unregister();
      deps.stdin?.off?.('data', forward);
      deps.stdin?.pause?.();
      await publishing.catch(() => {});
      if (published) {
        const rm = mistlArgs.tunnelRemove(`tcp:${DEMO_PORT}`);
        const r = await deps.run(opts.mistlCmd, rm, { timeoutMs: 30_000 });
        deps.print(
          r.error || r.code !== 0
            ? `Could not remove the tunnel entry. Run \`${formatCommand('mistl', rm)}\` yourself.`
            : `Removed the tunnel entry (${formatCommand('mistl', rm)}).`,
        );
        deps.print('If you no longer need the tunnel at all, run `mistl tunnel stop`.');
      }
      if (message) deps.print(message);
      resolve(code);
    };

    child.on('error', (err) => {
      finish(1, `Could not start Java (${err.message}). Check --java and run \`npm run check\`.`);
    });
    child.on('exit', (code, signal) => {
      for (const r of [outLines, errLines]) if (r.rest) onLine(r.rest);
      const how = signal ?? `exit code ${code}`;
      if (code === 0 && (ready || stopping)) {
        finish(0, 'The server stopped normally.');
      } else if (stopping) {
        finish(1, `The server stopped (${how}). Check logs/latest.log in the server folder.`);
      } else {
        finish(1, `The server exited (${how}). ${diagnoseServerExit(tail.join('\n'))}`);
      }
    });
  });
}
