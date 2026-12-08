import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ReportError,
  buildMeasureReport,
  compareReports,
  median,
  percentile,
  runTrials,
  summarize,
  watchRecovery,
} from '../src/measure.mjs';

const ok = (connect, status, ping) => ({ result: 'ok', connect_ms: connect, status_ms: status, ping_ms: ping });
const noSleep = async () => {};

test('median and nearest-rank p95', () => {
  assert.equal(median([]), null);
  assert.equal(median([3]), 3);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(percentile([], 95), null);
  assert.equal(percentile([5], 95), 5);
  const twenty = Array.from({ length: 20 }, (_, i) => i + 1);
  assert.equal(percentile(twenty, 95), 19);
  assert.equal(percentile([...twenty].reverse(), 95), 19);
  assert.equal(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 95), 95);
});

test('runTrials keeps going after failures and timeouts', async () => {
  const results = [ok(1, 2, 3), { result: 'failed', error: 'bad_json', failed_at: 'status' }, { result: 'timeout', error: 'timeout' }, ok(2, 3, 4)];
  let i = 0;
  const sleeps = [];
  const trials = await runTrials({
    planned: 4,
    intervalMs: 1000,
    probeFn: async () => results[i++],
    sleep: async (ms) => sleeps.push(ms),
  });
  assert.deepEqual(
    trials.map((t) => t.result),
    ['ok', 'failed', 'timeout', 'ok'],
  );
  assert.deepEqual(sleeps, [1000, 1000, 1000]);
  assert.equal(trials[1].error, 'bad_json');
});

test('runTrials turns a thrown probe into a failed trial', async () => {
  const trials = await runTrials({
    planned: 2,
    intervalMs: 0,
    probeFn: async () => {
      throw new Error('192.0.2.1 unreachable');
    },
    sleep: noSleep,
  });
  assert.deepEqual(
    trials.map((t) => [t.result, t.error]),
    [
      ['failed', 'error'],
      ['failed', 'error'],
    ],
  );
});

test('runTrials records remaining trials as not_run when stopped', async () => {
  let calls = 0;
  const trials = await runTrials({
    planned: 5,
    intervalMs: 0,
    probeFn: async () => {
      calls++;
      return ok(1, 1, 1);
    },
    sleep: noSleep,
    shouldStop: () => calls >= 2,
  });
  assert.equal(calls, 2);
  assert.deepEqual(
    trials.map((t) => t.result),
    ['ok', 'ok', 'not_run', 'not_run', 'not_run'],
  );
});

test('summarize counts each result and uses planned as the denominator', () => {
  const trials = [
    { n: 1, ...ok(10, 20, 30) },
    { n: 2, ...ok(12, 22, 32) },
    { n: 3, result: 'failed', connect_ms: 1, status_ms: null, ping_ms: null },
    { n: 4, result: 'timeout', connect_ms: 999, status_ms: null, ping_ms: null },
    { n: 5, result: 'not_run' },
  ];
  const s = summarize(trials, 5);
  assert.deepEqual(
    { planned: s.planned, ok: s.ok, failed: s.failed, timeout: s.timeout, not_run: s.not_run, rate: s.success_rate },
    { planned: 5, ok: 2, failed: 1, timeout: 1, not_run: 1, rate: 0.4 },
  );
  // failed/timeout timings are not used
  assert.deepEqual(s.connect_ms, { median: 11, p95: 12 });
  assert.deepEqual(s.status_ms, { median: 21, p95: 22 });
  assert.deepEqual(s.ping_ms, { median: 31, p95: 32 });
});

test('summarize: all failed gives null statistics and rate 0', () => {
  const trials = [
    { n: 1, result: 'failed', connect_ms: 3 },
    { n: 2, result: 'timeout', connect_ms: 4 },
  ];
  const s = summarize(trials, 2);
  assert.equal(s.success_rate, 0);
  for (const m of ['connect_ms', 'status_ms', 'ping_ms']) assert.deepEqual(s[m], { median: null, p95: null });
});

test('summarize counts missing trials as not_run', () => {
  const s = summarize([{ n: 1, ...ok(1, 1, 1) }], 4);
  assert.equal(s.not_run, 3);
  assert.equal(s.success_rate, 0.25);
});

function report(label, trials, count = trials.length) {
  return buildMeasureReport({
    label,
    startedAt: '2026-01-01T00:00:00.000Z',
    settings: { host: '192.0.2.50', port: 25565, count, intervalMs: 1000, timeoutMs: 5000, maxPacketBytes: 262144 },
    trials: trials.map((t, i) => ({ n: i + 1, ...t })),
  });
}

test('report contains no host or address', () => {
  const r = report('direct', [ok(1, 2, 3)]);
  assert.equal(r.settings.target, 'other');
  assert.ok(!JSON.stringify(r).includes('192.0.2.50'));
  assert.equal(report('x', [], 0).summary.success_rate, null);
  const local = buildMeasureReport({
    label: 'x',
    startedAt: '',
    settings: { host: '127.0.0.1', port: 25566, count: 1, intervalMs: 0, timeoutMs: 1, maxPacketBytes: 16 },
    trials: [],
  });
  assert.equal(local.settings.target, 'loopback');
});

test('compare gives tunnel minus direct', () => {
  const direct = report('direct', [ok(1, 2, 3), ok(1, 2, 3)]);
  const tunnel = report('tunnel', [ok(11, 32, 43), ok(11, 32, 43), { result: 'timeout' }]);
  const c = compareReports(direct, tunnel);
  assert.equal(c.mode, 'compare');
  assert.deepEqual(c.metrics.ping_ms, { direct: { median: 3, p95: 3 }, tunnel: { median: 43, p95: 43 }, diff: { median: 40, p95: 40 } });
  assert.deepEqual(c.metrics.connect_ms.diff, { median: 10, p95: 10 });
  assert.equal(c.tunnel.timeout, 1);
  assert.equal(c.tunnel.success_rate, 0.6667);
  assert.equal(c.direct.label, 'direct');
});

test('compare gives null differences when one side has no success', () => {
  const direct = report('direct', [ok(1, 2, 3)]);
  const tunnel = report('tunnel', [{ result: 'failed' }]);
  const c = compareReports(direct, tunnel);
  assert.deepEqual(c.metrics.ping_ms.diff, { median: null, p95: null });
  assert.equal(c.metrics.ping_ms.tunnel.median, null);
});

test('compare rejects other JSON', () => {
  const direct = report('direct', [ok(1, 2, 3)]);
  assert.throws(() => compareReports({}, direct), ReportError);
  assert.throws(() => compareReports(direct, { tool: 'tc-minecraft mc-ping', mode: 'recover' }), ReportError);
  assert.throws(() => compareReports(direct, null), ReportError);
});

// ---------- recover ----------

function scripted(results, stepMs = 100) {
  let t = 0;
  let i = 0;
  return {
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
    probeFn: async () => {
      t += stepMs;
      const r = results[Math.min(i++, results.length - 1)];
      return { result: r };
    },
    get calls() {
      return i;
    },
  };
}

test('recover (manual): up, down, up again', async () => {
  const s = scripted(['ok', 'ok', 'failed', 'timeout', 'failed', 'ok']);
  const out = await watchRecovery({ ...s, pollMs: 500, maxWaitMs: 10000 });
  assert.equal(out.result, 'recovered');
  // first failed probe starts at 1300 (ok 0-100, sleep 500, ok 600-700, sleep 500, fail 1200..1300 -> start 1200)
  // ok after: fail 1200-1300, sleep, timeout 1800-1900, sleep, fail 2400-2500, sleep, ok 3000-3100
  assert.equal(out.recovery_ms, 3100 - 1200);
  assert.deepEqual(out.probes, { total: 6, ok: 3, failed: 2, timeout: 1 });
});

test('recover (manual): not answering at start', async () => {
  const s = scripted(['failed']);
  const out = await watchRecovery({ ...s, pollMs: 500, maxWaitMs: 2000 });
  assert.equal(out.result, 'not_up_at_start');
  assert.equal(out.recovery_ms, null);
});

test('recover (manual): no disconnect seen', async () => {
  const out = await watchRecovery({ ...scripted(['ok']), pollMs: 500, maxWaitMs: 2000 });
  assert.equal(out.result, 'no_disconnect');
});

test('recover (manual): not recovered', async () => {
  const out = await watchRecovery({ ...scripted(['ok', 'failed']), pollMs: 500, maxWaitMs: 2000 });
  assert.equal(out.result, 'not_recovered');
  assert.equal(out.recovery_ms, null);
});

test('recover (network-cycle) runs off then on and times from on', async () => {
  const s = scripted(['ok', 'failed', 'ok']);
  const calls = [];
  const out = await watchRecovery({
    ...s,
    pollMs: 500,
    maxWaitMs: 10000,
    trigger: 'network-cycle',
    holdMs: 3000,
    networkOff: async () => {
      calls.push(['off', s.now()]);
      return { code: 0 };
    },
    networkOn: async () => {
      calls.push(['on', s.now()]);
      return { code: 0 };
    },
  });
  assert.deepEqual(calls, [
    ['off', 100],
    ['on', 3100],
  ]);
  assert.equal(out.result, 'recovered');
  // after on at 3100: fail 3100-3200, sleep 500, ok 3700-3800
  assert.equal(out.recovery_ms, 700);
  assert.deepEqual(out.mistl, { network_off: 'ok', network_on: 'ok' });
});

test('recover (network-cycle) stops when mistl fails', async () => {
  const out = await watchRecovery({
    ...scripted(['ok']),
    trigger: 'network-cycle',
    networkOff: async () => ({ code: null, error: 'not_found' }),
    networkOn: async () => assert.fail('must not run'),
  });
  assert.equal(out.result, 'mistl_failed');
  assert.deepEqual(out.mistl, { network_off: 'not_found' });
});

test('recover stops when asked', async () => {
  const out = await watchRecovery({ ...scripted(['ok']), shouldStop: () => true });
  assert.equal(out.result, 'stopped');
});
