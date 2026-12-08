// Preflight checks and MISTL network helpers.

import { join } from 'node:path';
import { formatCommand } from './commands.mjs';
import { mistlArgs, parseNetworkState } from './mistl.mjs';
import { DEMO_PORT, EULA_URL, checkServerProperties, eulaStatus, parseProperties } from './properties.mjs';

export const MISTL_URL = 'https://github.com/tik-choco/mistl';
export const SERVER_DOWNLOAD_URL = 'https://www.minecraft.net/download/server';

function firstLine(text) {
  return String(text ?? '').trim().split(/\r?\n/)[0] ?? '';
}

function outputOf(r) {
  return `${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim();
}

/** Look for mistl and read the network state. Read-only. */
export async function checkMistl(mistlCmd, deps) {
  const r = await deps.run(mistlCmd, mistlArgs.networkStatus(), { timeoutMs: 15_000 });
  if (r.error) {
    return {
      found: false,
      state: 'unknown',
      item: {
        status: 'fail',
        label: `mistl was not found (${mistlCmd}).`,
        next: `Install MISTL (${MISTL_URL}) so that \`mistl\` runs in a terminal, or pass --mistl <path>.`,
      },
    };
  }
  const state = parseNetworkState(outputOf(r));
  if (state === 'on') return { found: true, state, item: { status: 'ok', label: 'MISTL network: on' } };
  return {
    found: true,
    state,
    item: {
      status: 'warn',
      label: `MISTL network: ${state}`,
      next: 'Friends can only connect while the MISTL network is on. Run `mistl network on` yourself when you are ready, or add --network-on.',
    },
  };
}

/** Host preflight. Never changes anything. */
export async function hostPreflight({ dir, jar, javaCmd, mistlCmd }, deps) {
  const items = [];

  const j = await deps.run(javaCmd, ['-version'], { timeoutMs: 15_000 });
  if (j.error) {
    items.push({
      status: 'fail',
      label: `Java was not found (${javaCmd}).`,
      next: 'Install a Java runtime that your Minecraft server version supports, or pass --java <path-to-java>.',
    });
  } else if (j.code !== 0) {
    items.push({
      status: 'fail',
      label: `Java did not run: ${firstLine(outputOf(j)) || `exit code ${j.code}`}`,
      next: 'Install a Java runtime that your Minecraft server version supports, or pass --java <path-to-java>.',
    });
  } else {
    items.push({ status: 'ok', label: `Java: ${firstLine(j.stderr || j.stdout)}` });
  }

  const m = await checkMistl(mistlCmd, deps);
  items.push(m.item);

  if (deps.isFile(jar)) {
    items.push({ status: 'ok', label: `Server jar: ${jar}` });
  } else {
    items.push({
      status: 'fail',
      label: `Server jar not found: ${jar}`,
      next: `Download the Minecraft Java Edition server yourself (${SERVER_DOWNLOAD_URL}) and save it as ${jar}, or pass --jar <path>. This tool never downloads it.`,
    });
  }

  const eulaPath = join(dir, 'eula.txt');
  const eula = eulaStatus(deps.readText(eulaPath));
  if (eula === 'accepted') {
    items.push({ status: 'ok', label: 'EULA: accepted in eula.txt' });
  } else {
    items.push({
      status: 'fail',
      label: eula === 'missing' ? `eula.txt not found: ${eulaPath}` : `EULA not accepted in ${eulaPath}`,
      next:
        eula === 'missing'
          ? `Read the Minecraft EULA (${EULA_URL}). Only if you agree, create ${eulaPath} containing the line eula=true. This tool never writes it for you.`
          : `Read the Minecraft EULA (${EULA_URL}). Only if you agree, change eula=false to eula=true in ${eulaPath}. This tool never writes it for you.`,
    });
  }

  const propsPath = join(dir, 'server.properties');
  const propsText = deps.readText(propsPath);
  if (propsText === null) {
    items.push({
      status: 'fail',
      label: `server.properties not found: ${propsPath}`,
      next: 'Run `npm run init` to create it from the safe template.',
    });
  } else {
    const findings = checkServerProperties(parseProperties(propsText));
    if (findings.length === 0) items.push({ status: 'ok', label: 'server.properties: safe settings' });
    for (const f of findings) {
      items.push({
        status: f.level === 'error' ? 'fail' : 'warn',
        label: f.message,
        next: `Edit ${propsPath} and set ${f.fix}`,
      });
    }
  }

  if (await deps.isPortFree(DEMO_PORT)) {
    items.push({ status: 'ok', label: `Port ${DEMO_PORT} is free` });
  } else {
    items.push({
      status: 'fail',
      label: `Port ${DEMO_PORT} is already in use on this computer.`,
      next: 'Stop the other program using it (for example another Minecraft server) and try again.',
    });
  }

  return { ok: items.every((i) => i.status !== 'fail'), items, networkState: m.state };
}

const TAGS = { ok: '[ OK ]', warn: '[WARN]', fail: '[FAIL]' };

export function formatReport(items) {
  const lines = [];
  for (const i of items) {
    lines.push(`${TAGS[i.status]} ${i.label}`);
    if (i.next) lines.push(`       -> ${i.next}`);
  }
  return lines;
}

/** Turn the MISTL network on and wait until `mistl network status` reports state on. */
export async function turnNetworkOn(mistlCmd, deps, { timeoutMs = 60_000, intervalMs = 1_000 } = {}) {
  deps.print('Turning the MISTL network on (requested with --network-on)...');
  const r = await deps.run(mistlCmd, mistlArgs.networkOn(), { timeoutMs: 30_000 });
  if (r.error || r.code !== 0) {
    deps.print(`Could not run \`${formatCommand('mistl', mistlArgs.networkOn())}\`.`);
    const out = r.error ? r.error.message : outputOf(r);
    if (out) deps.print(out);
    return false;
  }
  const deadline = deps.now() + timeoutMs;
  for (;;) {
    const s = await deps.run(mistlCmd, mistlArgs.networkStatus(), { timeoutMs: 15_000 });
    if (!s.error && parseNetworkState(outputOf(s)) === 'on') {
      deps.print('MISTL network: on');
      return true;
    }
    if (deps.now() >= deadline) {
      deps.print(
        `The MISTL network did not report state on within ${Math.round(timeoutMs / 1000)} seconds. Check \`mistl network status\` and try again.`,
      );
      return false;
    }
    await deps.sleep(intervalMs);
  }
}
