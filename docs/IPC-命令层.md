# IPC 命令层契约

命令的**唯一**实现体在 `crates/bin-ipc`：

```
前端 invoke("start_instance", {instanceId})  ─┐
                                              ├─→ bin_ipc::Backend  →  InstanceManager
bintier-cli ipc call start_instance '{...}'  ─┘        │
                                                    错误统一为 IpcError{code,message,hint,detail}
```

- 名字表：`bin_ipc::COMMANDS`（47 条；桌面壳另有 `dispatch_cmd` / `restart_elevated` / `open_service` / `service_copy_text` / `open_diagnostics_dir` / `hide_main_window` / `quit_and_stop_all` 等壳内命令不在表中）
- JSON 路由：`bin_ipc::dispatch(backend, name, args)`
- Tauri 薄壳：`crates/bintier-desktop/src/commands.rs`（1–3 行/条，只做类型映射）
- CLI 入口：`bintier-cli ipc call <name> '<json>'`（走 `dispatch`，与前端同一条路径）

## 参数约定

- 入参键名 **camelCase**（Tauri 2 会把 `instanceId` 映射到 Rust 的 `instance_id`）；
  入参结构体带 `#[serde(rename_all = "camelCase")]`，所以 `networkName` / `kernelVersion` /
  `corePath` 也是 camelCase。
- **返回值保持 snake_case**：`InstanceView` 等是从 Rust 数据直接序列化的只读视图，
  前端按 TS 类型读即可，不做二次改名（改名会让「后端视图」和「前端模型」两套字段漂移）。
- 缺参数 → `B1005`；键名不存在时 `detail` 只写键名，**绝不 dump 整个 args**（`create_instance` 的 args 含明文密钥）。
- 所有 `Result` 失败一律是 `IpcError`，前端按 `code` 分支，不解析文案。

## 命令表

| 命令 | 入参 | 返回 | 主要错误码 |
|---|---|---|---|
| `system_info` | — | `SystemView` | — |
| `dashboard_summary` | `fast?`（只读缓存不采样） | `DashboardView` | — |
| `listener_defaults` | — | `ListenersSection` | — |
| `list_networks` | — | `NetworkView[]` | — |
| `upsert_network` | `input: UpsertNetworkInput` | `NetworkView[]`（整表） | `B1005` |
| `list_servers` | — | `ServerView[]` | — |
| `add_server` | `input: AddServerInput` | `ServerView[]`（整表） | `B1005` |
| `update_server` | `serverId` + `input: UpdateServerInput` | `ServerView[]`（整表） | `B1005` |
| `remove_server` | `serverId` | `ServerView[]`（整表） | — |
| `list_services` | — | `ServiceView[]` | — |
| `add_service` | `input: AddServiceInput` | `ServiceView[]`（整表） | `B1005` |
| `update_service` | `serviceId` + `input: UpdateServiceInput` | `ServiceView[]`（整表） | `B1005` |
| `remove_service` | `serviceId` | `ServiceView[]`（整表） | — |
| `list_acl_rules` | — | `AclRuleView[]` | — |
| `upsert_acl_rule` | `ruleId?` + `input: UpsertAclRuleInput` | `AclRuleView[]`（整表） | `B1005` |
| `remove_acl_rule` | `ruleId` | `AclRuleView[]`（整表） | — |
| `preview_acl` | — | `string`（PowerShell 脚本，不执行） | — |
| `apply_acl` | — | `ApplyAclView {applied, script}` | `E5001`（未提权）`B1008`（防火墙写入失败） |
| `list_members` | — | `MemberView[]` | — |
| `upsert_member` | `memberId?` + `input: UpsertMemberInput` | `MemberView[]`（整表） | `B1005` |
| `remove_member` | `memberId` | `MemberView[]`（整表） | — |
| `invite_member` | `memberId` + `instanceId` + `includeSecret?` | `MemberInviteView {link, includes_secret, members}` | `B1005` |
| `export_diagnostics` | — | `DiagnosticsView {path, files, bytes}` | `B1900` |
| `purge_events` | — | `PurgeEventsView` | — |
| `list_instances` | — | `InstanceView[]` | — |
| `get_instance` | `instanceId` | `InstanceView` | `B1004` |
| `preflight_instance` | `instanceId` | `PreflightReport` | `B1004` |
| `instance_dir_path` | `instanceId` | `string` | `B1004` |
| `create_instance` | `input: CreateInstanceInput` | `InstanceView` | `E3001` `E3002` |

> **组网模式（`kind`）**：`tun`（默认，TUN 网卡，要管理员）/ `proxy`（无 TUN，本机 SOCKS5 端口进虚拟网，免管理员，`socks5Port` 必填）/ `relay`（无 TUN 纯转发，免管理员）。`proxy` 渲染 `[flags] no_tun = true` + 顶层 `socks5 = 端口`；preflight 仅 `tun` 检查提权，SOCKS5 端口并入占用检查；同 IP 冲突检测覆盖 `tun` + `proxy`。
| `update_instance` | `instanceId`, `patch: UpdateInstanceInput` | `InstanceView` | `B1001` `E1001` `E3001` |
| `remove_instance` | `instanceId` | `null` | `B1004` |
| `start_instance` | `instanceId` | `InstanceView` | `E1001` `E1004` `E2002` `E2004` `E3002` |
| `stop_instance` | `instanceId` | `InstanceView` | `B1002` |
| `restart_instance` | `instanceId` | `InstanceView` | 同上 |
| `list_kernels` | — | `KernelView[]` | — |
| `probe_kernel` | `version` | `string[]`（能力位） | `E1003` `E1005` |
| `import_kernel` | `input: {version, corePath, cliPath}` | `KernelView` | `E1002` |
| `verify_kernel` | `version` | `VerifyView` | `E1001` |
| `set_default_kernel` | `version` | `SystemView` | `E1001`（未安装） |
| `uninstall_kernel` | `version` | `KernelView[]` | `E3001`（默认内核 / 被实例占用）`E1001`（未安装） |
| `list_remote_kernels` | — | `RemoteKernelView[]` | `E1006` |
| `download_kernel` | `input: {version}` | `KernelView` | `E1001` `E1006` |
| `instance_metrics` | `instanceId` | `MetricsView` | — |
| `instance_detail` | `instanceId` | `InstanceDetailView` | — |
| `instance_topology` | `instanceId` | `TopologyView` | `B1002` `E4001` |
| `instance_node` | `instanceId` | `NodeView` | `B1002` `E4001` |
| `instance_routes` | `instanceId` | `RoutesView` | `B1002` `E4001` |

> `instance_detail` 是详情页的复合读：后端持有全局锁后只调用一次 `sample()`，同时产出
> `metrics` 与 `topology`，再单独补一次 `node`。两者出自同一拍，避免前端并发调
> `instance_metrics` / `instance_topology` 时各采一次样、peer 数与吞吐对不上。
> 非运行实例返回空 `metrics` 与空 `topology`、`node = null`；`node` 读取失败不影响整包。
| `instance_log` | `instanceId`, `lines?` | `LogTail` | `B1005` |

## 错误码空间

| 段 | 含义 | 来源 |
|---|---|---|
| `E1xxx` | 内核 | `bin_state::FaultCode`（与日志一字不差） |
| `E2xxx` | 进程 / 端口 / 网段 | 同上 |
| `E3xxx` | 配置 / 密钥 | 同上 |
| `E4xxx` | 控制面 | 同上 |
| `E5xxx` | 平台权限 / 驱动 | 同上 |
| `B1001` | 运行中不可编辑 | 命令层 |
| `B1002` | 未运行 | 命令层 |
| `B1003` | 已在运行 | 命令层 |
| `B1004` | 找不到实例 | 命令层 |
| `B1005` | 参数非法 | 命令层 |
| `B1006` | 未知命令 | 命令层 |
| `B1900` | 内部错误 | 命令层 |

`B` 段刻意不复用 `E` 段：`E` 码会被写进日志、诊断包和用户截图，语义一旦固定就不能再挪作他用。

## 事件（单通道）

`bintier://event`，1Hz 由 `backend.poll()` 产生，`kind` 判别：

| kind | 触发条件 | payload |
|---|---|---|
| `instance` | `InstanceStatus` **变化**才发（含 degraded 恢复） | `{ view: InstanceView }` |
| `topology` | peer diff 非空 | `{ id, diff }` |
| `metrics` | 每 1s，运行中的实例 | `{ sample: {id, tick, rate, avg_latency_ms} }` |
| `fault` | 控制面无响应（进程仍活） | `{ id, error: IpcError }` |

`instance` 必须去重：1Hz 无脑推会让前端每秒重渲染一次（有单测守着）。

## 语义边界（容易踩的三条）

1. **前置拒绝 ≠ 启动失败。**
   `start_instance` 先跑 preflight，缺内核/缺密钥/网段冲突直接返回 `E1xxx`/`E3002`/`E2004`，
   **不改状态机**——否则一次「缺内核」会把实例永久涂红，用户补好内核还得手动清故障。
   真正的启动失败（端口占用、spawn 失败、崩溃）才进 `Faulted`。

2. **运行中不可改配置。** `update_instance` 返回 `B1001`。改完不重启内核是不生效的，
   静默「改了但没用」比报错更坏。

3. **拓扑与流量来自同一次 `cli peer`。** 1Hz 采样里两个数字若分两次拉，曲线和拓扑会短暂对不上。

---

### 后加命令的边界

- **`list_networks` 只按网络名分组。** EasyTier 用 `name + secret` 共同标识网络，但 secret
  在本地是逐实例的 `dpapi:inst:<id>` 引用，彼此不可比，所以同名不同密钥的两组会被并成一组。
  等 secret 有可比较的指纹（哈希前缀）再收紧口径。UI 侧只在网络数 ≥2 时显示侧栏。

- **`upsert_network` 写的是档案，不是配置。** 档案（`networks.bin.toml`）只存备注与
  规划网段，**不参与 `core.toml` 生成**，因此运行中也能改，不需要先停实例。主键是网络名：
  改实例的网络名等于换了一个网络，旧档案留在盘上（再建同名网络时备注会回来）；
  `list_networks` 只返回至少有一个实例的网络，所以不会在侧栏留一个点进去是空的行。

- **`add/update/remove_server` 是实例的对端地址簿。** 档案（`servers.bin.toml`）按 **id** 主键、
  名字全局唯一，只存「名字 + `tcp://host:port` 地址 + 备注」，**不参与 `core.toml` 生成**——
  选了哪个地址是实例自己的 `peers` 字段（编辑时从下拉快选，落进实例配置后与地址簿解耦），
  删除地址簿条目不影响已填进实例的地址。地址只做形态校验（`scheme://host[:port]`），
  连通性由内核报错。四个命令都返回刷新后的整张列表，前端直接整体替换。

- **`purge_events` 不提供「全部清空」。** 它只删 `instance_id` 指向已删除实例的事件。
  原因：卡片上的「x 分钟前停止」只有事件流这一个可信来源（`status.since` 跨进程会被填成
  本次读取时刻），一键清空会把活实例的时间线一起抹掉。`OrphanEvents` 计数由
  `dashboard_summary.orphan_events` 给出，为 0 时前端不显示入口。

