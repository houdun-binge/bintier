# bintier-desktop（Tauri 2 外壳）

**这里只有壳**：窗口、`invoke` 注册、1Hz 事件泵。所有命令逻辑在 `../bin-ipc`。

## 为什么本目录不在根 workspace 里

根 `Cargo.toml` 用 `exclude = ["crates/bintier-desktop"]`，本目录自带 `[workspace]`。

原因只有一个：**Tauri 官方只支持 MSVC 工具链，本机是 mingw（GNU）**。
实测（可复现）：

```
$ rustc -vV | grep host
host: x86_64-pc-windows-gnu

$ cargo build -p bintier-desktop
error: failed to run custom build command for `tauri v2.13.0`
  process didn't exit successfully: ...build_script_build (exit code: 0xc0000005, STATUS_ACCESS_VIOLATION)
```

`tauri` 自己的 `build.rs` 在 GNU 下直接 SIGSEGV（清 target 重建、`opt-level=1` 均复现），
与本项目代码无关。官方安装文档也只要求 MSVC。

把本目录排除后，`cargo build --workspace` / `cargo test --workspace` 在 GNU 下全绿；
命令层的行为由 `bin-ipc` 的 50 个单测 + `bintier-cli ipc call` 端到端覆盖。

## 在 MSVC 上构建

```powershell
# 1) 装 VS Build Tools（勾选「使用 C++ 的桌面开发」）+ WebView2 Runtime
rustup toolchain install stable-x86_64-pc-windows-msvc

# 2) 用 MSVC 工具链构建本目录（独立 workspace，不污染根 lock）
cd crates/bintier-desktop
cargo +stable-x86_64-pc-windows-msvc build

# 3) 开发期跑起来（需要一个前端 dev server 时改 tauri.conf.json 的 build.devUrl）
cargo +stable-x86_64-pc-windows-msvc run
```

`dist/` 里是**零依赖的调试页**（原生 JS，`withGlobalTauri`），
用于在没接 React 之前验证「命令 + 事件」是通的：列表、启动/停止、前置检查、事件流。

## 结构

| 文件 | 职责 |
|---|---|
| `src/main.rs` | `Backend::from_env()` → `manage(AppState)` → `generate_handler!` → 启动泵 |
| `src/commands.rs` | 21 个类型化 `#[tauri::command]`，每个 1–3 行，只调 `Backend` |
| `src/pump.rs` | 1Hz：`backend.poll()` → `app.emit("bintier://event", ev)` |
| `tauri.conf.json` | `frontendDist = dist`，`withGlobalTauri = true`，CSP 只允许 self |
| `dist/` | 调试页 |

## 通道决策（方案 §7.3）

**只走 `invoke`，不开本地 HTTP/WS 端口。**
127.0.0.1 不是安全边界：任意网页可 `fetch` 简单请求、`ws://` 不受 CORS 约束、
DNS rebinding 可绕同源。Tauri 的 IPC 只对自家 webview 可见，从根上消灭这类问题，
也省掉自造 token + Origin 校验。

## 与 CLI 的一致性

`bin-ipc::dispatch` 是同一张表的 JSON 入口，`bintier-cli ipc call <name> '<json>'`
直接调它。所以「CLI 通过」= 「前端 invoke 通过」，只有传输层不同。
