import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { hostPreflight, turnNetworkOn } from '../src/checks.mjs';
import { diagnoseServerExit, runHost } from '../src/host.mjs';
import { runInit } from '../src/init.mjs';
import { runJoin } from '../src/join.mjs';
import { SAFE_PROPS, fakeDeps, fakeServer, readyHostFiles, tick } from './helpers.mjs';

const DIR = join('srv');
const JAR = join(DIR, 'server.jar');
const base = { dir: DIR, jar: JAR, javaCmd: 'java', mistlCmd: 'mistl' };
const JAVA_OK = { 'java -version': { stderr: 'openjdk version "21"\n' } };
const NET_ON = { 'mistl network status': { stdout: 'state: on\n' } };
const NET_OFF = { 'mistl network status': { stdout: 'state: off\n' } };

test('preflight: nothing installed gives a next step for every missing piece', async () => {
  const deps = fakeDeps();
  const r = await hostPreflight(base, deps);
  assert.equal(r.ok, false);
  const fails = r.items.filter((i) => i.status === 'fail');
  assert.equal(fails.length, 5); // java, mistl, jar, eula, server.properties
  for (const f of fails) assert.ok(f.next, f.label);
  const text = fails.map((f) => `${f.label} ${f.next}`).join('\n');
  assert.match(text, /Java was not found/);
  assert.match(text, /mistl was not found/);
  assert.match(text, /never downloads/);
  assert.match(text, /aka\.ms\/MinecraftEULA/);
  assert.match(text, /npm run init/);
});

test('preflight: everything ready', async () => {
  const deps = fakeDeps({ commands: { ...JAVA_OK, ...NET_ON }, files: readyHostFiles(DIR) });
  const r = await hostPreflight(base, deps);
  assert.equal(r.ok, true);
  assert.equal(r.networkState, 'on');
  assert.deepEqual(deps.calls, ['java -version', 'mistl network status']);
});

test('preflight: network off is only a warning and is never switched on', async () => {
  const deps = fakeDeps({ commands: { ...JAVA_OK, ...NET_OFF }, files: readyHostFiles(DIR) });
  const r = await hostPreflight(base, deps);
  assert.equal(r.ok, true);
  assert.ok(r.items.some((i) => i.status === 'warn' && /network: off/.test(i.label)));
  assert.ok(!deps.calls.includes('mistl network on'));
});

test('preflight: eula=false, unsafe properties and a busy port fail with fixes', async () => {
  const files = readyHostFiles(DIR);
  files[join(DIR, 'eula.txt')] = 'eula=false\n';
  files[join(DIR, 'server.properties')] = 'server-ip=\nonline-mode=false\n';
  const deps = fakeDeps({ commands: { ...JAVA_OK, ...NET_ON }, files, busyPorts: [25565] });
  const r = await hostPreflight(base, deps);
  assert.equal(r.ok, false);
  const text = r.items.map((i) => `${i.label} ${i.next ?? ''}`).join('\n');
  assert.match(text, /change eula=false to eula=true/);
  assert.match(text, /set server-ip=127\.0\.0\.1/);
  assert.match(text, /set online-mode=true/);
  assert.match(text, /Port 25565 is already in use/);
  // preflight never writes anything
  assert.deepEqual(deps.created, {});
});

test('preflight: java that exits with an error is reported', async () => {
  const deps = fakeDeps({ commands: { 'java -version': { code: 1, stderr: 'Unable to locate a Java Runtime.' } } });
  const r = await hostPreflight(base, deps);
  assert.match(r.items[0].label, /Unable to locate a Java Runtime/);
});

test('turnNetworkOn waits until state is on', async () => {
  const deps = fakeDeps({
    commands: {
      'mistl network on': {},
      'mistl network status': [{ stdout: 'state: starting' }, { stdout: 'state: starting' }, { stdout: '{"state":"on"}' }],
    },
  });
  assert.equal(await turnNetworkOn('mistl', deps), true);
  assert.deepEqual(deps.calls, ['mistl network on', 'mistl network status', 'mistl network status', 'mistl network status']);
});

test('turnNetworkOn gives up after the timeout', async () => {
  const deps = fakeDeps({ commands: { 'mistl network on': {}, 'mistl network status': { stdout: 'state: off' } } });
  assert.equal(await turnNetworkOn('mistl', deps, { timeoutMs: 3000, intervalMs: 1000 }), false);
  assert.match(deps.text(), /did not report state on within 3 seconds/);
});

test('init creates server.properties from the template', () => {
  const deps = fakeDeps({ files: { 'template.properties': SAFE_PROPS } });
  assert.equal(runInit({ dir: DIR, templatePath: 'template.properties' }, deps), 0);
  assert.equal(deps.created[join(DIR, 'server.properties')], SAFE_PROPS);
  assert.ok(!Object.keys(deps.created).some((p) => p.endsWith('eula.txt')));
});

test('init never overwrites an existing server.properties', () => {
  const existing = 'server-ip=0.0.0.0\nonline-mode=false\n';
  const files = { 'template.properties': SAFE_PROPS, [join(DIR, 'server.properties')]: existing };
  const deps = fakeDeps({ files });
  assert.equal(runInit({ dir: DIR, templatePath: 'template.properties' }, deps), 1);
  assert.equal(files[join(DIR, 'server.properties')], existing);
  assert.match(deps.text(), /left unchanged/);
  assert.match(deps.text(), /server-ip=127\.0\.0\.1/);
  assert.match(deps.text(), /online-mode=true/);
});

test('diagnoseServerExit', () => {
  assert.match(diagnoseServerExit('You need to agree to the EULA in order to run the server.'), /eula=true/);
  assert.match(diagnoseServerExit('**** FAILED TO BIND TO PORT!'), /Port 25565 is in use/);
  assert.match(diagnoseServerExit('java.lang.UnsupportedClassVersionError: ...'), /Java is too old/);
  assert.match(diagnoseServerExit('Error: Unable to access jarfile x.jar'), /could not open the server jar/);
  assert.match(diagnoseServerExit('Error occurred during initialization of VM\nCould not reserve enough space'), /--memory/);
  assert.match(diagnoseServerExit('???'), /logs\/latest\.log/);
});

test('host: stops before starting anything when checks fail', async () => {
  const deps = fakeDeps();
  let spawned = false;
  deps.spawnServer = () => {
    spawned = true;
  };
  assert.equal(await runHost({ ...base, memory: '2G', stopTimeoutMs: 1000 }, deps), 1);
  assert.equal(spawned, false);
  assert.match(deps.text(), /Nothing was started/);
});

function hostSetup(extraCommands = {}) {
  const deps = fakeDeps({
    commands: {
      ...JAVA_OK,
      ...NET_ON,
      'mistl tunnel start': {},
      'mistl tunnel serve 25565': {},
      'mistl tunnel room': { stdout: 'example-room\n' },
      'mistl tunnel rm tcp:25565': {},
      ...extraCommands,
    },
    files: readyHostFiles(DIR),
  });
  const server = fakeServer();
  deps.spawned = [];
  deps.spawnServer = (cmd, args, opts) => {
    deps.spawned.push({ cmd, args, opts });
    return server;
  };
  return { deps, server };
}

test('host without --publish: starts the jar, only guides, Ctrl+C sends stop and waits', async () => {
  const { deps, server } = hostSetup();
  const done = runHost({ ...base, memory: '2G', stopTimeoutMs: 60_000 }, deps);
  await tick();
  assert.deepEqual(deps.spawned[0], { cmd: 'java', args: ['-Xmx2G', '-jar', JAR, 'nogui'], opts: { cwd: DIR } });

  server.say('[Server thread/INFO]: Done (3.2s)! For help, type "help"');
  await tick();
  const text = deps.text();
  assert.match(text, /mistl tunnel serve 25565/);
  assert.match(text, /mistl tunnel approve <id>/);
  assert.match(text, /whitelist add <player>/);
  assert.ok(!deps.calls.some((c) => c.startsWith('mistl tunnel') || c === 'mistl network on'));

  deps.signal();
  assert.deepEqual(server.written, ['stop\n']);
  deps.signal(); // second Ctrl+C does not send stop again
  assert.deepEqual(server.written, ['stop\n']);
  assert.match(deps.text(), /Still stopping/);

  server.emit('exit', 0, null);
  assert.equal(await done, 0);
  assert.equal(deps.signalHandlerCount(), 0);
  assert.deepEqual(server.killed, []);
  assert.match(deps.text(), /stopped normally/);
});

test('host --publish: publishes after ready, shows the room, removes the entry on exit', async () => {
  const { deps, server } = hostSetup();
  const done = runHost({ ...base, memory: '2G', stopTimeoutMs: 60_000, publish: true }, deps);
  await tick();
  assert.ok(!deps.calls.includes('mistl tunnel serve 25565'), 'not before the server is ready');
  server.say('[Server thread/INFO]: Done (3.2s)! For help, type "help"');
  await tick();
  await tick();
  assert.deepEqual(deps.calls.slice(2), ['mistl tunnel start', 'mistl tunnel serve 25565', 'mistl tunnel room']);
  assert.match(deps.text(), /example-room/);
  assert.ok(!deps.calls.includes('mistl network on'), '--publish alone does not turn the network on');

  server.say('[Server thread/INFO]: Stopping server'); // user typed "stop" in the console
  server.emit('exit', 0, null);
  assert.equal(await done, 0);
  assert.equal(deps.calls.at(-1), 'mistl tunnel rm tcp:25565');
});

test('host --network-on turns the network on before starting', async () => {
  const { deps, server } = hostSetup({
    'mistl network status': [{ stdout: 'state: off' }, { stdout: 'state: on' }],
    'mistl network on': {},
  });
  const done = runHost({ ...base, memory: '2G', stopTimeoutMs: 60_000, networkOn: true }, deps);
  await tick();
  await tick();
  assert.ok(deps.calls.includes('mistl network on'));
  assert.equal(deps.spawned.length, 1);
  server.emit('exit', 0, null);
  await done;
});

test('host: server that exits early gets a diagnosis', async () => {
  const { deps, server } = hostSetup();
  const done = runHost({ ...base, memory: '2G', stopTimeoutMs: 60_000 }, deps);
  await tick();
  server.say('[ServerMain/ERROR]: **** FAILED TO BIND TO PORT!');
  server.emit('exit', 1, null);
  assert.equal(await done, 1);
  assert.match(deps.text(), /Port 25565 is in use/);
});

test('host: a server that does not stop in time is terminated', async () => {
  const { deps, server } = hostSetup();
  const done = runHost({ ...base, memory: '2G', stopTimeoutMs: 5 }, deps);
  await tick();
  server.say('Done (1.0s)! For help, type "help"');
  deps.signal();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(server.killed, ['SIGTERM']);
  server.emit('exit', null, 'SIGTERM');
  assert.equal(await done, 1);
});

const joinOpts = { mistlCmd: 'mistl', localPort: undefined };

test('join: connects and shows the Minecraft address', async () => {
  const deps = fakeDeps({ commands: { ...NET_ON, 'mistl tunnel connect example-room 25565:25565': {} } });
  assert.equal(await runJoin({ ...joinOpts, room: 'example-room' }, deps), 0);
  assert.match(deps.text(), /Server Address: {2}localhost$/m);
  assert.ok(!deps.calls.includes('mistl network on'));
});

test('join: another local port gives localhost:<port>', async () => {
  const deps = fakeDeps({ commands: { ...NET_ON, 'mistl tunnel connect example-room 25566:25565': {} } });
  assert.equal(await runJoin({ ...joinOpts, room: 'example-room', localPort: '25566' }, deps), 0);
  assert.match(deps.text(), /localhost:25566/);
});

test('join: busy local port suggests 25566 and does not connect', async () => {
  const deps = fakeDeps({ commands: NET_ON, busyPorts: [25565] });
  assert.equal(await runJoin({ ...joinOpts, room: 'example-room' }, deps), 1);
  assert.match(deps.text(), /--local-port 25566/);
  assert.ok(!deps.calls.some((c) => c.includes('connect')));
});

test('join: invalid room or port is rejected before running mistl', async () => {
  for (const o of [{ room: '--remember' }, { room: 'a b' }, { room: 'example-room', localPort: '99999' }]) {
    const deps = fakeDeps({ commands: NET_ON });
    assert.equal(await runJoin({ ...joinOpts, ...o }, deps), 1);
    assert.deepEqual(deps.calls, []);
  }
});

test('join: asks for the room when not given, and fails clearly without a terminal', async () => {
  const deps = fakeDeps({ commands: { ...NET_ON, 'mistl tunnel connect example-room 25565:25565': {} }, canPrompt: true, promptAnswer: 'example-room' });
  assert.equal(await runJoin({ ...joinOpts }, deps), 0);
  const noTty = fakeDeps();
  assert.equal(await runJoin({ ...joinOpts }, noTty), 1);
  assert.match(noTty.text(), /--room/);
});

test('join: mistl missing, network off, and connect failure all explain the next step', async () => {
  const missing = fakeDeps();
  assert.equal(await runJoin({ ...joinOpts, room: 'example-room' }, missing), 1);
  assert.match(missing.text(), /Install MISTL/);

  const off = fakeDeps({ commands: NET_OFF });
  assert.equal(await runJoin({ ...joinOpts, room: 'example-room' }, off), 1);
  assert.match(off.text(), /--network-on/);
  assert.ok(!off.calls.includes('mistl network on'));

  const fail = fakeDeps({ commands: { ...NET_ON, 'mistl tunnel connect example-room 25565:25565': { code: 1, stderr: 'request denied' } } });
  assert.equal(await runJoin({ ...joinOpts, room: 'example-room' }, fail), 1);
  assert.match(fail.text(), /request denied/);
  assert.match(fail.text(), /approved your request/);
});
