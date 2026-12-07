# 計測と確認項目

[English](measure.en.md) | 日本語 | [中文](measure.zh.md)

`scripts/mc-ping.mjs` は、Minecraft Java Edition の Server List Ping（サーバー一覧に表示するための問い合わせ）で応答の時間を測ります。Node.js の標準機能だけで動き、追加のパッケージも MISTL のファイルもいりません。Minecraft にログインはしません。

> **計測値はまだありません。** 実機での計測はまだ行っていません。下の[確認項目](#確認項目)はすべて未実施です。

## 測るもの

| 項目 | 意味 |
|---|---|
| `connect_ms` | TCP の接続ができるまで |
| `status_ms` | Handshake と Status Request を送ってから、Status Response を受け取るまで |
| `ping_ms` | Ping Request を送ってから、同じ値の Pong を受け取るまで |

既定値: `127.0.0.1:25565`、20 回、試行の間に 1 秒待つ、1 回の上限 5 秒、受信パケットの上限 262144 バイト。

## 使い方

```sh
# ホストの PC で、サーバーへ直接
node scripts/mc-ping.mjs --label direct --out direct.json

# 参加者の PC で、トンネル経由（手元のポート。25566:25565 で接続したなら --port 25566）
node scripts/mc-ping.mjs --port 25565 --label tunnel --out tunnel.json

# 比べる（差 = tunnel - direct）
node scripts/mc-ping.mjs compare direct.json tunnel.json
```

主なオプション: `--host`、`--port`、`--count`、`--interval-ms`、`--timeout-ms`、`--max-packet-bytes`、`--label`、`--out`、`--quiet`。すべては `node scripts/mc-ping.mjs --help` で見られます。

- 結果の JSON は標準出力（または `--out` のファイル）に、進み具合は標準エラーに出ます。Ctrl+C を 1 回押すと、そこまでの結果を出して終わります。残りの試行は `not_run` になります。
- 終了コード: 0 = 1 件以上成功、1 = 成功が 0 件（`recover` では再応答なし）、2 = 指定の誤り。

### トンネル経由で測るときの承認

試行ごとに新しい TCP 接続を開くので、トンネル経由では**試行ごとに承認が要ります**（20 回なら 20 回）。次のどちらかにしてください。

- 試行ごとにホストが承認する（`--count` を小さくし、`--timeout-ms` を長くする）
- 計測する端末を、ホストが一時的に `--remember` で記憶し、終わったら `mistl tunnel trust --revoke <id>` で取り消す

承認待ちの時間は `status_ms` や `timeout` に入ります。トンネルの遅さと区別するため、記憶した状態で測った結果を比べてください。

## 結果の見方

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

（形だけの例です。数値は計測値ではありません。）

- `planned`（予定）、`ok`（成功）、`failed`（失敗）、`timeout`（時間切れ）、`not_run`（未実行）を分けて数えます。
- `success_rate` の分母は `planned` です。
- `median`（中央値）と `p95`（95 パーセンタイル、nearest-rank）は、成功した試行だけで計算します。成功が 0 件なら `null` です。
- 失敗した試行には `error`（短いコード）と `failed_at`（`connect`、`status`、`ping` のどの段階か）が入ります。

| `error` | 意味 |
|---|---|
| `timeout` | 1 回の上限時間内に終わらなかった |
| `ECONNREFUSED` などの `E...` | OS の接続エラー |
| `closed` | 相手が途中で接続を閉じた |
| `bad_varint`、`bad_length`、`bad_packet` | パケットの長さや形が壊れている |
| `packet_too_large` | 受信パケットが上限を超えた |
| `unexpected_packet` | 予期しない種類のパケット |
| `bad_json` | Status Response の JSON が読めない |
| `bad_pong` | Pong の値が送った値と違う |

分割して届いた応答は組み立ててから読みます。壊れた応答、上限超過、無応答のときは、その試行を終えて次の試行へ進みます。

### 出力に含めないもの

room、Node ID、DID、ホスト名、IP アドレス、プレイヤー名、サーバーの説明文は出力しません。接続先は `target`（`loopback` か `other`）とポート番号だけを書きます。エラーは短いコードだけにし、OS のメッセージ（アドレスを含むことがある）は出しません。`mistl` の出力も表示しません。

それでも、計測結果のファイルはこのリポジトリにコミットしないでください。`--label` には名前や場所を入れないでください。

## 再接続の計測

切断してから再び応答するまでの時間を測ります。

```sh
# 手動: 応答を確かめたあと、自分でトンネルや回線を切り、つなぎ直す
node scripts/mc-ping.mjs recover --port 25565

# MISTL のネットワークを off にして、3 秒後に on に戻す
node scripts/mc-ping.mjs recover --port 25565 --cycle-network
```

- 手動: `recovery_ms` = 最初に失敗した確認の開始から、次に成功した確認の終わりまで。
- `--cycle-network`: `mistl network off`、`--hold-ms`（既定 3000）待つ、`mistl network on` の順に実行します。`recovery_ms` = `mistl network on` が終わってから、次に成功した確認の終わりまで。
- 確認の間隔は `--poll-ms`（既定 500）、各段階の待ち時間の上限は `--max-wait-ms`（既定 120000）です。精度はおよそ確認の間隔と 1 回の確認時間の和です。
- `result`: `recovered`（再応答あり）、`not_up_at_start`（最初から応答なし）、`no_disconnect`（切断が見えなかった）、`not_recovered`（上限までに戻らなかった）、`mistl_failed`（mistl の実行に失敗）、`stopped`（Ctrl+C）。
- トンネル経由では確認ごとに承認が要ります。計測する端末を一時的に記憶してから測ってください。

## 確認項目

実機での確認はまだ 1 件も行っていません。計測した人は、ここではなく自分の手元に記録し、公開するときは数値と条件だけを書いてください（room、ID、アドレス、プレイヤー名は書かない）。

| # | 確認 | 条件 | 状態 | 成功率 | ping_ms 中央値 | ping_ms p95 | 再接続 (ms) | メモ |
|---|---|---|---|---|---|---|---|---|
| 1 | 直接（基準） | ホストの PC で `--label direct` | 未実施 | | | | — | |
| 2 | 同じ PC でトンネル経由 | 1 台でホストと参加者（`25566:25565`） | 未実施 | | | | — | |
| 3 | 別の PC・同じ回線 | 参加者の PC で `--label tunnel` | 未実施 | | | | — | |
| 4 | 別の PC・別の回線 | モバイル回線や別の家から。ポート開放なし | 未実施 | | | | — | |
| 5 | 再接続（手動） | `recover` で、参加者側のトンネルを切ってつなぎ直す | 未実施 | — | — | — | | |
| 6 | 再接続（ネットワーク） | `recover --cycle-network` | 未実施 | — | — | — | | |
| 7 | 実際に遊ぶ | Minecraft で参加し、10 分ほど移動や建築をする | 未実施 | — | — | — | — | |
| 8 | 承認と記憶 | 承認、`--remember`、`trust --revoke` のあと再接続 | 未実施 | — | — | — | — | |
| 9 | OS | Windows / macOS / Linux で計測スクリプトを実行 | 未実施 | | | | — | |
