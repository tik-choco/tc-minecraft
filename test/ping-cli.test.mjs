import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, UsageError, main, parseOptions } from '../src/ping-cli.mjs';

test('defaults match the documented values', () => {
  const o = parseOptions([]);
  assert.equal(o.command, 'measure');
  assert.equal(o.host, '127.0.0.1');
  assert.equal(o.port, 25565);
  assert.equal(o.count, 20);
  assert.equal(o.intervalMs, 1000);
  assert.equal(o.timeoutMs, 5000);
  assert.equal(o.maxPacketBytes, 262144);
  assert.equal(DEFAULTS.maxPacketBytes, 262144);
});

test('options and subcommands', () => {
  const o = parseOptions(['measure', '--port', '25566', '--count', '5', '--label', 'tunnel', '--quiet']);
  assert.deepEqual([o.port, o.count, o.label, o.quiet], [25566, 5, 'tunnel', true]);
  assert.deepEqual(parseOptions(['compare', 'a.json', 'b.json']).files, ['a.json', 'b.json']);
  const r = parseOptions(['recover', '--cycle-network', '--mistl', '/x/mistl']);
  assert.deepEqual([r.command, r.cycleNetwork, r.mistl, r.pollMs, r.maxWaitMs], ['recover', true, '/x/mistl', 500, 120000]);
});

test('bad options are usage errors', () => {
  for (const argv of [
    ['--port', '0'],
    ['--port', '70000'],
    ['--count', '0'],
    ['--count', 'x'],
    ['--label', 'has space'],
    ['--unknown'],
    ['compare', 'only-one.json'],
    ['extra'],
  ]) {
    assert.throws(() => parseOptions(argv), UsageError, argv.join(' '));
  }
});

function deps(overrides = {}) {
  const out = { stdout: '', stderr: '', files: {} };
  const d = {
    probe: async () => ({ result: 'ok', connect_ms: 1, status_ms: 2, ping_ms: 3 }),
    runMistl: async () => ({ code: 0 }),
    readFile: (p) => {
      if (!(p in out.files)) throw new Error('ENOENT');
      return out.files[p];
    },
    writeFile: (p, s) => {
      out.files[p] = s;
    },
    stdout: (s) => (out.stdout += s),
    stderr: (s) => (out.stderr += s),
    sleep: async () => {},
    now: (() => {
      let t = 0;
      return () => (t += 10);
    })(),
    date: () => '2026-01-01T00:00:00.000Z',
    onStop: () => () => false,
    ...overrides,
  };
  return { d, out };
}

test('measure writes a JSON report without the host', async () => {
  const { d, out } = deps();
  const code = await main(['--host', '192.0.2.44', '--count', '3', '--label', 'direct'], d);
  assert.equal(code, 0);
  const report = JSON.parse(out.stdout);
  assert.equal(report.summary.ok, 3);
  assert.equal(report.label, 'direct');
  assert.ok(!out.stdout.includes('192.0.2.44'));
  assert.ok(!out.stderr.includes('192.0.2.44'));
});

test('measure exits 1 when every attempt failed', async () => {
  const { d, out } = deps({ probe: async () => ({ result: 'timeout', error: 'timeout', failed_at: 'connect' }) });
  assert.equal(await main(['--count', '2', '--quiet'], d), 1);
  const report = JSON.parse(out.stdout);
  assert.equal(report.summary.timeout, 2);
  assert.equal(report.summary.ping_ms.median, null);
  assert.equal(out.stderr, '');
});

test('compare reads two reports', async () => {
  const { d, out } = deps();
  await main(['--count', '2', '--label', 'direct', '--out', 'd.json', '--quiet'], d);
  await main(['--count', '2', '--label', 'tunnel', '--out', 't.json', '--quiet'], d);
  assert.equal(await main(['compare', 'd.json', 't.json'], d), 0);
  const c = JSON.parse(out.stdout);
  assert.deepEqual(c.metrics.ping_ms.diff, { median: 0, p95: 0 });
});

test('compare reports unreadable files without echoing them', async () => {
  const { d, out } = deps();
  out.files['x.json'] = '{"secret":"room-xyz"}';
  assert.equal(await main(['compare', 'x.json', 'x.json'], d), 2);
  assert.ok(!out.stderr.includes('room-xyz'));
  assert.equal(await main(['compare', 'missing.json', 'x.json'], d), 2);
});

test('recover --cycle-network calls mistl network off and on through the mistl module', async () => {
  const calls = [];
  let n = 0;
  const { d, out } = deps({
    probe: async () => ({ result: ['ok', 'failed', 'ok'][Math.min(n++, 2)] }),
    runMistl: async (args, opts) => {
      calls.push([args, opts.bin]);
      return { code: 0 };
    },
  });
  assert.equal(await main(['recover', '--cycle-network', '--mistl', '/x/mistl', '--quiet'], d), 0);
  assert.deepEqual(calls, [
    [['network', 'off'], '/x/mistl'],
    [['network', 'on'], '/x/mistl'],
  ]);
  const r = JSON.parse(out.stdout);
  assert.equal(r.mode, 'recover');
  assert.equal(r.trigger, 'network-cycle');
  assert.equal(r.result, 'recovered');
});

test('usage error exits 2', async () => {
  const { d, out } = deps();
  assert.equal(await main(['--port', 'abc'], d), 2);
  assert.match(out.stderr, /Usage:/);
});

// Only src/mistl.mjs may build mistl arguments. Processes are started there and in the
// general runner of the start helpers (src/system.mjs), which knows nothing about mistl.
test('mistl arguments are built in one module only', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const files = [
    ...readdirSync(join(root, 'src')).map((f) => join('src', f)),
    ...readdirSync(join(root, 'scripts')).map((f) => join('scripts', f)),
  ].filter((f) => f.endsWith('.mjs'));
  for (const f of files) {
    const text = readFileSync(join(root, f), 'utf8');
    if (f === join('src', 'mistl.mjs')) continue;
    assert.ok(!/['"](?:network|tunnel)['"]\s*,/.test(text), `${f} must not build mistl arguments`);
    if (f === join('src', 'system.mjs')) continue;
    assert.ok(!/node:child_process/.test(text), `${f} must not start processes`);
  }
  const slp = readFileSync(join(root, 'src', 'slp.mjs'), 'utf8');
  assert.ok(!/from '\.\/mistl\.mjs'/.test(slp), 'the Minecraft protocol code must not use mistl');
});
