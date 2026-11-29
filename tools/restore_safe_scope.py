#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从备份恢复 HMA 配置的“安全作用域”：剔除系统应用与保护名单。

用法：
    python3 restore_safe_scope.py <备份json> [输出json] [系统包列表]
"""
import json
import sys

PROTECT = {
    "com.miui.home", "com.android.launcher3", "com.google.android.apps.nexuslauncher",
    "com.android.systemui", "com.android.settings", "com.android.shell",
    "com.android.permissioncontroller", "com.google.android.permissioncontroller",
    "com.miui.securitycenter", "me.weishu.kernelsu", "com.sukisu.ultra",
    "org.lsposed.manager", "com.tsng.hidemyapplist", "me.bmax.apatch",
    "com.topjohnwu.magisk",
}

src = sys.argv[1] if len(sys.argv) > 1 else "/storage/emulated/0/hma_config_backup_20261129_091305.json"
dst = sys.argv[2] if len(sys.argv) > 2 else "/storage/emulated/0/hma_config_safe.json"
sysfile = sys.argv[3] if len(sys.argv) > 3 else "/storage/emulated/0/system_pkgs.txt"

syspkgs = set()
try:
    with open(sysfile, encoding="utf-8") as f:
        syspkgs = {l.strip() for l in f if l.strip()}
except FileNotFoundError:
    print("warn: 系统包列表缺失，按空集合处理")

with open(src, encoding="utf-8") as f:
    cfg = json.load(f)

scope = cfg.get("scope", {})
kept, dropped_sys, dropped_prot = {}, [], []
for pkg, val in scope.items():
    if pkg in PROTECT:
        dropped_prot.append(pkg)
        continue
    if pkg in syspkgs:
        dropped_sys.append(pkg)
        continue
    kept[pkg] = val

cfg["scope"] = kept

with open(dst, "w", encoding="utf-8") as f:
    json.dump(cfg, f, ensure_ascii=False, separators=(",", ":"))

with open(dst, encoding="utf-8") as f:
    chk = json.load(f)

tpl = chk["templates"].get("yh黑名单", {})
print("源文件:", src, "-> 输出:", dst)
print("scope: %d -> %d" % (len(scope), len(chk["scope"])))
print("剔除保护名单 %d 个: %s" % (len(dropped_prot), " ".join(dropped_prot) or "-"))
print("剔除系统应用 %d 个: %s" % (len(dropped_sys), " ".join(dropped_sys) or "-"))
print("模板条目:", len(tpl.get("appList", [])), "| JSON 校验通过:", isinstance(chk.get("scope"), dict))