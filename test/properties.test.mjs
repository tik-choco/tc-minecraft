import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SAFE_SETTINGS, checkServerProperties, eulaStatus, parseProperties } from '../src/properties.mjs';

test('parseProperties reads key=value lines and skips comments', () => {
  const p = parseProperties('#Minecraft server properties\n! other comment\n\nserver-ip=127.0.0.1\r\nmotd=A Minecraft Server\nlevel-name = world\nkey:value\nescaped\\=key=x\\:y\n');
  assert.equal(p.get('server-ip'), '127.0.0.1');
  assert.equal(p.get('motd'), 'A Minecraft Server');
  assert.equal(p.get('level-name'), 'world');
  assert.equal(p.get('key'), 'value');
  assert.equal(p.get('escaped=key'), 'x:y');
  assert.equal(p.has('#Minecraft server properties'), false);
});

test('parseProperties keeps empty values and lets later keys win', () => {
  const p = parseProperties('server-ip=\nonline-mode=true\nonline-mode=false\n');
  assert.equal(p.get('server-ip'), '');
  assert.equal(p.get('online-mode'), 'false');
});

test('the shipped template has exactly the safe settings', () => {
  const text = readFileSync(new URL('../templates/server.properties', import.meta.url), 'utf8');
  const p = parseProperties(text);
  for (const [k, v] of Object.entries(SAFE_SETTINGS)) assert.equal(p.get(k), v, k);
  assert.deepEqual(checkServerProperties(p), []);
});

test('empty or missing server-ip is an error (listens everywhere)', () => {
  for (const text of ['server-ip=\nonline-mode=true\n', 'online-mode=true\n']) {
    const f = checkServerProperties(parseProperties(text));
    const ip = f.find((x) => x.key === 'server-ip');
    assert.equal(ip.level, 'error');
    assert.equal(ip.fix, 'server-ip=127.0.0.1');
  }
});

test('server-ip other than 127.0.0.1 is an error', () => {
  for (const ip of ['0.0.0.0', 'localhost', '192.0.2.10', '127.0.0.1 ']) {
    const f = checkServerProperties(parseProperties(`server-ip=${ip}\nwhite-list=true\nenforce-whitelist=true\n`));
    assert.equal(f.length, 1, ip);
    assert.equal(f[0].key, 'server-ip');
  }
});

test('online-mode=false is an error, missing online-mode is fine', () => {
  const bad = checkServerProperties(parseProperties('server-ip=127.0.0.1\nonline-mode=false\nwhite-list=true\nenforce-whitelist=true\n'));
  assert.deepEqual(bad.map((x) => [x.key, x.level]), [['online-mode', 'error']]);
  const ok = checkServerProperties(parseProperties('server-ip=127.0.0.1\nwhite-list=true\nenforce-whitelist=true\n'));
  assert.deepEqual(ok, []);
});

test('a different server-port is an error', () => {
  const f = checkServerProperties(parseProperties('server-ip=127.0.0.1\nserver-port=25570\nwhite-list=true\nenforce-whitelist=true\n'));
  assert.deepEqual(f.map((x) => x.key), ['server-port']);
});

test('whitelist off is a warning', () => {
  const f = checkServerProperties(parseProperties('server-ip=127.0.0.1\nwhite-list=false\n'));
  assert.deepEqual(f.map((x) => [x.key, x.level]), [
    ['white-list', 'warn'],
    ['enforce-whitelist', 'warn'],
  ]);
});

test('eulaStatus', () => {
  assert.equal(eulaStatus(null), 'missing');
  assert.equal(eulaStatus('#comment\neula=false\n'), 'not-accepted');
  assert.equal(eulaStatus(''), 'not-accepted');
  assert.equal(eulaStatus('eula=yes\n'), 'not-accepted');
  assert.equal(eulaStatus('#By changing the setting below to TRUE...\neula=true\n'), 'accepted');
  assert.equal(eulaStatus('eula=TRUE\r\n'), 'accepted');
});
