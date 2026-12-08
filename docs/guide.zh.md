# 通过 MISTL 与朋友一起玩 Minecraft Java 服务器（操作指南）

[English](guide.en.md) | [日本語](guide.ja.md) | 中文

本指南说明朋友如何在不开放端口的情况下，通过 MISTL 的 TCP 隧道加入你的未修改的 Minecraft Java Edition 服务器。

> **非官方。** 本项目不是 Minecraft 官方产品，未经 Mojang 或 Microsoft 认可，也与其无关。
> 本仓库不包含、也不会自动下载 Minecraft 服务器。请自行从 [minecraft.net](https://www.minecraft.net/download/server) 获取服务器。请阅读 [EULA](https://aka.ms/MinecraftEULA)，只有在同意时才自行在 `eula.txt` 中写入 `eula=true`。

> **确认状态：** 以下步骤尚未在真实的 Minecraft 服务器和客户端、另一台电脑或不同网络上确认（[测量与确认项目](measure.zh.md#确认项目)）。
> `mistl` 命令的准确写法以 MISTL 的文档和 `mistl --help` 为准。隧道本身的规格（批准、记住、room、重新连接的细节）请参阅 [MISTL 的文档](https://github.com/tik-choco/mistl)。本指南不再重复。

本指南说明手动操作的步骤。使用辅助命令（`npm run init`、`check`、`host`、`join`）可以自动完成其中大部分，请参阅 [README](../README.zh.md)。

## 整体结构

```
  玩家的电脑                                          主机的电脑

  Minecraft（客户端）                                 Minecraft 服务器（未修改）
     │ localhost:25565                               ▲ 只监听 127.0.0.1:25565
     ▼                                               │ online-mode=true
  mistl tunnel connect <room> 25565:25565            mistl tunnel serve 25565
     │                                               ▲ 主机逐个批准每个连接
     └═══════════ MISTL 隧道（无需开放端口）══════════┘
```

## room 的处理

- 知道 room 的人可以向主机发送连接请求。**不要把 room 发布在公开场所**（社交媒体、公开频道、Issue、直播画面、截图等）。只单独发给你邀请的人。
- 不建议在此用途中开启自动批准（`auto_accept`）。一旦 room 泄露，陌生人就能直接到达你的服务器。请逐个批准请求，只记住你信任的设备。

## 主机

1. 在 `server.properties` 中设置：
   - `server-ip=127.0.0.1`：只接受来自本机的连接。隧道会把连接送到这个地址。不要留空或设为 `0.0.0.0`。
   - `online-mode=true`：不要关闭 Minecraft 的账号验证。
   - `server-port=25565`
   - 建议：`white-list=true` 和 `enforce-whitelist=true`。在服务器控制台中用 `whitelist add <玩家名>` 添加包括你自己在内的所有人。
2. 启动服务器，确认你自己的 Minecraft 能通过 `localhost` 进入。如果只想确认是否有响应，也可以运行 `node scripts/mc-ping.mjs --count 3`（[测量](measure.zh.md)）。
3. 按顺序准备 MISTL：

   ```sh
   mistl network on          # 等待 mistl network status 显示 on
   mistl tunnel start
   mistl tunnel room         # 把显示的 room 单独发给你邀请的人
   mistl tunnel serve 25565
   ```

4. 收到玩家的请求后进行批准（[批准](#批准)）：

   ```sh
   mistl tunnel status              # 查看收到的请求
   mistl tunnel approve <id>        # 批准
   mistl tunnel deny <id>           # 拒绝不认识的请求
   ```

## 玩家

1. 打开 MISTL 网络：

   ```sh
   mistl network on          # 等待 mistl network status 显示 on
   ```

2. 使用主机单独发给你的 room 进行连接：

   ```sh
   mistl tunnel connect <room> 25565:25565
   ```

3. 在 Minecraft Java Edition 中：多人游戏 → 直接连接 → 服务器地址输入 `localhost`。
4. 请主机批准你的请求。

如果你的电脑上 25565 端口已被占用（例如你自己也在运行服务器），请改用其他本地端口：

```sh
mistl tunnel connect <room> 25566:25565
```

此时 Minecraft 中的服务器地址为 `localhost:25566`。

## 批准

- **每个 TCP 连接都需要批准。** Minecraft 每次刷新服务器列表和每次加入时都会打开新的 TCP 连接，所以加入一次也可能产生多个请求。测量脚本的每次尝试也会打开新的连接。
- 批准信任的设备时加上 `--remember` 即可记住该设备。之后来自已记住设备的连接不需要再次批准（详情请参阅 MISTL 的文档）。

  ```sh
  mistl tunnel approve <id> --remember
  ```

- 使用 `trust --revoke` 取消记住。对于不再一起玩的人、丢失的设备以及仅为测量而临时记住的设备，请取消记住。

  ```sh
  mistl tunnel trust --revoke <id>
  ```

- 通过隧道之后，Minecraft 仍会检查每位玩家：`online-mode=true` 的账号验证和白名单。

## 结束

**主机**

1. 告诉玩家你要结束了。
2. 在服务器控制台输入 `stop`。服务器会保存世界后停止。
3. 用 `mistl tunnel ls` 确认公开的条目，用 `mistl tunnel rm <条目>` 移除（例如 `mistl tunnel rm tcp:25565`）。
4. 如果不再需要隧道，运行 `mistl tunnel stop`。

**玩家**

1. 在 Minecraft 中退出服务器。
2. 用 `mistl tunnel ls` 确认条目，用 `mistl tunnel rm <条目>` 移除。
3. 如果不再需要隧道，运行 `mistl tunnel stop`。

如果其他应用也在使用 MISTL，请不要运行 `mistl network off`。

## 重新连接

- **玩家退出后重新加入：** 如果隧道还在，只需再次连接 `localhost`。这是新的 TCP 连接，未被记住的设备需要再次批准。
- **主机重启服务器：** 等服务器启动完成后，玩家重新加入。如果连不上，主机用 `mistl tunnel status` 确认 25565 是否仍在公开，如果没有则运行 `mistl tunnel serve 25565`。
- **网络断开或电脑休眠：** 等待 MISTL 重新连接。如果没有恢复，玩家重新运行 `mistl tunnel connect`。主机用 `mistl tunnel room` 确认 room 是否变化，如有变化则重新单独发给邀请的人。
- 从断开到再次响应的时间可以用测量脚本的 `recover` 模式测量（[测量](measure.zh.md#测量重新连接)）。

## 连不上时的检查顺序

请从上到下依次检查：

1. **主机：服务器是否响应。** 在主机的电脑上运行 `node scripts/mc-ping.mjs --count 3`。如果一个 `ok` 都没有，请检查 Minecraft 服务器（是否已启动、`server-port`、`server-ip=127.0.0.1`）。
2. **主机：MISTL 的状态。** 确认 `mistl network status` 为 on，`mistl tunnel status` 中有 25565 的公开。
3. **玩家：MISTL 的状态。** 确认 `mistl network status` 为 on，`mistl tunnel ls` 中有连接条目。也确认 room 是否抄写正确（没有空格或换行）。
4. **玩家：本地端口。** 如果 25565 被占用，用 `25566:25565` 重新连接，并进入 `localhost:25566`。
5. **主机：等待批准的请求。** 用 `mistl tunnel status` 确认是否有等待批准的请求，并进行批准。
6. **玩家：通过隧道的响应。** 在玩家的电脑上运行 `node scripts/mc-ping.mjs --port 25565 --count 3`（如果改了本地端口则用 `--port 25566`）。
   - 有 `ok`：隧道是通的。请检查 Minecraft 侧（下一项）。
   - 持续出现 `failed_at` 为 `status` 的 `timeout`：TCP 连接能建立但没有响应。可能是在等待批准，或主机侧公开的目标有问题（尚未在真机上确认）。
   - `failed_at` 为 `connect`：本地的 `mistl tunnel connect` 可能没有在运行。
7. **Minecraft 侧。** 如果提示你不在白名单中，主机运行 `whitelist add <玩家名>`。也请确认版本是否一致、账号是否已登录。

隧道本身的问题（网络状态、重新连接、批准的行为）请参阅 [MISTL 的文档](https://github.com/tik-choco/mistl)。
