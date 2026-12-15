# BinTier

EasyTier 2.6.4 的 Windows 桌面管理器。用图形界面替代手写 TOML 配置和命令行参数，把「新建实例 → 导入内核 → 启动组网 → 看拓扑」串成一条可视化流程。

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

---

## 目录结构

```
crates/
  bin-config/     实例配置模型与 TOML 序列化（[networking] / [peers] / [flags] / [secure_mode] 等段）+ 网络档案
  bin-kernel/     内核实现在地管理：导入、版本探测、校验
  bin-rpc/        EasyTier RPC 客户端（走 -r 命令行模式，兼容 2.6）
  bin-platform/   Windows 平台能力：提权检测、TUN 适配器、路径
  bin-process/    子进程托管（Job Object 绑定，防孤儿进程）
  bin-state/      运行态模型：MetricsRing 环形缓冲、PeerSnapshot 差分、FaultCode
  bin-instance/   实例生命周期管理器（CRUD / start / stop / sample / adopt）
  bin-ipc/        IPC 命令层：31 条命令、IpcError 信封、bintier://event 事件
  bintier-app/    CLI 入口（bintier-cli.exe）
  bintier-desktop/ Tauri 2 桌面外壳（独立 workspace，见下方说明）
ui/               React 18 + Vite 前端（总览 / 网络侧栏 / 实例列表 / 拓扑 / 流量曲线 / 高级设置）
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
# 产物：crates/bintier-desktop/target/release/BinTier.exe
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
./crates/bintier-desktop/target/release/BinTier.exe

# CLI（与桌面端共用同一套 IPC 命令与数据目录）
./target/release/bintier-cli.exe ipc commands          # 列出全部命令
./target/release/bintier-cli.exe ipc call system_info '{}'
```

数据目录：`~/.bintier/`（实例配置、运行态、内核日志）。

TUN 组网需要管理员权限。未提权时点 TUN 实例的「启动」会先弹出权限提示（不是首页常驻告警），
可直接「以管理员重启」；绕过提示启动失败时仍会收到 `E5001` 人话卡。

**关闭窗口不会退出程序**：点 X 只把窗口收到托盘（实例继续运行），托盘图标左键唤回、
右键菜单里才有「退出 BinTier」。Windows 首次运行会把新图标放进任务栏折叠区（`^`），
需要固定的话把它拖到任务栏上。

**同时只跑一个**：再次双击程序不会开出第二个窗口，只会把已有窗口叫回前台（
托盘隐藏状态同样有效），新进程立刻退出。可执行文件直接叫 `BinTier.exe`，
和窗口标题一致，任务管理器里不会再看到 `bintier-desktop.exe`。

---

## 测试

## 推送

- 默认双推：`git pushall`（Gitee + GitHub 并行，约 5 秒）
- 单推：`git push`（Gitee）/ `git push github master`（SSH 443）

```bash
cargo test --workspace --offline
# 265 passed / 0 failed（17 个测试目标；含服务/ACL/成员 IPC 集成测试与提权参数用例）

cd crates/bintier-desktop && ./build-msvc.sh test --offline
# 11 passed / 0 failed（桌面壳：命令名规范、托盘菜单/提示语、故障通知文案、单实例参数）
```

前端类型检查：

```bash
cd ui && npx tsc --noEmit
```

---

## 功能一览

- **总览**：状态带（运行中 / 在线节点 / 直连·中转 / 总吞吐 / 平均延迟 + 2 分钟曲线）+ 告警条 + 实例卡片网格（迷你曲线）
- **网络侧栏**：实例按网络名分组过滤；选中网络可编辑档案（备注 + 规划网段，只存本机 `networks.bin.toml`，不进内核参数）
- **事件流**：新建 / 启停 / 故障 / 删除留痕（落盘 `timeline.jsonl`，重启与 CLI 触发都可见）；指向已删除实例的失效记录可一键清理
- **实例**：新建走四步向导（基础 → 网络 → 传输 → 确认），编辑为单页；启动 / 停止 / 重启 / 前台观察；`bin://` 分享串导出与粘贴导入
- **内核**：随包自带 2.6.4（`kernel/` 目录，启动自动导入）；支持在线下载其他版本（GitHub Releases，自动走系统代理）与本地导入；多内核共存，实例可各自指定版本；版本探测 + SHA256 校验
- **拓扑 / 流量**：实时节点图（本机 / 其他用户 / 服务器，虚拟 IP 与延迟）；1Hz 采样曲线，标注数据来源
- **高级设置**：传输协议、P2P、性能与系统、网络服务、安全模式 5 组，逐键映射内核 2.6.4 真实键位（含 `[secure_mode]` 段）
- **服务**：把进网后常用的入口存成书签（HTTP/HTTPS、远程桌面、SSH、共享文件夹）；「打开」调用系统客户端，不改内核配置
- **安全（ACL）**：把允许/阻止规则翻译成本机 Windows 防火墙规则；只对私有/虚拟网段生效，支持命令预览，应用需管理员
- **成员**：本地成员簿与角色（所有者/成员/访客）；邀请复用 `bin://` 链接，可含密钥，导入走新建向导
- **诊断包**：设置页一键导出 zip（配置摘要、实例状态、最近事件与日志尾部，不含密钥）
- **托盘**：关窗收进托盘，组网不中断；顶栏电源按钮或托盘右键退出

## 已知限制

- 仅支持 Windows（依赖 Job Object、TUN 适配器、提权 API）
- 安装包需要本机存在 NSIS 3；仓库只提供便携目录构建方式
- ACL 是**本机** Windows 防火墙代偿（EasyTier 2.6.4 无标签 ACL），不影响同网络其他成员
- 体积最小的组网（单机 loopback）未做专门优化
- `list_networks` 只按网络名分组：同名不同密钥的实例会被并成一组（密钥是逐实例 DPAPI 引用，暂不可比较）
- 在线下载依赖 `curl.exe` + `tar.exe`（Windows 10 1803+ 自带）；GitHub API 未认证限流 60 次/时，超限自动降级 Atom feed（可设 `GITHUB_TOKEN` 提额）

---

## 文档

- [BinTier For Android](https://github.com/houdun-binge/BinTier-For-Android) —— 手机端客户端，独立仓库（Compose + EasyTier JNI）
- [Wiki](https://github.com/houdun-binge/bintier/wiki) —— 用户手册 / 构建指南 / 常见问题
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
