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

**原因**（按概率排序）：

1. `ksu.exec` 在该管理器版本上存在但不回调，页面拿不到结果；
2. 页面脚本未执行（缓存、WebView 复用旧页面）；
3. `status.js` 尚未生成（守护从未运行过）。

**诊断**：

```sh
su -c "ls -l /data/adb/modules/hma_autoapply/webroot/status.js"
su -c "head -c 200 /data/adb/modules/hma_autoapply/webroot/status.js"
```

**处理**：

```sh
# 1) 手动生成快照
su -c "hma-autoapply status >/dev/null"

# 2) 让管理器重新加载 WebUI
su -c "am force-stop me.weishu.kernelsu"     # 包名以实际管理器为准

# 3) 重新打开 WebUI，状态应来自 status.js
```

页面顶部「接口自检」会显示 `ksu` 对象字段与 A–E 五种签名的执行结果。若五种全部失败，状态仍可由 `status.js` 提供，但按钮操作需改用 CLI。

## 4. 页面版本号一直是旧值

**现象**：模块已升级，WebUI 顶部徽章仍显示旧版本。

**原因**：徽章为静态占位，正常由 JS 用 `status.version` 覆盖；脚本未执行时保留占位值。

**处理**：先按第 3 节处理；确认 `status.js` 中 `"version":"1.0.5"` 后强制停止管理器再打开。也可直接查看 `hma-autoapply version` 判断真实版本，徽章不代表安装版本。

## 5. 按钮点了没反应

**诊断**：打开「接口自检」，看是否输出 `id` 的 uid。全部失败即桥接不可用。

**处理**：用 CLI 完成同样操作：

```sh
su -c "hma-autoapply once"
su -c "hma-autoapply restart"
su -c 'hma-autoapply set template "yh黑名单"'
```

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

## 12. 卸载后 HMA 里仍有条目

这是设计行为：`uninstall.sh` 只清理模块与数据目录，不改动 HMA 配置。需要清理时在 HMA 界面逐项取消，或用 CLI 在卸载前执行：

```sh
su -c "hma-autoapply unapply <包名...>"
```

## 13. 收集现场信息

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