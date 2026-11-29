#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把检测结果里的 11 个可疑软件并入 HMA 的 “yh黑名单” 模板。"""
import json, shutil, sys

SRC = "/sdcard/hma_config_before.json"
DST = "/sdcard/hma_config_after.json"

NEW_APPS = [
    "com.vmos.pro",              # VMOS Pro 虚拟机（虚拟框架）
    "com.byyoung.setting",       # 设置类工具（S-22.1.0.7）
    "com.coderstory.toolkit",    # CorePatch 核心破解
    "com.lerist.fakelocation",   # Fake Location 虚拟定位
    "com.modify.installer",      # 安装器替换 / 爱玩机
    "com.sevtinge.hyperceiler",  # HyperCeiler 模块
    "com.wn.app.np",             # NP 管理器
    "com.xayah.databackup.foss", # DataBackup FOSS
    "top.bienvenido.saas.i18n",  # 未知第三方应用
    "me.neko.fckvip",            # Xposed 模块
    "cc.ioctl.tmoe",             # TMOE（Telegram 增强模块）
]

with open(SRC, "r", encoding="utf-8") as f:
    cfg = json.load(f)

if not isinstance(cfg, dict):
    sys.exit("config 结构异常")

key = None
for k in cfg.get("templates", {}):
    if k.strip() == "yh黑名单":
        key = k
        break
if key is None:
    sys.exit("未找到 yh黑名单 模板，现有模板：" + ",".join(cfg.get("templates", {})))

tpl = cfg["templates"][key]
tpl.setdefault("isWhitelist", False)
apps = tpl.setdefault("appList", [])

before = len(apps)
added, existed = [], []
for p in NEW_APPS:
    if p in apps:
        existed.append(p)
    else:
        apps.append(p)
        added.append(p)

with open(DST, "w", encoding="utf-8") as f:
    json.dump(cfg, f, ensure_ascii=False, separators=(",", ":"), sort_keys=False)

# 回读校验
with open(DST, "r", encoding="utf-8") as f:
    check = json.load(f)
chk = check["templates"][key]["appList"]
assert all(p in chk for p in NEW_APPS), "写入校验失败"

print("模板名:", key)
print("isWhitelist:", check["templates"][key].get("isWhitelist"))
print("appList: %d -> %d" % (before, len(chk)))
print("新增 %d 个:" % len(added))
for p in added:
    print("  +", p)
if existed:
    print("已存在:", ", ".join(existed))
print("模板数量:", len(check.get("templates", {})), "| scope 数量:", len(check.get("scope", {})))
print("输出文件:", DST)
