# tc-minecraft

[English](README.md) | 日本語 | [中文](README.zh.md)

改造していない **Minecraft Java Edition サーバー**を、**ポート開放なし**で、[MISTL](https://github.com/tik-choco/mistl) の TCP トンネル経由で友人と遊ぶための起動補助です。
Node.js の標準機能だけで動く小さなコマンド (追加パッケージなし) と、安全な設定のひな形があります。

> **非公式です。** このプロジェクトは Minecraft の公式製品ではなく、Mojang / Microsoft の承認や提携はありません。
> Minecraft サーバー本体や Mojang の素材を同梱、再配布、自動ダウンロードしません。

> **状態: 第 1 段階の最小デモ。** 起動補助は単体テストで確かめていますが、全体の動作は **Minecraft の実機 (サーバーとクライアント) ではまだ確認していません**。[docs/manual-checks.md](docs/manual-checks.md) を参照してください。

## できること

- `npm run init`: 安全なひな形から `server/server.properties` を作ります (既存のファイルは上書きしません)。
- `npm run check`: Java、`mistl`、サーバー jar、`eula.txt`、`server.properties` の危険な設定、ポート 25565 の使用状況を確かめ、次にすることを示します。何も変更しません。
- `npm run host`: チェックの後、**あなたが用意した** サーバー jar を起動し、公開と承認の手順を示します。Ctrl+C で `stop` を送り、ワールドの保存が終わるまで待ちます。
- `npm run join`: ホストの room に接続し、Minecraft に入力するアドレスを表示します。
- `npm run ping`: サーバーの応答時間 (直接またはトンネル経由) と、切断から再応答までの時間を測ります。

外部からつながる状態にする操作は、あなたが指定したとき (`--network-on`、`--publish`) だけ行います。

## 仕組み

```
  参加者の PC                                          ホストの PC

  Minecraft (クライアント)                             Minecraft サーバー (改造なし)
     │ localhost:25565                                 ▲ 127.0.0.1:25565 のみ
     ▼                                                 │ online-mode=true、ホワイトリスト
  mistl tunnel connect <room> 25565:25565              mistl tunnel serve 25565
     │                                                 ▲ ホストが接続要求ごとに承認
     └════════════ MISTL トンネル (ポート開放なし) ════┘
```

サーバーは `127.0.0.1` だけで待ち受けるので、ネットワークから直接は届きません。
友人はホストが承認した後にトンネル経由でだけ届き、Minecraft のアカウント確認 (`online-mode=true`) とホワイトリストもそのまま効きます。

承認の詳細、再接続、つながらないときの確認順は[手順書](docs/guide.ja.md)、遅延の計測は[計測と確認項目](docs/measure.ja.md)を参照してください。

## 必要なもの

- [Node.js](https://nodejs.org/) 18.17 以降 (起動補助を動かすためだけ)
- MISTL: `mistl` コマンド ([tik-choco/mistl](https://github.com/tik-choco/mistl))
- ホスト: 使う Minecraft サーバーのバージョンに合った Java と、[minecraft.net](https://www.minecraft.net/download/server) から **自分でダウンロードした** Minecraft Java Edition サーバー jar
- 全員: Minecraft Java Edition

## ホスト: 最短手順

```sh
git clone https://github.com/tik-choco/tc-minecraft.git
cd tc-minecraft
npm ci            # 依存パッケージはないので何もダウンロードしません
npm run init      # server/server.properties を作ります
```

1. Minecraft サーバー jar を自分でダウンロードし、`server/server.jar` として保存します。
2. [Minecraft EULA](https://aka.ms/MinecraftEULA) を読みます。**同意する場合だけ**、`server/eula.txt` を作り `eula=true` の 1 行を書きます。起動補助がこれを書くことはありません。
3. 確認して起動します:

   ```sh
   npm run check
   npm run host -- --network-on --publish
   ```

   - `--network-on`: `mistl network on` を実行し、`mistl network status` の state が on になるまで待ちます。
   - `--publish`: サーバーの準備ができたら `mistl tunnel start` と `mistl tunnel serve 25565` を実行し、room (`mistl tunnel room`) を表示します。
   - どちらも付けない場合、`npm run host` は `127.0.0.1` でサーバーを起動するだけで、同じコマンドを自分で実行するよう案内します。
4. サーバーのコンソール (同じ端末) で、自分も含めて遊ぶ人全員を追加します: `whitelist add <プレイヤー名>`
5. room は招待する友人にだけ **個別に** 送ってください。画面に表示するだけで、ファイルには保存しません。
6. 友人が接続してきたら、別の端末で承認または拒否します:

   ```sh
   mistl tunnel status              # 接続要求を見る
   mistl tunnel approve <id>        # --remember を付けると次回からその端末を信頼
   mistl tunnel deny <id>
   ```

ホスト自身も遊べます: Minecraft → マルチプレイ → ダイレクト接続 → `localhost`

その他のオプション: `--dir`、`--jar`、`--memory 2G`、`--java`、`--mistl`。`npm run host -- --help` を参照してください。

## 参加者: 最短手順

```sh
git clone https://github.com/tik-choco/tc-minecraft.git
cd tc-minecraft
npm run join      # 聞かれたら room を貼り付ける
```

- MISTL のネットワークが off なら、先に `mistl network on` を実行するか `--network-on` を付けます: `npm run join -- --network-on`
- 自分の PC でポート 25565 が使用中 (自分のサーバーなど) なら、別のローカルポートを使います: `npm run join -- --local-port 25566`
- Minecraft では **マルチプレイ → ダイレクト接続 → `localhost`** (`--local-port 25566` のときは `localhost:25566`)。正確なアドレスはコマンドが表示します。
- room はシェルの履歴に残らないよう、対話で入力します。`--room <room>` でも指定できます。

このリポジトリを使わなくても、MISTL だけで同じことができます:

```sh
mistl network on                              # mistl network status の state が on になるまで待つ
mistl tunnel connect <room> 25565:25565       # または 25566:25565 にして localhost:25566 に接続
```

## 終了方法

- **ホスト:** `npm run host` の端末で Ctrl+C を押す (または `stop` と入力)。起動補助がサーバーに `stop` を送り、ワールドの保存が終わるまで待ちます (最大 2 分。過ぎたら Java に終了を求めます)。`--publish` のときはその後 `mistl tunnel rm tcp:25565` を実行します。トンネル自体が不要なら `mistl tunnel stop` を実行します。
- **参加者:** Minecraft を終了し、`mistl tunnel ls` で項目を確かめて `mistl tunnel rm <項目>` で削除し、トンネル自体が不要なら `mistl tunnel stop` を実行します。

## 困ったとき

| 表示 / 症状 | すること |
|---|---|
| `Java was not found` | サーバーのバージョンに合った Java を入れるか、`--java <パス>` を指定します。 |
| `mistl was not found` | 端末で `mistl` が動くよう MISTL を入れるか、`--mistl <パス>` を指定します。 |
| `Server jar not found` | サーバー jar を自分でダウンロードして `server/server.jar` に保存するか、`--jar <パス>` を指定します。 |
| `eula.txt not found` / `EULA not accepted` | EULA を読み、同意する場合だけ `server/eula.txt` に自分で `eula=true` を書きます。 |
| `server-ip is ...` / `online-mode is not true` | `server/server.properties` を `server-ip=127.0.0.1`、`online-mode=true` に直します。online-mode を切らないでください。 |
| `Port 25565 is already in use` (ホスト) | 別のサーバーが動いています。先に止めます。 |
| `localhost:25565 is already in use` (参加者) | `npm run join -- --local-port 25566` を使い、`localhost:25566` に接続します。 |
| `MISTL network is off` | `mistl network on` を実行し (または `--network-on` を付け)、`mistl network status` の state が on になるまで待ちます。 |
| `Could not connect` (参加者) | room を確かめ、ホストにサーバーを公開したか・承認したかを聞き、`mistl tunnel status` を確かめます。 |
| Minecraft で「ホワイトリストに登録されていません」 | ホストがサーバーのコンソールで `whitelist add <あなたのプレイヤー名>` を入力します。 |

`npm run check` は結果を表示するだけです。`npm run host` や `npm run join` が先に進めないときは終了コード 1 で止まり、npm が最後に自分の `npm error` 行を足します。その上にある `[FAIL]` と `->` の行を読んでください。

## 現在の制限

- Minecraft の実機、別の PC、別の回線ではまだ確認していません。遅延も計測していません。[docs/manual-checks.md](docs/manual-checks.md) を参照してください。
- Java Edition (TCP) のみ。ポートは 25565 固定です。
- room の共有は手作業で、承認も別の端末で `mistl` を使って手作業で行います。
- MISTL のネットワークの状態は `mistl network status` の表示の文字から読み取ります。読み取れないときはそう表示して続けます。

## 今後の段階

今回の対象外です。最小デモが実機、別の PC、別の回線で確認でき ([docs/manual-checks.md](docs/manual-checks.md))、遊ぶ人にとって使う価値があると分かってから進めます。

- Bedrock Edition (UDP)
- サーバー側のプラグインや Mod (例: ゲーム内からの承認)
- MistLib の組み込み

## 責務の分担

| | 受け持つもの | 知らないもの |
|---|---|---|
| **MISTL** | 汎用の TCP/UDP トンネル、room、接続の承認と記憶、再接続 | Minecraft |
| **tc-minecraft** (このリポジトリ) | `server.properties` のひな形、起動補助、事前チェック、Server List Ping の計測、手順書、確認項目 | MISTL の内部 |

- 依存は **tc-minecraft → MISTL** の一方向だけです。公開されている `mistl` CLI を外部コマンドとして実行します。MISTL のソース、内部ファイル、内部 API、MISTL リポジトリのスクリプトは使いません。
- `mistl` の引数と出力の読み取りは、1 つのモジュール [`src/mistl.mjs`](src/mistl.mjs) にまとめています。
- MISTL に足りないものは、Minecraft 専用ではなく汎用の機能として要望します。今すぐ必要なものはありません。候補:
  - `mistl network status` と `mistl tunnel status` の機械可読な出力 (JSON など)
  - 接続が承認待ちであることを、参加者側から見分ける方法

## 開発

```sh
npm test          # node --test。Java、mistl、Minecraft、ネットワーク、ポートの待ち受けは使いません
```
