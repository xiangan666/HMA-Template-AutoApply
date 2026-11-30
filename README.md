# HMA 模板自动套用（KernelSU 模块）

给 Hide My Applist（HMA / HMA-OSS）补上「新装应用自动套用模板」的能力：守护进程按固定间隔比对已安装应用与基线，把新装应用写进指定模板的作用域，并按宿主自动写入对应配置。

- 模块 id：`hma_autoapply`
- 当前版本：`1.3.0`（`versionCode` 10300，见 `VERSION` 与 `CHANGELOG.md`）
- 交付状态：GitHub 公开发布，`dist/` 内含可直接刷入的 zip 与 SHA-256 摘要
- 支持宿主：HMA-OSS（`hma_oss_zygisk` 模块，包名 `org.frknkrc44.hma_oss`）与旧版 HMA 3.8.x（LSPosed，包名 `com.tsng.hidemyapplist`）

## 用途

HMA 3.8.x 只能逐个应用手动勾选模板，配置结构里只有 `scope`（目标应用及其 `applyTemplates`），没有「新应用默认模板」字段。本模块补上这一层：

| 能力 | 说明 |
| --- | --- |
| 新装即套用 | 每 N 秒比对 `pm list packages` 与基线，只处理基线之后新装的应用 |
| 双写配置 | 旧版 HMA：应用私有配置 + hook 系统配置同步写入；HMA-OSS：直接写 `/data/misc/hide_my_applist_*/config.json`，服务监听热加载 |
| 模板可选 | WebUI 下拉列出 HMA 内全部模板；也可用 `use-template` 整体切换并改写既有条目 |
| 默认覆盖 | 默认 `MODE=full`，所有已装第三方应用套用当前模板；系统应用整体跳过，16 项保护名单（桌面、SystemUI、设置、KSU、LSPosed、HMA 自身等）永不写入作用域 |
| 可调参数 | 轮询间隔 2–120 秒、开关、通知、跳过名单 |
| 通知设置 | 点「应用后发通知」整行切换，再点「保存设置」。界面从模块读回后才提示「已保存」；只有实际套用新应用才发通知 |
| root/LSP 识别 | 包名库、APK 的 Xposed 声明与授权权限三层判定，新装即写入当前模板黑名单；不维护固定管理器清单，靠规则自动识别；`shield scan` 可随时复查 |
| 失效条目回收 | 不在当前安装列表的条目（含预置但从未安装的）自动移出模板与作用域；`shield prune` 可随时手动清理 |
| 名单快照与恢复 | 名单可信时写 `tpl-backup.txt`；安装列表异常时同步整轮跳过、回收返回 4，`shield restore` 从快照恢复 |
| 黑名单不套用 | 进入模板黑名单的 root/LSP/隐藏类应用不再写入作用域；已在作用域的会被移出 |
| 一键重建 | `rescan` 清空当前模板，扫描全部第三方应用（含保护名单里的管理器）后重分黑名单与作用域；系统应用整体跳过，保护名单只影响作用域；WebUI 有对应按钮 |
| 可观测 | `status` / `status --json` / `log`，WebUI 读取守护进程写出的静态状态快照 |
| 安全写回 | `cat >` 覆盖保持 inode；属主按宿主切换（HMA-OSS `system:system`、旧版 HMA `u0_a353:u0_a353`），权限 `0600`、SELinux 上下文不变 |

## 支持环境

| 项 | 要求 |
| --- | --- |
| 系统 | Android 12–16（实测 Android 16 / 23127PN0CC） |
| Root 方案 | KernelSU 或 KernelSU Next，`ksud` ≥ 3.x（实测 3.3.1） |
| 目标应用 | HMA-OSS（`hma_oss_zygisk` 模块 + `org.frknkrc44.hma_oss` 管理器，实测 oss-177）或旧版 HMA 3.8.x（LSPosed，包名 `com.tsng.hidemyapplist`，实测 3.8.3.r520） |
| 权限 | 模块脚本以 root 运行；写 HMA-OSS 配置为 `system:system 0600`，写旧版 HMA 配置为 `u0_a353:u0_a353 0600` |
| 构建环境 | 任意带 Python 3.8+ 的 Linux/macOS/Android proot；仅用标准库 |

不适用场景：Magisk（未适配 `ksud` 路径）、HMA 未安装或版本低于 3.8、系统未授予模块 root 权限。

## 安装

1. 在 KSU 管理器「模块 → 从本地安装」中选择 [v1.3.0 安装包](dist/hma_autoapply_1.3.0.zip)；也可将安装包放到手机 `Download/` 目录后运行：

```sh
su -c "/data/adb/ksud module install /sdcard/Download/hma_autoapply_1.3.0.zip"
```

2. 安装脚本会在首次安装时创建 `/data/adb/hma_autoapply/config.sh`，修正脚本执行位并建立 `hma-autoapply` 命令入口。
3. 重启后 `service.sh` 自动常驻，无需再次操作。

升级：覆盖安装新 zip 后重启设备，通知设置、日志和基线保留。回滚：刷回 [v1.2.4 安装包](dist/hma_autoapply_1.2.4.zip)。详见 [docs/deployment.md](docs/deployment.md)。

## 最小可运行示例

```sh
# 1) 确认模块与守护状态
su -c "hma-autoapply status"

# 2) 指定模板并立即同步一次
su -c 'hma-autoapply set template "yh黑名单"'
su -c "hma-autoapply once"

# 3) 核对写入结果：作用域条数应增加，hook 配置条数与应用配置一致
su -c "hma-autoapply status --json"
```

预期：`status` 输出「模块版本: 1.3.0」「守护状态: 运行中 pid=…」，`once` 输出「本次新套用 N 个 …」或「保持最新 …」，`status --json` 中 `scoped` 与应用配置实际条数一致。

## 常用命令

```sh
hma-autoapply status [--json]          # 状态总览 / 单行 JSON
hma-autoapply start | stop | restart   # 守护进程控制
hma-autoapply once [--full]            # 立即同步（按 MODE，或显式全量）
hma-autoapply templates [--json]       # 列出 HMA 模板
hma-autoapply set template "yh黑名单"   # 切换模板并改写全部作用域条目
hma-autoapply set interval 5           # 轮询间隔（秒）
hma-autoapply set mode full            # full（默认，全部已装应用）/ incremental
hma-autoapply set enable 1             # 自动套用开关
hma-autoapply set notify 1             # 批量套用后发通知
hma-autoapply set skip "com.a com.b"   # 跳过名单
hma-autoapply protect [list|add|del]   # 保护名单（永不写入作用域）
hma-autoapply shield [list|scan|apply|prune|restore] [--deep|--weak]  # 识别 root/LSP 应用、写入或清理黑名单
hma-autoapply set shield_prune 1       # 自动回收失效条目（默认开启）
hma-autoapply shield restore           # 安装列表异常后从快照恢复黑名单
hma-autoapply rescan                   # 一键重建：清空模板，重扫全部第三方应用
hma-autoapply migrate-oss              # 旧版 HMA 配置导入 HMA-OSS 数据目录
hma-autoapply baseline [reset]         # 查看 / 重建基线
hma-autoapply apply <pkg> | unapply <pkg>
hma-autoapply publish                  # 应用配置同步到 hook 配置
hma-autoapply log [n] | version | config
```

完整参数、退出码与 JSON 字段见 [docs/api.md](docs/api.md)。

## 目录结构

```
HMA-Template-AutoApply/
├── README.md                  # 本文件：用途、安装、示例、文档导航
├── CHANGELOG.md               # 版本历史（Keep a Changelog）
├── VERSION                    # 版本事实源：1.3.0
├── LICENSE                    # 授权状态与版权声明（当前为专有授权）
├── CONTRIBUTING.md            # 开发环境、检查与提交流程
├── SECURITY.md                # 支持范围与漏洞上报
├── CODE_OF_CONDUCT.md         # 行为准则
├── .editorconfig              # 编码 / 换行 / 缩进约定
├── .gitattributes             # 强制 LF，避免脚本被 CRLF 破坏
├── .github/workflows/verify.yml  # 与本地一致的校验与打包流水线
├── module/                    # 模块源目录（内容即 zip 根目录）
│   ├── module.prop
│   ├── customize.sh           # 安装：初始化配置、权限、命令入口、清理旧版
│   ├── service.sh             # 开机拉起守护
│   ├── post-fs-data.sh        # 早期修正执行位
│   ├── uninstall.sh           # 卸载：停守护、删数据与命令入口
│   ├── action.sh              # KSU 动作按钮：立即同步并打印状态
│   ├── bin/hma-autoapply      # CLI + 守护进程（核心）
│   └── webroot/index.html     # WebUI 设置面板，读取 status.js
├── tests/                     # WebUI、识别规则与卸载回收的隔离回归（40 项）
├── tools/
│   ├── build_zip.py           # 打包 dist/hma_autoapply_<version>.zip
│   ├── verify.py              # 版本一致性、语法、文档、敏感信息校验
│   ├── update_hma.py          # 一次性：把指定包并入模板 appList
│   ├── apply_all_scope.py     # 一次性：模板套用到全部已装应用
│   ├── restore_safe_scope.py  # 一次性：把作用域收敛回安全集合
│   └── restore_launcher_icons.py  # 一次性：修复桌面数据库缺失的快捷方式
├── docs/                      # 设计与运维文档，入口见下方导航
├── legacy/90_hma_autoapply.sh # 0.9 原型（service.d 单文件版），仅存档
├── snapshots/                 # 线上 HMA 配置快照
└── dist/                      # 构建产物：1.0.7 ~ 1.2.4（回滚用）与 1.3.0
```

## 验证入口

```sh
node --test tests/*.test.cjs          # WebUI 与识别规则回归，开发机需 Node.js 20+
python3 tools/verify.py      # 全量校验：版本一致性 / sh -n / py_compile / HTML 配平 / 文档齐备 / 敏感信息
(cd dist && sha256sum -c SHA256SUMS)  # 核对随项目提供的安装包
```

`tools/verify.py` 退出码 0 表示全部通过；失败项会逐条列出文件与原因。CI 工作流执行同样的检查，见 `.github/workflows/verify.yml`。重新打包和生成摘要的步骤见 [构建说明](docs/deployment.md#2-构建)。

## 文档导航

| 文档 | 内容 |
| --- | --- |
| [docs/architecture.md](docs/architecture.md) | 模块组成、依赖方向、配置数据流、关键取舍 |
| [docs/api.md](docs/api.md) | CLI 子命令、配置键、JSON 字段、错误与退出码 |
| [docs/deployment.md](docs/deployment.md) | 构建、安装、升级、回滚与发布检查 |
| [docs/troubleshooting.md](docs/troubleshooting.md) | 已知故障现象、诊断命令与恢复步骤 |
| [docs/adr/README.md](docs/adr/README.md) | 架构决策记录索引 |
| [docs/安装与验收记录.md](docs/安装与验收记录.md) | 本机安装过程与验收用例原始输出 |
| [docs/事故复盘_全量套用.md](docs/事故复盘_全量套用.md) | 全量套用导致图标消失的复盘 |
| [docs/hma_自动套用_部署说明.md](docs/hma_自动套用_部署说明.md) | 早期部署说明（历史记录） |
| [docs/hma_yh黑名单_更新报告.md](docs/hma_yh黑名单_更新报告.md) | 模板条目扩充记录（历史记录） |

## 工作原理（简述）

1. `service.sh` 在开机后启动 `hma-autoapply daemon`，`pid` 锁保证单实例；
2. 每轮重读 `config.sh`，执行 `pm list packages`，与 `scope` 键做差集；
3. 候选包依次过滤保护名单、系统应用、跳过名单，再逐条插入 `"scope":{` 之后；
4. 写回采用 `sed > tmp` + `cat tmp > config.json` 保持 inode，随后按宿主 `own_cfg` 修正属主（HMA-OSS `system:system`、旧版 HMA `u0_a353:u0_a353`）与 `0600`；HMA-OSS 由服务监听热加载，旧版 HMA 另同步 hook 配置；
5. 模板黑名单成员不进入作用域，已在作用域的在同步与 `rescan` 时移出；目标应用下次冷启动时由 HMA 读取新配置生效；
6. 每轮结束把状态写入 `webroot/status.js`，WebUI 直接读取，不依赖 `ksu.exec` 回调。

细节与失败处理见 [docs/architecture.md](docs/architecture.md)。

## 卸载

```sh
su -c "ksud module uninstall hma_autoapply"
```

`uninstall.sh` 先停止守护进程，再删除 `/data/adb/hma_autoapply` 与 `/data/adb/ksu/bin/hma-autoapply` 符号链接。HMA 中已写入的作用域条目保持原样，需要时用 HMA 界面逐项取消。

## 授权

当前为专有授权，未采用开源许可证。使用、修改与分发范围见 [LICENSE](LICENSE)。