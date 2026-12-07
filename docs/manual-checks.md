# Manual checks / 手動確認

These checks need real machines, a real Minecraft Java Edition client and server, and MISTL.
They are **not** part of `npm test`. None of them has been run yet.

実機、Minecraft Java Edition のクライアントとサーバー、MISTL が必要な確認です。`npm test` には含まれません。まだ 1 件も実施していません。

For latency measurement, use the MISTL guide and script: [tik-choco/mistl#23](https://github.com/tik-choco/mistl/pull/23) (`docs/minecraft-tunnel.*.md`, `scripts/minecraft-ping.mjs`).
Do not commit measurement results, rooms, Node IDs, IP addresses or player names.

遅延の計測は MISTL 側の手順とスクリプトを使います。計測結果、room、Node ID、IP アドレス、プレイヤー名はコミットしないでください。

| # | Check / 確認 | Steps / 手順 | Expected / 期待する結果 | Result / 結果 |
|---|---|---|---|---|
| 1 | One PC / 1 台での接続 | `npm run host -- --publish` and `npm run join` on the same PC (join with `--local-port 25566`). Connect Minecraft to `localhost:25566`. | The player joins the world through the tunnel. | 未実施 |
| 2 | Another PC, same network / 別の PC・同じ回線 | Host on PC A, join on PC B. | The player joins; the host's port 25565 is not reachable directly from PC B. | 未実施 |
| 3 | Another PC, different network / 別の PC・別の回線 | Host at home, join from a mobile hotspot or another home. No port forwarding. | The player joins. | 未実施 |
| 4 | Approve / 承認 | Host runs `mistl tunnel approve <id>`. | The player can join. | 未実施 |
| 5 | Approve with `--remember` / 記憶して承認 | Approve with `--remember`, disconnect, connect again. | The second connection does not need a new approval (per MISTL docs). | 未実施 |
| 6 | Deny / 拒否 | Host runs `mistl tunnel deny <id>`. | The player cannot reach the server. | 未実施 |
| 7 | Whitelist / ホワイトリスト | Approve a player who is not on the whitelist. | Minecraft refuses the login ("not white-listed"). | 未実施 |
| 8 | Reconnect / 再接続 | Player quits and joins again; host restarts the server; player restarts `npm run join`. | The player can join again after each step. | 未実施 |
| 9 | Clean stop / 正常停止 | Press Ctrl+C in `npm run host` while a player is online. | "stop" is sent, the world is saved, `mistl tunnel rm tcp:25565` runs (with `--publish`). Changes are kept after restart. | 未実施 |
| 10 | Latency comparison / 遅延の比較 | Compare direct LAN, tunnel on one network, tunnel across networks with the MISTL ping script. | Numbers recorded outside this repository. | 未実施 |
| 11 | Windows / macOS / Linux | Run `npm run check`, `host`, `join` on each OS. | Same behavior; Ctrl+C stops the server cleanly. | 未実施 |
