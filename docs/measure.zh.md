# 测量与确认项目

[English](measure.en.md) | [日本語](measure.ja.md) | 中文

`scripts/mc-ping.mjs` 使用 Minecraft Java Edition 的 Server List Ping（服务器列表用的查询）测量响应时间。只使用 Node.js 标准功能，不需要额外的包，也不需要 MISTL 的文件。它不会登录 Minecraft。

> **还没有测量值。** 尚未在真机上进行测量。下面的[确认项目](#确认项目)全部未实施。

## 测量内容

| 项目 | 含义 |
|---|---|
| `connect_ms` | 直到 TCP 连接建立 |
| `status_ms` | 从发送 Handshake 和 Status Request 到收到 Status Response |
| `ping_ms` | 从发送 Ping Request 到收到相同值的 Pong |

默认值：`127.0.0.1:25565`，20 次，每次尝试之间等待 1 秒，每次上限 5 秒，接收数据包上限 262144 字节。

## 用法

```sh
# 在主机的电脑上，直接连接服务器
node scripts/mc-ping.mjs --label direct --out direct.json

# 在玩家的电脑上，通过隧道（本地端口；如果用 25566:25565 连接则用 --port 25566）
node scripts/mc-ping.mjs --port 25565 --label tunnel --out tunnel.json

# 比较（差值 = tunnel - direct）
node scripts/mc-ping.mjs compare direct.json tunnel.json
```

主要选项：`--host`、`--port`、`--count`、`--interval-ms`、`--timeout-ms`、`--max-packet-bytes`、`--label`、`--out`、`--quiet`。全部选项见 `node scripts/mc-ping.mjs --help`。

- 结果 JSON 输出到标准输出（或 `--out` 指定的文件），进度输出到标准错误。按一次 Ctrl+C 会输出目前为止的结果并结束，剩余的尝试记为 `not_run`。
- 退出码：0 = 至少成功 1 次，1 = 成功 0 次（`recover` 中为没有再次响应），2 = 参数错误。

### 通过隧道测量时的批准

每次尝试都会打开新的 TCP 连接，所以通过隧道时**每次尝试都需要批准**（20 次就需要 20 次批准）。请选择以下之一：

- 主机逐次批准（减小 `--count`，增大 `--timeout-ms`）
- 主机用 `--remember` 临时记住测量用的设备，结束后用 `mistl tunnel trust --revoke <id>` 取消

等待批准的时间会计入 `status_ms` 或 `timeout`。为了与隧道的延迟区分，请比较在已记住状态下测得的结果。

## 结果的读法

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

（仅表示格式，数值不是测量值。）

- 分别统计 `planned`（计划）、`ok`（成功）、`failed`（失败）、`timeout`（超时）、`not_run`（未执行）。
- `success_rate` 的分母是 `planned`。
- `median`（中位数）和 `p95`（第 95 百分位，nearest-rank）只用成功的尝试计算。成功 0 次时为 `null`。
- 失败的尝试带有 `error`（简短代码）和 `failed_at`（阶段：`connect`、`status` 或 `ping`）。

| `error` | 含义 |
|---|---|
| `timeout` | 未在单次上限时间内完成 |
| `ECONNREFUSED` 等 `E...` | 操作系统的连接错误 |
| `closed` | 对方中途关闭了连接 |
| `bad_varint`、`bad_length`、`bad_packet` | 数据包的长度或格式损坏 |
| `packet_too_large` | 接收的数据包超过上限 |
| `unexpected_packet` | 意外的数据包类型 |
| `bad_json` | 无法读取 Status Response 的 JSON |
| `bad_pong` | Pong 的值与发送的值不同 |

分段到达的响应会先拼接再读取。遇到损坏的响应、超过上限或无响应时，结束该次尝试并进入下一次。

### 输出中不包含的内容

不会输出 room、Node ID、DID、主机名、IP 地址、玩家名和服务器描述。连接目标只记录为 `target`（`loopback` 或 `other`）和端口号。错误只记录简短代码，不输出操作系统的消息（可能包含地址）。也不显示 `mistl` 的输出。

即便如此，也请不要把测量结果文件提交到本仓库，也不要在 `--label` 中写名字或地点。

## 测量重新连接

测量从断开到再次响应的时间。

```sh
# 手动：确认有响应后，自己断开隧道或网络，再重新连接
node scripts/mc-ping.mjs recover --port 25565

# 关闭 MISTL 网络，3 秒后再打开
node scripts/mc-ping.mjs recover --port 25565 --cycle-network
```

- 手动：`recovery_ms` = 从第一次失败的检查开始，到下一次成功的检查结束。
- `--cycle-network`：依次运行 `mistl network off`、等待 `--hold-ms`（默认 3000）、运行 `mistl network on`。`recovery_ms` = 从 `mistl network on` 结束到下一次成功的检查结束。
- 检查间隔为 `--poll-ms`（默认 500），每个等待阶段的上限为 `--max-wait-ms`（默认 120000）。精度大约是检查间隔加上一次检查的时间。
- `result`：`recovered`（再次响应）、`not_up_at_start`（开始时就没有响应）、`no_disconnect`（没有观察到断开）、`not_recovered`（在上限内未恢复）、`mistl_failed`（运行 mistl 失败）、`stopped`（Ctrl+C）。
- 通过隧道时每次检查都需要批准。请先临时记住测量用的设备再测量。

## 确认项目

尚未在真机上进行任何确认。测量的人请把记录保存在自己手边，而不是这里；公开时只写数值和条件（不写 room、ID、地址、玩家名）。

| # | 确认 | 条件 | 状态 | 成功率 | ping_ms 中位数 | ping_ms p95 | 重新连接 (ms) | 备注 |
|---|---|---|---|---|---|---|---|---|
| 1 | 直接（基准） | 在主机的电脑上用 `--label direct` | 未实施 | | | | — | |
| 2 | 同一台电脑通过隧道 | 一台电脑同时作为主机和玩家（`25566:25565`） | 未实施 | | | | — | |
| 3 | 另一台电脑・同一网络 | 在玩家的电脑上用 `--label tunnel` | 未实施 | | | | — | |
| 4 | 另一台电脑・不同网络 | 从移动网络或另一个家庭网络连接；不开放端口 | 未实施 | | | | — | |
| 5 | 重新连接（手动） | `recover`；断开并重新连接玩家侧的隧道 | 未实施 | — | — | — | | |
| 6 | 重新连接（网络） | `recover --cycle-network` | 未实施 | — | — | — | | |
| 7 | 实际游玩 | 在 Minecraft 中加入，移动和建造约 10 分钟 | 未实施 | — | — | — | — | |
| 8 | 批准与记住 | 批准、`--remember`、`trust --revoke` 之后重新连接 | 未实施 | — | — | — | — | |
| 9 | 操作系统 | 在 Windows / macOS / Linux 上运行测量脚本 | 未实施 | | | | — | |
