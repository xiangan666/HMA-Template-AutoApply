#!/system/bin/sh
# KernelSU 安装脚本
MODDIR="${MODPATH:-${0%/*}}"
[ -d "$MODDIR" ] || MODDIR="/data/adb/modules_update/hma_autoapply"
DATA=/data/adb/hma_autoapply
CONF=$DATA/config.sh
CANON=/data/adb/modules/hma_autoapply/bin/hma-autoapply
PROTECT_DEFAULT="com.miui.home com.android.launcher3 com.google.android.apps.nexuslauncher com.android.systemui com.android.settings com.android.shell com.android.permissioncontroller com.google.android.permissioncontroller com.miui.securitycenter me.weishu.kernelsu com.sukisu.ultra org.lsposed.manager com.tsng.hidemyapplist me.bmax.apatch com.topjohnwu.magisk"

VER=$(grep '^version=' "$MODDIR/module.prop" 2>/dev/null | cut -d= -f2)
ui_print "- 正在安装 HMA 模板自动套用 ${VER:-unknown}"
ui_print "- 目标目录: $MODDIR"

mkdir -p "$DATA"
if [ ! -f "$CONF" ]; then
    cat > "$CONF" <<EOC
# hma-autoapply 配置（保存后 8 秒内自动生效）
ENABLE=1
TEMPLATE="yh黑名单"
INTERVAL=8
NOTIFY=0
SHIELD=1
SHIELD_DEEP=0
SHIELD_PRUNE=1
MODE=incremental
SKIP_PKGS=""
PROTECT_PKGS="$PROTECT_DEFAULT"
EOC
    ui_print "- 已写入默认配置: $CONF"
else
    ui_print "- 保留已有配置: $CONF"
fi

[ -f "$DATA/log.txt" ] || : > "$DATA/log.txt"

chmod 755 "$MODDIR/bin/hma-autoapply" 2>/dev/null
mkdir -p /data/adb/ksu/bin 2>/dev/null
# 安装期模块位于 modules_update，重启后才搬到 modules；优先指向最终路径，
# 避免重启后符号链接悬空。service.sh 每次开机也会重建一次。
if [ -f "$CANON" ]; then
    LINK="$CANON"
else
    LINK="$MODDIR/bin/hma-autoapply"
fi
ln -sfn "$LINK" /data/adb/ksu/bin/hma-autoapply 2>/dev/null
chmod 755 "$MODDIR/service.sh" "$MODDIR/uninstall.sh" "$MODDIR/action.sh" "$MODDIR/customize.sh" 2>/dev/null
chmod 644 "$MODDIR/module.prop" "$MODDIR/webroot/index.html" 2>/dev/null

# 旧版单文件部署退出历史舞台，避免双实例抢写配置
rm -f /data/adb/service.d/90_hma_autoapply.sh
rm -rf /data/adb/modules/hma_autoapply_legacy

ui_print "- 安装完成"
ui_print "- 开机自动运行；WebUI 可改模板/间隔/跳过名单"
ui_print "- 命令行: su -c hma-autoapply status"