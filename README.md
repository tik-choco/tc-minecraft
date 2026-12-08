# tc-minecraft

English | [日本語](README.ja.md) | [中文](README.zh.md)

Play on your own **unmodified Minecraft Java Edition server** with friends **without opening ports**, through the [MISTL](https://github.com/tik-choco/mistl) TCP tunnel.
This repository holds small helper commands (Node.js, no extra packages) and a safe settings template.

> **Unofficial.** This project is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft.
> It does not include, redistribute or download the Minecraft server or any Mojang assets.

> **Status: first minimal demo.** The helpers are covered by unit tests, but the whole setup has **not been tested with a real Minecraft server and client yet**. See [docs/manual-checks.md](docs/manual-checks.md).

## What it does

- `npm run init`: creates `server/server.properties` from a safe template (never overwrites an existing file).
- `npm run check`: checks Java, `mistl`, your server jar, `eula.txt`, risky `server.properties` settings and whether port 25565 is free, and tells you what to do next. Changes nothing.
- `npm run host`: runs the checks, starts **your** server jar, and shows how to share it and approve friends. Ctrl+C sends `stop` and waits until the world is saved.
- `npm run join`: connects to a host's room and shows the address to type into Minecraft.
- `npm run ping`: measures the response time of a server, directly or through the tunnel, and the time to recover after a disconnect.

Nothing is opened to other people unless you ask for it (`--network-on`, `--publish`).

## How it works

```
  Friend's PC                                          Host PC

  Minecraft (client)                                   Minecraft server (unmodified)
     │ localhost:25565                                 ▲ 127.0.0.1:25565 only
     ▼                                                 │ online-mode=true, whitelist
  mistl tunnel connect <room> 25565:25565              mistl tunnel serve 25565
     │                                                 ▲ host approves each request
     └════════════ MISTL tunnel (no open ports) ═══════┘
```

The server listens only on `127.0.0.1`, so it is not reachable from your network directly.
Friends reach it only through the tunnel, after you approve them, and Minecraft still checks their accounts (`online-mode=true`) and the whitelist.

For approval details, reconnecting and the order of checks when you cannot connect, see the [guide](docs/guide.en.md). To measure latency, see [measurement and checks](docs/measure.en.md).

## Requirements

- [Node.js](https://nodejs.org/) 18.17 or later (only to run the helpers)
- MISTL: the `mistl` command ([tik-choco/mistl](https://github.com/tik-choco/mistl))
- Host: Java that your Minecraft server version supports, and the Minecraft Java Edition server jar that **you download yourself** from [minecraft.net](https://www.minecraft.net/download/server)
- Everyone: Minecraft Java Edition

## Host: quick start

```sh
git clone https://github.com/tik-choco/tc-minecraft.git
cd tc-minecraft
npm ci            # nothing to download; there are no dependencies
npm run init      # creates server/server.properties
```

1. Download the Minecraft server jar yourself and save it as `server/server.jar`.
2. Read the [Minecraft EULA](https://aka.ms/MinecraftEULA). **Only if you agree**, create `server/eula.txt` with the line `eula=true`. The helpers never write this for you.
3. Check and start:

   ```sh
   npm run check
   npm run host -- --network-on --publish
   ```

   - `--network-on` runs `mistl network on` and waits until `mistl network status` shows state on.
   - `--publish` runs `mistl tunnel start` and `mistl tunnel serve 25565` once the server is ready, and shows the room (`mistl tunnel room`).
   - Without these options, `npm run host` only starts the server on `127.0.0.1` and prints the same commands for you to run yourself.
4. In the server console (the same terminal), add every player, including yourself: `whitelist add <player>`
5. Send the room **privately** to the friends you invite. It is shown on screen only and never saved to a file.
6. When a friend connects, approve or deny in another terminal:

   ```sh
   mistl tunnel status              # see the connection requests
   mistl tunnel approve <id>        # add --remember to trust that device next time
   mistl tunnel deny <id>
   ```

You can play too: Minecraft → Multiplayer → Direct Connection → `localhost`.

Other options: `--dir`, `--jar`, `--memory 2G`, `--java`, `--mistl`. See `npm run host -- --help`.

## Player: quick start

```sh
git clone https://github.com/tik-choco/tc-minecraft.git
cd tc-minecraft
npm run join      # paste the room when asked
```

- If your MISTL network is off, run `mistl network on` first or add `--network-on`: `npm run join -- --network-on`.
- If port 25565 is already in use on your PC (for example your own server), use another local port: `npm run join -- --local-port 25566`.
- In Minecraft: **Multiplayer → Direct Connection → `localhost`** (or `localhost:25566` with `--local-port 25566`). The command prints the exact address.
- The room is asked for interactively so that it does not stay in your shell history. `--room <room>` also works.

Without this repository, the same thing is just MISTL:

```sh
mistl network on                              # wait until `mistl network status` shows state on
mistl tunnel connect <room> 25565:25565       # or 25566:25565, then connect to localhost:25566
```

## Stopping

- **Host:** press Ctrl+C (or type `stop`) in the `npm run host` terminal. The helper sends `stop` to the server and waits until the world is saved (up to 2 minutes, then asks Java to terminate). With `--publish` it then runs `mistl tunnel rm tcp:25565`. If you no longer need the tunnel, run `mistl tunnel stop`.
- **Player:** quit Minecraft, check the entry with `mistl tunnel ls`, remove it with `mistl tunnel rm <entry>`, and run `mistl tunnel stop` if you no longer need the tunnel.

## Troubleshooting

| Message / problem | What to do |
|---|---|
| `Java was not found` | Install Java that your server version supports, or pass `--java <path>`. |
| `mistl was not found` | Install MISTL so that `mistl` runs in a terminal, or pass `--mistl <path>`. |
| `Server jar not found` | Download the server jar yourself and save it as `server/server.jar`, or pass `--jar <path>`. |
| `eula.txt not found` / `EULA not accepted` | Read the EULA. Only if you agree, set `eula=true` in `server/eula.txt` yourself. |
| `server-ip is ...` / `online-mode is not true` | Edit `server/server.properties`: `server-ip=127.0.0.1`, `online-mode=true`. Do not turn off online mode. |
| `Port 25565 is already in use` (host) | Another server is running. Stop it first. |
| `localhost:25565 is already in use` (player) | Use `npm run join -- --local-port 25566` and connect to `localhost:25566`. |
| `MISTL network is off` | Run `mistl network on` (or add `--network-on`) and wait until `mistl network status` shows state on. |
| `Could not connect` (player) | Check the room, ask the host whether the server is published and whether they approved you, and check `mistl tunnel status`. |
| Minecraft says you are not white-listed | The host types `whitelist add <your player name>` in the server console. |

`npm run check` only reports. When `npm run host` or `npm run join` cannot continue, it stops with exit code 1 and npm adds its own `npm error` lines at the end. Read the `[FAIL]` and `->` lines above them.

## Current limitations

- Not yet tested with a real Minecraft server and client, on another PC, or across networks. Latency has not been measured. See [docs/manual-checks.md](docs/manual-checks.md).
- Java Edition (TCP) only, with the fixed port 25565.
- The room is shared by hand, and approvals are done by hand with `mistl` in another terminal.
- The MISTL network state is read from the text of `mistl network status`. If it cannot be read, the helpers say so and continue.

## Next stages

Not part of this demo. We move on only after the minimal demo has been confirmed on real machines, on another PC and across networks ([docs/manual-checks.md](docs/manual-checks.md)), and players find it worth using.

- Bedrock Edition (UDP)
- Server-side plugins or mods (for example approvals from inside the game)
- Building MistLib into the tools

## Responsibilities

| | Owns | Does not know |
|---|---|---|
| **MISTL** | General TCP/UDP tunnel, rooms, approving and remembering connections, reconnecting | Minecraft |
| **tc-minecraft** (this repository) | `server.properties` template, start helpers, pre-checks, Server List Ping measurement, guides, checks | MISTL internals |

- The dependency goes one way only: **tc-minecraft → MISTL**. This repository runs the public `mistl` CLI as an external command. It does not use MISTL's source, internal files, internal APIs or scripts in the MISTL repository.
- The `mistl` arguments and the reading of its output are in one module, [`src/mistl.mjs`](src/mistl.mjs).
- If something is missing in MISTL, we ask for it as a general feature, not a Minecraft-specific one. Nothing is required now. Candidates:
  - Machine-readable output (for example JSON) for `mistl network status` and `mistl tunnel status`.
  - A way to tell from the client side that a connection is waiting for approval.

## Development

```sh
npm test          # node --test; no Java, mistl, Minecraft, network or listening ports needed
```
