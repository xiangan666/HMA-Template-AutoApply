# 0004 用 `sed` 文本替换写入 JSON，而非解析重建

- 状态：已采纳
- 日期：2026-11-29

## 背景

Android 自带环境只有 toybox/busybox 工具集：没有 `jq`，系统分区也没有 Python。模块脚本必须在 `/system/bin/sh` 下运行，不能假设存在 JSON 库。

HMA 的 `config.json` 是单行紧凑 JSON，结构稳定：

```json
{"templates":{"yh黑名单":{"isWhitelist":false,"appList":[...],"extraAppList":[]}},"scope":{"pkg":{"applyTemplates":["yh黑名单"],...}},"configVersion":...}
```

## 决策

不做解析与重建，直接对文本做定点替换：

- 新增条目：`sed "s|\"scope\":{|\"scope\":{\"<pkg>\":{...},|"`，新条目插在 `scope` 首位；
- 删除条目：三条 `sed` 分支分别处理首条、中间、末条；
- 切换模板：全局替换 `"applyTemplates":["旧"]`；
- 计数：`grep -o '^"[^"]*":{'` 统计 scope 键数量；
- 写回：`sed > $DATA/.tmp.json` 再 `cat $DATA/.tmp.json > config.json`，保持 inode、属主与 SELinux 上下文。

## 后果

收益：

- 零额外依赖，任何 Android 版本都能跑；
- 不重建结构，HMA 新增的未知字段原样保留；
- `cat >` 覆盖保持 inode，避免 SELinux 上下文错乱导致 HMA 无法读取。

代价：

- 强依赖「单行紧凑 JSON」与固定的键顺序，HMA 改版格式化输出即失效；
- 包名/模板名含 `"`、`|`、`&`、`\` 时替换会破坏文件；
- 删除条目用 `[^}]*` 匹配值，遇到嵌套对象（当前不存在）会误删；
- 写入非原子（先写临时文件再覆盖），并发写可能丢失一轮更新。

## 替代方案

| 方案 | 未采用原因 |
| --- | --- |
| 模块内附 `jq` 静态二进制 | 体积增大、ABI 兼容性与更新维护成本 |
| 附 Python 解释器 | 体积 10 MB+，与模块轻量目标冲突 |
| 用 `toybox` 的 `json` 支持 | 设备间版本差异大，不可依赖 |

## 后续

若 HMA 改变输出格式，优先在 `tools/` 内提供一次性迁移脚本，再评估是否引入 `jq`。校验脚本 `tools/verify.py` 会对脚本做 `sh -n` 语法检查，但不覆盖运行时替换语义。