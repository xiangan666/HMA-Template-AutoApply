#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 yh黑名单 模板套用到全部已安装软件（HMA scope 全量覆盖）。"""
import json, sys

CFG_IN = "/sdcard/hma_config_current.json"
PKG_IN = "/sdcard/pkg_list.txt"
CFG_OUT = "/sdcard/hma_config_all.json"

TPL = "yh黑名单"

with open(CFG_IN, "r", encoding="utf-8") as f:
    cfg = json.load(f)

pkgs = [l.strip() for l in open(PKG_IN, "r", encoding="utf-8") if l.strip()]
pkgs = sorted(set(pkgs))

assert TPL in cfg.get("templates", {}), "模板缺失"

scope = cfg.setdefault("scope", {})
before = len(scope)
added, upgraded, kept = [], [], []
for p in pkgs:
    e = scope.get(p)
    if e is None:
        e = {}
        scope[p] = e
        added.append(p)
    tpls = e.setdefault("applyTemplates", [])
    e.setdefault("useWhitelist", False)
    e.setdefault("aggressiveFilter", False)
    e.setdefault("excludeSystemApps", True)
    e.setdefault("extraAppList", [])
    if TPL in tpls:
        kept.append(p)
    else:
        tpls.append(TPL)
        upgraded.append(p)

with open(CFG_OUT, "w", encoding="utf-8") as f:
    json.dump(cfg, f, ensure_ascii=False, separators=(",", ":"), sort_keys=False)

with open(CFG_OUT, "r", encoding="utf-8") as f:
    chk = json.load(f)

sc = chk["scope"]
missing = [p for p in pkgs if TPL not in sc.get(p, {}).get("applyTemplates", [])]
print("已安装包:", len(pkgs))
print("scope: %d -> %d" % (before, len(sc)))
print("新增套用:", len(added), "| 补上模板:", len(upgraded), "| 原已套用:", len(kept))
print("覆盖校验缺失:", len(missing))
print("模板条目:", len(chk["templates"][TPL]["appList"]), "| configVersion:", chk.get("configVersion"))
print("输出:", CFG_OUT)