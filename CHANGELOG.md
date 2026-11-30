# 变更记录

本文件记录 `HMA-Template-AutoApply` 的所有用户可见变更，格式遵循 [Keep a Changelog 1.1.0](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本 2.0.0](https://semver.org/lang/zh-CN/)。

版本事实源为仓库根目录的 `VERSION`，并与 `module/module.prop`（`version` / `versionCode`）、`module/bin/hma-autoapply`（`VERSION=`）、`module/webroot/index.html`（版本徽章）保持一致，由 `python3 tools/verify.py` 校验。

## [Unreleased]

暂无未发布变更。

## [1.3.0] - 2026-11-30

新增 HMA-OSS（Zygisk 模块形态）支持，可从旧版 HMA（LSPosed）迁移。

### 新增

- 宿主自动识别：优先使用 `/data/misc/hide_my_applist_*/config.json`（HMA-OSS，system_server 直接读取），缺失时回落到旧版 HMA 路径（应用配置与 systemkeys hook 配置）。
- `hma-autoapply migrate-oss`：把旧版 HMA 配置导入 HMA-OSS 数据目录，属主 `system:system`、权限 `0600`，模板与作用域原样保留。
- `status` / `status --json` 新增 `host` 字段（`oss` / `hma`），文本状态显示运行宿主。
- HMA-OSS 模式下写入即生效：服务用 FileObserver 监听 `config.json`，不再复制 hook 配置。
- 保护名单新增 `org.frknkrc44.hma_oss`；`sync` 每轮把保护名单（含宿主管理器自身）从作用域移除，旧配置同样被纠正。
- `hma-autoapply rescan` 一键重建：清空当前模板，扫描全部第三方应用（含保护名单里的管理器），重分黑名单与作用域；系统应用整体跳过，保护名单只影响作用域；WebUI 新增「一键重建」按钮。
- `rescan` 固定做深度探测：包名规则 + APK 内嵌 Hook 库 + Xposed 声明 + `ACCESS_SUPERUSER`，一次重建即可覆盖改机、注入与提权类应用。
- 识别不维护固定清单：删除写死的 `HIDE_ALWAYS` / `hide_managers`，新增厂商前缀 `bin.mt.*`、用途关键词 `*gametools*` / `*game.tools*` / `*modmenu*` / `*cheat*`，以及 `liblsplant`、`libsandhook`、`libdobby`、`libsubstrate`、`libfrida`、`liblspd`、`libxposed*` 库特征。
- 黑名单成员不再套用模板：全量候选先剔除模板成员，已在作用域的黑名单应用由 `scope_drop_tpl` 移出。

### 修复

- `scope_keys` 与 `del_entries` 改为按括号配平解析：HMA-OSS 的作用域条目含 `extraSettings` 等嵌套对象，按逗号切分会把内层字段当成包名（统计翻倍），`[^}]*` 删除还会截断结构。
- 深度探测在「stdin 已重定向为包名列表」的循环内调用 `pm path`，子进程读走循环输入导致 APK 路径为空，`--deep` 从不命中；现全部外部命令显式 `</dev/null`。
- APK 清单改为写入 `$DATA/.probe.list` 后直接 `grep`，不再经 `printf` 传变量，避免大 APK 触发 `Argument list too long`。

### 变更

- 配置属主按宿主切换：HMA 为 `u0_a353:u0_a353`，HMA-OSS 为 `system:system`，权限保持 `0600`。
- 版本由 `1.2.4` 升至 `1.3.0`（`versionCode` 10300）。

### 影响

- 迁移后模板 25 条、作用域 284 条原样保留；管理器自身条目在首次同步时移出作用域。
- 本机一键重建（深度探测）结果：已装 634、系统跳过 349、保护跳过 2、黑名单 21、作用域 264，模板与作用域无重叠，耗时约 3 分钟。
- 黑名单包含 `me.weishu.kernelsu`、`org.frknkrc44.hma_oss`、`bin.mt.termex`、`com.huluxia.gametools`、`top.bienvenido.saas.i18n`（`liblsplant.so`）等，均由规则命中。
- HMA-OSS 的「同类模块」安全模式只检查 `com.tsng.hidemyapplist` 与 `com.google.android.hmal` 是否安装，该判定与本模块无关。

## [1.2.4] - 2026-11-29

GitHub 公开发布后修复黑名单被整批回收的事故，加入快照与恢复通道。

### 修复

- `prune` 在 `pm list packages` 返回空列表时把模板 25 条、作用域 283 条全部判为失效并删除，HMA 界面显示黑名单 0 条。本机已从备份恢复为 25 / 283。
- `sync_once` 先核对安装列表条数，少于 30 条写日志 `sync: 安装列表异常（N 条），跳过本轮` 并整轮返回，`known.txt` 保持原值。
- `prune_pkgs` 增加第二道门槛：少于 30 条，或低于 `known.txt` 记录的一半，日志 `prune: 安装列表异常（N/K），跳过本轮`，返回码 4；`shield_prune` 输出「安装列表异常（当前可用包数不足），已跳过清理」。
- `known.txt` 只在名单可信时覆盖，一次坏读数不会清空基线。

### 新增

- 模板快照 `$DATA/tpl-backup.txt`：`sync_once` 在名单可信时、`tpl_add_apps` 与 `tpl_del_apps` 成功后写入，只在 `appList` 非空时覆盖。
- `hma-autoapply shield restore [包名...]`：无参数读快照；安装列表正常时只恢复仍在安装的包并报告跳过条数，安装列表异常时按快照全量写回。
- 测试补齐快照、恢复、异常名单跳过三类行为，`node --test` 32 项。

### 变更

- `module.prop` 描述改为「默认全量模式」。
- 版本由 `1.2.3` 升至 `1.2.4`（`versionCode` 10204）。

### 影响

- `pm` 读数异常时守护跳过整轮，条目与基线保持上一轮状态。
- 已装第三方应用仍全部套用模板，作用域 283 条；黑名单 25 条，`tpl-backup.txt` 与本机名单一致。

## [1.2.3] - 2026-11-29

本地交付。默认改为全量套用，已装第三方应用全部进入作用域。

### 变更

- 默认 `MODE=full`：所有已装第三方应用套用当前模板；新装应用下一轮补入，系统应用与 15 项保护名单照旧跳过。
- 作用域写入改为批量一次重写、一次 `publish`；本机 274 条新增一次落盘。
- 全量模式仍单独计算新装集合，root / LSPosed 识别继续生效。
- 候选过滤改为整批 `comm` 与 `grep -vxF -f`，不再逐包起进程。
- 版本由 `1.2.2` 升至 `1.2.3`（`versionCode` 10203）。

### 影响

- 本机作用域由 8 条增至 282 条，模板黑名单仍为 25 条。
- `once --full` 可随时手动全量；`set mode incremental` 恢复只处理新装。

## [1.2.2] - 2026-11-29

本地交付。按用户要求调整失效条目的判据：从未安装的条目也算失效。

### 变更

- 回收判据改为「包名不在 `pm list packages` 输出中即失效」，模板 `appList` 与 `scope` 一并删除；预置但从未安装的条目不再保留。
- `managed.txt` / `managed.scope.txt` / `seen.txt` 只作审计与排查用，不再参与回收判定。
- WebUI 开关文案改为「自动清理失效条目」，提示说明预置项也会被清理。
- 版本由 `1.2.1` 升至 `1.2.2`（`versionCode` 10202）。

### 影响

- 本机 `yh黑名单` 由 196 条收敛到 25 条，作用域由 91 条收敛到 8 条；清理前建议备份 HMA 配置。
- 预置风险名单被清空，需要时用 `shield scan --deep` 与 `shield apply` 重建。
- 作用域删除改为一次 sed 重写、一次 `publish`，避免逐条同步 hook 配置；整轮清理从 19 秒降到 8 秒。
- 增加回收互斥锁，守护与手动清理不再并发写同一批临时文件（实测并发时会写出 90 条的错误结果，已修复）。
- 回归测试增至 23 项，新增「批量删除只同步一次」用例。

## [1.2.1] - 2026-11-29

本地交付。修复 1.2.0 在真机 WebUI 上的两个问题。

### 修复

- 设置无法保存：`status --json` 漏掉 `shield_deep`，页面把它当作必需字段，实时状态每次都被判「字段不完整」，渲染与保存同时失效。补上该字段，并增加字段完整性测试。
- 点击「清理失效条目」卡顿或退出：回收流程对 196 条模板与 90 条作用域逐个起 `sed`/`grep`，空跑一次约 15 秒。改为把名单一次性读入 `awk`，实测降到 1 秒内；删除模板条目也改为一次求交集。
- 页面按钮增加「正在执行…」即时反馈，长任务期间不重复派发。

### 变更

- 版本由 `1.2.0` 升至 `1.2.1`（`versionCode` 10201）。
- `dist/` 增加 `hma_autoapply_1.2.1.zip`，保留 1.2.0 / 1.1.0 / 1.0.7 供回滚。
- 回归测试增至 22 项，新增 status 字段完整性用例。

### 升级说明

覆盖安装后重启设备，重新打开 WebUI 即可。配置、`seen.txt` 与托管清单保持不变。

## [1.2.0] - 2026-11-29

本地交付。卸载应用后自动回收模板与作用域条目，并重做 WebUI 操作区。

### 新增

- `shield prune`：清理已卸载应用的残留条目。判定依据是 `seen.txt` 里「曾安装过」的记录，或本模块的托管清单；预置在黑名单中、从未安装的条目保持原样。
- 配置项 `SHIELD_PRUNE`（默认 1）。守护每轮比较 `known.txt` 与当前安装列表，卸载包对应的模板与作用域条目自动移除，通知开启时一并提示。
- 托管清单：写入模板与作用域时记录来源包名；`seen.txt` 记录本机装过的包，两者共同决定回收资格。
- `status --json` 增加 `shield_prune` 与 `managed` 字段。
- WebUI 新增「卸载后自动清理」「深度检查 APK」开关、「立即清理失效条目」按钮与「托管」计数。

### 变更

- 版本由 `1.1.0` 升至 `1.2.0`（`versionCode` 10200）。MINOR：兼容新增功能与行为变更。
- WebUI 操作区重做：按「识别与黑名单 / 套用规则 / 守护进程 / 运行日志」分区；保存按钮固定在底部操作条，停止等危险操作单独降调，扫描、写入、清理收进同一卡片。
- `shield apply` 在写入后按 `SHIELD_PRUNE` 顺带清理失效条目；扫描与写入的深度跟随已保存的「深度检查 APK」开关。
- 回归测试增至 19 项，覆盖模板删除、空数组、回收范围与预置名单保护。

### 修复

- 删除已识别的 root / LSP 应用后，其包名一直留在模板 `appList`，在 HMA 中显示为不存在的条目。
- 作用域中由本模块写入的条目在卸载后同样残留，现在随托管清单一起回收。

### 升级说明

覆盖安装后重启设备。旧 `config.sh` 缺少 `SHIELD_PRUNE` 时按默认值 1 生效，任一次设置保存后写入文件。托管清单与 `seen.txt` 从本版开始记录；1.1.0 期间写入且已卸载的条目没有这两份记录，需要手工 `unapply`。本版之后的卸载会在下一轮守护自动回收，也可随时执行 `su -c "hma-autoapply shield prune"`。

## [1.1.0] - 2026-11-29

本地交付。新增 root / LSPosed 类应用识别，命中项自动写入当前模板黑名单。

### 新增

- `shield` 子命令：`list` 查看当前模板中已识别的条目，`scan` 只读扫描，`apply` 写入黑名单；`--deep` 增加 APK 结构与权限判定，`--weak` 把仅 dex 引用 `XposedBridge` 的条目也纳入。
- 配置项 `SHIELD`（默认 1）与 `SHIELD_DEEP`（默认 0）。守护每轮检查新装包，命中包名规则即写入模板 `appList`，命中项不进入 `scope`。
- WebUI 新增「自动识别 root / LSP 应用」开关与「识别并加入黑名单」按钮。
- 包名库覆盖 Root 管理器、Hook 框架、隐藏 / 冻结工具、虚拟框架与改机工具，参考 Maple Detector 附录 C、Ruru / ApplistDetector 与 LSPosed 模块规范。
- `tests/shield.test.cjs`、`tests/shield-deep.test.cjs`：分类、模板写入、Xposed 声明与权限判定。

### 变更

- 版本由 `1.0.7` 升至 `1.1.0`（`versionCode` 10100）。MINOR：兼容新增功能。
- `dist/` 保留 `hma_autoapply_1.0.7.zip`（回滚）与 `hma_autoapply_1.1.0.zip`（本版）。
- `status --json` 增加 `shield` 字段。

### 修复

- 模板 `appList` 提取限定在目标模板对象内，避免多模板时读到最后一个模板的名单。
- 识别用临时文件与守护的 `installed.txt` / `system.txt` 分离，避免并发写入截断列表。

### 升级说明

覆盖安装后重启设备。已有通知设置、配置与作用域保留；已装应用需执行一次 `su -c "hma-autoapply shield apply --deep"` 才会补进黑名单，之后新装应用由守护自动处理。

## [1.0.7] - 2026-11-29

本地交付。这次通知开关修复使用独立版本号，便于已安装 v1.0.6 的设备识别升级。

### 变更

- 版本升至 `1.0.7`（`versionCode` 10007）。本版包含此前在 v1.0.6 上验证的通知开关修复：整行可点、自动刷新保留草稿、保存后实时读回确认；通知和守护进程的运行逻辑与最终版 v1.0.6 一致。
- `dist/` 提供 `hma_autoapply_1.0.7.zip` 及 SHA-256 摘要，保留原始 `hma_autoapply_1.0.6.zip` 用于回滚。

### 升级说明

从 v1.0.6 覆盖安装后重启设备，再重新打开模块 WebUI。已有通知设置、配置、基线和作用域条目均保留，无需迁移。详见 [部署与分发](docs/deployment.md)。

## [1.0.6] - 2026-11-29

本地交付。修复通知开关的点击和保存，模板、作用域、增量同步规则与守护状态保持原样。

### 修复

- 「开启自动套用」「应用后发通知」两个开关点击无反应：`.sw` 用的是 `<span>`，内部 `<input>` 宽高为 0，点击落在装饰层 `<i>` 上，复选框收不到事件。改为 `<label class="sw">`，输入框铺满整个开关并置于最上层，装饰层 `pointer-events:none`。
- 页面每 15 秒自动刷新状态时会把表单回填为已保存值，未保存的开关与输入被覆盖，表现为「刚打开又自己关掉」。按字段保留草稿，自动轮询和手动刷新仍更新状态卡；确认保存后才回填对应控件。
- 修复 KernelSU v3.3.1 异步 `exec` 的回调参数：传入全局回调名，消费返回码、输出和错误。保存只写改过的值，并从模块实时读回；超时、缺少桥接或读回不一致时保留草稿，不再误报成功或重发写请求。单改通知不启动或停止守护。

### 变更

- 版本由 `1.0.5` 升至 `1.0.6`（`versionCode` 10006）。
- `dist/` 保留 `hma_autoapply_1.0.5.zip`（回滚）与 `hma_autoapply_1.0.6.zip`（本版）。
- 新增通知设置行为测试，并校验 WebUI 的表单行布局。

### 升级说明

覆盖安装即可，`config.sh` 与已写入的作用域条目保持不变。升级后重新打开 WebUI（必要时先强制停止 KSU 管理器）以加载新页面。

## [1.0.5] - 2026-11-29

交付方式：本地交付（2026-11-29），仓库未配置远程，产物与提交均留在本机。

本版为文档与构建维护版，模块运行时行为与 v1.0.4 一致。

### 新增

- `VERSION` 文件作为版本事实源，供打包脚本、校验脚本与文档引用。
- `tools/verify.py`：一键校验版本一致性、Shell 语法、Python 语法、WebUI 标签配平、文档齐备性、敏感信息与 dist 产物摘要。
- `.github/workflows/verify.yml`：在推送与 PR 时执行与本地相同的校验与打包步骤。
- `.gitattributes`、`.editorconfig`：统一 UTF-8、LF 换行与缩进，避免 Windows 检出破坏 Shell 脚本。
- `docs/architecture.md`、`docs/api.md`、`docs/deployment.md`、`docs/troubleshooting.md`、`docs/adr/`：模块架构、CLI/WebUI 接口、部署与回滚、故障排查与架构决策记录。
- `CONTRIBUTING.md`、`SECURITY.md`、`CODE_OF_CONDUCT.md`、`LICENSE`：协作流程、漏洞上报、行为准则与授权状态。

### 变更

- 版本由 `1.0.4` 升至 `1.0.5`（`versionCode` 10005）。PATCH 级：无接口与行为变更，仅文档、构建与元数据维护。
- `module/module.prop` 的 `author` 字段由 `operit` 改为 `相安`；`description` 同步为本版说明。
- `README.md` 重写：补充支持环境、安装、最小示例、验证入口与文档导航，目录结构与命令表按当前代码修订。
- `dist/` 仅保留 `hma_autoapply_1.0.4.zip`（上一版，用于回滚）与 `hma_autoapply_1.0.5.zip`（本版）；1.0.0–1.0.3 的历史产物移出。

### 修复

- `customize.sh` 安装时打印的版本硬编码为 `v1.0.0`，改为读取 `module.prop` 的 `version`。
- `customize.sh` 在 `modules_update` 阶段把 `/data/adb/ksu/bin/hma-autoapply` 指向临时目录，重启后符号链接悬空；改为优先指向 `/data/adb/modules/hma_autoapply`，并由 `service.sh` 每次开机重建。
- `customize.sh` 首次写入的默认配置缺少 `MODE` 与 `PROTECT_PKGS`，与 CLI 的默认值不一致。

### 升级说明

- 覆盖安装即可，`/data/adb/hma_autoapply/config.sh`、日志与基线在升级时保留，无需迁移。
- 回滚：刷回 `dist/hma_autoapply_1.0.4.zip`，配置与 HMA 中已写入的作用域条目不受影响。

## [1.0.4] - 2026-11-29

### 新增

- 守护进程每轮把状态写成静态快照 `module/webroot/status.js`（`window.HMA_STATUS={...}`），WebUI 打开即读，不再依赖 `ksu.exec` 回调。
- WebUI `loadStatic()` 回退：桥接不可用时改用 `<script src="status.js?t=...">` 拉取状态。
- 「接口自检」扩展到 5 种签名：4 种 `ksu.exec` 变体 + `ksu.spawn('/system/bin/sh', ['-c', cmd], ...)`。

### 修复

- KSU 管理器 WebUI 中 `ksu.exec` 存在但任何签名都拿不到回调时，页面状态、模板下拉、日志全部为空的问题。

## [1.0.3] - 2026-11-29

### 新增

- WebUI 等待桥接注入（最多 6 秒）、`ksu.exec` 四种签名自动探测并记忆生效签名。
- 「接口自检」按钮：输出 `ksu` 对象字段、生效签名与 CLI 路径。

### 修复

- 页面版本徽章固定为旧值、状态区长期显示「—」的问题。
- `post-fs-data.sh` 在部分设备上丢失执行位导致开机不生效。

## [1.0.2] - 2026-11-29

### 新增

- 双写 HMA 应用私有配置与 hook 系统配置（`/data/misc/systemkeys/hide_my_applist_*/config.json`）。
- `publish` / `sync-hook` 命令：手动把应用配置同步到 hook 配置。
- `status` 分别显示应用配置与 hook 配置的作用域条数。

### 修复

- 仅改应用配置时，重启后 hook 仍按旧配置过滤、图标不恢复的问题。

## [1.0.1] - 2026-11-29

### 新增

- `MODE=incremental` 默认模式：只处理基线之后新装的应用。
- 系统应用过滤（`pm list packages -s`）与 15 项内置保护名单（桌面、SystemUI、设置、权限控制器、KSU/Apatch/Magisk、LSPosed 管理器、HMA 自身）。
- `once --full` 显式全量、`baseline reset` 重建基线、`protect [list|add|del]` 管理保护名单。

### 修复

- 全量套用把桌面与系统 UI 卷入作用域，导致启动器隐藏大量应用图标的事故。

### 移除

- 默认全量套用行为（改为显式触发）。

## [1.0.0] - 2026-11-29

### 新增

- KernelSU 模块化：`module.prop`、`customize.sh`、`service.sh`、`post-fs-data.sh`、`uninstall.sh`、`action.sh`。
- `hma-autoapply` CLI 与守护进程：`status [--json]`、`start/stop/restart`、`once`、`templates`、`set/get`、`apply/unapply`、`use-template`、`log`。
- WebUI 设置面板：模板下拉、轮询间隔、开关、通知、跳过名单、日志与守护控制。
- `tools/build_zip.py` 打包脚本，产出 KSU 可直接刷入的 zip。

## [0.9.0] - 2026-11-29

### 新增

- 早期 `service.d` 单文件原型（`legacy/90_hma_autoapply.sh`）：轮询 `pm list packages` 差集并写入 HMA 作用域。