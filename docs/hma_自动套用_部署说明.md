# HMA「yh黑名单」新装自动套用 · 部署说明

## 结论

HMA 3.8.3 自身只支持「每个应用单独套用模板」，配置结构里只有 `scope.<pkg>.applyTemplates`，没有「新应用默认模板」字段（已对 `base.apk` 的 `classes.dex` + `resources.arsc` 做过关键字核对）。因此用 **KernelSU root 常驻守护** 实现：装完 8 秒内自动把模板写进新应用的作用域。

## 部署产物

| 路径 | 说明 |
|---|---|
| `/data/adb/service.d/90_hma_autoapply.sh` | 主守护脚本（755，root），KernelSU 开机自动执行 |
| `/data/adb/modules/hma_autoapply/module.prop` | 模块描述（冗余入口） |
| `/data/adb/modules/hma_autoapply/service.sh` | 模块开机调用上面的主脚本（冗余入口） |
| `/data/adb/hma_autoapply/log.txt` | 运行日志（新增/失败/启动记录） |
| `/data/adb/hma_autoapply/{installed,in_scope,missing}.txt` | 每轮差集缓存 |
| `/data/adb/hma_autoapply/pid` | 单实例 pid 锁 |

## 工作机制

1. 开机由 `service.d` 与模块 `service.sh` 各拉起一次，`pid` 锁保证只跑一个实例。
2. 每 8 秒（`SLEEP_SEC` 可调）执行 `pm list packages` 取全量包名，`sort -u` 后与配置里 `scope` 的键做 `comm -23` 差集。
3. 差集里的每个包 → 在 `config.json` 的 `"scope":{` 之后插入：

```json
"<包名>":{"applyTemplates":["yh黑名单"],"useWhitelist":false,"aggressiveFilter":false,"excludeSystemApps":true,"extraAppList":[]},
```

4. 写回用 `cat tmp > config.json` 保持 inode，从而保留属主 `u0_a353`、`0600`、SELinux `app_data_file` 上下文；写完再 `chown/chmod` 兜底。
5. 自愈：HMA 界面保存设置时会把内存里的旧配置回写，脚本下一轮差集检测到缺项会立即补回。

## 实测记录

| 场景 | 结果 |
|---|---|
| 模拟新装 `com.demo.auto`、`applyme.test.app`（在配置副本上跑） | 两条正确写入，`json.load` 校验通过，`templates` 段未受影响 |
| 端到端：手工删掉 `com.xayah.databackup.foss` 的 scope 条目 | 12 秒内自动补回，日志 `09:16:12 add: com.xayah.databackup.foss` |
| 现网全量核对 | 已装 **650/650** 包全部套用 `yh黑名单`；`scope` 733 条、模板 `appList` 196 条，JSON 解析正常 |
| HMA 回写配置 | 回写后与写入版逐字段比对：`templates` 相同、`scope` 相同（HMA 只改了字段顺序） |

## 常用命令（root shell）

```sh
sh /data/adb/service.d/90_hma_autoapply.sh --status   # 看进程与最近日志
sh /data/adb/service.d/90_hma_autoapply.sh --once     # 立即同步一次
sh /data/adb/service.d/90_hma_autoapply.sh --stop     # 停常驻
tail -f /data/adb/hma_autoapply/log.txt               # 实时日志
SLEEP_SEC=5 sh /data/adb/service.d/90_hma_autoapply.sh --once   # 换间隔
```

## 换模板 / 停用

- 换模板：把脚本第 14 行 `TPL="yh黑名单"` 改成新模板名（模板需已在 HMA 中存在），`--stop` 后再 `--once` 校准。
- 停用：`--stop` 并 `rm -rf /data/adb/modules/hma_autoapply /data/adb/service.d/90_hma_autoapply.sh`，HMA 中已有条目保留。
- 回滚配置：`cat /sdcard/hma_config_before.json > /data/user/0/com.tsng.hidemyapplist/files/config.json`（属主 `u0_a353`、`0600`）。

## 配置快照

| 文件 | 说明 |
|---|---|
| `/sdcard/hma_config_before.json` | 最初原始配置（184 条 appList、89 条 scope） |
| `/sdcard/hma_config_after.json` | 并入 11 个可疑软件后的版本（195 条） |
| `/sdcard/hma_config_all.json` | 全量套用模板后的版本（196 条 / 733 scope） |
| `/sdcard/hma_config_runtime.json` | HMA 回写后的实际版本 |
| `/sdcard/hma_config_final.json` | 当前线上配置快照 |