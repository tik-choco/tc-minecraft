// Command line for the Server List Ping measurement.
//
//   node scripts/mc-ping.mjs [measure] [options]      repeated measurement (default)
//   node scripts/mc-ping.mjs compare <direct.json> <tunnel.json>
//   node scripts/mc-ping.mjs recover [options]        time from a disconnect until it answers again
//
// The JSON report goes to stdout (or --out). Progress goes to stderr.

import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { DEFAULT_MAX_PACKET_BYTES, probe } from './slp.mjs';
import {
  ReportError,
  buildMeasureReport,
  buildRecoverReport,
  compareReports,
  runTrials,
  watchRecovery,
} from './measure.mjs';
import { mistlArgs, runMistl } from './mistl.mjs';

export class UsageError extends Error {}

export const DEFAULTS = Object.freeze({
  host: '127.0.0.1',
  port: 25565,
  count: 20,
  intervalMs: 1000,
  timeoutMs: 5000,
  maxPacketBytes: DEFAULT_MAX_PACKET_BYTES,
  label: 'measure',
  pollMs: 500,
  maxWaitMs: 120000,
  holdMs: 3000,
  mistl: 'mistl',
});

export const USAGE = `Usage:
  node scripts/mc-ping.mjs [measure] [options]
  node scripts/mc-ping.mjs compare <direct.json> <tunnel.json> [--out <file>]
  node scripts/mc-ping.mjs recover [options] [--cycle-network] [--mistl <path>]

Options (measure and recover):
  --host <host>              default 127.0.0.1 (never written to the report)
  --port <port>              default 25565
  --timeout-ms <ms>          limit for one attempt, default 5000
  --max-packet-bytes <n>     largest packet accepted, default 262144
  --out <file>               write the JSON report to a file instead of stdout
  --quiet                    no progress on stderr

measure:
  --count <n>                attempts, default 20
  --interval-ms <ms>         wait between attempts, default 1000
  --label <name>             e.g. direct or tunnel (letters, digits, - and _)

recover:
  --poll-ms <ms>             wait between probes, default 500
  --max-wait-ms <ms>         limit for each waiting phase, default 120000
  --cycle-network            run "mistl network off", wait, then "mistl network on"
  --hold-ms <ms>             wait between off and on, default 3000
  --mistl <path>             mistl command, default mistl

Exit code: 0 = done, 1 = no successful attempt (measure) or not recovered (recover), 2 = usage error.`;

function int(value, name, min, max) {
  const s = String(value).trim();
  const n = Number(s);
  if (!/^\d+$/.test(s) || n < min || n > max) throw new UsageError(`${name} must be a whole number from ${min} to ${max}`);
  return n;
}

export function parseOptions(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        host: { type: 'string' },
        port: { type: 'string' },
        count: { type: 'string' },
        'interval-ms': { type: 'string' },
        'timeout-ms': { type: 'string' },
        'max-packet-bytes': { type: 'string' },
        label: { type: 'string' },
        out: { type: 'string' },
        quiet: { type: 'boolean' },
        'poll-ms': { type: 'string' },
        'max-wait-ms': { type: 'string' },
        'cycle-network': { type: 'boolean' },
        'hold-ms': { type: 'string' },
        mistl: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    throw new UsageError(e.message);
  }
  const { values: v, positionals } = parsed;
  if (v.help) return { command: 'help' };

  let command = 'measure';
  let rest = positionals;
  if (['measure', 'compare', 'recover'].includes(positionals[0])) {
    command = positionals[0];
    rest = positionals.slice(1);
  }

  if (command === 'compare') {
    if (rest.length !== 2) throw new UsageError('compare needs two files: <direct.json> <tunnel.json>');
    return { command, files: rest, out: v.out ?? null, quiet: Boolean(v.quiet) };
  }
  if (rest.length > 0) throw new UsageError(`unexpected argument: ${rest[0]}`);

  const label = v.label ?? (command === 'recover' ? 'recover' : DEFAULTS.label);
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(label)) throw new UsageError('--label may contain only letters, digits, - and _ (up to 32)');
  const host = (v.host ?? DEFAULTS.host).trim();
  if (host === '' || /\s/.test(host)) throw new UsageError('--host is empty or contains spaces');

  return {
    command,
    host,
    port: v.port === undefined ? DEFAULTS.port : int(v.port, '--port', 1, 65535),
    count: v.count === undefined ? DEFAULTS.count : int(v.count, '--count', 1, 100000),
    intervalMs: v['interval-ms'] === undefined ? DEFAULTS.intervalMs : int(v['interval-ms'], '--interval-ms', 0, 3600000),
    timeoutMs: v['timeout-ms'] === undefined ? DEFAULTS.timeoutMs : int(v['timeout-ms'], '--timeout-ms', 1, 600000),
    maxPacketBytes:
      v['max-packet-bytes'] === undefined
        ? DEFAULTS.maxPacketBytes
        : int(v['max-packet-bytes'], '--max-packet-bytes', 16, 16 * 1024 * 1024),
    label,
    out: v.out ?? null,
    quiet: Boolean(v.quiet),
    pollMs: v['poll-ms'] === undefined ? DEFAULTS.pollMs : int(v['poll-ms'], '--poll-ms', 0, 3600000),
    maxWaitMs: v['max-wait-ms'] === undefined ? DEFAULTS.maxWaitMs : int(v['max-wait-ms'], '--max-wait-ms', 1, 86400000),
    cycleNetwork: Boolean(v['cycle-network']),
    holdMs: v['hold-ms'] === undefined ? DEFAULTS.holdMs : int(v['hold-ms'], '--hold-ms', 0, 3600000),
    mistl: v.mistl ?? DEFAULTS.mistl,
  };
}

function realDeps() {
  let stopRequested = false;
  return {
    probe,
    runMistl,
    readFile: (p) => readFileSync(p, 'utf8'),
    writeFile: (p, s) => writeFileSync(p, s),
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => performance.now(),
    date: () => new Date().toISOString(),
    // First Ctrl+C: finish with the results so far. Second: exit.
    onStop: () => {
      process.on('SIGINT', () => {
        if (stopRequested) process.exit(130);
        stopRequested = true;
      });
      return () => stopRequested;
    },
  };
}

function emit(deps, opts, report) {
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (opts.out) deps.writeFile(opts.out, text);
  else deps.stdout(text);
}

/** @returns {Promise<number>} exit code */
export async function main(argv, deps = realDeps()) {
  let opts;
  try {
    opts = parseOptions(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    deps.stderr(`${e.message}\n\n${USAGE}\n`);
    return 2;
  }
  if (opts.command === 'help') {
    deps.stdout(`${USAGE}\n`);
    return 0;
  }
  const log = (s) => {
    if (!opts.quiet) deps.stderr(`${s}\n`);
  };

  if (opts.command === 'compare') {
    let direct;
    let tunnel;
    try {
      direct = JSON.parse(deps.readFile(opts.files[0]));
      tunnel = JSON.parse(deps.readFile(opts.files[1]));
      emit(deps, opts, compareReports(direct, tunnel));
      return 0;
    } catch (e) {
      deps.stderr(`${e instanceof ReportError ? e.message : 'could not read the result files (JSON from "measure" is needed)'}\n`);
      return 2;
    }
  }

  const probeFn = () =>
    deps.probe({ host: opts.host, port: opts.port, timeoutMs: opts.timeoutMs, maxPacketBytes: opts.maxPacketBytes });
  const shouldStop = deps.onStop();
  const startedAt = deps.date();

  if (opts.command === 'measure') {
    log(`Measuring port ${opts.port}: ${opts.count} attempts. Ctrl+C stops early and keeps the results.`);
    const trials = await runTrials({
      planned: opts.count,
      intervalMs: opts.intervalMs,
      probeFn,
      sleep: deps.sleep,
      shouldStop,
      onTrial: (t) =>
        log(`#${t.n} ${t.result}${t.result === 'ok' ? ` ping ${t.ping_ms} ms` : ` (${t.error} at ${t.failed_at})`}`),
    });
    const report = buildMeasureReport({ label: opts.label, settings: opts, trials, startedAt });
    emit(deps, opts, report);
    return report.summary.ok > 0 ? 0 : 1;
  }

  // recover
  const trigger = opts.cycleNetwork ? 'network-cycle' : 'manual';
  log(
    trigger === 'manual'
      ? `Waiting for port ${opts.port} to answer. Then disconnect the tunnel or the network yourself, and reconnect.`
      : `Waiting for port ${opts.port} to answer. Then this runs "mistl network off" and "mistl network on".`,
  );
  const mistlOpts = { bin: opts.mistl };
  const outcome = await watchRecovery({
    probeFn,
    sleep: deps.sleep,
    now: deps.now,
    pollMs: opts.pollMs,
    maxWaitMs: opts.maxWaitMs,
    trigger,
    holdMs: opts.holdMs,
    networkOff: () => deps.runMistl(mistlArgs.networkOff(), mistlOpts),
    networkOn: () => deps.runMistl(mistlArgs.networkOn(), mistlOpts),
    shouldStop,
  });
  log(`Result: ${outcome.result}`);
  emit(deps, opts, buildRecoverReport({ trigger, settings: opts, outcome, startedAt }));
  return outcome.result === 'recovered' ? 0 : 1;
}
