# BinTier Android

手机直接进组网的客户端。当前处于 **M1**：能导入网络、连接、双向互通、干净断开。

## 它和桌面端有什么不同

桌面是「GUI 进程 + 独立内核进程 + 本地 RPC」。Android 上不适用：APK 里执行二进制在 Android 10+ 的
W^X 限制下很别扭，而 VPN 的 TUN fd 只能由 `VpnService` 交出来。这里是**内核跑在进程内**：

```
Compose UI → VpnService（建 TUN、拿 fd）→ JNI → EasyTier 内核
```

内核用的是 EasyTier 官方的 `easytier-contrib/easytier-android-jni`：
`libeasytier_android_jni.so` + `libeasytier_ffi.so`，arm64-v8a。

## 构建

需要的东西（本机都已装在 D 盘，脚本里按环境变量覆盖）：

| 依赖 | 本机位置 |
| --- | --- |
| JDK 21 | `D:\dev\jdk21` |
| Android SDK / NDK 27 | `D:\dev\android-sdk` |
| Gradle 8.9 | `D:\dev\gradle-8.9` |
| protoc | `D:\dev\protoc` |
| libclang（bindgen 用） | `D:\dev\libclang` |
| cargo-ndk | `D:\dev\cargo-tools\bin` |
| EasyTier 源码 | `D:\dev\easytier` |
| WinLibs gcc | `D:\tools\mingw64` |

一条命令：

```powershell
# 第一次需要先把 .so 编出来；之后改 Kotlin 只跑 gradle 很快
./build-apk.ps1 -BuildKernel
```

产物：`app/build/outputs/apk/debug/app-debug.apk`

安装：`adb install -r app/build/outputs/apk/debug/app-debug.apk`
（小米/HyperOS 需要打开开发者选项里的「USB 安装」；用 `adb shell pm install` 可以绕开部分拦截）

## 导入网络

App 里点「导入网络」，粘贴桌面端「分享」生成的 `bin://` 链接（聊天里点链接也会直接拉起），
或者直接贴 TOML。格式和桌面端一致：`bin://` + base64url(JSON)。

配置存在 SharedPreferences 里，用 **Android Keystore 的 AES-GCM 密钥加密**；密钥不出 Keystore。
仓库里不放任何真实网络配置或密钥。

## 交叉编译踩过的坑（改之前先看这里）

1. **本机没有 MSVC。** 必须用 `stable-x86_64-pc-windows-gnu` 工具链，并把 WinLibs 的 `gcc` 放进 PATH，
   否则 cargo 会去找 `link.exe` 然后失败。`rust-toolchain.toml` 里 pin 的工具链要用 `RUSTUP_TOOLCHAIN`
   环境变量覆盖。
2. **`kcp-sys` 在 Android 目标下缺 NDK sysroot。** bindgen 自己不会带 `-isystem`，连 `<stddef.h>`
   都找不到。补丁在 `patches/kcp-sys-android-sysroot.patch`，脚本会自动检查并应用。
3. **NDK 里没有 `libclang.dll`。** 用 PyPI 的 `libclang` wheel 解压出来，再把 NDK 的
   `lib/clang/18/include` 复制到它旁边（`lib/clang/18/include` 相对 dll 目录）。
4. **配置字段叫 `instance_name`，不是 `inst_name`。** 写错了内核会静默用 `default` 作为实例名，
   查询永远返回空，表现为「内核起来了但一直等不到地址」。
5. **`collectNetworkInfos` 的 JSON 是** `{"map": {实例名: {"my_node_info": {"virtual_ipv4": {...}}}}}`，
   虚拟地址在 `my_node_info.virtual_ipv4.address.addr`（uint32）。
6. **通知权限回调不能再调回调用方**，否则权限已授予时会自循环，`startVpn()` 永远执行不到。

## 已验证（2026-12-11，真机小米 2509FPN0BC / Android 17）

- 手机 `10.126.126.193/24` ↔ 桌面 `10.126.126.1/24`，双向 ping 0% 丢包，3-4 ms
- 桌面 `cli.exe peer` 里能看到 `android` 节点，p2p / tcp tunnel / NAT Symmetric
- 手机内核 2.7.1 与桌面 2.6.4 互通正常
- 断开后 `tun0` 释放、服务停止、桌面侧节点消失，无崩溃日志

## 下一步

- 通知里显示流量和断开按钮；异常退出自动重连
- 网络列表、节点列表、流量曲线
- 分应用代理（`addAllowedApplication` / `addDisallowedApplication`）
- 扫码导入（邀请二维码）
