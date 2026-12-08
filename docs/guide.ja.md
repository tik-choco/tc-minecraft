# Minecraft Java サーバーを MISTL で友人と遊ぶ（手順書）

[English](guide.en.md) | 日本語 | [中文](guide.zh.md)

改造していない Minecraft Java Edition サーバーに、ポートを開けずに、MISTL の TCP トンネル経由で友人が参加するための手順です。

> **非公式です。** Mojang や Microsoft の公式製品ではなく、承認や提携もありません。
> このリポジトリは Minecraft サーバー本体を同梱も自動取得もしません。サーバーは [minecraft.net](https://www.minecraft.net/download/server) から自分で取得してください。[EULA](https://aka.ms/MinecraftEULA) を読み、同意する場合だけ、自分で `eula.txt` に `eula=true` と書いてください。

> **確認の状況:** この手順は、実際の Minecraft サーバー、クライアント、別の PC、別の回線ではまだ確認していません（[計測と確認項目](measure.ja.md#確認項目)）。
> `mistl` コマンドの正確な書式は、MISTL の文書と `mistl --help` を正とします。トンネル自体の仕様（承認、記憶、room、再接続の詳細）は [MISTL の文書](https://github.com/tik-choco/mistl) を見てください。この手順書では繰り返しません。

この手順書は手作業での手順です。起動補助 (`npm run init`、`check`、`host`、`join`) を使うと、多くを自動で行えます。[README](../README.ja.md) を参照してください。

## 全体の形

```
  参加者の PC                                        ホストの PC

  Minecraft（クライアント）                          Minecraft サーバー（改造なし）
     │ localhost:25565                               ▲ 127.0.0.1:25565 だけで待ち受け
     ▼                                               │ online-mode=true
  mistl tunnel connect <room> 25565:25565            mistl tunnel serve 25565
     │                                               ▲ ホストが接続ごとに承認
     └══════════ MISTL トンネル（ポート開放なし）══════┘
```

## room の扱い

- room を知っている人は、ホストに接続の要求を送れます。**room を公開の場所に載せないでください**（SNS、公開チャンネル、Issue、配信画面、スクリーンショットなど）。招待する人にだけ個別に送ってください。
- 承認を自動にする設定（`auto_accept`）は、この用途では勧めません。room が漏れたとき、知らない人がそのままサーバーに届いてしまいます。要求ごとに承認し、信頼する端末だけを記憶してください。

## ホスト

1. `server.properties` を次のとおりにします。
   - `server-ip=127.0.0.1`: 自分の PC の中からの接続だけを受け付けます。トンネルはこのアドレスに届けます。空欄や `0.0.0.0` にしないでください。
   - `online-mode=true`: Minecraft のアカウント確認を止めないでください。
   - `server-port=25565`
   - 勧める設定: `white-list=true` と `enforce-whitelist=true`。サーバーのコンソールで、自分を含む全員を `whitelist add <プレイヤー名>` で登録します。
2. サーバーを起動し、自分の Minecraft から `localhost` で入れることを確かめます。応答だけを確かめるなら `node scripts/mc-ping.mjs --count 3` も使えます（[計測](measure.ja.md)）。
3. MISTL を順に準備します。

   ```sh
   mistl network on          # mistl network status で on になるまで待つ
   mistl tunnel start
   mistl tunnel room         # 表示された room を、招待する人にだけ個別に送る
   mistl tunnel serve 25565
   ```

4. 参加者から要求が来たら承認します（[承認](#承認)）。

   ```sh
   mistl tunnel status              # 届いている要求を見る
   mistl tunnel approve <id>        # 承認する
   mistl tunnel deny <id>           # 知らない要求は拒否する
   ```

## 参加者

1. MISTL のネットワークを on にします。

   ```sh
   mistl network on          # mistl network status で on になるまで待つ
   ```

2. ホストから個別に受け取った room で接続します。

   ```sh
   mistl tunnel connect <room> 25565:25565
   ```

3. Minecraft Java Edition で「マルチプレイ」→「ダイレクト接続」→ サーバーアドレスに `localhost` と入力します。
4. ホストに承認を頼みます。

自分の PC で 25565 番ポートが使用中のとき（自分のサーバーを動かしているときなど）は、手元のポートを変えます。

```sh
mistl tunnel connect <room> 25566:25565
```

このときの Minecraft のサーバーアドレスは `localhost:25566` です。

## 承認

- **承認は TCP 接続ごとに必要です。** Minecraft は、サーバー一覧の更新と参加のたびに新しい TCP 接続を開きます。そのため 1 回参加するだけでも、要求が何件か届くことがあります。計測スクリプトも試行ごとに新しい接続を開きます。
- 信頼する端末は、`--remember` を付けて承認すると記憶されます。記憶した端末からの次の接続では承認を省けます（動きの詳細は MISTL の文書を見てください）。

  ```sh
  mistl tunnel approve <id> --remember
  ```

- 記憶を取り消すには `trust --revoke` を使います。もう一緒に遊ばない人、端末をなくした人、計測のために一時的に記憶した端末は取り消してください。

  ```sh
  mistl tunnel trust --revoke <id>
  ```

- トンネルを通った後も、Minecraft 側の確認は働きます。`online-mode=true` によるアカウント確認と、ホワイトリストです。

## 終了

**ホスト**

1. 参加者に終わることを伝えます。
2. サーバーのコンソールで `stop` と入力します。ワールドを保存してから止まります。
3. `mistl tunnel ls` で公開しているエントリを確かめ、`mistl tunnel rm <エントリ>` で外します（例: `mistl tunnel rm tcp:25565`）。
4. トンネルを使わないなら `mistl tunnel stop` を実行します。

**参加者**

1. Minecraft でサーバーから抜けます。
2. `mistl tunnel ls` でエントリを確かめ、`mistl tunnel rm <エントリ>` で外します。
3. トンネルを使わないなら `mistl tunnel stop` を実行します。

ほかのアプリでも MISTL を使っているときは、`mistl network off` は実行しないでください。

## 再接続

- **参加者が抜けて入り直すとき:** トンネルが残っていれば、もう一度 `localhost` に接続するだけです。新しい TCP 接続なので、記憶していない端末はもう一度承認が必要です。
- **ホストがサーバーを再起動したとき:** サーバーの起動が終わってから、参加者が入り直します。つながらないときは、ホストが `mistl tunnel status` で 25565 の公開が残っているかを確かめ、なければ `mistl tunnel serve 25565` を実行します。
- **回線が切れたときや PC がスリープしたとき:** MISTL の再接続を待ちます。戻らないときは、参加者が `mistl tunnel connect` をやり直します。room が変わっていないかを、ホストが `mistl tunnel room` で確かめ、変わっていたら招待する人に個別に送り直します。
- 切断してから再び応答するまでの時間は、計測スクリプトの `recover` で測れます（[計測](measure.ja.md#再接続の計測)）。

## つながらないときの確認順

上から順に確かめてください。

1. **ホスト: サーバーが応答するか。** ホストの PC で `node scripts/mc-ping.mjs --count 3` を実行します。`ok` が 1 件もなければ、Minecraft サーバー側を確かめます（起動しているか、`server-port`、`server-ip=127.0.0.1`）。
2. **ホスト: MISTL の状態。** `mistl network status` が on か、`mistl tunnel status` に 25565 の公開があるかを確かめます。
3. **参加者: MISTL の状態。** `mistl network status` が on か、`mistl tunnel ls` に接続のエントリがあるかを確かめます。room を写し間違えていないか（空白や改行が入っていないか）も確かめます。
4. **参加者: 手元のポート。** 25565 が使用中なら `25566:25565` で接続し直し、`localhost:25566` に入ります。
5. **ホスト: 承認待ちの要求。** `mistl tunnel status` に承認待ちの要求が残っていないかを確かめ、承認します。
6. **参加者: トンネル経由の応答。** 参加者の PC で `node scripts/mc-ping.mjs --port 25565 --count 3`（手元のポートを変えたなら `--port 25566`）を実行します。
   - `ok` がある: トンネルは通っています。Minecraft 側を確かめます（次の項目）。
   - `failed_at` が `status` の `timeout` が続く: TCP の接続はできても応答が返っていません。承認待ちや、ホスト側の公開先の問題が考えられます（実機では未確認）。
   - `failed_at` が `connect`: 手元の `mistl tunnel connect` が動いていない可能性があります。
7. **Minecraft 側。** 「ホワイトリストに登録されていません」と出たら、ホストが `whitelist add <プレイヤー名>` を実行します。バージョンの違いやアカウントのログイン状態も確かめます。

トンネルそのものの問題（ネットワークの状態、再接続、承認の動き）は、[MISTL の文書](https://github.com/tik-choco/mistl)を見てください。
