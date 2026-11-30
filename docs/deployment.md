# 部署与分发

覆盖构建、校验、安装、升级、回滚与发布。当前为**远程发布**模式：仓库 `https://github.com/xiangan666/HMA-Template-AutoApply`（公开），`main` 为发布线，标签 `vX.Y.Z` 对应 `dist/` 中的安装包。

## 1. 前置条件

| 项 | 要求 | 核对方式 |
| --- | --- | --- |
| 设备 root | KernelSU / KernelSU Next，`ksud` 可用 | `su -c "/data/adb/ksud -V"` |
| 目标应用 | HMA-OSS（`hma_oss_zygisk` + `org.frknkrc44.hma_oss`）或旧版 HMA 3.8.x，至少有一个模板 | `su -c "pm list packages \| grep -E 'hma_oss\|hidemyapplist'"` |
| 构建机 | Python 3.8+，仅标准库 | `python3 -V` |
| 校验依赖 | `sh`、`python3`、`sha256sum`、Node.js 20+（回归） | `sh -n module/bin/hma-autoapply`、`node -v` |
| 发布依赖 | `git`、`gh`（已登录有 `repo` 权限的账号） | `gh auth status` |

## 2. 构建

```sh
cd HMA-Template-AutoApply
node --test tests/*.test.cjs          # 40 项
python3 tools/build_zip.py            # 产出 dist/hma_autoapply_1.3.0.zip
(cd dist && sha256sum hma_autoapply_1.3.0.zip >> SHA256SUMS)
python3 tools/verify.py
```

`build_zip.py` 以 `module/` 为根逐文件写入 zip：

- `module.prop` 位于压缩包根目录（KSU 识别要求）；
- `.sh` 与 `bin/hma-autoapply` 权限位 `0755`，其余 `0644`；
- 固定 `date_time` 为 `2026-11-29 09:00`，同一构建环境重复打包字节一致；
- 输出文件清单与 `id` / `version`。

产物命名：`dist/<id>_<version>.zip`，版本取自 `module.prop`。

## 3. 校验

```sh
python3 tools/verify.py
# 22/22 通过，0 项失败
# 版本 1.3.0 校验通过
```

`verify.py` 检查版本事实源一致（`VERSION`、`module.prop`、CLI、WebUI、CHANGELOG）、`sh -n`、`py_compile`、HTML 标签配平、11 类必备文档齐备、示例凭据与敏感信息。CI 使用同一命令，见 `.github/workflows/verify.yml`。

摘要核对：

```sh
(cd dist && sha256sum -c SHA256SUMS)
```

## 4. 安装

### 4.1 管理器

KSU 管理器 → 模块 → 从本地安装 → 选择 `dist/hma_autoapply_1.3.0.zip` → 重启设备。

### 4.2 命令行

```sh
su -c "/data/adb/ksud module install /storage/emulated/0/Download/项目开发/临时/HMA-Template-AutoApply/dist/hma_autoapply_1.3.0.zip"
# 重启后核对
su -c "hma-autoapply status"
```

`customize.sh` 的动作：

1. 读取 `module.prop` 版本并打印，`chmod 755` 模块脚本；
2. 创建 `/data/adb/hma_autoapply/` 与默认 `config.sh`（`MODE=full`、16 项 `PROTECT_PKGS`；已存在则保留）；
3. 建立 `/data/adb/ksu/bin/hma-autoapply` 符号链接，指向真实模块目录，`service.sh` 每次开机重建；
4. 清理 0.9 版遗留的 `/data/adb/service.d/90_hma_autoapply.sh`；
5. 打印 CLI 用法提示。

### 4.3 安装后核对

```sh
su -c "hma-autoapply version"                 # 1.3.0
su -c "hma-autoapply status"                  # 宿主、模板、作用域、识别与回收开关
su -c "cat /data/misc/hide_my_applist_*/status.json"   # HMA-OSS: workMode=1
su -c "ls -l /data/misc/hide_my_applist_*/config.json" # system:system 0600
su -c "hma-autoapply status --json"           # host=oss / hma
```

旧版 HMA 的配置路径为 `/data/user/0/com.tsng.hidemyapplist/files/config.json`，属主 `u0_a353`。

## 5. 升级

1. 构建并校验新版本；
2. 记录升级前状态：`su -c "hma-autoapply status --json" > /sdcard/hma_status_before.json`；
3. 刷入新 zip，重启设备；
4. 核对 CLI、WebUI、`module.prop` 版本一致，守护只有单实例，`get notify` 保持原值。

从旧版 HMA 切换到 HMA-OSS 时：

```sh
su -c "hma-autoapply migrate-oss"   # 旧配置导入 /data/misc/hide_my_applist_*/config.json
# 重启设备让 HMA-OSS 加载
su -c "hma-autoapply status"        # 运行宿主应显示 HMA-OSS（模块模式）
su -c "hma-autoapply rescan"        # 可选：清空模板并按当前安装列表重建
```

`migrate-oss` 只复制配置，不改模板与作用域内容；属主固定 `system:system`、权限 `0600`。

## 6. 回滚

```sh
su -c "/data/adb/ksud module install /storage/emulated/0/Download/项目开发/临时/HMA-Template-AutoApply/dist/hma_autoapply_1.2.4.zip"
# 重启后核对
su -c "hma-autoapply status"
```

回滚只替换模块代码，`/data/adb/hma_autoapply/` 与 HMA 中已写入的条目保持不变。若新版写入了错误条目：

```sh
su -c "hma-autoapply unapply <包名>"     # 逐条移除
su -c "hma-autoapply publish"            # 旧版 HMA 同步 hook 配置
```

`rescan` 前会自动备份完整配置到 `/data/adb/hma_autoapply/rescan-backup.json`，可直接复制回去后重启宿主。

紧急停用：

```sh
su -c "hma-autoapply stop"
su -c "hma-autoapply set enable 0"
```

或在模块目录放置 `disable` 文件后重启。

## 7. 分发内容

| 文件 | 用途 |
| --- | --- |
| `dist/hma_autoapply_1.3.0.zip` | 本版模块，可直接刷入 |
| `dist/hma_autoapply_1.2.4.zip` | 上一版，回滚用 |
| `dist/hma_autoapply_1.2.3.zip` ~ `1.0.7.zip` | 历史版本，逐级回滚用 |
| `dist/SHA256SUMS` | 上述全部 zip 的 SHA-256 摘要 |
| `docs/发布说明_1.3.0.md` | 本版发布说明（Release notes 原文） |
| `docs/安装与验收记录.md` | 本机安装与验收原始输出 |
| `LICENSE` | 授权状态（当前专有） |

## 8. 发布流程

1. 确认 `VERSION`、`module.prop`、CLI、WebUI、CHANGELOG 五处版本一致；
2. `git add` 本轮改动，提交信息遵循 Conventional Commits；
3. `git push origin main`；
4. 打附注标签并推送：`git tag -a v1.3.0 -m "1.3.0" && git push origin v1.3.0`；
5. `gh release create v1.3.0 --verify-tag --notes-file docs/发布说明_1.3.0.md dist/hma_autoapply_1.3.0.zip dist/SHA256SUMS`；
6. 核对 Release 非草稿、`latest` 指向正确、资产 digest 与本地 `sha256sum` 一致；
7. 确认 CI `verify` 对发布提交为 success。

## 9. 环境记录

| 项 | 值 |
| --- | --- |
| 设备 | 23127PN0CC，Android 16 |
| Root | KernelSU，`ksud` 3.3.1 |
| HMA | HMA-OSS `hma_oss_zygisk` oss-177 + `org.frknkrc44.hma_oss`；旧版 3.8.3.r520 已卸载 |
| 模块安装路径 | `/data/adb/modules/hma_autoapply` |
| HMA-OSS 配置 | `/data/misc/hide_my_applist_hjwqhiealizxbbxm/config.json`（`system:system 0600`） |
| 项目路径 | `/storage/emulated/0/Download/项目开发/临时/HMA-Template-AutoApply` |

## 10. 已知边界

- `pm list packages` 在开机早期可能返回空，同步与回收均有双门槛保护，`rescan` 在少于 30 条时直接中止；
- `rescan` 固定做深度探测，逐包读取 APK 清单，283 个第三方应用约 3 分钟；
- 深度探测在「stdin 已重定向为包名列表」的循环里调用，所有外部命令必须显式 `</dev/null`，否则 `pm` 会吞掉后续包名；
- HMA-OSS 的「冲突模块」安全模式只检查 `com.tsng.hidemyapplist` 与 `com.google.android.hmal`，与本模块无关；`workMode=2` 时 hooks 不工作，卸载旧版 HMA 后重启即可恢复。
