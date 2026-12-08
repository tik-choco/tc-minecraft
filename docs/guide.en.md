# Play on your Minecraft Java server with friends through MISTL (guide)

English | [日本語](guide.ja.md) | [中文](guide.zh.md)

How friends join your unmodified Minecraft Java Edition server through the MISTL TCP tunnel, without opening ports.

> **Unofficial.** This is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft.
> This repository does not include or download the Minecraft server. Get the server yourself from [minecraft.net](https://www.minecraft.net/download/server). Read the [EULA](https://aka.ms/MinecraftEULA), and only if you agree, write `eula=true` in `eula.txt` yourself.

> **Status:** these steps have not been tested yet with a real Minecraft server and client, on another PC, or across networks ([measurement and checks](measure.en.md#checks)).
> For the exact `mistl` command syntax, the MISTL documentation and `mistl --help` are authoritative. For how the tunnel itself works (approval, remembering, rooms, reconnecting), see the [MISTL documentation](https://github.com/tik-choco/mistl). This guide does not repeat it.

This guide shows the steps by hand. The helper commands (`npm run init`, `check`, `host`, `join`) do most of them for you; see the [README](../README.md).

## Overview

```
  Friend's PC                                        Host PC

  Minecraft (client)                                 Minecraft server (unmodified)
     │ localhost:25565                               ▲ listens on 127.0.0.1:25565 only
     ▼                                               │ online-mode=true
  mistl tunnel connect <room> 25565:25565            mistl tunnel serve 25565
     │                                               ▲ host approves each connection
     └═══════════ MISTL tunnel (no open ports) ══════┘
```

## Keep the room private

- Anyone who knows the room can send connection requests to the host. **Do not post the room in public places** (social media, public channels, issues, streams, screenshots). Send it privately to each person you invite.
- Automatic approval (`auto_accept`) is not recommended for this use. If the room leaks, strangers would reach your server directly. Approve each request, and remember only devices you trust.

## Host

1. Set these in `server.properties`:
   - `server-ip=127.0.0.1`: accept connections from your own PC only. The tunnel delivers to this address. Do not leave it empty or set `0.0.0.0`.
   - `online-mode=true`: do not turn off Minecraft account checks.
   - `server-port=25565`
   - Recommended: `white-list=true` and `enforce-whitelist=true`. In the server console, add everyone, including yourself, with `whitelist add <player>`.
2. Start the server and check that your own Minecraft can join `localhost`. To check only that it answers, you can also run `node scripts/mc-ping.mjs --count 3` ([measurement](measure.en.md)).
3. Prepare MISTL in this order:

   ```sh
   mistl network on          # wait until mistl network status shows on
   mistl tunnel start
   mistl tunnel room         # send the room privately to the people you invite
   mistl tunnel serve 25565
   ```

4. Approve requests from players ([approval](#approval)):

   ```sh
   mistl tunnel status              # see the requests
   mistl tunnel approve <id>        # approve
   mistl tunnel deny <id>           # deny requests you do not recognize
   ```

## Player

1. Turn on the MISTL network:

   ```sh
   mistl network on          # wait until mistl network status shows on
   ```

2. Connect with the room the host sent you privately:

   ```sh
   mistl tunnel connect <room> 25565:25565
   ```

3. In Minecraft Java Edition: Multiplayer → Direct Connection → Server Address `localhost`.
4. Ask the host to approve you.

If port 25565 is already in use on your PC (for example your own server), use another local port:

```sh
mistl tunnel connect <room> 25566:25565
```

Then the server address in Minecraft is `localhost:25566`.

## Approval

- **Approval is needed for each TCP connection.** Minecraft opens a new TCP connection each time it refreshes the server list and each time it joins, so one join can create several requests. The measurement script also opens a new connection for each attempt.
- Approve a trusted device with `--remember` to remember it. Later connections from a remembered device do not need approval (see the MISTL documentation for details).

  ```sh
  mistl tunnel approve <id> --remember
  ```

- Use `trust --revoke` to forget a device. Revoke people you no longer play with, lost devices, and devices you remembered only for measuring.

  ```sh
  mistl tunnel trust --revoke <id>
  ```

- After the tunnel, Minecraft still checks every player: account checks with `online-mode=true`, and the whitelist.

## Stopping

**Host**

1. Tell the players you are stopping.
2. Type `stop` in the server console. The server saves the world and stops.
3. Check the published entry with `mistl tunnel ls`, and remove it with `mistl tunnel rm <entry>` (for example `mistl tunnel rm tcp:25565`).
4. If you no longer need the tunnel, run `mistl tunnel stop`.

**Player**

1. Leave the server in Minecraft.
2. Check the entry with `mistl tunnel ls`, and remove it with `mistl tunnel rm <entry>`.
3. If you no longer need the tunnel, run `mistl tunnel stop`.

If other apps also use MISTL, do not run `mistl network off`.

## Reconnecting

- **A player leaves and joins again:** if the tunnel is still there, just connect to `localhost` again. It is a new TCP connection, so a device that is not remembered must be approved again.
- **The host restarts the server:** players join again after the server has finished starting. If they cannot connect, the host checks with `mistl tunnel status` that port 25565 is still published, and runs `mistl tunnel serve 25565` if it is not.
- **The connection drops or a PC sleeps:** wait for MISTL to reconnect. If it does not come back, the player runs `mistl tunnel connect` again. The host checks with `mistl tunnel room` whether the room has changed, and if so sends it privately again.
- The time from a disconnect until the server answers again can be measured with the `recover` mode of the measurement script ([measurement](measure.en.md#measuring-reconnects)).

## When you cannot connect

Check in this order:

1. **Host: does the server answer?** Run `node scripts/mc-ping.mjs --count 3` on the host PC. If there is no `ok`, check the Minecraft server (is it running, `server-port`, `server-ip=127.0.0.1`).
2. **Host: MISTL state.** Check that `mistl network status` shows on and that `mistl tunnel status` shows port 25565 published.
3. **Player: MISTL state.** Check that `mistl network status` shows on and that `mistl tunnel ls` shows the connection entry. Check that the room was copied exactly (no spaces or line breaks).
4. **Player: local port.** If 25565 is in use, connect again with `25566:25565` and join `localhost:25566`.
5. **Host: pending requests.** Check `mistl tunnel status` for requests waiting for approval, and approve them.
6. **Player: answer through the tunnel.** Run `node scripts/mc-ping.mjs --port 25565 --count 3` on the player PC (`--port 25566` if you changed the local port).
   - Some `ok`: the tunnel works. Check Minecraft (next item).
   - Repeated `timeout` with `failed_at` `status`: the TCP connection opens but nothing answers. A pending approval or a problem with what the host publishes are possible causes (not yet confirmed on real machines).
   - `failed_at` `connect`: your local `mistl tunnel connect` may not be running.
7. **Minecraft.** If it says you are not white-listed, the host runs `whitelist add <player>`. Also check for version differences and that you are logged in to your account.

For problems with the tunnel itself (network state, reconnecting, how approval works), see the [MISTL documentation](https://github.com/tik-choco/mistl).
