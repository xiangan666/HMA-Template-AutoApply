#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把被过滤期间丢掉的桌面快捷方式写回 MIUI 启动器数据库。

用法：
    python3 restore_launcher_icons.py <launcher.db> <folder_id> [apps.json]

apps.json 形如：
    [{"pkg":"me.weishu.kernelsu","title":"KernelSU","component":"me.weishu.kernelsu/.ui.MainActivity"}]

流程建议：
    am force-stop com.miui.home
    cp /data/user_de/0/com.miui.home/databases/launcher4x6.db /sdcard/l.db
    python3 restore_launcher_icons.py /sdcard/l.db 98 apps.json
    cat /sdcard/l.db > /data/user_de/0/com.miui.home/databases/launcher4x6.db
    chown u0_a146:u0_a146 <db>; chmod 660 <db>; rm -f <db>-journal <db>-wal <db>-shm
    am start -n com.miui.home/.launcher.Launcher
"""
import json
import sqlite3
import sys

db = sys.argv[1]
folder_id = int(sys.argv[2])
apps_file = sys.argv[3] if len(sys.argv) > 3 else None


def load_apps():
    if apps_file:
        with open(apps_file, encoding="utf-8") as f:
            return json.load(f)
    return [
        {"pkg": "me.weishu.kernelsu", "title": "KernelSU", "component": "me.weishu.kernelsu/.ui.MainActivity"},
        {"pkg": "moe.shizuku.privileged.api", "title": "Shizuku",
         "component": "moe.shizuku.privileged.api/moe.shizuku.manager.MainActivity"},
        {"pkg": "com.tsng.hidemyapplist", "title": "隐藏应用列表",
         "component": "com.tsng.hidemyapplist/.MainActivityLauncher"},
        {"pkg": "com.sevtinge.hyperceiler", "title": "HyperCeiler",
         "component": "com.sevtinge.hyperceiler/.ui.LauncherActivity"},
        {"pkg": "com.wn.app.np", "title": "NP管理器",
         "component": "com.wn.app.np/player.normal.np.activity.NPMainActivity"},
        {"pkg": "com.xayah.databackup.foss", "title": "DataBackup",
         "component": "com.xayah.databackup.foss/com.xayah.databackup.SplashActivity"},
        {"pkg": "com.lerist.fakelocation", "title": "Fake Location",
         "component": "com.lerist.fakelocation/.ui.activity.MainActivity"},
        {"pkg": "com.vmos.pro", "title": "VMOS Pro", "component": "com.vmos.pro/.activities.PureSplashActivity"},
        {"pkg": "com.byyoung.setting", "title": "设置工具", "component": "com.byyoung.setting/.Welcome"},
        {"pkg": "top.bienvenido.saas.i18n", "title": "服务组件",
         "component": "top.bienvenido.saas.i18n/.ability.MainAbility"},
        {"pkg": "me.neko.fckvip", "title": "me.neko.fckvip", "component": "me.neko.fckvip/.MainActivityAlias"},
    ]


apps = load_apps()
con = sqlite3.connect(db)
cur = con.cursor()

folder = cur.execute(
    "select _id,title,container,screen from favorites where _id=? and itemType=2", (folder_id,)
).fetchone()
if not folder:
    print("目标文件夹缺失:", folder_id)
    raise SystemExit(1)
print("目标文件夹:", folder)

occupied = {(r[0], r[1]) for r in cur.execute(
    "select cellX,cellY from favorites where container=?", (folder_id,))}
cells = [(x, y) for y in range(6) for x in range(9) if (x, y) not in occupied]
maxid = cur.execute("select max(_id) from favorites").fetchone()[0]
existing = {r[0] for r in cur.execute("select intent from favorites")}

added = 0
for app in apps:
    intent = ("#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;"
              f"launchFlags=0x10200000;component={app['component']};end")
    if intent in existing:
        print("跳过重复:", app["pkg"])
        continue
    if not cells:
        print("文件夹已满:", folder_id)
        break
    x, y = cells.pop(0)
    maxid += 1
    cur.execute(
        """insert into favorites (_id,title,intent,container,screen,cellX,cellY,spanX,spanY,itemType,
           appWidgetId,isShortcut,iconType,iconPackage,iconResource,icon,uri,displayMode,launchCount,
           sortMode,itemFlags,profileId,label,appWidgetProvider,originWidgetId,product_id)
           values (?,?,?,?,?,?,?,1,1,0,-1,NULL,-1,?,NULL,NULL,NULL,NULL,NULL,NULL,0,0,?,NULL,-1,NULL)""",
        (maxid, app["title"], intent, folder_id, folder[3], x, y, app["pkg"], app["title"]),
    )
    added += 1

con.commit()
print("写入:", added, "| 文件夹现有:", cur.execute(
    "select count(*) from favorites where container=?", (folder_id,)).fetchone()[0])
print("integrity:", cur.execute("pragma integrity_check").fetchone()[0])
con.close()