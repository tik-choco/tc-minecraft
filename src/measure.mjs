// Repeated Server List Ping measurement, summary, comparison and reconnect timing.
// Reports never contain the room, Node IDs, DIDs, host names, IP addresses,
// player names or the server description: only ports, counts, timings and short error codes.

export const METRICS = ['connect_ms', 'status_ms', 'ping_ms'];
export const REPORT_TOOL = 'tc-minecraft mc-ping';
export const REPORT_FORMAT = 1;

function round(ms) {
  return ms === null ? null : Math.round(ms * 100) / 100;
}

export function median(values) {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

/** Nearest-rank percentile. */
export function percentile(values, p) {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p * s.length) / 100));
  return round(s[rank - 1]);
}

/**
 * Run `planned` trials one after another. A failed or timed-out trial never stops the run.
 * If `shouldStop()` becomes true, the remaining trials are recorded as not_run.
 */
export async function runTrials({ planned, intervalMs, probeFn, sleep, shouldStop = () => false, onTrial = () => {} }) {
  const trials = [];
  for (let n = 1; n <= planned; n++) {
    if (shouldStop()) {
      trials.push({ n, result: 'not_run' });
      continue;
    }
    let r;
    try {
      r = await probeFn();
    } catch {
      r = { result: 'failed', error: 'error' };
    }
    const trial = {
      n,
      result: r.result,
      connect_ms: r.connect_ms ?? null,
      status_ms: r.status_ms ?? null,
      ping_ms: r.ping_ms ?? null,
      error: r.error ?? null,
      failed_at: r.failed_at ?? null,
    };
    trials.push(trial);
    onTrial(trial);
    if (n < planned && !shouldStop()) await sleep(intervalMs);
  }
  return trials;
}

/**
 * Counts by result. success_rate = ok / planned.
 * Median and p95 use successful trials only; null if there are none.
 */
export function summarize(trials, planned = trials.length) {
  const count = (r) => trials.filter((t) => t.result === r).length;
  const ok = trials.filter((t) => t.result === 'ok');
  const summary = {
    planned,
    ok: ok.length,
    failed: count('failed'),
    timeout: count('timeout'),
    not_run: count('not_run') + Math.max(0, planned - trials.length),
    success_rate: planned > 0 ? Math.round((ok.length / planned) * 10000) / 10000 : null,
  };
  for (const m of METRICS) {
    const values = ok.map((t) => t[m]).filter((v) => typeof v === 'number');
    summary[m] = { median: median(values), p95: percentile(values, 95) };
  }
  return summary;
}

export function isLoopback(host) {
  const h = String(host).toLowerCase();
  return h === 'localhost' || h === '::1' || /^127\./.test(h);
}

export function buildMeasureReport({ label, settings, trials, startedAt }) {
  return {
    tool: REPORT_TOOL,
    format: REPORT_FORMAT,
    mode: 'measure',
    label,
    started_at: startedAt,
    settings: {
      target: isLoopback(settings.host) ? 'loopback' : 'other',
      port: settings.port,
      count: settings.count,
      interval_ms: settings.intervalMs,
      timeout_ms: settings.timeoutMs,
      max_packet_bytes: settings.maxPacketBytes,
    },
    summary: summarize(trials, settings.count),
    trials,
  };
}

export class ReportError extends Error {}

function checkMeasureReport(report, name) {
  const s = report?.summary;
  if (report?.tool !== REPORT_TOOL || report?.mode !== 'measure' || !s || typeof s.planned !== 'number') {
    throw new ReportError(`${name} is not a measurement result of this tool`);
  }
  for (const m of METRICS) {
    if (!s[m] || !('median' in s[m]) || !('p95' in s[m])) {
      throw new ReportError(`${name} has no ${m} summary`);
    }
  }
  return s;
}

const diff = (a, b) => (typeof a === 'number' && typeof b === 'number' ? round(b - a) : null);

/** Compare a direct measurement with a measurement through the tunnel. diff = tunnel - direct. */
export function compareReports(direct, tunnel) {
  const d = checkMeasureReport(direct, 'direct');
  const t = checkMeasureReport(tunnel, 'tunnel');
  const side = (r, s) => ({
    label: r.label ?? null,
    planned: s.planned,
    ok: s.ok,
    failed: s.failed,
    timeout: s.timeout,
    not_run: s.not_run,
    success_rate: s.success_rate,
  });
  const metrics = {};
  for (const m of METRICS) {
    metrics[m] = {
      direct: { median: d[m].median, p95: d[m].p95 },
      tunnel: { median: t[m].median, p95: t[m].p95 },
      diff: { median: diff(d[m].median, t[m].median), p95: diff(d[m].p95, t[m].p95) },
    };
  }
  return { tool: REPORT_TOOL, format: REPORT_FORMAT, mode: 'compare', direct: side(direct, d), tunnel: side(tunnel, t), metrics };
}

/**
 * Measure the time from a disconnect until the server answers again.
 *
 * trigger 'manual': wait until the server answers, wait until it stops answering
 *   (you disconnect yourself), then wait until it answers again.
 *   recovery_ms = end of the first successful probe - start of the first failed probe.
 * trigger 'network-cycle': wait until it answers, run `networkOff()`, wait `holdMs`,
 *   run `networkOn()`, then wait until it answers again.
 *   recovery_ms = end of the first successful probe - end of `networkOn()`.
 *
 * The resolution is limited by pollMs plus the time of one probe.
 */
export async function watchRecovery({
  probeFn,
  sleep,
  now,
  pollMs = 500,
  maxWaitMs = 120000,
  trigger = 'manual',
  holdMs = 3000,
  networkOff,
  networkOn,
  shouldStop = () => false,
}) {
  const probes = { total: 0, ok: 0, failed: 0, timeout: 0 };
  const out = { result: null, recovery_ms: null, probes };

  const poll = async (wantOk) => {
    const deadline = now() + maxWaitMs;
    for (;;) {
      if (shouldStop()) return { stopped: true };
      const start = now();
      let r;
      try {
        r = await probeFn();
      } catch {
        r = { result: 'failed' };
      }
      const end = now();
      probes.total++;
      if (r.result === 'ok') probes.ok++;
      else if (r.result === 'timeout') probes.timeout++;
      else probes.failed++;
      if ((r.result === 'ok') === wantOk) return { start, end };
      if (end >= deadline) return { expired: true };
      await sleep(pollMs);
    }
  };

  const first = await poll(true);
  if (first.stopped) return { ...out, result: 'stopped' };
  if (first.expired) return { ...out, result: 'not_up_at_start' };

  let from;
  if (trigger === 'network-cycle') {
    const off = await networkOff();
    out.mistl = { network_off: off.code === 0 ? 'ok' : off.error ?? 'failed' };
    if (off.code !== 0) return { ...out, result: 'mistl_failed' };
    await sleep(holdMs);
    const on = await networkOn();
    out.mistl.network_on = on.code === 0 ? 'ok' : on.error ?? 'failed';
    if (on.code !== 0) return { ...out, result: 'mistl_failed' };
    from = now();
  } else {
    await sleep(pollMs);
    const down = await poll(false);
    if (down.stopped) return { ...out, result: 'stopped' };
    if (down.expired) return { ...out, result: 'no_disconnect' };
    from = down.start;
    await sleep(pollMs);
  }

  const up = await poll(true);
  if (up.stopped) return { ...out, result: 'stopped' };
  if (up.expired) return { ...out, result: 'not_recovered' };
  return { ...out, result: 'recovered', recovery_ms: round(up.end - from) };
}

export function buildRecoverReport({ trigger, settings, outcome, startedAt }) {
  return {
    tool: REPORT_TOOL,
    format: REPORT_FORMAT,
    mode: 'recover',
    trigger,
    started_at: startedAt,
    settings: {
      target: isLoopback(settings.host) ? 'loopback' : 'other',
      port: settings.port,
      poll_ms: settings.pollMs,
      timeout_ms: settings.timeoutMs,
      max_wait_ms: settings.maxWaitMs,
      max_packet_bytes: settings.maxPacketBytes,
      ...(trigger === 'network-cycle' ? { hold_ms: settings.holdMs } : {}),
    },
    ...outcome,
  };
}
