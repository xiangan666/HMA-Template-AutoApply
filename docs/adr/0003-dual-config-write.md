# 0003 同时写 HMA 应用配置与 hook 系统配置

- 状态：已采纳
- 日期：2026-11-29

## 背景

v1.0.1 修完全量事故后，HMA 应用私有配置已收敛到 89 条作用域，但设备重启后应用仍按 733 条过滤。排查发现 HMA 在两个位置保存配置：

| 路径 | 读取方 |
| --- | --- |
| `/data/user/0/com.tsng.hidemyapplist/files/config.json` | HMA 界面 |
| `/data/misc/systemkeys/hide_my_applist_<随机后缀>/config.json` | 被注入的应用进程（hook） |

第二份是 hook 实际读取的配置，只改第一份时界面显示正确、行为仍旧。

## 决策

所有写操作（新增、删除、切换模板）在落盘应用配置后调用 `publish_sys()`：

```sh
for hf in $(ls /data/misc/systemkeys/hide_my_applist_*/config.json); do
    cat "$CFG" > "$hf"
    chown system:system "$hf"
    chmod 600 "$hf"
done
```

并新增 `publish` / `sync-hook` 命令，供 HMA 界面回写后手动补发布。

## 后果

收益：

- 配置改动立即对 hook 生效，无需等待下一轮或重启；
- `status` 同时显示两份配置条数，可快速发现不一致。

代价：

- 每次写入多一次文件复制，写入量翻倍；
- 依赖 hook 配置目录的命名规则（`hide_my_applist_*`），改版可能失效；
- 与 HMA 自身的写入存在竞争：HMA 保存设置时可能覆盖，需要下一轮自愈。

## 替代方案

| 方案 | 未采用原因 |
| --- | --- |
| 只改 hook 配置 | HMA 界面显示旧状态，用户会重复操作 |
| 改完提示用户重启 HMA | 重启 HMA 进程不会重写 hook 配置，问题依旧 |
| 监听文件变化自动同步 | 需要常驻 inotify，Android 上不可靠且耗电 |