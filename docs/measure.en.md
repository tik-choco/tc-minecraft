# Measurement and checks

English | [日本語](measure.ja.md) | [中文](measure.zh.md)

`scripts/mc-ping.mjs` measures response times with the Minecraft Java Edition Server List Ping (the request used for the server list). It uses only the Node.js standard library and needs no extra packages and no MISTL files. It does not log in to Minecraft.

> **No measured values yet.** Nothing has been measured on real machines. All [checks](#checks) below are not done yet.

## What it measures

| Item | Meaning |
|---|---|
| `connect_ms` | until the TCP connection is open |
| `status_ms` | from sending Handshake and Status Request until the Status Response is received |
| `ping_ms` | from sending Ping Request until the Pong with the same value is received |

Defaults: `127.0.0.1:25565`, 20 attempts, 1 second wait between attempts, 5 seconds limit per attempt, 262144 bytes limit per received packet.

## Usage

```sh
# On the host PC, directly to the server
node scripts/mc-ping.mjs --label direct --out direct.json

# On the player PC, through the tunnel (your local port; --port 25566 if you connected with 25566:25565)
node scripts/mc-ping.mjs --port 25565 --label tunnel --out tunnel.json

# Compare (difference = tunnel - direct)
node scripts/mc-ping.mjs compare direct.json tunnel.json
```

Main options: `--host`, `--port`, `--count`, `--interval-ms`, `--timeout-ms`, `--max-packet-bytes`, `--label`, `--out`, `--quiet`. See `node scripts/mc-ping.mjs --help` for all.

- The JSON result goes to stdout (or the `--out` file); progress goes to stderr. Press Ctrl+C once to finish with the results so far. The remaining attempts become `not_run`.
- Exit code: 0 = at least one success, 1 = no success (for `recover`: did not answer again), 2 = usage error.

### Approval when measuring through the tunnel

Each attempt opens a new TCP connection, so through the tunnel **each attempt needs approval** (20 attempts, 20 approvals). Do one of these:

- The host approves each attempt (use a smaller `--count` and a longer `--timeout-ms`).
- The host temporarily remembers the measuring device with `--remember`, and revokes it afterwards with `mistl tunnel trust --revoke <id>`.

Time spent waiting for approval ends up in `status_ms` or `timeout`. To tell it apart from tunnel latency, compare results measured while the device is remembered.

## Reading the result

```json
{
  "mode": "measure",
  "label": "tunnel",
  "settings": { "target": "loopback", "port": 25565, "count": 20, "...": "..." },
  "summary": {
    "planned": 20, "ok": 0, "failed": 0, "timeout": 0, "not_run": 0,
    "success_rate": 0,
    "connect_ms": { "median": null, "p95": null },
    "status_ms": { "median": null, "p95": null },
    "ping_ms": { "median": null, "p95": null }
  },
  "trials": [ { "n": 1, "result": "ok", "connect_ms": 0, "status_ms": 0, "ping_ms": 0, "error": null, "failed_at": null } ]
}
```

(Shape only. The numbers are not measurements.)

- `planned`, `ok`, `failed`, `timeout` and `not_run` are counted separately.
- The denominator of `success_rate` is `planned`.
- `median` and `p95` (95th percentile, nearest-rank) use successful attempts only. With no success they are `null`.
- A failed attempt has `error` (a short code) and `failed_at` (the stage: `connect`, `status` or `ping`).

| `error` | Meaning |
|---|---|
| `timeout` | did not finish within the limit for one attempt |
| `ECONNREFUSED` and other `E...` | connection error from the OS |
| `closed` | the other side closed the connection early |
| `bad_varint`, `bad_length`, `bad_packet` | broken packet length or format |
| `packet_too_large` | a received packet was over the limit |
| `unexpected_packet` | unexpected packet type |
| `bad_json` | the Status Response JSON could not be read |
| `bad_pong` | the Pong value differs from the value sent |

Responses that arrive in pieces are put together before reading. On a broken response, a packet over the limit or no response, the attempt ends and the next attempt starts.

### Not included in the output

The room, Node IDs, DIDs, host names, IP addresses, player names and the server description are never written. The target is written only as `target` (`loopback` or `other`) and the port number. Errors are short codes only; OS messages (which can contain addresses) are not written. Output from `mistl` is not shown either.

Even so, do not commit measurement files to this repository, and do not put names or places in `--label`.

## Measuring reconnects

Measures the time from a disconnect until the server answers again.

```sh
# Manual: after it answers, disconnect the tunnel or network yourself and reconnect
node scripts/mc-ping.mjs recover --port 25565

# Turn the MISTL network off, and on again after 3 seconds
node scripts/mc-ping.mjs recover --port 25565 --cycle-network
```

- Manual: `recovery_ms` = from the start of the first failed check until the end of the next successful check.
- `--cycle-network`: runs `mistl network off`, waits `--hold-ms` (default 3000), then runs `mistl network on`. `recovery_ms` = from the end of `mistl network on` until the end of the next successful check.
- Wait between checks: `--poll-ms` (default 500). Limit for each waiting phase: `--max-wait-ms` (default 120000). The resolution is roughly the wait between checks plus the time of one check.
- `result`: `recovered`, `not_up_at_start` (no answer at the start), `no_disconnect` (no disconnect seen), `not_recovered` (did not come back within the limit), `mistl_failed` (running mistl failed), `stopped` (Ctrl+C).
- Through the tunnel each check needs approval. Remember the measuring device temporarily before measuring.

## Checks

None of these has been done on real machines yet. If you measure, keep your records yourself rather than here, and when you publish, write only numbers and conditions (no room, IDs, addresses or player names).

| # | Check | Conditions | Status | Success rate | ping_ms median | ping_ms p95 | Reconnect (ms) | Notes |
|---|---|---|---|---|---|---|---|---|
| 1 | Direct (baseline) | `--label direct` on the host PC | Not done | | | | — | |
| 2 | Tunnel on one PC | host and player on one PC (`25566:25565`) | Not done | | | | — | |
| 3 | Another PC, same network | `--label tunnel` on the player PC | Not done | | | | — | |
| 4 | Another PC, different network | from a mobile network or another home; no port forwarding | Not done | | | | — | |
| 5 | Reconnect (manual) | `recover`; disconnect and reconnect the player's tunnel | Not done | — | — | — | | |
| 6 | Reconnect (network) | `recover --cycle-network` | Not done | — | — | — | | |
| 7 | Real play | join in Minecraft and move and build for about 10 minutes | Not done | — | — | — | — | |
| 8 | Approval and remembering | reconnect after approve, `--remember` and `trust --revoke` | Not done | — | — | — | — | |
| 9 | OS | run the measurement script on Windows / macOS / Linux | Not done | | | | — | |
