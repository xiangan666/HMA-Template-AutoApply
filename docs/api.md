# 接口参考

本模块对外只有两个接口面：命令行 `hma-autoapply` 与 WebUI（`module/webroot/index.html`）。两者共用同一份配置与状态输出，没有网络接口。

- 命令入口：`/data/adb/ksu/bin/hma-autoapply`（指向 `/data/adb/modules/hma_autoapply/bin/hma-autoapply` 的符号链接）
- 数据目录：`/data/adb/hma_autoapply`
- 调用身份：root（`su -c`）

## 1. 命令总览

```
hma-autoapply status [--json]
hma-autoapply start | stop | restart | daemon
hma-autoapply once [--full] | sync [--full]
hma-autoapply templates [--json]
hma-autoapply set <template|interval|enable|notify|skip|mode> <value>
hma-autoapply get <template|interval|enable|notify|skip|mode>
hma-autoapply config
hma-autoapply apply <pkg...> | unapply <pkg...>
hma-autoapply use-template <模板名>
hma-autoapply protect [list|add <pkg>|del <pkg>]
hma-autoapply shield [list|scan [--deep|--weak]|apply [--deep]|prune|restore [pkg...]]
hma-autoapply rescan
hma-autoapply migrate-oss
hma-autoapply baseline [reset]
hma-autoapply publish | sync-hook
hma-autoapply log [n]
hma-autoapply version
```

无参数或未知子命令时打印用法摘要，退出码 0。

### 1.1 status

输出人类可读的状态块：

```
模块版本: 1.3.0
守护状态: 运行中 pid=13819
开关    : ENABLE=1
工作模式: full（全量套用已装应用）
当前模板: yh黑名单（模板隐藏条目 21 个）
运行宿主: HMA-OSS（模块模式）
轮询间隔: 8s
通知提示: NOTIFY=1
识别名单: SHIELD=1 / SHIELD_DEEP=0（root/LSP 类新装应用自动写入模板黑名单）
条目回收: SHIELD_PRUNE=1（不在安装列表的条目自动移出模板与作用域，托管 21 条）
跳过名单: （空）
保护名单: 16 个（桌面/SystemUI/设置/KSU/LSPosed/HMA 等）
HMA 配置: /data/misc/hide_my_applist_hjwqhiealizxbbxm/config.json
Hook 配置: /data/misc/systemkeys/hide_my_applist_ttshkbtbntinpbqf/config.json（旧版 HMA 遗留）
已安装  : 634 个包
覆盖条目: 264 条
基线包数: 634
最近日志:
  ...
```

`status --json` 先输出一行 `-----`，随后输出单行 JSON，与 `status.js` 内容一致。

### 1.2 status --json 字段

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `version` | string | CLI 版本，如 `1.3.0` |
| `shield` | number | 自动识别开关（1 / 0） |
| `shield_deep` | number | 新装时是否追加 APK 结构与权限判定（1 / 0） |
| `shield_prune` | number | 失效条目自动回收开关（1 / 0） |
| `managed` | number | 托管清单条目数（模板中由本模块写入的包） |
| `running` | bool | 守护进程是否存活（`pid` 文件 + `kill -0` 双重判断） |
| `pid` | number | 守护进程 pid，未运行为 `0` |
| `enable` | number | `ENABLE` 配置值，`1` 开启 |
| `mode` | string | `full`（默认）或 `incremental` |
| `template` | string | 当前模板名 |
| `interval` | number | 轮询间隔（秒） |
| `notify` | number | `NOTIFY` 配置值 |
| `skip` | string | 跳过名单，空格分隔 |
| `installed` | number | `pm list packages` 去重后的包数 |
| `scoped` | number | HMA 应用配置中 `scope` 条目数 |
| `applist` | number | 当前模板 `appList` 条目数 |
| `baseline` | number | `known.txt` 行数 |
| `protect` | string | 保护名单，空格分隔 |
| `templates` | string[] | HMA 内模板名列表 |
| `host` | string | 运行宿主：`oss`（HMA-OSS）或 `hma`（旧版 HMA） |

示例：

```json
{"version":"1.3.0","running":true,"pid":13819,"enable":1,"mode":"full","template":"yh黑名单","interval":8,"notify":1,"shield":1,"shield_deep":0,"shield_prune":1,"managed":21,"skip":"","installed":634,"scoped":264,"applist":21,"baseline":634,"protect":"com.miui.home ...","templates":["yh黑名单"],"host":"oss"}
```

字段值直接拼接自 Shell 变量，模板名或跳过名单中含 `"` 会破坏 JSON 合法性；模板名建议不含双引号与反斜杠。

### 1.3 start / stop / restart

| 命令 | 行为 | 输出 |
| --- | --- | --- |
| `start` | `setsid` 拉起 `daemon`，`sleep 1` 后确认 `pid` | `守护进程已启动 pid=N` / `守护进程已在运行 pid=N` / `启动动作已发出，运行日志: <path>` |
| `stop` | 先 `TERM` 再 `KILL`，随后 `pkill -f "hma-autoapply daemon"` 兜底，删除 `pid` | `守护进程已停止` |
| `restart` | `stop` → `sleep 1` → `start` | 两段输出依次出现 |

`start`/`stop` 结束都会重写 `webroot/status.js`。

### 1.4 once / sync

`once` 与 `sync` 等价，前台执行一轮同步。

- `once`：按 `MODE` 执行；`--full` 强制全量；
- `once --full`：强制全量（候选 = 已安装 − 已在作用域）。

输出两种形态：

```
本次新套用 3 个 | 跳过：系统 12 / 保护 8 / 名单 1 | 已装 650
保持最新 | 跳过：系统 12 / 保护 8 / 名单 1 | 已装 650
```

配置不存在时输出 `HMA 配置尚未就绪: <path>` 并写入日志 `HMA 配置缺失: <path>`。

### 1.5 templates

```sh
su -c "hma-autoapply templates"         # 每行一个模板名
su -c "hma-autoapply templates --json"  # ["yh黑名单","工作资料"]
```

模板识别依赖配置中的 `"<名>":{"isWhitelist"` 结构。

### 1.6 set / get / config

| 键 | 取值 | 效果 |
| --- | --- | --- |
| `template` | 模板名 | 等价 `use-template`：改写全部 `applyTemplates` 并保存 |
| `interval` | 2–120 | 下一轮生效（守护每轮重读配置），不做范围校验 |
| `enable` | `0`/`1` | `0` 时守护空转，不再写配置 |
| `notify` | `0`/`1` | 批量套用后发系统通知 |
| `shield` | `0`/`1` | 新装 root/LSP 类应用自动写入模板黑名单 |
| `shield_deep` | `0`/`1` | 新装时追加 APK 结构与授权权限判定 |
| `shield_prune` | `0`/`1` | 自动回收不在安装列表中的模板与作用域条目（默认 1） |
| `skip` | 空格分隔包名 | 永不自动套用 |
| `mode` | `full`/`incremental` | `full` 为默认，已装第三方应用全部套用；`incremental` 只处理新装 |

```sh
su -c 'hma-autoapply set template "yh黑名单"'
su -c "hma-autoapply set interval 5"
su -c "hma-autoapply get mode"
su -c "hma-autoapply config"       # 打印全部键值（含 PROTECT_PKGS）
```

未知键返回 `可设置项: template|interval|enable|notify|shield|shield_deep|shield_prune|skip|mode`。

### 1.7 apply / unapply

```sh
su -c "hma-autoapply apply com.example.app com.example.two"
su -c "hma-autoapply unapply com.example.app"
```

`apply` 直接写入，不做保护/系统/跳过名单过滤，用于人工补录；已存在时不重复插入，输出仍为 `已套用: <pkg>`。`--force` 参数被接受但无额外行为。`unapply` 用 `sed` 删除整条 `"<pkg>":{...},`，删除后立即发布到 hook 配置。

### 1.8 use-template

```sh
su -c 'hma-autoapply use-template "工作资料"'
```

一次 `sed` 全局替换所有 `"applyTemplates":["旧"]`，随后保存 `TEMPLATE` 并发布 hook 配置，输出 `模板已切换: 旧 -> 新，作用域条目同步改写`。缺少参数时输出 `用法: use-template <模板名>`。

### 1.9 protect

```sh
su -c "hma-autoapply protect"                  # 逐行列出
su -c "hma-autoapply protect add com.foo.bar"  # 追加
su -c "hma-autoapply protect del com.foo.bar"  # 移除
```

保护名单保存在 `config.sh` 的 `PROTECT_PKGS`，默认 15 项：

```
com.miui.home com.android.launcher3 com.google.android.apps.nexuslauncher
com.android.systemui com.android.settings com.android.shell
com.android.permissioncontroller com.google.android.permissioncontroller
com.miui.securitycenter me.weishu.kernelsu com.sukisu.ultra
org.lsposed.manager com.tsng.hidemyapplist me.bmax.apatch com.topjohnwu.magisk
```

### 1.10 baseline

```sh
su -c "hma-autoapply baseline"        # 基线包数: 650
su -c "hma-autoapply baseline reset"  # 基线已重建：650 个包（现有应用全部视为老应用）
```

`reset` 把当前安装集写为基线，此后只有新装应用会被处理。

### 1.11 publish / sync-hook

```sh
su -c "hma-autoapply publish"
# 应用配置已同步到 hook 配置
```

用于 HMA 界面回写配置后手动补发布；正常情况下每轮 `add_entry` / `del_entry` 已自动发布。

### 1.12 log / version

```sh
su -c "hma-autoapply log 80"   # 等价 tail -n 80 /data/adb/hma_autoapply/log.txt
su -c "hma-autoapply version"  # 1.3.0
```

`log` 缺省 40 行。日志格式：`YYYY-MM-DD HH:MM:SS <动作> <细节>`，动作包括 `daemon start`、`daemon exit`、`baseline init`、`sync +N`、`add:`、`del:`、`publish:`、`template:`、`stop`。

### 1.13 shield

```sh
su -c "hma-autoapply shield list"            # 当前模板黑名单中的 root/LSP 类条目
su -c "hma-autoapply shield scan"            # 只读扫描已装应用
su -c "hma-autoapply shield scan --deep"     # 加查 APK 的 Xposed 声明与授权权限
su -c "hma-autoapply shield apply --deep"    # 扫描并写入当前模板 appList
su -c "hma-autoapply shield prune"           # 回收不在安装列表中的条目
su -c "hma-autoapply shield restore"         # 从快照恢复模板黑名单
su -c "hma-autoapply shield restore com.example.mod"  # 指定包名恢复
```

判定分三层：

| 层 | 信号 | 结果 |
| --- | --- | --- |
| 包名 | 已知包名库（Root 管理器、Hook 框架、虚拟框架、隐藏/改机工具）、厂商前缀（如 `bin.mt.*`）与用途关键词（`gametools`、`modmenu` 等） | root / lsp / virt / tool |
| 库 | APK 内含 `liblsplant`、`libsandhook`、`libdobby`、`libsubstrate`、`libfrida`、`liblspd`、`libxposed*` | lsp:lib |
| APK | `assets/xposed_init`、`META-INF/xposed/`、manifest 的 `xposedmodule` 等声明 | lsp:apk / lsp:manifest |
| 权限 | `dumpsys package` 声明 `android.permission.ACCESS_SUPERUSER` | root:perm |

`--weak` 额外把仅引用 `XposedBridge` 的 dex 判为 `lsp?`，默认只展示不写入。写入只追加到当前模板的 `appList`，不修改 `scope`，也不改变保护名单。

识别不维护固定清单：包名规则（含厂商前缀与用途关键词）、关键词包含、APK 结构与库特征覆盖全部第三方应用（含保护名单里的 KSU / LSPosed / HMA-OSS 管理器），系统应用整体跳过。

回收方向与写入相反：`tpl_add_apps` / `add_entry` 在成功落盘后把包名记入 `managed.txt` / `managed.scope.txt`，供审计与手工回退。`SHIELD_PRUNE=1` 时，`shield apply` 与守护每轮同步都会调用回收流程，判据只有一条：包名不在 `pm list packages` 输出中即为失效，模板与作用域都删，预置但从未安装的条目同样处理。`seen.txt` 仍记录安装历史，供排查使用，不参与判定。守护执行回收时写日志 `prune: 模板 -N 作用域 -M`。

回收有两道保护，避免一次坏读数把名单整批洗掉：

- `sync_once` 先统计 `pm list packages` 条数，少于 30 条视为开机早期未就绪，写日志 `sync: 安装列表异常（N 条），跳过本轮` 后直接返回，不写 `known.txt`、不跑回收。
- `prune_pkgs` 在回收前再核一次：安装列表少于 30 条，或低于 `known.txt` 记录的一半，写日志 `prune: 安装列表异常（N/K），跳过本轮`，返回码 4，`shield_prune` 输出 `安装列表异常（当前可用包数不足），已跳过清理`。

名单快照落在 `$DATA/tpl-backup.txt`：`sync_once` 在名单可信时、`tpl_add_apps` 与 `tpl_del_apps` 成功后各写一次，只在 `appList` 非空时覆盖。`shield restore` 无参数读该快照，有参数直接用给定包名；安装列表正常时只恢复仍在安装的包并报告跳过条数，安装列表本身异常时按快照全量写回。

成功输出示例：

```text
扫描 283 个第三方应用（系统应用 366 个），识别 16 个：
  root  me.weishu.kernelsu                            name
  virt  com.vmos.pro                                  name
  tool  moe.shizuku.privileged.api                    name
已写入黑名单: com.example.mod
已清理 1 条模板条目、0 条作用域条目：com.example.gone
模板「yh黑名单」条目: 197 条
```

清理命令的独立输出：

```text
已清理 2 条模板条目、1 条作用域条目：com.example.mod org.lsposed.lspatch
```

没有可清理项时输出：

```text
没有需要清理的条目（模板 196 条 / 作用域 90 条）
```

### 1.14 rescan

```sh
su -c "hma-autoapply rescan"   # 清空模板，重扫全部第三方应用，重分黑名单与作用域
```

流程与判据：

1. `pm list packages` 少于 30 条、`pm list packages -s` 少于 50 条时中止，不改任何配置；
2. 已装包扣除系统应用得到第三方候选，系统应用整体跳过；
3. 候选**全部**进入识别（不预先剔除保护名单），固定做深度探测（包名 + 内嵌 Hook 库 + Xposed 声明 + `ACCESS_SUPERUSER`），命中项写入 `.rs.black`；
4. 作用域 = 候选 − 黑名单 − 保护名单，`comm -23` 一次算出；
5. 备份当前配置到 `$DATA/rescan-backup.json`，写 `tpl-backup.txt` 快照，清空模板后写入黑名单；
6. `scope_keys` 读取现有作用域并整体删除（`DEL_QUIET=1`），再写入新作用域；
7. 刷新 `known.txt`、`seen.txt` 与 `status.js`。

本机实测输出：

```text
识别中（深度探测，含 APK 库特征）…
重建完成：已装 634 | 系统跳过 349 | 保护跳过 2 | 黑名单 21 | 作用域 264
备份: /data/adb/hma_autoapply/rescan-backup.json
```

耗时约 3 分钟（283 个第三方应用逐包读取 APK 清单）。失败时 `rescan` 以非零码退出并保留备份。

### 1.15 migrate-oss

```sh
su -c "hma-autoapply migrate-oss"
```

把旧版 HMA 的应用配置复制到 HMA-OSS 数据目录 `/data/misc/hide_my_applist_*/config.json`，属主 `system:system`、权限 `0600`，模板与作用域原样保留。目标已存在同名文件时直接覆盖；输出 `已导入 N 条模板与 M 条作用域`，并提示重启设备后 HMA-OSS 才会加载。

## 2. 配置文件 `config.sh`

路径 `/data/adb/hma_autoapply/config.sh`，Shell 变量赋值格式，由 CLI 整体重写：

```sh
# hma-autoapply 配置（保存后 8 秒内自动生效）
ENABLE=1
TEMPLATE="yh黑名单"
INTERVAL=8
NOTIFY=0
SHIELD=1
SHIELD_DEEP=0
SHIELD_PRUNE=1
MODE=full
SKIP_PKGS=""
PROTECT_PKGS="com.miui.home ... me.topjohnwu.magisk"
```

读取方式为 `. "$CONF"`，因此文件内容等价于以 root 执行的 Shell 代码，只应由本模块写入。

## 3. WebUI 接口

页面不发起网络请求，只通过 KSU 注入对象调用 CLI。

### 3.1 状态与草稿

打开页面时可先渲染 `status.js` 快照；随后通过 CLI 的 `status --json` 获取实时值。读失败时页面以新的查询参数重新加载快照。快照是只读数据，不能用来确认保存。编辑中的字段保留草稿，状态卡照常刷新。

### 3.2 桥接与保存确认

针对 [KernelSU v3.3.1 的 WebViewInterface](https://github.com/tiann/KernelSU/blob/v3.3.1/manager/app/src/main/java/me/weishu/kernelsu/ui/webui/WebViewInterface.kt)，页面调用 `ksu.exec(command, '{}', callbackName)`。第三个实参是预先注册在 `window` 上的唯一函数名；回调按 `(code, stdout, stderr)` 返回。完成或超时即释放回调，写请求只派发一次。

保存前读实时状态，只写已编辑且有差异的键；每条写命令成功后，再用 `status --json` 整体验证编辑值。设置不一致、非零返回或超时，保留草稿并显示「保存未确认」。若命令已经在设备上执行但回调丢失，可用 `get notify` 区分已写和未写；再次保存也会先读当前值。仅修改 `notify` 时不会重启守护或修改 `enable`。

### 3.3 页面操作与对应命令

| 控件 | 执行命令 |
| --- | --- |
| 保存模板 | `set template "<名>"` |
| 保存间隔 | `set interval <秒>` |
| 开关 / 通知 | `set enable <0|1>` / `set notify <0|1>` |
| 自动识别开关 | `set shield <0|1>` |
| 深度检查开关 | `set shield_deep <0|1>` |
| 卸载后自动清理开关 | `set shield_prune <0|1>` |
| 识别并加入黑名单 | `shield apply`（保存的深度开关为 1 时追加 `--deep`） |
| 扫描 | `shield scan` 或 `shield scan --deep` |
| 立即清理失效条目 | `shield prune` |
| 从快照恢复黑名单 | `shield restore`（可追加包名） |
| 保存跳过名单 | `set skip "<包名...>"` |
| 立即同步 | `once` |
| 全量同步 | `once --full` |
| 启动 / 停止 / 重启 | `start` / `stop` / `restart` |
| 刷新状态 | `status --json` |
| 日志 | `log 60` |
| 接口自检 | `version`（确认管理器回调与 CLI 版本） |

## 4. 退出码与错误处理

`set notify`、`set shield`、`set shield_deep`、`set shield_prune` 仅接受 `0` 或 `1`，非法值退出码 2，配置写入失败退出码 1。多数既有分支仍以 0 结束，因此 WebUI 以保存后的实时配置读回作为最终确认。脚本内的失败路径：

| 场景 | 表现 |
| --- | --- |
| HMA 配置不存在 | `HMA 配置尚未就绪: <path>`，日志 `HMA 配置缺失`，本轮不写任何条目 |
| 写临时文件失败 | 日志 `write fail: <pkg>`，该包跳过，其余继续 |
| hook 配置不可写 | 该份跳过并继续下一份，应用配置本身已写入 |
| 守护进程未运行 | `status` 显示 `已停止`；`start` 重新拉起 |
| 模板名不存在 | 写入仍会执行，但 HMA 侧无对应模板可用；用 `templates` 核对名称 |
| 回收时条目未减少 | 日志 `shield: 模板删除后条目未减少`，配置保持删除前内容 |
| 安装列表异常 | 日志 `prune: 安装列表异常（N/K），跳过本轮`，`shield prune` 输出提示并以退出码 4 结束，条目保持原样 |
| 配置非单行 JSON | `shield` 写入与删除都跳过，日志 `配置不是单行 JSON` |

脚本不使用 `set -e`，单条 `sed`/`chown` 失败不会中断整轮同步。

## 5. 环境变量

| 变量 | 作用 |
| --- | --- |
| `CFG_FILE` | 覆盖 HMA 配置路径，仅用于调试与离线测试 |

## 6. 文件与权限契约

| 路径 | 属主 | 权限 | 说明 |
| --- | --- | --- | --- |
| `/data/misc/hide_my_applist_*/config.json` | `system:system` | `0600` | HMA-OSS 配置，system_server 直接读取，FileObserver 热加载 |
| `/data/user/0/com.tsng.hidemyapplist/files/config.json` | `u0_a353:u0_a353` | `0600` | 旧版 HMA 应用配置，inode 保持不变 |
| `/data/misc/systemkeys/hide_my_applist_*/config.json` | `system:system` | `0600` | 旧版 HMA 的 hook 配置，内容与应用配置一致 |
| `/data/adb/hma_autoapply/config.sh` | `root:root` | 默认 | 模块配置 |
| `/data/adb/hma_autoapply/managed.txt` | `root:root` | 默认 | 托管清单：本模块写入模板 `appList` 的包名，便于审计 |
| `/data/adb/hma_autoapply/managed.scope.txt` | `root:root` | 默认 | 托管清单：本模块写入 `scope` 的包名 |
| `/data/adb/hma_autoapply/seen.txt` | `root:root` | 默认 | 曾出现过的包名历史，供排查用，不参与回收判定 |
| `/data/adb/hma_autoapply/tpl-backup.txt` | `root:root` | 默认 | 当前模板黑名单的最近一次非空快照，供 `shield restore` 恢复 |
| `/data/adb/hma_autoapply/rescan-backup.json` | `root:root` | 默认 | `rescan` 执行前的完整配置备份 |
| `/data/adb/hma_autoapply/log.txt` | `root:root` | 默认 | 运行日志 |
| `/data/adb/modules/hma_autoapply/webroot/status.js` | `root:root` | `0644` | 状态快照，WebView 可读 |