# 0006 用分层规则识别 root / LSPosed 类应用

- 状态：已采纳
- 日期：2026-11-29

## 背景

模块已有 `PROTECT_PKGS`，用于保证桌面、SystemUI、KSU、LSPosed 管理器等不被写入作用域；但它不负责「让被隐藏的应用看不到这些工具」。HMA 的模板 `appList` 才是被隐藏的应用名单：`scope` 里的应用套用模板后，看不到 `appList` 中的包。

同类需求在环境检测应用中已有成熟做法：Maple Detector 的附录 C 直接列出风险应用 / 隐藏工具 / Root 管理器包名；Ruru / ApplistDetector 通过 `PackageManager` 比对可疑包名并读取 Xposed 模块声明；LSPosed 模块本身有 `assets/xposed_init`、`META-INF/xposed/` 等固定结构。只按包名匹配会漏掉改名的管理器、无明显特征名的 LSPosed 模块，以及只声明 root 授权权限的客户端。

## 决策

1. **包名层（快速，默认开启）**：四组精确清单 `SHIELD_ROOT` / `SHIELD_LSP` / `SHIELD_VIRT` / `SHIELD_TOOL`，加若干包含匹配（`magisk`、`kernelsu`、`lsposed`、`zygisk`、`shizuku` 等）。清单参考 Maple Detector 附录 C、Ruru / ApplistDetector 的公开条目，保留项目自身验证过的包名。
2. **APK 层（`--deep`）**：读取 `pm path` 得到的 APK，检查 `assets/xposed_init`、`META-INF/xposed/`、manifest 中的 `xposedmodule` / `xposedminversion` / `xposedsharedprefs`。这些是 Xposed / LSPosed 模块的稳定结构，不依赖包名。
3. **权限层（`--deep`）**：`dumpsys package` 中声明 `android.permission.ACCESS_SUPERUSER` 的应用视为 root 授权客户端。
4. **弱信号不自动写入**：仅 dex 引用 `de/robv/android/xposed/XposedBridge` 的应用标为 `lsp?`，默认只展示，`--weak` 才写入。普通应用也可能引用该 API 做检测，不能作为强证据。
5. **只写 `appList`**：识别结果追加到当前模板的 `appList`，不新增 `scope`，不改 `PROTECT_PKGS`，命中项也不套用模板。写入用 `awk` 按模板对象定位，去重并回读条数，随后 `publish_sys`。
6. **守护只处理新装包**：`SHIELD=1` 时每轮只对 `installed - known` 的包做包名判定；`SHIELD_DEEP=1` 才额外做 APK 判定。全量复查由 `shield apply --deep` 手动触发，避免 8 秒轮询里扫描数百个 APK。

## 后果

收益：

- 覆盖比单一包名表更广，改名的 LSPosed 模块也能被 APK 结构识别；
- 强信号才自动写入，降低把普通应用加入黑名单的概率；
- 判定过程可解释：`shield scan` 输出类别与依据（`name` / `apk` / `manifest` / `perm` / `dex`）。

代价：

- `--deep` 需要逐包 `unzip` 与 `dumpsys`，本机 283 个第三方应用约 21 秒，不适合每轮守护；
- 包名库需要随新管理器更新，维护成本高于纯结构检测；
- 仍可能漏报：加固或重打包的模块可以移除 Xposed 特征，此时只能依赖包名与人工补充；
- 写入 `appList` 只影响 HMA 的隐藏视图，不改变系统实际安装状态，也不替代 Root 隐藏方案。

## 替代方案

| 方案 | 未采用原因 |
| --- | --- |
| 只维护包名清单 | 漏报改名或重打包的模块，无法覆盖无特征包名 |
| 扫描 `/data/adb/modules` 后按目录名匹配应用 | 模块目录与已装应用没有稳定对应关系，且部分管理器不落该目录 |
| 检测运行中的 `lspd` / maps | 识别的是框架是否存在，不是「哪个应用是模块」，无法映射到包名 |
| 用 `pm dump` 全量解析权限 | 本机该命令无输出，`dumpsys package` 更稳定；全量逐个解析过慢 |
| 把所有可疑工具一次性写入 | 误报会影响用户正常使用，且难以回滚 |
