# 0001 以 KernelSU 模块取代 `service.d` 单脚本

- 状态：已采纳
- 日期：2026-11-29

## 背景

0.9 版是一个放在 `/data/adb/service.d/90_hma_autoapply.sh` 的单文件脚本，开机由 `service.d` 机制执行并常驻。它存在三个问题：

1. 没有安装、升级、卸载的生命周期管理，删除文件即失去入口，出错后无法回滚；
2. 配置散落在脚本内的变量里，改模板要编辑脚本文本；
3. 没有状态查询与界面，排错只能 `ps` + `logcat`。

设备环境为 KernelSU（`ksud` 3.3.1），已具备模块安装、WebUI 与 `action.sh` 能力。

## 决策

改为标准 KernelSU 模块：

- 用 `module.prop` 声明 id、版本、描述；
- `customize.sh` 负责安装期初始化（配置、权限、命令入口、清理旧 `service.d` 脚本）；
- `service.sh` 负责开机拉起守护；`uninstall.sh` 负责停止与清理；
- 逻辑集中在 `bin/hma-autoapply`，同时提供 CLI 与 `action.sh` 入口；
- 用 `webroot/index.html` 提供设置界面，通过 KSU 桥接或静态状态文件读取数据。

## 后果

收益：

- 安装/升级/卸载有确定路径，`ksud module install` 一条命令完成；
- 配置与代码分离，`config.sh` 可保留跨版本；
- 有状态查询与图形界面，排错成本显著下降。

代价：

- 绑定 KernelSU，Magisk 环境需另行适配；
- 模块目录与数据目录分离，需要维护两处路径；
- 安装脚本出错会影响模块加载，`customize.sh` 必须保持幂等。

## 替代方案

| 方案 | 未采用原因 |
| --- | --- |
| 继续用 `service.d` 单脚本 | 无生命周期、无界面、升级即覆盖 |
| 做成独立 APK + Shizuku | 需要额外安装应用与授权链，权限路径更长 |
| Magisk 模块（`post-fs-data.d` + `service.d`） | 目标设备是 KernelSU，`ksud` 的模块管理更直接 |