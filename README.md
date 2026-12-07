# tc-minecraft

Play on your own unmodified Minecraft Java Edition server with friends, without opening ports, through the [MISTL](https://github.com/tik-choco/mistl) TCP tunnel.

> **Unofficial.** Not an official Minecraft product; not approved by or associated with Mojang or Microsoft.
> This repository does not include or download the Minecraft server. You get it yourself and accept the EULA yourself.
> **Not yet tested** with a real Minecraft server and client, on another PC, or across networks. No measured values yet.

## Documents

| | English | 日本語 | 中文 |
|---|---|---|---|
| Guide (host, player, approval, stopping, reconnecting, troubleshooting) | [guide.en.md](docs/guide.en.md) | [guide.ja.md](docs/guide.ja.md) | [guide.zh.md](docs/guide.zh.md) |
| Measurement and checks | [measure.en.md](docs/measure.en.md) | [measure.ja.md](docs/measure.ja.md) | [measure.zh.md](docs/measure.zh.md) |

## Responsibilities

| | Owns | Does not know |
|---|---|---|
| **MISTL** | General TCP/UDP tunnel, rooms, approving and remembering connections, reconnecting | Minecraft |
| **tc-minecraft** (this repository) | `server.properties` template, start helpers, pre-checks, Server List Ping measurement, guides, checks | MISTL internals |

- The dependency goes one way only: **tc-minecraft → MISTL**. This repository runs the public `mistl` CLI (`mistl network ...`, `mistl tunnel ...`) as an external command. It does not use MISTL's source, internal files, internal APIs or scripts in the MISTL repository.
- All calls to `mistl` are in one module, [`src/mistl.mjs`](src/mistl.mjs), separate from the Minecraft code ([`src/slp.mjs`](src/slp.mjs)).
- If something is missing in MISTL, we ask for it as a general feature (not a Minecraft-specific one) and write the request down here.
- How the tunnel itself works is documented by MISTL. These guides link to it instead of repeating it.

## Measurement

```sh
node scripts/mc-ping.mjs                                   # 127.0.0.1:25565, 20 attempts
node scripts/mc-ping.mjs compare direct.json tunnel.json   # tunnel - direct
node scripts/mc-ping.mjs recover --port 25565              # time until it answers again
```

Node.js 18.17 or later, standard library only. See [measure.en.md](docs/measure.en.md).

## Development

```sh
node --test      # no Java, mistl, Minecraft, network or listening ports needed
```

## Requests to MISTL (general features)

None are needed for these guides and the measurement script. Candidates found while writing them, all general and not tied to any game or app:

- A machine-readable output option (for example JSON) for `mistl network status` and `mistl tunnel status`, so that tools do not have to parse text.
- A way to tell from the client side that a connection is waiting for approval, so that "waiting for approval" can be told apart from "no answer".

## Not in scope

Plugins, mods, building MistLib into the tools, and Bedrock Edition.
