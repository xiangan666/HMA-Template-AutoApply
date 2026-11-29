# 部署与分发

本文覆盖构建、校验、安装、升级、回滚与本地交付清单。当前为**本地交付**模式：仓库没有远程，所有产物留在本机，推送与 Release 等待后续发布指令。

## 1. 前置条件

| 项 | 要求 | 核对方式 |
| --- | --- | --- |
| 设备 root | KernelSU / KernelSU Next，`ksud` 可用 | `su -c "/data/adb/ksud -V"` |
| 目标应用 | HMA 已安装且至少有一个模板 | `su -c "pm list packages | grep hidemyapplist"` |
| 构建机 | Python 3.8+，仅标准库 | `python3 -V` |
| 打包依赖 | 无（`zipfile` 为标准库） | — |
| 校验依赖 | `sh`、`python3`、`sha256sum`、Node.js 20+（WebUI 回归） | `sh -n module/bin/hma-autoapply`、`node -v` |

构建机不要求装有 `git`；只有提交步骤需要。本次交付环境为 Android proot（Alpine 3.24，`git 2.54.1`、`Python 3.14.5`）。

## 2. 构建

```sh
cd HMA-Template-AutoApply
node --test tests/*.test.cjs
python3 tools/build_zip.py     # 产出 dist/hma_autoapply_1.2.3.zip
(cd dist && sha256sum hma_autoapply_1.0.7.zip hma_autoapply_1.1.0.zip hma_autoapply_1.2.0.zip hma_autoapply_1.2.1.zip hma_autoapply_1.2.2.zip hma_autoapply_1.2.3.zip > SHA256SUMS)
python3 tools/verify.py
```

`build_zip.py` 以 `module/` 为根，逐文件写入 zip：

- `module.prop` 位于压缩包根目录（KSU 识别要求）；
- `.sh` 与 `bin/hma-autoapply` 权限位 `0755`，其余 `0644`；
- 固定 `date_time` 为 `2026-11-29 09:00`，同一构建环境重复打包的字节一致；
- 输出文件清单与 `id` / `version`，便于核对。

产物命名规则：`dist/<id>_<version>.zip`，版本取自 `module.prop` 的 `version` 去掉前缀 `v`。

## 3. 校验

```sh
python3 tools/verify.py --quiet
# 18/18 通过，0 项失败
# 版本 1.2.3 校验通过
```

开发机另运行 `node --test tests/*.test.cjs`（Node.js 20+），25 项覆盖模板追加与删除、回收范围、Xposed 判定、保存确认与重复点击。模块运行无需 Node.js。失败时校验以非零码退出。CI 使用同一命令，见 `.github/workflows/verify.yml`。

产物摘要：

```sh
(cd dist && sha256sum -c SHA256SUMS)
```

## 4. 安装

### 4.1 管理器

KSU 管理器 → 模块 → 从本地安装 → 选择 `dist/hma_autoapply_1.2.3.zip` → 重启设备。已有模块的更新在重启后生效。

### 4.2 命令行

```sh
su -c "/data/adb/ksud module install /storage/emulated/0/Download/项目开发/临时/HMA-Template-AutoApply/dist/hma_autoapply_1.2.3.zip"
# 重启设备后核对
su -c "hma-autoapply status"
```

安装脚本 `customize.sh` 的动作：

1. 从 `module.prop` 读取版本并打印，`chmod 755` 模块内脚本；
2. 创建 `/data/adb/hma_autoapply/` 与默认 `config.sh`（含 `MODE=full` 与 15 项 `PROTECT_PKGS`；已存在则保留）；
3. 建立 `/data/adb/ksu/bin/hma-autoapply` 符号链接：优先指向 `/data/adb/modules/hma_autoapply`（`modules_update` 阶段安装后重启会搬目录，指向临时路径会悬空），`service.sh` 每次开机重建一次；
4. 清理 0.9 版遗留的 `/data/adb/service.d/90_hma_autoapply.sh`；
5. 打印 CLI 用法提示。

### 4.3 安装后核对

```sh
su -c "hma-autoapply version"                 # 1.2.3
su -c "hma-autoapply status"                  # 守护状态、模板、作用域条数
su -c "ls -l /data/adb/modules/hma_autoapply/webroot/status.js"   # 状态快照存在
su -c "ls -l /data/user/0/com.tsng.hidemyapplist/files/config.json"  # u0_a353 u0_a353 0600
su -c "hma-autoapply log 20"
```

## 5. 升级

1. 构建并校验新版本；
2. 记录升级前状态：`su -c "hma-autoapply status --json" > /sdcard/hma_status_before.json`；
3. 直接刷入新 zip（KSU 覆盖安装），重启设备并重新打开模块 WebUI；
4. 核对 CLI、WebUI 和 `module.prop` 的版本，确认守护正在运行，并用 `su -c "hma-autoapply get notify"` 核对通知设置保持原值。

配置、日志、基线不随升级重置。从 `1.2.2` 升级时，`module.prop` 的 `versionCode` 由 `10202` 递增到 `10203`；默认模式改为全量，首次同步会把已装第三方应用补进作用域，升级前建议备份 HMA 配置。

## 6. 回滚

```sh
su -c "/data/adb/ksud module install /storage/emulated/0/Download/项目开发/临时/HMA-Template-AutoApply/dist/hma_autoapply_1.2.0.zip"
# 重启设备后核对回滚版本
su -c "hma-autoapply status"
```

回滚只替换模块代码，`/data/adb/hma_autoapply/` 与 HMA 中已写入的作用域条目保持不变。若新版写入了错误条目，回滚后还需：

```sh
su -c "hma-autoapply unapply <包名>"     # 逐条移除
su -c "hma-autoapply publish"            # 同步到 hook 配置
```

紧急停用（不卸载）：

```sh
su -c "hma-autoapply stop"
su -c "hma-autoapply set enable 0"
```

或在模块目录放置 `disable` 文件后重启，KSU 将跳过该模块。

## 7. 分发内容

| 文件 | 用途 |
| --- | --- |
| `dist/hma_autoapply_1.2.3.zip` | 本版模块，可直接刷入 |
| `dist/hma_autoapply_1.2.2.zip` | 上一版，回滚用 |
| `dist/hma_autoapply_1.2.1.zip` | 更早版本，逐级回滚用 |
| `dist/hma_autoapply_1.2.0.zip` | 更早版本，逐级回滚用 |
| `dist/hma_autoapply_1.1.0.zip` | 更早版本，逐级回滚用 |
| `dist/hma_autoapply_1.0.7.zip` | 更早版本，逐级回滚用 |
| `dist/SHA256SUMS` | 上述六个 zip 的 SHA-256 摘要 |
| `docs/安装与验收记录.md` | 本机安装与验收原始输出 |
| `LICENSE` | 授权状态（当前专有，分发前需授权） |

`dist/` 保留当前版与历史版本，便于逐级回滚。更早的交付记录见 [CHANGELOG.md](../CHANGELOG.md)。

## 8. 本地交付清单

- [x] 11 类必备文档就位（README、CHANGELOG、LICENSE、CONTRIBUTING、SECURITY、CODE_OF_CONDUCT、architecture、api、deployment、troubleshooting、ADR）
- [x] 版本事实源统一为 `1.2.3`（`VERSION`、`module.prop`、CLI、WebUI、CHANGELOG）
- [x] `tools/verify.py` 20/20 通过
- [x] `node --test tests/*.test.cjs` 与真机热更新复验通过，见 [安装与验收记录](安装与验收记录.md)
- [x] `tools/build_zip.py` 产出 `dist/hma_autoapply_1.2.3.zip`
- [x] `dist/SHA256SUMS` 生成并复核
- [x] 本地 Git 提交完成，提交 SHA 记录在交付说明中
- [ ] 推送远程、打标签、创建 Release（等待远程发布指令）

## 9. 远程发布待执行项

以下步骤在获得远程发布指令后执行，当前不适用：

1. `git remote add origin <目标仓库>`，确认 `git remote -v`；
2. 推送 `main` 与标签 `v1.2.2`；
3. `gh release create v1.2.2 --verify-tag --notes-file <发布说明>`；
4. 上传 `hma_autoapply_1.2.2.zip` 与 `SHA256SUMS`，核对下载摘要；
5. 确认 Release 非草稿、`latest` 指向正确、标签指向交付提交。

## 10. 环境记录

| 项 | 值 |
| --- | --- |
| 设备 | 23127PN0CC，Android 16 |
| Root | KernelSU，`ksud` 3.3.1 |
| HMA | 3.8.3.r520（`com.tsng.hidemyapplist`） |
| 模块安装路径 | `/data/adb/modules/hma_autoapply` |
| 项目路径 | `/storage/emulated/0/Download/项目开发/临时/HMA-Template-AutoApply` |