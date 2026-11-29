# 贡献指南

本项目是面向 KernelSU 的单模块仓库，改动集中在 Shell 脚本与一个静态页面。提交前请确保 `python3 tools/verify.py` 通过。

## 1. 开发环境

| 项 | 要求 |
| --- | --- |
| Shell | `sh`（Android `/system/bin/sh` 语义），本地可用 `dash`/`busybox sh` 近似 |
| Python | 3.8+，仅标准库（`tools/` 下脚本） |
| 打包 | `zipfile` 标准库，无需 `zip` 命令 |
| Git | 2.x，提交信息遵循 Conventional Commits |
| Node.js | 20+，用于 WebUI 回归；设备运行无需 Node.js |
| 真机 | KernelSU + HMA 3.8.x，用于安装与行为验证 |

Android 设备上可直接用 proot 发行版开发；本仓库的构建与校验不依赖设备。

## 2. 目录约定

| 路径 | 约束 |
| --- | --- |
| `module/` | zip 根目录内容。新增文件必须确认 KSU 安装后权限正确 |
| `module/bin/hma-autoapply` | 唯一逻辑入口，新增子命令需同步 `docs/api.md` 与 WebUI |
| `module/webroot/` | 纯静态资源，不引入外部 CDN 与构建工具 |
| `tools/` | 只放可重复执行的脚本，不写入用户数据 |
| `docs/` | 面向使用者的说明；决策类内容放 `docs/adr/` |
| `dist/` | 构建产物，由 `build_zip.py` 生成，不手工编辑 |

## 3. 修改流程

1. 从最新提交开分支：`feat/<主题>`、`fix/<主题>`、`docs/<主题>`；
2. 修改代码与对应文档（行为变更必须同时改 `docs/api.md`，部署或运维影响改 `docs/deployment.md` / `docs/troubleshooting.md`）；
3. 递增版本：兼容修复升 PATCH，新增功能升 MINOR，不兼容变更升 MAJOR；同时更新 `VERSION`、`module/module.prop`（`version` + `versionCode`）、`module/bin/hma-autoapply` 的 `VERSION=`、`module/webroot/index.html` 徽章、`CHANGELOG.md`；
4. 运行回归与打包，按[构建说明](docs/deployment.md#2-构建)更新摘要后校验：

```sh
node --test tests/webui-notify.test.cjs  # Node.js 20+，隔离测试，不调用设备 shell
python3 tools/build_zip.py
# 更新 dist/SHA256SUMS，之后执行：
python3 tools/verify.py
(cd dist && sha256sum -c SHA256SUMS)
```

5. 真机验证（至少一次覆盖安装、一次重启）：

```sh
su -c "ksud module install dist/hma_autoapply_<version>.zip"
su -c "hma-autoapply status"
su -c "hma-autoapply once"
su -c "hma-autoapply log 40"
```

6. 提交并按需发起 PR，说明行为变化、影响范围、验证命令与结果。

## 4. 编码约定

- 文件编码 UTF-8，换行 LF（`.gitattributes` 已强制）；
- Shell 使用 4 空格缩进，变量引用加引号，命令替换避免嵌套引号歧义；
- 不引入 `jq`、`python` 等运行时依赖，模块内只允许 Android 自带工具；
- 新增外部命令前确认在 Android 12–16 的 toybox 中存在，并在文档标注；
- 注释说明「为什么」，不复述代码；
- 中文文案统一使用中文标点，命令与路径保持原样。

## 5. 提交规范

```
<type>(<scope>): <简述>

<可选正文：动机、影响、验证>
```

`type` 取 `feat|fix|docs|refactor|chore|test|build`；`scope` 取 `module|webui|cli|tools|docs|dist`。正文说明用户可见影响与迁移要求。

示例：

```
fix(cli): 写入后同步 hook 配置，避免重启后行为回退

- add_entry/del_entry 结束后调用 publish_sys
- status 增加 hook 配置条数
验证：su -c "hma-autoapply once" 后两份配置条数一致
```

## 6. 评审要点

- 是否可能把保护名单内的包写入作用域；
- 写回是否保持 inode、属主与 `0600`；
- 新增命令是否在 `api.md` 有字段与示例；
- 失败路径是否有日志，且不中断整轮同步；
- 版本号与 `CHANGELOG.md` 是否同步。

## 7. 文档要求

新增或修改行为时同步更新：

| 变更类型 | 需更新 |
| --- | --- |
| 新命令 / 参数 / JSON 字段 | `docs/api.md`、`README.md` 命令表 |
| 安装、升级、回滚方式 | `docs/deployment.md` |
| 新的已知故障 | `docs/troubleshooting.md` |
| 结构性或难以回退的取舍 | `docs/adr/` 新增记录并在索引登记 |
| 任一版本变更 | `CHANGELOG.md` 的 `Unreleased` 或版本节 |

## 8. 授权

提交即表示同意以本仓库 `LICENSE` 声明的条款授权你的贡献。当前为专有授权，对外分发前需取得著作权人书面同意。
