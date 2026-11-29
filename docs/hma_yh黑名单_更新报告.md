# HMA「yh黑名单」模板更新报告

- 时间：2026-11-29 09:05
- 目标设备：23127PN0CC（Android 16，KernelSU root）
- 操作对象：Hide My Applist（com.tsng.hidemyapplist）v3.8.3.r520
- 配置文件：`/data/user/0/com.tsng.hidemyapplist/files/config.json`
- 模板：`yh黑名单`（黑名单模式 isWhitelist=false）
- 条目数：184 → **195**（新增 11 条，全部来自检测结果为「可疑/重要」的软件）

## 本次并入的 11 个包名

| # | 包名 | 检测页中的判定 |
|---|------|----------------|
| 1 | com.vmos.pro | 重要：虚拟框架（3.1.0） |
| 2 | com.byyoung.setting | 可疑（S-22.1.0.7） |
| 3 | com.coderstory.toolkit | 可疑 + Xposed 模块（核心破解，Android 9-16） |
| 4 | com.lerist.fakelocation | 可疑（1.3.10） |
| 5 | com.modify.installer | 可疑 + Xposed 模块（强制修改默认安装器/卸载器） |
| 6 | com.sevtinge.hyperceiler | 可疑 + Xposed 模块（Make HyperOS Great Again!） |
| 7 | com.wn.app.np | 可疑（3.1.37） |
| 8 | com.xayah.databackup.foss | 可疑（2.0.11） |
| 9 | top.bienvenido.saas.i18n | 可疑（1.0.12） |
| 10 | me.neko.fckvip | Xposed 模块 |
| 11 | cc.ioctl.tmoe | Xposed 模块（Telegram 客户端增强） |

一键复制版（每行一个，可直接粘进搜索框）：

```
com.vmos.pro
com.byyoung.setting
com.coderstory.toolkit
com.lerist.fakelocation
com.modify.installer
com.sevtinge.hyperceiler
com.wn.app.np
com.xayah.databackup.foss
top.bienvenido.saas.i18n
me.neko.fckvip
cc.ioctl.tmoe
```

## 备份与回滚

| 文件 | 说明 |
|------|------|
| `/sdcard/hma_config_before.json` | 改动前的原始配置 |
| `/sdcard/hma_config_backup_20261129_090552.json` | 落盘时自动备份（与上者一致） |
| `/sdcard/hma_config_after.json` | 写入后的新配置（已通过 JSON 解析校验） |

回滚命令（root shell）：

```sh
am force-stop com.tsng.hidemyapplist
cat /sdcard/hma_config_before.json > /proc/1/root/data/user/0/com.tsng.hidemyapplist/files/config.json
chown u0_a353:u0_a353 /proc/1/root/data/user/0/com.tsng.hidemyapplist/files/config.json
chmod 600 /proc/1/root/data/user/0/com.tsng.hidemyapplist/files/config.json
```

## 生效范围

配置文件 `scope` 段已有 89 个应用套用 `yh黑名单`，包含本次触发告警的检测器 `com.chunqiunativecheck`、`com.chunqiu.detector`、`com.tsng.applistdetector`、`io.liankong.riskdetector`、`com.reveny.nativecheck` 等。

新配置对目标应用在**下次启动时**生效：结束目标应用进程后重开，或直接重启手机。已勾选 LSPosed 作用域的应用保持勾选即可。

## 自检方式

HMA 首页 → 模板管理 → `yh黑名单` → 应用列表，搜索上面任意包名，条目应处于选中状态；顶部计数应为 195。
