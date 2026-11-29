#!/system/bin/sh
# ============================================================
# HMA 自动套用模板守护脚本  (yh黑名单)
# 作用：每次开机后台常驻，轮询已安装包，发现新装应用立即把
#       yh黑名单 模板写进该应用的作用域(scope)，实现“装完即生效”
# 部署：/data/adb/service.d/90_hma_autoapply.sh  (chmod 755)
# 常用：
#   sh 90_hma_autoapply.sh --once     立即同步一次后退出
#   sh 90_hma_autoapply.sh --stop     停止常驻进程
#   SLEEP_SEC=5 sh ... --once         调整轮询间隔(默认 8 秒)
# 日志：/data/adb/hma_autoapply/log.txt
# ============================================================

TPL="yh黑名单"
DIR="/data/adb/hma_autoapply"
LOG="$DIR/log.txt"
PIDF="$DIR/pid"
CFG_REAL="/data/user/0/com.tsng.hidemyapplist/files/config.json"
CFG_ALT="/proc/1/root/data/user/0/com.tsng.hidemyapplist/files/config.json"
SLEEP_SEC="${SLEEP_SEC:-8}"

mkdir -p "$DIR" 2>/dev/null

log() { echo "$(date '+%F %T') $*" >>"$LOG" 2>/dev/null; }

resolve_cfg() {
    if [ -n "$CFG_FILE" ]; then CFG="$CFG_FILE"; return 0; fi
    if [ -f "$CFG_REAL" ]; then CFG="$CFG_REAL"; else CFG="$CFG_ALT"; fi
    return 0
}

norm() { pm list packages 2>/dev/null | sed 's/^package://' | sort -u; }

scope_keys() {
    sed 's/.*"scope":{//' "$CFG" 2>/dev/null \
        | tr ',' '\n' \
        | grep -o '^"[^"]*":{' \
        | sed 's/^"//; s/":{$//'
}

add_entry() {
    p="$1"
    [ -n "$p" ] || return 1
    grep -qF "\"$p\":{" "$CFG" && return 0
    sed "s|\"scope\":{|\"scope\":{\"$p\":{\"applyTemplates\":[\"$TPL\"],\"useWhitelist\":false,\"aggressiveFilter\":false,\"excludeSystemApps\":true,\"extraAppList\":[]},|" "$CFG" > "$DIR/tmp.json" 2>/dev/null
    if [ -s "$DIR/tmp.json" ]; then
        cat "$DIR/tmp.json" > "$CFG"
        chown u0_a353:u0_a353 "$CFG" 2>/dev/null
        chmod 600 "$CFG" 2>/dev/null
        log "add: $p"
        return 0
    fi
    log "fail: $p"
    return 1
}

sync_once() {
    resolve_cfg
    [ -f "$CFG" ] || { log "cfg missing: ($CFG)"; return 1; }
    norm > "$DIR/installed.txt"
    scope_keys | sort -u > "$DIR/in_scope.txt"
    comm -23 "$DIR/installed.txt" "$DIR/in_scope.txt" > "$DIR/missing.txt" 2>/dev/null
    n=0
    if [ -s "$DIR/missing.txt" ]; then
        while read -r p; do
            if [ -n "$p" ] && add_entry "$p"; then n=$((n + 1)); fi
        done < "$DIR/missing.txt"
    fi
    for p in $TEST_NEW; do
        if add_entry "$p"; then n=$((n + 1)); fi
    done
    if [ "$n" -gt 0 ]; then
        log "sync +$n | installed=$(wc -l < "$DIR/installed.txt" 2>/dev/null)"
    fi
    return 0
}

stop_daemon() {
    if [ -f "$PIDF" ]; then
        old=$(cat "$PIDF" 2>/dev/null)
        [ -n "$old" ] && kill "$old" 2>/dev/null
        rm -f "$PIDF"
        log "stop (pid $old)"
    fi
    pkill -f "90_hma_autoapply.sh" 2>/dev/null
    return 0
}

daemon() {
    if [ -f "$PIDF" ]; then
        old=$(cat "$PIDF" 2>/dev/null)
        if [ -n "$old" ] && kill -0 "$old" 2>/dev/null; then log "already running ($old)"; return 0; fi
    fi
    echo $$ > "$PIDF"
    log "start pid=$$ tpl=$TPL interval=${SLEEP_SEC}s"
    while : ; do
        sync_once
        sleep "$SLEEP_SEC"
    done
}

case "$1" in
    --once) sync_once; exit $? ;;
    --stop) stop_daemon; exit 0 ;;
    --status)
        if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then echo "running pid=$(cat "$PIDF")"; else echo "stopped"; fi
        tail -n 10 "$LOG" 2>/dev/null
        exit 0 ;;
    *) daemon ;;
esac
