# BinTier

EasyTier 2.6.4 的 Windows 桌面管理器。用图形界面替代手写 TOML 配置和命令行参数，把「新建实例 → 导入内核 → 启动组网 → 看拓扑」串成一条可视化流程。

> 内核默认 **EasyTier 2.6.4 Stable**（不跟随 2.7.x 预发布版）。

<p align="center">
  <a href="https://wenwu.me"><img src="https://wenwu.me/screenshot-bt.png" alt="官网：wenwu.me" width="720"></a>
  <br>
  <sub><b>官网 <a href="https://wenwu.me">wenwu.me</a></b> · 作者主页 · 姊妹项目 <a href="https://gitee.com/Ru_Liu/bineasytier">BinEasyTier</a></sub>
</p>

---

## 目录结构

```
crates/
  bin-config/     实例配置模型与 TOML 序列化（[networking] / [peers] / [flags] 等段）
  bin-kernel/     内核实现在地管理：导入、版本探测、校验
  bin-rpc/        EasyTier RPC 客户端（走 -r 命令行模式，兼容 2.6）
  bin-platform/   Windows 平台能力：提权检测、TUN 适配器、路径
  bin-process/    子进程托管（Job Object 绑定，防孤儿进程）
  bin-state/      运行态模型：MetricsRing 环形缓冲、PeerSnapshot 差分、FaultCode
  bin-instance/   实例生命周期管理器（CRUD / start / stop / sample / adopt）
  bin-ipc/        IPC 命令层：21 条命令、IpcError 信封、bintier://event 事件
  bintier-app/    CLI 入口（bintier-cli.exe）
  bintier-desktop/ Tauri 2 桌面外壳（独立 workspace，见下方说明）
ui/               React 18 + Vite 前端（实例列表 / 拓扑 / 流量曲线 / 高级设置 / 总览页）
docs/             方案与设计文档
```

**为什么 `bintier-desktop` 单独成 workspace**：Tauri 官方仅支持 MSVC 工具链，而本机默认是 mingw(GNU)，tauri 的构建脚本在 GNU 下会以 `0xC0000005` 崩溃。所有业务逻辑都在 `bin-ipc` 里、不依赖 Tauri，因此可以普通单元测试；桌面壳只做壳。详见 `crates/bintier-desktop/README.md`。

---

## 构建

### 前置

- Rust 1.85+（实测 1.100.1）
- Node.js 18+（前端）
- 桌面壳额外需要 MSVC 链接环境，或使用仓库内的免安装方案（见下）

### 1. 前端（必须先做）

`ui/dist` 与 `dist/` 都在 `.gitignore` 里 —— 桌面壳编译时会把 `ui/dist` 嵌入二进制，**不先构建前端会得到一个空白壳**。

```bash
cd ui
npm install
npm run build
```

### 2. CLI（纯 Rust，任何工具链都能编）

```bash
cargo build --release -p bintier-app
# 产物：target/release/bintier-cli.exe
```

### 3. 桌面壳

```bash
cd crates/bintier-desktop
./build-msvc.sh build --release
# 产物：crates/bintier-desktop/target/release/bintier-desktop.exe
```

`build-msvc.sh` 用 `cargo-xwin` + `rust-lld` + gcc/ar/windres shim 组成免安装管理员权限的 MSVC 链接链，不需要装 Visual Studio。

生成安装包（需先装 NSIS 3 并加入 PATH）：

```bash
./build-msvc.sh bundle --release
```

---

## 运行

```bash
# 桌面端
./crates/bintier-desktop/target/release/bintier-desktop.exe

# CLI（与桌面端共用同一套 IPC 命令与数据目录）
./target/release/bintier-cli.exe ipc commands          # 列出全部命令
./target/release/bintier-cli.exe ipc call system_info '{}'
```

数据目录：`~/.bintier/`（实例配置、运行态、内核日志）。

TUN 组网需要管理员权限。未提权时启动 TUN 实例会收到 `E5001`，界面提供「以管理员重启」。

**关闭窗口不会退出程序**：点 X 只把窗口收到托盘（实例继续运行），托盘图标左键唤回、
右键菜单里才有「退出 BinTier」。Windows 首次运行会把新图标放进任务栏折叠区（`^`），
需要固定的话把它拖到任务栏上。

---

## 测试

```bash
cargo test --workspace --offline
# 196 passed / 0 failed（8 个套件）

cd crates/bintier-desktop && ./build-msvc.sh test --offline
# 2 passed / 0 failed（桌面壳：命令名规范 + 托盘退出标志默认值）
```

前端类型检查：

```bash
cd ui && npx tsc --noEmit
```

---

## 已知限制

- 仅支持 Windows（依赖 Job Object、TUN 适配器、提权 API）
- 内核在线下载未实现，需本地导入
- 安装包需要本机存在 NSIS 3；仓库只提供便携目录构建方式
- 体积最小的组网（单机 loopback）未做专门优化

---

## 文档

- `BinTier-产品化-方案-v3.0.md` —— 产品分期与信息架构（当前只完善 v0.1）
- `BinTier-Next-方案-v2.0.md` —— 早期技术选型评审记录
- `docs/` —— 设计细节

## 许可

未定。
