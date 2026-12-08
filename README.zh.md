# tc-minecraft

[English](README.md) | [日本語](README.ja.md) | 中文

通过 [MISTL](https://github.com/tik-choco/mistl) 的 TCP 隧道，**无需开放端口**，就能和朋友一起在你自己的**未经修改的 Minecraft Java 版服务器**上游玩。
本仓库包含只使用 Node.js 标准功能的小型辅助命令（无额外依赖包）和一份安全的配置模板。

> **非官方项目。** 本项目不是 Minecraft 官方产品，未获得 Mojang 或 Microsoft 的认可，也与其没有关联。
> 本项目不包含、不再分发、也不会自动下载 Minecraft 服务器本体或任何 Mojang 素材。

> **状态：第一阶段的最小演示。** 辅助命令已有单元测试，但整体流程**尚未在真实的 Minecraft 服务器和客户端上验证**。请参阅 [docs/manual-checks.md](docs/manual-checks.md)。

## 功能

- `npm run init`：根据安全模板创建 `server/server.properties`（不会覆盖已有文件）。
- `npm run check`：检查 Java、`mistl`、服务器 jar、`eula.txt`、`server.properties` 中的危险设置以及 25565 端口是否被占用，并告诉你下一步该做什么。不做任何修改。
- `npm run host`：检查通过后启动**你自己准备的**服务器 jar，并显示如何分享和批准朋友。按 Ctrl+C 会发送 `stop` 并等待世界保存完成。
- `npm run join`：连接到主机的 room，并显示要在 Minecraft 中输入的地址。
- `npm run ping`：测量服务器的响应时间（直接或通过隧道），以及断开后恢复响应所需的时间。

只有在你明确指定时（`--network-on`、`--publish`），才会执行让外部可以连接的操作。

## 工作原理

```
  朋友的电脑                                           主机的电脑

  Minecraft（客户端）                                  Minecraft 服务器（未修改）
     │ localhost:25565                                 ▲ 仅 127.0.0.1:25565
     ▼                                                 │ online-mode=true、白名单
  mistl tunnel connect <room> 25565:25565              mistl tunnel serve 25565
     │                                                 ▲ 主机逐个批准连接请求
     └════════════ MISTL 隧道（无需开放端口）══════════┘
```

服务器只监听 `127.0.0.1`，因此无法从网络直接访问。
朋友只能在主机批准后通过隧道访问，Minecraft 的账号验证（`online-mode=true`）和白名单依然有效。

批准的细节、重新连接以及无法连接时的检查顺序请参阅[操作指南](docs/guide.zh.md)，延迟测量请参阅[测量与确认项目](docs/measure.zh.md)。

## 准备

- [Node.js](https://nodejs.org/) 18.17 或更高版本（仅用于运行辅助命令）
- MISTL：`mistl` 命令（[tik-choco/mistl](https://github.com/tik-choco/mistl)）
- 主机：与你的 Minecraft 服务器版本相符的 Java，以及**你自己**从 [minecraft.net](https://www.minecraft.net/download/server) 下载的 Minecraft Java 版服务器 jar
- 所有人：Minecraft Java 版

## 主机：快速开始

```sh
git clone https://github.com/tik-choco/tc-minecraft.git
cd tc-minecraft
npm ci            # 没有依赖包，不会下载任何东西
npm run init      # 创建 server/server.properties
```

1. 自己下载 Minecraft 服务器 jar，保存为 `server/server.jar`。
2. 阅读 [Minecraft EULA](https://aka.ms/MinecraftEULA)。**只有在你同意时**，创建 `server/eula.txt` 并写入一行 `eula=true`。辅助命令永远不会替你写入。
3. 检查并启动：

   ```sh
   npm run check
   npm run host -- --network-on --publish
   ```

   - `--network-on`：执行 `mistl network on`，并等待 `mistl network status` 的 state 变为 on。
   - `--publish`：服务器准备就绪后执行 `mistl tunnel start` 和 `mistl tunnel serve 25565`，并显示 room（`mistl tunnel room`）。
   - 不加这两个选项时，`npm run host` 只在 `127.0.0.1` 上启动服务器，并提示你自己执行同样的命令。
4. 在服务器控制台（同一个终端）中添加所有玩家，包括你自己：`whitelist add <玩家名>`
5. 只把 room **私下**发给你邀请的朋友。它只显示在屏幕上，不会保存到文件。
6. 朋友连接时，在另一个终端中批准或拒绝：

   ```sh
   mistl tunnel status              # 查看连接请求
   mistl tunnel approve <id>        # 加上 --remember 则下次信任该设备
   mistl tunnel deny <id>
   ```

你自己也可以游玩：Minecraft → 多人游戏 → 直接连接 → `localhost`

其他选项：`--dir`、`--jar`、`--memory 2G`、`--java`、`--mistl`。请参阅 `npm run host -- --help`。

## 玩家：快速开始

```sh
git clone https://github.com/tik-choco/tc-minecraft.git
cd tc-minecraft
npm run join      # 按提示粘贴 room
```

- 如果你的 MISTL 网络是 off，请先执行 `mistl network on`，或加上 `--network-on`：`npm run join -- --network-on`
- 如果你电脑上的 25565 端口已被占用（例如你自己的服务器），请使用其他本地端口：`npm run join -- --local-port 25566`
- 在 Minecraft 中：**多人游戏 → 直接连接 → `localhost`**（使用 `--local-port 25566` 时为 `localhost:25566`）。命令会显示准确的地址。
- 为了不在 shell 历史中留下 room，会以交互方式询问。也可以用 `--room <room>` 指定。

不使用本仓库，只用 MISTL 也能做到同样的事：

```sh
mistl network on                              # 等待 mistl network status 的 state 变为 on
mistl tunnel connect <room> 25565:25565       # 或改为 25566:25565，然后连接 localhost:25566
```

## 结束

- **主机：** 在 `npm run host` 的终端中按 Ctrl+C（或输入 `stop`）。辅助命令会向服务器发送 `stop`，并等待世界保存完成（最长 2 分钟，超时后请求 Java 结束）。使用 `--publish` 时，之后会执行 `mistl tunnel rm tcp:25565`。如果不再需要隧道，请执行 `mistl tunnel stop`。
- **玩家：** 退出 Minecraft，用 `mistl tunnel ls` 确认条目，用 `mistl tunnel rm <条目>` 删除；如果不再需要隧道，请执行 `mistl tunnel stop`。

## 常见问题

| 提示 / 现象 | 处理方法 |
|---|---|
| `Java was not found` | 安装与服务器版本相符的 Java，或指定 `--java <路径>`。 |
| `mistl was not found` | 安装 MISTL，使 `mistl` 能在终端中运行，或指定 `--mistl <路径>`。 |
| `Server jar not found` | 自己下载服务器 jar 并保存为 `server/server.jar`，或指定 `--jar <路径>`。 |
| `eula.txt not found` / `EULA not accepted` | 阅读 EULA，只有在同意时才自己在 `server/eula.txt` 中写入 `eula=true`。 |
| `server-ip is ...` / `online-mode is not true` | 把 `server/server.properties` 改为 `server-ip=127.0.0.1`、`online-mode=true`。请不要关闭 online-mode。 |
| `Port 25565 is already in use`（主机） | 已有其他服务器在运行，请先停止它。 |
| `localhost:25565 is already in use`（玩家） | 使用 `npm run join -- --local-port 25566`，并连接 `localhost:25566`。 |
| `MISTL network is off` | 执行 `mistl network on`（或加上 `--network-on`），并等待 `mistl network status` 的 state 变为 on。 |
| `Could not connect`（玩家） | 确认 room，询问主机是否已公开服务器、是否已批准你，并检查 `mistl tunnel status`。 |
| Minecraft 提示你不在白名单中 | 请主机在服务器控制台中输入 `whitelist add <你的玩家名>`。 |

`npm run check` 只显示结果。`npm run host` 或 `npm run join` 无法继续时会以退出码 1 结束，npm 会在最后追加它自己的 `npm error` 行。请阅读这些行上方的 `[FAIL]` 和 `->` 行。

## 当前限制

- 尚未在真实的 Minecraft 服务器和客户端、其他电脑或不同网络上验证，也尚未测量延迟。请参阅 [docs/manual-checks.md](docs/manual-checks.md)。
- 仅支持 Java 版（TCP），端口固定为 25565。
- room 需要手动分享，批准也需要在另一个终端中用 `mistl` 手动完成。
- MISTL 网络状态是从 `mistl network status` 的输出文字中读取的。无法读取时会提示并继续。

## 后续阶段

不在本次范围内。只有在最小演示已在真实设备、其他电脑和不同网络上验证（[docs/manual-checks.md](docs/manual-checks.md)），并且确认玩家觉得值得使用之后，才会继续推进。

- Bedrock 版（UDP）
- 服务器端插件或 Mod（例如在游戏内批准）
- 集成 MistLib

## 职责划分

| | 负责 | 不涉及 |
|---|---|---|
| **MISTL** | 通用的 TCP/UDP 隧道、room、连接的批准与记住、重新连接 | Minecraft |
| **tc-minecraft**（本仓库） | `server.properties` 模板、启动辅助、事前检查、Server List Ping 测量、操作指南、确认项目 | MISTL 内部 |

- 依赖只有 **tc-minecraft → MISTL** 一个方向。本仓库把公开的 `mistl` CLI 作为外部命令运行，不使用 MISTL 的源代码、内部文件、内部 API 或 MISTL 仓库中的脚本。
- `mistl` 的参数和输出读取集中在一个模块 [`src/mistl.mjs`](src/mistl.mjs) 中。
- 如果 MISTL 缺少某些功能，我们会作为通用功能提出，而不是 Minecraft 专用功能。目前没有必需的功能。候选：
  - `mistl network status` 和 `mistl tunnel status` 的机器可读输出（例如 JSON）
  - 从玩家一侧判断连接正在等待批准的方法

## 开发

```sh
npm test          # node --test；不需要 Java、mistl、Minecraft、网络或监听端口
```
