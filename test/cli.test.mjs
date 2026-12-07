import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { main } from '../src/cli.mjs';
import { fakeDeps } from './helpers.mjs';

test('--help works for every command without touching anything', async () => {
  for (const argv of [[], ['help'], ['--help'], ['init', '--help'], ['check', '--help'], ['host', '--help'], ['join', '-h']]) {
    const deps = fakeDeps();
    assert.equal(await main(argv, deps), 0, argv.join(' '));
    assert.ok(deps.text().length > 50);
    assert.deepEqual(deps.calls, []);
  }
});

test('help states the project is unofficial', async () => {
  const deps = fakeDeps();
  await main([], deps);
  assert.match(deps.text(), /Not approved by or associated with Mojang or Microsoft/);
});

test('unknown command or option prints a hint instead of a stack trace', async () => {
  const a = fakeDeps();
  assert.equal(await main(['serve'], a), 1);
  assert.match(a.text(), /Unknown command/);
  const b = fakeDeps();
  assert.equal(await main(['host', '--offline'], b), 1);
  assert.match(b.text(), /npm run host -- --help/);
});

test('check with nothing installed finishes with guidance', async () => {
  const deps = fakeDeps();
  assert.equal(await main(['check'], deps, { cwd: join('base') }), 0);
  const text = deps.text();
  assert.match(text, /\[FAIL\] Java was not found/);
  assert.match(text, /\[FAIL\] mistl was not found/);
  assert.match(text, /\[FAIL\] Server jar not found: .*server\.jar/);
  assert.match(text, /Not ready yet/);
});

test('host rejects a bad --memory value', async () => {
  const deps = fakeDeps();
  assert.equal(await main(['host', '--memory', '2GB'], deps), 1);
  assert.match(deps.text(), /--memory must look like/);
});
