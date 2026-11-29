#!/system/bin/sh
MODDIR=${0%/*}
BIN="$MODDIR/bin/hma-autoapply"
chmod 755 "$BIN" 2>/dev/null
"$BIN" stop >/dev/null 2>&1
rm -f /data/adb/ksu/bin/hma-autoapply
rm -rf /data/adb/hma_autoapply
exit 0