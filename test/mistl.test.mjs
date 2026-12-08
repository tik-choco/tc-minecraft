import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { MistlArgError, mistlArgs, parseNetworkState, runMistl } from '../src/mistl.mjs';

test('argument arrays for the public mistl CLI', () => {
  assert.deepEqual(mistlArgs.networkOn(), ['network', 'on']);
  assert.deepEqual(mistlArgs.networkOff(), ['network', 'off']);
  assert.deepEqual(mistlArgs.networkStatus(), ['network', 'status']);
  assert.deepEqual(mistlArgs.tunnelStart(), ['tunnel', 'start']);
  assert.deepEqual(mistlArgs.tunnelStop(), ['tunnel', 'stop']);
  assert.deepEqual(mistlArgs.tunnelRoom(), ['tunnel', 'room']);
  assert.deepEqual(mistlArgs.tunnelStatus(), ['tunnel', 'status']);
  assert.deepEqual(mistlArgs.tunnelList(), ['tunnel', 'ls']);
  assert.deepEqual(mistlArgs.tunnelServe(25565), ['tunnel', 'serve', '25565']);
  assert.deepEqual(mistlArgs.tunnelConnect('room-abc', 25566, '25565'), ['tunnel', 'connect', 'room-abc', '25566:25565']);
  assert.deepEqual(mistlArgs.tunnelApprove('req1'), ['tunnel', 'approve', 'req1']);
  assert.deepEqual(mistlArgs.tunnelApprove('req1', { remember: true }), ['tunnel', 'approve', 'req1', '--remember']);
  assert.deepEqual(mistlArgs.tunnelDeny('req1'), ['tunnel', 'deny', 'req1']);
  assert.deepEqual(mistlArgs.tunnelTrustRevoke('peer1'), ['tunnel', 'trust', '--revoke', 'peer1']);
  assert.deepEqual(mistlArgs.tunnelRemove('tcp:25565'), ['tunnel', 'rm', 'tcp:25565']);
});

test('builders return fresh arrays', () => {
  const a = mistlArgs.networkOn();
  a.push('x');
  assert.deepEqual(mistlArgs.networkOn(), ['network', 'on']);
});

test('values are trimmed and stay one argument each', () => {
  assert.deepEqual(mistlArgs.tunnelConnect('  room-abc\n', ' 25565 ', 25565), ['tunnel', 'connect', 'room-abc', '25565:25565']);
});

test('rejects values that could become options or extra arguments', () => {
  for (const bad of ['', '   ', '--help', '-x', 'a b', 'a\tb', 'a\u0000b', 'a;\nrm', 'x'.repeat(1025)]) {
    assert.throws(() => mistlArgs.tunnelConnect(bad, 25565, 25565), MistlArgError, JSON.stringify(bad));
  }
  assert.throws(() => mistlArgs.tunnelApprove('-1'), MistlArgError);
  assert.throws(() => mistlArgs.tunnelTrustRevoke(''), MistlArgError);
  assert.throws(() => mistlArgs.tunnelRemove('--all'), MistlArgError);
});

test('rejects bad ports', () => {
  for (const bad of [0, 65536, -1, '25565x', '', '1e3', 1.5, null]) {
    assert.throws(() => mistlArgs.tunnelServe(bad), MistlArgError, String(bad));
    assert.throws(() => mistlArgs.tunnelConnect('room', bad, 25565), MistlArgError, String(bad));
  }
  assert.deepEqual(mistlArgs.tunnelServe(65535), ['tunnel', 'serve', '65535']);
});

function fakeSpawn(behavior) {
  const calls = [];
  const spawnImpl = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const child = new EventEmitter();
    child.killed = false;
    child.kill = () => {
      child.killed = true;
    };
    setImmediate(() => behavior(child));
    return child;
  };
  spawnImpl.calls = calls;
  return spawnImpl;
}

test('runMistl starts the command without a shell and ignores its output', async () => {
  const spawnImpl = fakeSpawn((c) => c.emit('close', 0));
  const r = await runMistl(['network', 'on'], { bin: '/opt/mistl', spawnImpl });
  assert.deepEqual(r, { code: 0, timedOut: false, error: null });
  assert.equal(spawnImpl.calls.length, 1);
  const { cmd, args, opts } = spawnImpl.calls[0];
  assert.equal(cmd, '/opt/mistl');
  assert.deepEqual(args, ['network', 'on']);
  assert.equal(opts.shell, false);
  assert.equal(opts.stdio, 'ignore');
});

test('runMistl reports a non-zero exit', async () => {
  const r = await runMistl(['network', 'off'], { spawnImpl: fakeSpawn((c) => c.emit('close', 3)) });
  assert.deepEqual(r, { code: 3, timedOut: false, error: 'exit_nonzero' });
});

test('runMistl reports a missing command', async () => {
  const err = Object.assign(new Error('spawn mistl ENOENT'), { code: 'ENOENT' });
  const r = await runMistl(['network', 'on'], { spawnImpl: fakeSpawn((c) => c.emit('error', err)) });
  assert.equal(r.error, 'not_found');
  const r2 = await runMistl(['network', 'on'], {
    spawnImpl: () => {
      throw err;
    },
  });
  assert.equal(r2.error, 'not_found');
});

test('runMistl stops a command that does not finish', async () => {
  let child;
  const r = await runMistl(['network', 'on'], { timeoutMs: 20, spawnImpl: fakeSpawn((c) => (child = c)) });
  assert.deepEqual(r, { code: null, timedOut: true, error: 'timeout' });
  assert.equal(child.killed, true);
});

test('runMistl accepts only an array of strings', () => {
  assert.throws(() => runMistl('network on'), MistlArgError);
  assert.throws(() => runMistl(['tunnel', 'serve', 25565]), MistlArgError);
});

test('parseNetworkState understands JSON and text output', () => {
  assert.equal(parseNetworkState('{"state":"on","peers":3}'), 'on');
  assert.equal(parseNetworkState('{"state":"off"}'), 'off');
  assert.equal(parseNetworkState('state: on\n'), 'on');
  assert.equal(parseNetworkState('network\n  state = OFF'), 'off');
  assert.equal(parseNetworkState('"state": "on",'), 'on');
  assert.equal(parseNetworkState('state: starting'), 'unknown');
  assert.equal(parseNetworkState(''), 'unknown');
  assert.equal(parseNetworkState('something else'), 'unknown');
});
