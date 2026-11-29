#!/system/bin/sh
# 开机早期修正执行位，保证 WebUI 的 ksu.exec 能直接调用 CLI
MODDIR=${0%/*}
chmod 755 "$MODDIR/bin/hma-autoapply" 2>/dev/null
chmod 755 "$MODDIR/service.sh" "$MODDIR/action.sh" "$MODDIR/uninstall.sh" 2>/dev/null
exit 0