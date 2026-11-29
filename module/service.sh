#!/system/bin/sh
MODDIR=${0%/*}
BIN="$MODDIR/bin/hma-autoapply"
mkdir -p /data/adb/hma_autoapply /data/adb/ksu/bin
chmod 755 "$BIN" 2>/dev/null
# 安装期符号链接可能指向 modules_update，这里每个开机周期重建到真实模块目录
ln -sfn "$BIN" /data/adb/ksu/bin/hma-autoapply 2>/dev/null
"$BIN" start >/dev/null 2>&1 &
exit 0