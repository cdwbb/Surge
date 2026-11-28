# Tailscale Status

Surge 通用脚本面板，用于查看 Tailnet 设备状态并通过 Surge 策略对在线设备进行 HTTP 延迟探测。

## 文件

- `tailscale-status.sgmodule`：模块配置文件，包含参数、脚本调用和 Panel 设置。
- `tailscale-status.js`：查询 Tailscale API、整理设备状态并探测设备 HTTP 端口；模块通过 GitHub Raw 地址远程加载该脚本。

## 导入

从 GitHub Raw 导入模块：

```
https://raw.githubusercontent.com/cdwbb/Surge/main/Tailscale-Status/tailscale-status.sgmodule
```

## 配置参数

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `api_key` | 空 | Tailscale API Key（`tskey-api-...`） |
| `ts_policy` | `Tailscale` | Surge 中用于探测设备的策略名称 |
| `probe_port` | `80` | 默认 HTTP 探测端口 |
| `probe_map` | 空 | 按设备名指定端口，例如 `vm:8000;nas:5000` |
| `slow_ms` | `200` | 延迟达到该阈值时显示黄色状态点 |
| `self_host` | `surge` | 用于隐藏 Surge 自身临时节点的主机名关键字 |

## 面板

脚本由 GitHub Raw 远程加载，脚本更新检查间隔为 86400 秒（24 小时）；面板刷新间隔为 60 秒。在线设备会尝试 HTTP 探测；设备端口映射可覆盖默认探测端口。面板显示在线数量、设备状态、IP、完整设备名和探测延迟，并在设备 Key 临近到期时提示。

## 注意事项

- 需要配置 Tailscale API Key，并确保其权限足以读取 Tailnet 设备。
- HTTP 探测依赖所配置端口可响应；探测超时会显示 `—`，不代表设备一定离线。
- 延迟探测通过指定的 Surge 策略发出。
