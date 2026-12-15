# BinTier

EasyTier 2.6.4 的 Windows 桌面管理器。用图形界面替代手写 TOML 配置和命令行参数，在 V3「网络现场」中完成「连接网络 → 配置实例 → 启动组网 → 实时查看」。

> 内核默认 **EasyTier 2.6.4 Stable**（不跟随 2.7.x 预发布版）。

<p align="center">
  <a href="https://wenwu.me"><img src="official-site.png" alt="官网：wenwu.me" width="720"></a>
  <br>
  <sub><b>官网 <a href="https://wenwu.me">wenwu.me</a></b> · 作者主页 · 姊妹项目 <a href="https://gitee.com/Ru_Liu/bineasytier">BinEasyTier</a></sub>
</p>

## 界面一览

<p align="center">
  <a href="docs/screenshots/v3-field.png"><img src="docs/screenshots/v3-field.png" alt="网络现场：hub、设备卡与实时连接状态" width="720"></a>
  <br>
  <sub><b>网络现场</b> —— hub + 设备卡 + 实时吞吐/延迟；支持浅色/深色主题、命令面板（Ctrl+K）与通知</sub>
</p>

<p align="center">
  <table>
    <tr>
      <td width="50%"><a href="docs/screenshots/v3-network-workspace.png"><img src="docs/screenshots/v3-network-workspace.png" alt="网络工作台：概览、成员、服务、安全、路由与日志" width="340"></a></td>
      <td width="50%"><a href="docs/screenshots/v3-instance-workspace.png"><img src="docs/screenshots/v3-instance-workspace.png" alt="实例工作台：流量、路由、日志、配置与实例编辑" width="340"></a></td>
    </tr>
    <tr>
      <td align="center"><sub><b>网络工作台</b> —— 概览 / 成员 / 服务 / 安全（ACL）/ 路由 / 日志 / 网络档案</sub></td>
      <td align="center"><sub><b>实例工作台</b> —— 流量 / 路由 / 日志 / 配置；支持编辑与删除实例</sub></td>
    </tr>
    <tr>
      <td width="50%"><a href="docs/screenshots/v3-kernel-center.png"><img src="docs/screenshots/v3-kernel-center.png" alt="内核中心：已安装内核、在线下载、校验与本地导入" width="340"></a></td>
      <td width="50%"><a href="docs/screenshots/v3-connect-network.png"><img src="docs/screenshots/v3-connect-network.png" alt="连接一张网络：创建新网络或加入已有网络" width="340"></a></td>
    </tr>
    <tr>
      <td align="center"><sub><b>内核中心</b> —— 管理已安装版本，支持在线下载、校验、设默认与本地导入</sub></td>
      <td align="center"><sub><b>连接网络</b> —— 创建新网络或加入已有网络，支持地址簿与高级参数</sub></td>
    </tr>
  </table>
</p>

## 下载

从 [Releases](https://github.com/houdun-binge/bintier/releases/latest) 下载 Windows x64 安装包：

- `BinTier_<version>_x64-setup.exe`（推荐，NSIS）
- `BinTier_<version>_x64_en-US.msi`（MSI）

安装包自带 EasyTier 2.6.4 内核，首次启动自动导入；TUN 组网需要管理员权限。

---

## 目录结构

```
crates/
  bin-config/     实例配置模型与 TOML 序列化（[networking] / [peers] / [flags] / [secure_mode] 等段）+ 网络档案
  bin-kernel/     内核实现在地管理：导入、在线下载、版本探测、校验
  bin-rpc/        EasyTier RPC 客户端（走 -r 命令行模式，兼容 2.6）
  bin-platform/   Windows 平台能力：提权检测、TUN 适配器、路径
  bin-process/    子进程托管（Job Object 绑定，防孤儿进程）
  bin-state/      运行态模型：MetricsRing 环形缓冲、PeerSnapshot 差分、FaultCode
  bin-instance/   实例生命周期管理器（CRUD / start / stop / sample / adopt）
  bin-ipc/        IPC 命令层：47 条命令、IpcError 信封、bintier://event 事件
  bintier-app/    CLI 入口（bintier-cli.exe）
  bintier-desktop/ Tauri 2 桌面外壳（独立 workspace，见下方说明）
ui/               React 18 + Vite 前端（V3 网络现场 / 网络工作台 / 实例工作台 / 内核中心 / 设置）
docs/             设计文档（IPC 契约等）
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
npm ci
npm test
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
# 产物：crates/bintier-desktop/target/release/BinTier.exe
```

`build-msvc.sh` 用 `cargo-xwin` + `rust-lld` + gcc/ar/windres shim 组成免安装管理员权限的 MSVC 链接链，不需要装 Visual Studio。

本地 `build-msvc.sh` 使用 MSVC 替身链且不启用 updater；正式安装包由 GitHub Actions 的 Release 工作流以 `--features updater` 构建，并生成 updater 签名文件。

生成安装包（需先装 NSIS 3 并加入 PATH）：

```bash
./build-msvc.sh bundle --release
```

---

## 运行

```bash
# 桌面端
./crates/bintier-desktop/target/release/BinTier.exe

# CLI（与桌面端共用同一套 IPC 命令与数据目录）
./target/release/bintier-cli.exe ipc commands          # 列出全部命令
./target/release/bintier-cli.exe ipc call system_info '{}'
```

数据目录：`~/.bintier/`（实例配置、运行态、内核日志）。

界面默认进入 V3「网络现场」（`#/`）；旧界面保留在 `#/legacy`，`#/v3` 为兼容别名，`#/lab` 为实验路由。

TUN 组网需要管理员权限。未提权启动 TUN 实例时，V3 会弹出启动失败对话框，并提供「以管理员重启」「编辑配置」「查看日志」等下一步动作；也可以直接以管理员身份运行 `BinTier.exe`。

**关闭窗口会询问处理方式**：点 X 后可选择「取消」、「最小化到托盘」（实例继续运行，左键点托盘图标重新打开）或「退出并关闭所有实例」（逐个优雅停止正在运行的实例后退出）。托盘右键菜单也有「退出 BinTier」。Windows 首次运行会把托盘图标放进任务栏折叠区（`^`），需要固定时把它拖到任务栏上。

**同时只跑一个**：再次双击程序不会开出第二个窗口，只会把已有窗口叫回前台（
托盘隐藏状态同样有效），新进程立刻退出。可执行文件直接叫 `BinTier.exe`，
和窗口标题一致，任务管理器里不会再看到 `bintier-desktop.exe`。

---

## 测试

```bash
cd ui
npm test
# 21 passed / 0 failed（3 个测试文件：model / advanced / share）

npx tsc --noEmit

cargo test --workspace --offline --locked
# 265 passed / 0 failed；1 个联网下载 E2E 按设计忽略

cd crates/bintier-desktop
./build-msvc.sh test --offline
# 11 passed / 0 failed
```

---

## 功能一览

- **网络现场**：默认入口 `#/`；hub、设备卡、Inspector、设备列表、命令面板（`Ctrl+K`）、通知面板、浅色/深色主题与首次启动空态
- **连接网络**：新建或加入网络；支持 TUN / 无 TUN 代理 / 仅中转、DHCP / 静态 IP、SOCKS5、服务器地址簿、内核版本与高级参数
- **网络工作台**：概览、成员、服务、安全（ACL）、路由、日志与网络档案（备注 + 规划网段）
- **实例工作台**：流量、路由、日志、配置；支持编辑与删除实例；编辑时密钥留空不轮换、页面不回显
- **内核中心**：随包自带 EasyTier 2.6.4 并自动导入；在线目录、下载进度、校验、设默认、卸载与本地导入；实例可单独选择内核版本
- **地址簿 / 成员 / 服务**：地址簿增删改并可在新建或编辑实例时插入；本地成员簿与角色；服务书签调用系统客户端
- **安全（ACL）**：把允许/阻止规则翻译成本机 Windows 防火墙规则；只对私有/虚拟网段生效，支持命令预览，应用需管理员
- **设置**：通用（开机自启、启动恢复、日志保留、更新、诊断）、网络、内核、地址簿、外观、关于；诊断包不含密钥
- **启动与退出**：启动失败弹窗给出故障类型和修复入口；关闭窗口可取消、最小化到托盘或退出并关闭所有实例
- **分享与体验**：`bin://` 分享链接由后端拼接，邀请默认不含密钥；Manrope Variable 随包；720px 以下小屏布局已在浏览器 demo 验证

## 已知限制

- 仅支持 Windows（依赖 Job Object、TUN 适配器、提权 API）
- 正式安装包由 GitHub Actions 的 Release 工作流构建；本地生成 NSIS / MSI 需要安装 NSIS 3 并加入 `PATH`
- 桌面窗口当前最小宽度为 960px；720px 以下的响应式布局目前在浏览器 demo 中可用
- ACL 是**本机** Windows 防火墙代偿（EasyTier 2.6.4 无标签 ACL），不影响同网络其他成员
- 体积最小的组网（单机 loopback）未做专门优化
- `list_networks` 只按网络名分组：同名不同密钥的实例会被并成一组（密钥是逐实例 DPAPI 引用，暂不可比较）
- 在线下载依赖 `curl.exe` + `tar.exe`（Windows 10 1803+ 自带）；GitHub API 未认证限流 60 次/时，超限自动降级 Atom feed（可设 `GITHUB_TOKEN` 提额）

---

## 文档

- [BinTier For Android](https://github.com/houdun-binge/BinTier-For-Android) —— 手机端客户端，独立仓库（Compose + EasyTier JNI）
- [Wiki](https://github.com/houdun-binge/bintier/wiki) —— 用户手册 / 构建指南 / 常见问题
- `docs/V3-现状与交接.md` —— V3 网络现场实现、验证记录与剩余任务
- `docs/IPC-命令层.md` —— 47 条命令契约、错误码空间、事件通道
- `docs/发布打包.md` —— 便携目录、压缩包与 NSIS/MSI 安装包步骤
- `docs/OpenWrt-指引.md` —— 路由器侧 EasyTier 接入与排查
- `docs/兼容性.md` —— 支持矩阵与发版前人工验证清单
- `docs/威胁模型.md` —— 资产、信任边界、威胁与已知缺口
- `docs/代码签名.md` —— 签名方案对比、SignPath 申请材料与流水线接法
- `SECURITY.md` / `PRIVACY.md` / `SUPPORT.md` —— 安全报告、隐私说明、报障流程
- `EULA.md` —— 最终用户许可协议模板（发布前需法务复核）

## Code signing policy

发布产物的签名策略见 [CODE_SIGNING_POLICY.md](./CODE_SIGNING_POLICY.md)。
当前安装包**尚未签名**，签名方案与接入步骤见
[`docs/代码签名.md`](./docs/代码签名.md)。

## 许可

本项目代码以 [Apache-2.0](./LICENSE) 许可发布（含显式专利授权条款）。

分发包中捆绑的第三方组件（EasyTier 内核、Wintun、WinDivert 等）适用其各自的上游许可证，详见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
