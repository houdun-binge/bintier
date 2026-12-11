# 隐私说明

## 我们不收集什么

BinTier 没有遥测、没有账号体系、没有后台分析服务。应用不会自动上传：

- 实例配置、网络名、虚拟 IP
- 成员、服务器、服务、ACL 档案
- 内核日志或应用日志

## 本地数据

数据默认在 `%USERPROFILE%\.bintier`：

- `instances/`：实例配置与日志
- `secrets/`：网络密钥（Windows DPAPI 保护）
- `logs/`：应用日志（本地滚动，保留 7 天）
- `diagnostics/`：你手动导出的诊断包

诊断包需要你主动点击导出，导出后也只存在本机；发给谁由你决定。

## 网络连接

应用只会在这些场景发起连接：

- 连接你配置的 EasyTier 对端（组网流量）
- 访问 GitHub Releases / API 获取内核版本列表与下载内核
- 检查更新（启用后）

## 删除数据

退出 BinTier 后删除 `%USERPROFILE%\.bintier` 即可；卸载程序不会自动删除该目录。
