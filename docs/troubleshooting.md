# 故障排查

按现象索引。所有命令以 root 执行；`M=/data/adb/modules/hma_autoapply` 为模块目录，`D=/data/adb/hma_autoapply` 为数据目录。

## 0. 通用诊断起点

```sh
su -c "hma-autoapply status"
su -c "hma-autoapply status --json"
su -c "hma-autoapply log 80"
su -c "ls -l /data/adb/modules/hma_autoapply /data/adb/hma_autoapply"
```

三条信息决定后续方向：守护是否在跑、作用域条数是否在变、日志最后一条动作是什么。

## 1. 桌面图标、KSU 管理器、LSPosed 等应用消失

**现象**：应用并未卸载（`pm list packages` 可查到），但桌面找不到图标；抽屉里也没有。

**原因**：HMA 模板被套用到启动器本身。启动器作为「目标应用」被注入后，模板里的隐藏条目对启动器生效，于是这些应用不再出现在桌面与抽屉。另一种情况是桌面数据库 `favorites` 表中的记录已被删除，即使配置恢复也不会自动重建。

**诊断**：

```sh
su -c "hma-autoapply status --json" | tail -1        # scoped 条数是否异常大（如 700+）
su -c "grep -c applyTemplates /data/user/0/com.tsng.hidemyapplist/files/config.json"
su -c "grep -o '\"com.miui.home\":{' /data/user/0/com.tsng.hidemyapplist/files/config.json"
su -c "ls /data/misc/systemkeys/hide_my_applist_*/config.json"
su -c "grep -c applyTemplates /data/misc/systemkeys/hide_my_applist_*/config.json"
```

**处理**：

```sh
# 1) 停守护，避免边修边写
su -c "hma-autoapply stop"

# 2) 把作用域收敛回安全集合（保留保护名单以外的既有条目由脚本判断）
python3 tools/restore_safe_scope.py     # 在项目目录执行，需可读写 HMA 配置

# 3) 同步到 hook 配置
su -c "hma-autoapply publish"

# 4) 核对两份配置条数一致
su -c "hma-autoapply status" | grep -E "覆盖条目|Hook 配置"

# 5) 重启桌面，让启动器重新读取配置
su -c "am force-stop com.miui.home"
```

若图标仍缺失，说明桌面库已丢失记录，用 `tools/restore_launcher_icons.py` 重建（先备份数据库）：

```sh
su -c "cp /data/user_de/0/com.miui.home/databases/launcher4x6.db /sdcard/launcher_backup_$(date +%s).db"
python3 tools/restore_launcher_icons.py
su -c "sqlite3 /data/user_de/0/com.miui.home/databases/launcher4x6.db 'pragma integrity_check'"
```

脚本会向指定文件夹（默认 `_id=98`「超级权限」）插入缺失的快捷方式，插入前检查是否已存在，重复执行安全。

**预防**：保持 `MODE=incremental`；不要把 `com.miui.home`、`com.android.systemui`、`com.android.settings` 移出保护名单；`once --full` 只在确认保护名单完整时使用。

## 2. 改完配置、重启后行为仍是旧的

**现象**：`config.json` 已是新内容，HMA 界面也显示正确，但应用仍被旧规则过滤。

**原因**：HMA 有两份配置，hook 读的是 `/data/misc/systemkeys/hide_my_applist_<后缀>/config.json`，只改应用私有配置不会影响它。

**诊断**：

```sh
su -c "for f in /data/misc/systemkeys/hide_my_applist_*/config.json; do echo \$f; grep -c applyTemplates \$f; done"
su -c "grep -c applyTemplates /data/user/0/com.tsng.hidemyapplist/files/config.json"
```

**处理**：

```sh
su -c "hma-autoapply publish"      # 应用配置 -> hook 配置
su -c "hma-autoapply status" | grep "Hook 配置"
```

条数应一致。若 hook 目录不存在，说明 HMA 尚未启用过 hook（未重启过或未开启模块），重启设备后再试。

## 3. WebUI 打开后状态全是「—」、模板下拉为空

页面会先读快照，再用 `status --json` 更新。运行「接口自检」可核对管理器是否返回 CLI 版本；先检查当前运行版本和快照是否存在：

```sh
su -c 'hma-autoapply version'
su -c 'ls -l /data/adb/modules/hma_autoapply/webroot/status.js'
```

静态快照可供只读展示；它不是写入接口。更新页面后退出模块 WebUI 再打开即可。读状态不会生成快照，守护同步或设置通知才会刷新快照。

`1.2.1` 之前还有一个失效路径：`status --json` 漏掉 `shield_deep`，页面把该字段列为必需项，实时读状态时抛「模块状态字段不完整」，整段脚本中断，表现为整页空白、点「保存设置」无反应。核对字段是否齐全：

```sh
su -c "hma-autoapply status --json" | tr ',' '\n' | grep shield_deep
```

有输出说明 CLI 正常，页面仍未渲染时按上面的步骤重开 WebUI。

## 4. 页面版本号一直是旧值

**现象**：模块已升级，WebUI 顶部徽章仍显示旧版本。

**原因**：徽章为静态占位，正常由 JS 用 `status.version` 覆盖；脚本未执行时保留占位值。

**处理**：先按第 3 节处理；确认 `status.js` 中 `"version":"1.1.0"` 后强制停止管理器再打开。也可直接查看 `hma-autoapply version` 判断真实版本，徽章不代表安装版本。

## 5. 通知开关能点，重新打开却是关的

点「应用后发通知」整行切换，再点「保存设置」。颜色变化只代表当前选择；「已保存：应用后发通知已开启」表示模块实时读回也为开。可独立核对：

```sh
su -c 'hma-autoapply get notify'  # 1：开启；0：关闭
```

如果提示「保存未确认」，保留页面草稿，点「接口自检」核对版本与回调。重新打开该模块的 WebUI 可加载已安装的新页面。只有实际套用新应用才会发通知；保存本身、守护停止、扫描无新增都不会发通知。

## 6. `hma-autoapply: not found`

**原因**：符号链接缺失，或当前 shell 的 `PATH` 不含 `/data/adb/ksu/bin`。

**处理**：

```sh
su -c "ls -l /data/adb/ksu/bin/hma-autoapply"
su -c "mkdir -p /data/adb/ksu/bin && ln -sfn /data/adb/modules/hma_autoapply/bin/hma-autoapply /data/adb/ksu/bin/hma-autoapply"
su -c "/data/adb/modules/hma_autoapply/bin/hma-autoapply status"   # 绝对路径兜底
```

## 7. 守护进程起不来或反复退出

**诊断**：

```sh
su -c "cat /data/adb/hma_autoapply/pid; ps -ef | grep hma-autoapply"
su -c "tail -n 30 /data/adb/hma_autoapply/log.txt"
```

**常见原因与处理**：

| 日志特征 | 原因 | 处理 |
| --- | --- | --- |
| 无任何新日志 | `service.sh` 未执行或脚本无执行位 | `su -c "chmod 755 /data/adb/modules/hma_autoapply/*.sh /data/adb/modules/hma_autoapply/bin/hma-autoapply"`，重启 |
| `daemon start` 后紧跟 `daemon exit` | 被 `stop` 或 `pkill -f` 误杀 | 检查是否有同名脚本；重新 `start` |
| `HMA 配置缺失` | HMA 未安装或路径变化 | 确认包名 `com.tsng.hidemyapplist`，`ls` 配置路径 |
| 无 `sync` 记录 | `ENABLE=0` | `su -c "hma-autoapply set enable 1"` |

`pid` 文件残留但进程不存在时，`is_running()` 会判定为未运行，`start` 会自动清理，无需手工删除。

## 8. 日志出现 `write fail: <pkg>`

**原因**：`sed` 生成的临时文件为空，通常是磁盘满、`/data/adb` 只读或配置被并发改写。

**处理**：

```sh
su -c "df -h /data"
su -c "ls -l /data/adb/hma_autoapply/.tmp.json"
su -c "hma-autoapply once"
```

单条失败不影响其余包；下一轮会重试该包（因为基线在写完后统一更新）。

## 9. HMA 界面保存设置后，自动写入的条目消失

**原因**：HMA 保存时用内存中的旧配置整体回写，覆盖了模块刚写入的条目。

**处理**：无需人工干预，下一轮 `sync` 会重新补齐（日志出现 `add:`）。若需立即恢复：`su -c "hma-autoapply once"`。

**预防**：调完 HMA 设置后再执行一次 `once`；或临时 `set enable 0`，改完再开。

## 10. 日志文件持续增长

`log.txt` 不自动轮转。定期清理：

```sh
su -c ": > /data/adb/hma_autoapply/log.txt"
```

清理不影响运行，守护以追加方式写入。

## 11. 模板名含特殊字符导致写入异常

`add_entry()` 与 `use-template` 使用 `sed` 拼接，模板名含 `"`、`|`、`&`、`\` 时会破坏替换或 JSON。

**处理**：改用不含上述字符的模板名（中文、字母、数字、空格、短横线安全）。已损坏时从 `snapshots/` 或备份恢复配置，再重新 `publish`。

## 12. 卸载应用后 HMA 里仍有条目

**现象**：删掉某个应用后，模板黑名单或作用域里仍留着它的包名。

**处理**：

```sh
su -c "hma-autoapply get shield_prune"   # 1：守护下一轮自动回收
su -c "hma-autoapply shield prune"       # 立即回收一次
```

回收范围：当前安装列表之外的全部条目，模板与作用域都清，预置在黑名单但从未安装的包同样算失效。守护未运行或 `SHIELD_PRUNE=0` 时不会自动回收，手动执行 `shield prune` 即可。清理前建议备份 HMA 配置：

```sh
su -c "cp /data/user/0/com.tsng.hidemyapplist/files/config.json /data/local/tmp/hma-config-backup.json"
```

模块自身的卸载（`uninstall.sh`）仍不改动 HMA 配置，这是有意为之：移除模块不应改变隐私配置。需要连同模块一起清空时，在卸载前执行 `unapply`。

`1.2.1` 之前，回收对每个候选逐个起 `sed`/`grep`，196 条模板加 90 余条作用域空跑一次约 15 秒，按钮看起来像卡住或被管理器打断。升级后把名单一次性读入 `awk`，实测 1 秒内返回。判断是否真的执行过，看日志有没有 `prune:` 行：

```sh
su -c "grep prune: /data/adb/hma_autoapply/log.txt | tail -5"
```

没有 `prune:` 行时，先确认 `get shield_prune` 为 1 且守护在运行。

### 黑名单整批变 0 条

**现象**：HMA 里模板黑名单显示 0 条，作用域条数同时大幅减少；日志出现一次删掉全部条目的 `prune: 模板 -25 作用域 -283`。

**原因**：回收只认 `pm list packages` 的输出。开机早期、系统服务重启或 `pm` 超时会让它返回空列表，此时全部条目都被判为「已卸载」。`1.2.3` 及更早版本没有门槛，一轮就能把名单洗空。

**处理**：

```sh
su -c "hma-autoapply shield restore"     # 从 $DATA/tpl-backup.txt 恢复
su -c "hma-autoapply shield restore com.example.mod com.other.app"  # 快照不可用时按包名恢复
su -c "hma-autoapply status --json"      # 核对 applist / scoped
```

`1.2.4` 起快照在 `sync_once` 名单可信时、`tpl_add_apps` 与 `tpl_del_apps` 成功后写入，只在 `appList` 非空时覆盖，空名单不会成为新快照。手动执行 `shield prune` 遇到坏名单会打印 `安装列表异常（当前可用包数不足），已跳过清理` 并以退出码 4 结束，日志同时留一行 `prune: 安装列表异常（N/K），跳过本轮`。守护侧 `sync_once` 会先核对条数，异常时整轮跳过，连 `known.txt` 都不覆盖。

`1.2.4` 之前没有快照与门槛，只能手工修：从 `/data/local/tmp/hma-config-*.json` 之类的备份里取 `appList`，合并回现有配置（保留 `scope`），`publish` 后重启守护。

## 13. 识别漏掉或误加 root/LSP 应用

**现象**：新装的 root 管理器或 LSPosed 模块没有进黑名单，或普通应用被加入。

**处理**：

```sh
su -c "hma-autoapply shield scan --deep"   # 看命中的类别与依据
su -c "hma-autoapply get shield_deep"      # 1：新装包也做 APK 深度判定
```

包名库覆盖不到的应用，用 `--deep` 检查 APK 的 `assets/xposed_init`、`META-INF/xposed/`、manifest 声明与 `ACCESS_SUPERUSER` 权限；仍漏报时把包名补进 [ADR 0006](adr/0006-shield-detection-layers.md) 所列的四组变量。误加时用 HMA 界面或 `unapply` 移除，并把包名加入 `SKIP_PKGS`。仅包名形似的应用不会被 `--weak` 以外的规则自动写入。

## 14. HMA-OSS 显示 Sick mode / Disabled hooks（workMode=2）

**现象**：HMA-OSS 模块描述为 `[⚠️ Sick mode - Disabled hooks]`，日志出现 `Conflicting module detected, skipping hook`，HMA 规则不生效。

**判据**：HMA-OSS 只检查 `com.tsng.hidemyapplist` 与 `com.google.android.hmal` 是否「包可用」（`getPackageUid(pkg, 0) >= 0`），与本模块 `hma_autoapply` 无关。

```sh
cat /data/misc/hide_my_applist_*/status.json      # workMode=2 即处于安全模式
su -c "dumpsys package com.tsng.hidemyapplist | head -5"   # Unable to find = 已卸载
su -c "pm list packages -u | grep hidemyapplist"           # 残留记录
```

**处理**：卸载旧版 HMA（或残留包）后重启设备。恢复后应看到：

```text
{"workMode":1,"managerUid":10051}
description=[✅ System service loaded] A Zygisk backend for HMA-OSS
```

日志出现 `HMA service initialized in mode 1`、`hooks installed`。

## 15. rescan 中止、识别不到或耗时过长

| 输出 | 含义 | 处理 |
| --- | --- | --- |
| `安装列表异常（N 条），已中止` | `pm list packages` 少于 30 条，开机早期未就绪 | 等 10 秒后重试 |
| `系统应用列表异常（N 条），已中止` | `pm list packages -s` 少于 50 条 | 核对 `pm list packages -s \| wc -l` |
| `没有可处理的第三方应用` | 安装列表与系统列表相同 | 检查 PM 是否正常返回 |
| `写入黑名单失败，备份在 …` | 配置写入异常 | 从 `rescan-backup.json` 恢复后重试 |

识别不到某个改机/注入应用时：

```sh
su -c "hma-autoapply shield scan --deep"     # 看类别与依据（name / lib / apk / manifest / perm）
su -c "hma-autoapply shield apply --deep"    # 确认后写入
```

包名没有关键词、APK 也不含 Hook 库的应用不会自动命中；可手工 `shield apply`，或按 [ADR 0006](adr/0006-shield-detection-layers.md) 扩充规则。

耗时与已知缺陷：

- 1.3.0 起 `rescan` 固定深度探测，逐包读取 APK 清单，283 个第三方应用约 3 分钟；
- 旧版把 `unzip -l` 结果放进变量再 `printf | grep`，大 APK 会报 `Argument list too long`，1.3.0 改为写入 `$DATA/.probe.list` 后直接 `grep` 文件；
- 探测在「stdin 已重定向为包名列表」的循环内调用，`pm path`、`unzip`、`dumpsys` 必须显式 `</dev/null`，否则 `pm` 读走循环输入，表现为深度探测从不命中、后续包名被吞；
- 重建后条目不符合预期：`cp /data/adb/hma_autoapply/rescan-backup.json <配置路径>`，重启宿主恢复。

## 16. 收集现场信息

上报问题前执行，输出可直接附在 Issue 中：

```sh
{
  su -c "hma-autoapply version"
  su -c "hma-autoapply status"
  su -c "hma-autoapply log 60"
  su -c "ls -l /data/adb/modules/hma_autoapply"
  su -c "getprop ro.build.version.release; getprop ro.product.model"
  su -c "ksud -V"
} > /sdcard/hma_diag_$(date +%Y%m%d_%H%M).txt
```

日志与配置可能含包名等个人信息，对外提交前自行删减。