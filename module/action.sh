#!/system/bin/sh
MODDIR=${0%/*}
BIN="$MODDIR/bin/hma-autoapply"
chmod 755 "$BIN" 2>/dev/null
"$BIN" once
echo "-----"
"$BIN" status