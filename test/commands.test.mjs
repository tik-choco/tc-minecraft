import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCommand, javaArgs, minecraftAddress } from '../src/commands.mjs';
import { InputError, parsePort, validateMemory, validateRoom } from '../src/validate.mjs';

test('parsePort accepts 1-65535 only', () => {
  assert.equal(parsePort('25565'), 25565);
  assert.equal(parsePort(25566), 25566);
  assert.equal(parsePort(' 1 '), 1);
  for (const bad of ['0', '65536', '-1', '25565x', '2.5', '', undefined, '1e3', '25565;rm']) {
    assert.throws(() => parsePort(bad), InputError, String(bad));
  }
});

test('validateRoom rejects option-like, empty and unsafe values', () => {
  assert.equal(validateRoom('  example-room_01  '), 'example-room_01');
  assert.equal(validateRoom('Abc.def:ghi+jk=/~'), 'Abc.def:ghi+jk=/~');
  for (const bad of ['', '   ', '--remember', '-x', 'a b', 'a;b', 'a$(b)', 'a"b', 'a\nb', '`x`', 'x'.repeat(257)]) {
    assert.throws(() => validateRoom(bad), InputError, JSON.stringify(bad));
  }
});

test('validateMemory', () => {
  assert.equal(validateMemory('2g'), '2G');
  assert.equal(validateMemory('2048M'), '2048M');
  for (const bad of ['', '2', '0G', '2GB', '-Xmx2G', '2 G']) assert.throws(() => validateMemory(bad), InputError);
});

test('java argument array keeps the jar path as one argument', () => {
  const jar = ['some dir', 'server.jar'].join('/');
  assert.deepEqual(javaArgs({ jar, memory: '2G' }), ['-Xmx2G', '-jar', jar, 'nogui']);
});

test('minecraftAddress', () => {
  assert.equal(minecraftAddress(25565), 'localhost');
  assert.equal(minecraftAddress('25565'), 'localhost');
  assert.equal(minecraftAddress(25566), 'localhost:25566');
});

test('formatCommand quotes only when needed', () => {
  assert.equal(formatCommand('mistl', ['tunnel', 'rm', 'tcp:25565']), 'mistl tunnel rm tcp:25565');
  assert.equal(formatCommand('java', ['-jar', 'a b.jar']), 'java -jar "a b.jar"');
});
