# 架构说明

本文说明 `HMA-Template-AutoApply` 的模块组成、依赖方向、配置数据流与关键取舍。实现以 `/system/bin/sh`（Android 自带 toybox/mksh 环境）为准，不依赖 Python、jq 或第三方二进制。

## 1. 组成

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 安装期 | `module/customize.sh` | 校验环境、创建数据目录与默认配置、修正执行位、建立 `/data/adb/ksu/bin/hma-autoapply` 符号链接、清理 0.9 版 `service.d` 残留 |
| 引导期 | `module/post-fs-data.sh` | 尽早修正脚本执行位，兼容部分设备解包后丢失 `+x` 的情况 |
| 引导期 | `module/service.sh` | 开机后启动守护进程（`start`，已在运行则跳过） |
| 运行期 | `module/bin/hma-autoapply` | 唯一逻辑实体：配置读写、包扫描、作用域增删、双写发布、状态输出、守护循环 |
| 交互期 | `module/action.sh` | KSU 管理器「动作」按钮：执行一次增量同步并打印状态 |
| 交互期 | `module/webroot/index.html` | WebUI：读取状态、改配置、触发同步、查看日志、接口自检 |
| 卸载期 | `module/uninstall.sh` | 停止守护、删除数据目录与命令入口 |
| 构建期 | `tools/build_zip.py` | 以 `module/` 为根打包 `dist/<id>_<version>.zip`，按扩展名设置权限位 |
| 校验期 | `tools/verify.py` | 版本一致性、`sh -n`、`py_compile`、HTML 标签配平、文档齐备、敏感信息扫描 |

一次性运维脚本（`tools/update_hma.py`、`apply_all_scope.py`、`restore_safe_scope.py`、`restore_launcher_icons.py`）不属于运行时，只在事故处置时手动执行，见 `docs/事故复盘_全量套用.md`。

## 2. 依赖方向

```
webroot/index.html ──(ksu.exec，具名回调)──▶ bin/hma-autoapply ──▶ HMA 应用配置
        │                                          │            └──▶ HMA hook 配置
        └──(script src=status.js)──▶ webroot/status.js ◀──(每轮写入)──┘
                                                   │
                                                   ├──▶ pm list packages（包清单）
                                                   ├──▶ cmd notification（通知）
                                                   └──▶ /data/adb/hma_autoapply/*（配置、日志、基线）
```

约束：

- 页面不直接读写任何配置文件，所有写操作经 CLI，保证权限与双写逻辑只有一处实现；
- CLI 不依赖 WebUI，桥接不可用时功能完整；
- 状态快照由守护进程单向写出，页面只读，避免页面与 CLI 对同一文件竞争。

## 3. 配置数据流

### 3.1 读取

```
CFG_FILE（环境变量，调试用）
  └─▶ /data/user/0/com.tsng.hidemyapplist/files/config.json（应用视角）
        └─▶ /proc/1/root/data/user/0/com.tsng.hidemyapplist/files/config.json（init 命名空间回退）
```

选择顺序在 `resolve_cfg()` 中实现。之所以保留 `/proc/1/root` 前缀，是因为 root shell 有时运行在隔离挂载命名空间中，`/data/user/0` 不可见，而 `/proc/1/root` 指向真实根。

### 3.2 写入

单条新增 `add_entry()`：

1. `grep -qF "\"<pkg>\":{"` 判断是否已在 `scope` 中，已存在直接返回；
2. `sed "s|\"scope\":{|\"scope\":{\"<pkg>\":{...},|" config.json > $DATA/.tmp.json`；
3. `cat $DATA/.tmp.json > config.json`——用重定向覆盖而非 `mv`，保持 inode 不变，避免 SELinux 上下文与属主被换掉；
4. `chown u0_a353:u0_a353`、`chmod 600` 兜底；
5. `publish_sys()` 把同一份内容复制到每个 `/data/misc/systemkeys/hide_my_applist_*/config.json`，属主 `system:system`、`0600`。

删除 `del_entry()` 用三条 `sed` 分支覆盖「首条 / 中间 / 末条」三种位置。

模板切换 `do_use_template()` 用一次全局替换改写所有 `"applyTemplates":["旧"]` 为 `["新"]`，再落盘、写 `config.sh`、发布。

### 3.3 双份配置的必要性

HMA 有两条读取路径：

| 配置 | 路径 | 读取方 |
| --- | --- | --- |
| 应用私有配置 | `/data/user/0/com.tsng.hidemyapplist/files/config.json` | HMA 界面自身 |
| hook 系统配置 | `/data/misc/systemkeys/hide_my_applist_<随机后缀>/config.json` | 被注入的应用进程 |

只改前者时，界面显示已生效，但 hook 仍按后者过滤，表现为「重启后仍是旧行为」。因此 v1.0.2 起所有写操作都调用 `publish_sys()`，并提供 `publish` 命令单独补发布。

### 3.4 模板黑名单写入

`shield` 只改 `templates.<当前模板>.appList`，不新增 `scope` 条目，也不碰 `PROTECT_PKGS`。实现要点：

- 用 `awk` 的 `index`/`substr` 定位目标模板对象内的 `"appList":[`，在数组末尾追加，避免多模板时误改；
- 写入前用 `tpl_applist_has` 去重，写入后比较 `applist_count` 是否增加，再 `publish_sys` 同步 hook 配置；
- 落盘仍走 `cat > config.json` 保持 inode、属主与 `0600`；
- 判定规则见 [ADR 0006](adr/0006-shield-detection-layers.md)，包名库参考公开检测项目的风险应用清单。

### 3.5 卸载回收

写入与回收共用同一套边界定位逻辑，方向相反：

- `tpl_add_apps` / `add_entry` 成功落盘后，把包名追加到 `managed.txt` / `managed.scope.txt`；这两份清单是「本模块写过什么」的事实记录；
- `tpl_del_apps` 把目标模板 `appList` 的内容按逗号拆开、过滤、重新拼接，删除后比较 `applist_count` 是否减少，空数组输出 `[]`；
- `prune_pkgs` 先取当前安装集，候选包若仍在安装列表则跳过；其余一律从模板 `appList` 与 `scope` 删除，预置但从未安装的条目同样回收；
- 守护每轮用 `comm -13 installed.txt known.txt` 得到本轮卸载集，`SHIELD_PRUNE=1` 时调用同一回收流程，随后才刷新 `known.txt`；
- 该判据不看 `managed.txt` / `seen.txt`：这两份清单只用于审计和手工回退。用户明确要求「从未安装也算失效条目」，因此预置名单会随清理缩到实际安装集。

### 3.6 数据目录

`/data/adb/hma_autoapply/`：

| 文件 | 含义 | 生命周期 |
| --- | --- | --- |
| `config.sh` | 模块配置（ENABLE/TEMPLATE/INTERVAL/NOTIFY/SHIELD/SHIELD_DEEP/SHIELD_PRUNE/MODE/SKIP_PKGS/PROTECT_PKGS） | 安装时创建，升级保留，卸载删除 |
| `log.txt` | 运行日志，每行带时间戳 | 追加写，不自动轮转 |
| `pid` | 守护进程 pid，用于单实例判定 | 启动写、退出删 |
| `known.txt` | 基线：上一轮扫描到的全部包名 | 每轮覆盖 |
| `installed.txt` | 本轮 `pm list packages` 结果 | 每轮覆盖 |
| `system.txt` | 本轮系统包集合（`pm list packages -s`） | 每轮覆盖 |
| `in_scope.txt` | 当前作用域包名 | 每轮覆盖 |
| `missing.txt` | 本轮实际写入的包名 | 每轮覆盖 |
| `managed.txt` | 本模块写入模板 `appList` 的包名 | 写入时追加，回收成功或应用卸载后移除 |
| `managed.scope.txt` | 本模块写入 `scope` 的包名 | 同上 |
| `seen.txt` | 曾出现过的包名历史 | 每轮并入当前安装集，持续累积；不参与回收判定 |
| `.tmp.json`、`.new.raw`、`.cand.raw`、`.removed.raw` | 中间文件 | 每轮覆盖 |
| `.shield.installed`、`.shield.sys`、`.shield.cand`、`.shield.scan`、`.shield.new`、`.shield.del` | 识别与删除用临时文件，与守护的 `installed.txt` / `system.txt` 分开，避免并发截断 | 每次 `shield` 或同步覆盖 |
| `.prune.installed`、`.prune.cand`、`.prune.tpl`、`.prune.scope` | 回收用临时文件 | 每次回收覆盖 |

## 4. 同步流程

```
启动
 └─▶ 读 config.sh（守护每轮重读，改配置无需重启）
      └─▶ ENABLE=1 ?
           ├─否：sleep INTERVAL，回到读配置
           └─是：resolve_cfg
                 ├─ 配置缺失 → 记日志 "HMA 配置缺失"，本轮结束
                 └─ 采集 installed / system / scope
                      ├─ known.txt 为空 → 以当前安装集初始化基线
                      ├─ 卸载集 = known - installed
                      ├─ MODE=full 或 once --full → 候选 = installed - scope
                      └─ MODE=incremental → 候选 = (installed - known) - scope
                           ├─ 新装包命中 root/LSP 规则 → 写入模板 appList，不进 scope
                           └─ 逐包过滤：保护名单 → 系统应用 → 跳过名单
                                └─ add_entry()（写应用配置 + 发布 hook 配置 + 日志）
                      └─ SHIELD_PRUNE=1 且卸载集非空
                           └─ prune_pkgs()：模板命中托管/规则 → 删除；作用域命中托管 → 删除
                                └─ 更新 known.txt、写 status.js、按需通知
```

`once` 与守护共用 `sync_once()`，区别只是前者在前台执行并输出一行摘要。

## 5. 状态与 WebUI

- `status_json()` 输出单行 JSON，字段固定，供 CLI、脚本与页面共用；
- 每轮同步与 `start`/`stop` 后调用 `write_status_js()`，把 `window.HMA_STATUS={...}` 写入 `/data/adb/modules/hma_autoapply/webroot/status.js`；
- 页面先执行 `<script src="status.js">`，`loadStatic()` 直接渲染；`ksu.exec` 可用时再叠加实时刷新；
- 按钮操作走 CLI 的具名回调。确认保存要核对实时读回值；禁止使用快照或重放写操作来判断成功。

## 6. 关键取舍

| 决策 | 选择 | 原因 | 代价 |
| --- | --- | --- | --- |
| 配置写入方式 | `sed` 文本替换 | Android 自带环境无 `jq`/`python`，依赖越少越稳；`cat >` 保 inode | 依赖 HMA 配置为紧凑单行 JSON；模板名含 `"`、`|` 等字符时替换会失败 |
| 默认模式 | `incremental` | 全量套用会把桌面、SystemUI 卷入作用域，代价极高（见事故复盘） | 首次装机不自动覆盖存量应用，需要时手动 `once --full` |
| 双写两份配置 | 每次写操作同步发布 | hook 只读系统配置，单写无效 | 写入量翻倍；HMA 界面回写时可能覆盖，需要下一轮自愈补齐 |
| 状态传递 | 静态 `status.js` + 桥接兜底 | 读状态与确认写入分别处理，读失败仍可展示快照 | 状态最多滞后一个轮询周期 |
| 单实例 | `pid` 文件 + `pkill -f` | 防止 `service.sh` 与手动 `start` 并发拉起 | 进程名匹配可能误杀同名的用户脚本 |
| 日志 | 单文件追加 | 现场排错优先，实现简单 | 不轮转，长期运行需手动清理 |
| 失效条目范围 | 以当前安装列表为唯一判据 | 用户要求预置但从未安装的条目也算失效，判据越简单越可预期 | 预置风险名单会被清空，需要时用 `shield apply` 重建 |

## 7. 边界与已知限制

- 仅处理用户 0（`/data/user/0`），多用户/工作资料未适配；
- 依赖 HMA 包名固定为 `com.tsng.hidemyapplist`，改包名需同步修改 `CFG_REAL`、`CFG_ALT` 与保护名单；
- `scope` 中条目顺序为「新条目在前」，与 HMA 界面保存后的顺序不同，不影响语义；
- hook 配置目录名含随机后缀，用通配匹配；存在多份时逐份复制；
- 卸载本模块不改动 HMA 配置；应用被卸载后的条目回收由 `shield` 负责，需 `SHIELD_PRUNE=1` 或手动执行 `shield prune`；