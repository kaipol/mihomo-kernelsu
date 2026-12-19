#!/system/bin/sh
# UID policy only. Mihomo owns the TUN fd and processes both TCP and UDP.
set -u
umask 077
M=$(CDPATH='' cd "$(dirname "$0")/.." && pwd) || exit 1
D=$M/data
BB=$M/bin/busybox
HELPER=$M/script/tproxy.sh
MARK=0x80000000/0x80000000
TABLE=100
PREF=100
TUN_DEV=mfw-tun
V4='0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 224.0.0.0/4 240.0.0.0/4'
V6='::/128 ::1/128 fc00::/7 fe80::/10 ff00::/8'
BOOT=$("$BB" cat /proc/sys/kernel/random/boot_id) || exit 1
[ -n "$BOOT" ] || exit 1
mkdir -p "$D" || exit 1

# A matching name alone does not establish that this is our core's interface.
tun_ready() {
    core=$("$BB" cat "$D/core.pid" 2>/dev/null) || return 1
    case $core in ''|0|1|*[!0-9]*) return 1 ;; esac
    exe=$("$BB" readlink "/proc/$core/exe" 2>/dev/null) || return 1
    [ "$exe" = "$M/bin/mihomo" ] || [ "$exe" = "$D/mihomo" ] || return 1
    ip -o link show dev "$TUN_DEV" 2>/dev/null | "$BB" grep -Eq '<([^,>]+,)*UP(,|>)' || return 1
    "$BB" grep -qsE "^iff:[[:space:]]+$TUN_DEV[[:space:]]*$" /proc/"$core"/fdinfo/*
}
case ${1:-} in
    apps|guard|unguard) exec /system/bin/sh "$HELPER" "$@" ;;
    ready) tun_ready; exit $? ;;
    __locked)
        shift
        lock=$("$BB" readlink -f "$D/tun.lock") || exit 1
        found=0
        for fd_path in /proc/$$/fd/*; do
            target=$("$BB" readlink "$fd_path" 2>/dev/null) || continue
            case $target in *' (deleted)') target=${target% (deleted)} ;; esac
            [ "$target" = "$lock" ] || continue
            lock_fd=${fd_path##*/}
            case $lock_fd in ''|*[!0-9]*) continue ;; esac
            eval "exec ${lock_fd}>&-" || exit 1
            found=1
        done
        [ "$found" -eq 1 ] || { printf '%s\n' '无法定位 BusyBox tun.lock 描述符' >&2; exit 1; }
        ;;
    *) exec "$BB" flock -x "$D/tun.lock" /system/bin/sh "$0" __locked "$@" ;;
esac

family() {
    F=$1
    case $F in 4) XT=iptables; SKIP=$V4 ;; 6) XT=ip6tables; SKIP=$V6 ;; esac
    OWN=$D/capture.$F
}
xt() { "$XT" -w 4 -t mangle "$@"; }
route() { ip "-$F" "$@"; }
owned() { [ "$("$BB" cat "$1" 2>/dev/null)" = "$BOOT" ]; }
has_rule() {
    route rule show | "$BB" grep -Eiq "^[[:space:]]*$PREF:.*fwmark (0x0*80000000/0x0*80000000|2147483648/2147483648) .*lookup $TABLE([[:space:]]|$)"
}
has_route() {
    route route show table "$TABLE" 2>/dev/null | "$BB" grep -Eq "^(default|0[.]0[.]0[.]0/0|::/0) dev $TUN_DEV([[:space:]]|$)"
}
has_uid_rule() {
    route rule show | "$BB" grep -Eiq "^[[:space:]]*$PREF:.*from all[[:space:]]+uidrange[[:space:]]+[0-9]+-[0-9]+[[:space:]]+lookup[[:space:]]+$TABLE([[:space:]]|$)"
}
uid_ranges() {
    # Emit exact policy-rule ranges from the validated UID list. Android's
    # iproute2-ss171113 supports uidrange but not the ipproto selector.
    "$BB" sort -nu "$D/uids.next" | "$BB" awk -v mode="$mode" '
        function emit(a, b) {
            if (a <= b) printf "%d %d\n", a, b
        }
        {
            u = $1 + 0
            if (mode == "only") {
                if (!have) { start = u; end = u; have = 1 }
                else if (end < 2147483647 && u == end + 1) end = u
                else { emit(start, end); start = u; end = u }
            } else {
                if (!have) { cur = 1; have = 1 }
                if (u > cur) emit(cur, u - 1)
                if (u >= cur) cur = u + 1
            }
        }
        END {
            if (mode == "only") {
                if (have) emit(start, end)
            } else if (!have) {
                emit(1, 2147483647)
            } else if (cur <= 2147483647) {
                emit(cur, 2147483647)
            }
        }'
}
legacy_cleanup() {
    for marker in "$D/fw.4" "$D/fw.6" "$D/dns.4"; do
        if owned "$marker"; then /system/bin/sh "$HELPER" disable; return $?; fi
    done
    return 0
}
remove_one() {
    failed=0
    if owned "$OWN"; then
        if xt -C OUTPUT -j MFW_TUN >/dev/null 2>&1; then
            xt -D OUTPUT -j MFW_TUN || failed=1
        fi
        if xt -nL MFW_TUN >/dev/null 2>&1; then
            xt -F MFW_TUN && xt -X MFW_TUN || failed=1
        fi
        # A failed inspection must not consume our ownership record.
        xt -S >/dev/null 2>&1 || failed=1
        if [ "$failed" -eq 0 ]; then rm -f "$OWN" || failed=1; fi
    fi
    if owned "$OWN.uid"; then
        if [ -f "$OWN.uidrules" ]; then
            while read -r uid_start uid_end; do
                [ -n "$uid_start" ] || continue
                route rule del pref "$PREF" uidrange "$uid_start-$uid_end" lookup "$TABLE" >/dev/null 2>&1 || :
            done <"$OWN.uidrules"
        fi
        if route rule show >/dev/null 2>&1 && ! has_uid_rule; then
            rm -f "$OWN.uid" "$OWN.uidrules" || failed=1
        else failed=1; fi
    fi
    if owned "$OWN.rule"; then
        if route rule show >/dev/null 2>&1 && { ! has_rule || route rule del pref "$PREF" fwmark "$MARK" lookup "$TABLE"; }; then
            rm -f "$OWN.rule" || failed=1
        else failed=1; fi
    fi
    if owned "$OWN.route"; then
        for net in $SKIP; do
            route route del throw "$net" table "$TABLE" >/dev/null 2>&1 || :
        done
        if has_route && ! route route del default dev "$TUN_DEV" table "$TABLE"; then
            failed=1
        else
            table_left=$(route route show table "$TABLE" 2>/dev/null) || table_left=''
            if [ -n "$table_left" ]; then failed=1
            elif ! rm -f "$OWN.route"; then failed=1; fi
        fi
    fi
    return "$failed"
}
clear_both() {
    clear_rc=0
    for stack in 4 6; do family "$stack"; remove_one || clear_rc=1; done
    if [ "$clear_rc" -eq 0 ]; then rm -f "$D/tun.state" || clear_rc=1; fi
    return "$clear_rc"
}
active_one() {
    owned "$OWN" && owned "$OWN.route" && owned "$OWN.rule" && owned "$OWN.uid" &&
    xt -C OUTPUT -j MFW_TUN >/dev/null 2>&1 && has_rule && has_route &&
    { [ ! -s "$OWN.uidrules" ] || has_uid_rule; }
}
preflight_one() {
    rules=$(route rule show) || return 1
    # Newer iproute2 returns a non-zero exit code for a nonexistent table.
    routes=$(route route show table "$TABLE" 2>&1) || case "$routes" in
        *'FIB table does not exist'*|*'No such file or directory'*) routes='' ;;
        *) printf 'IPv%s: cannot inspect table %s: %s\n' "$F" "$TABLE" "$routes" >&2; return 1 ;;
    esac
    if [ -n "$routes" ] || printf '%s\n' "$rules" | "$BB" grep -Eq "lookup $TABLE([[:space:]]|$)|^[[:space:]]*$PREF:"; then
        printf 'IPv%s: table %s or rule priority %s already in use\n' "$F" "$TABLE" "$PREF" >&2
        return 1
    fi
    xt -nL OUTPUT >/dev/null || return 1
    for chain in MFW_TUN MFW_OUT MFW_PRE; do
        if xt -nL "$chain" >/dev/null 2>&1; then printf 'IPv%s: existing %s chain\n' "$F" "$chain" >&2; return 1; fi
    done
    if [ "$F" = 4 ] && iptables -w 4 -t nat -nL MFW_DNS >/dev/null 2>&1; then
        printf '%s\n' '旧 DNS 重定向仍然存在，拒绝叠加接管。' >&2
        return 1
    fi
    return 0
}
install_one() {
    xt -N MFW_TUN || return 1
    printf '%s\n' "$BOOT" >"$OWN" || { xt -X MFW_TUN; return 1; }
    xt -A MFW_TUN -o lo -j RETURN || return 1
    xt -A MFW_TUN -m owner --uid-owner 0 -j RETURN || return 1
    for net in $SKIP; do xt -A MFW_TUN -d "$net" -j RETURN || return 1; done
    while IFS= read -r uid; do
        [ -n "$uid" ] || continue
        if [ "$mode" = only ]; then
            for proto in tcp udp; do
                xt -A MFW_TUN -p "$proto" -m owner --uid-owner "$uid" -j MARK --set-xmark "$MARK" || return 1
            done
        else
            xt -A MFW_TUN -m owner --uid-owner "$uid" -j RETURN || return 1
        fi
    done <"$D/uids.next" || return 1
    if [ "$mode" = bypass ]; then
        for proto in tcp udp; do xt -A MFW_TUN -p "$proto" -j MARK --set-xmark "$MARK" || return 1; done
    fi
    route route add default dev "$TUN_DEV" table "$TABLE" || return 1
    printf '%s\n' "$BOOT" >"$OWN.route" || { route route del default dev "$TUN_DEV" table "$TABLE"; return 1; }
    for net in $SKIP; do
        route route add throw "$net" table "$TABLE" || return 1
    done
    route rule add pref "$PREF" fwmark "$MARK" lookup "$TABLE" || return 1
    printf '%s\n' "$BOOT" >"$OWN.rule" || { route rule del pref "$PREF" fwmark "$MARK" lookup "$TABLE"; return 1; }
    if ! uid_ranges >"$OWN.uidrules"; then rm -f "$OWN.uidrules"; return 1; fi
    printf '%s\n' "$BOOT" >"$OWN.uid" || { rm -f "$OWN.uidrules"; return 1; }
    while read -r uid_start uid_end; do
        [ -n "$uid_start" ] || continue
        route rule add pref "$PREF" uidrange "$uid_start-$uid_end" lookup "$TABLE" || return 1
    done <"$OWN.uidrules" || return 1
    xt -A OUTPUT -j MFW_TUN && active_one
}
case ${1:-} in
    check) exec /system/bin/sh "$HELPER" check ;;
    disable)
        clear_both || exit 1
        legacy_cleanup ;;
    status)
        owned "$D/tun.state" && tun_ready || exit 1
        for stack in 4 6; do family "$stack"; active_one || exit 1; done ;;
    enable|enable-checked)
        if [ "$1" = enable ]; then /system/bin/sh "$HELPER" check || exit 1; fi
        mode=bypass
        if [ -s "$D/apps.mode" ]; then mode=$("$BB" tr -d '\r' <"$D/apps.mode") || exit 1; fi
        case $mode in only|bypass) ;; *) printf '%s\n' '无法确认名单模式，拒绝接管。' >&2; exit 1 ;; esac
        "$BB" awk '/^[1-9][0-9]*$/ && $0+0<=2147483647 {next} {exit 1}' "$D/uids.next" || exit 1
        tun_ready || { printf '%s\n' '无法确认 mfw-tun 已启动且由本模块内核持有。' >&2; exit 1; }
        clear_both && legacy_cleanup || exit 1
        for stack in 4 6; do family "$stack"; preflight_one || exit 1; done
        trap 'clear_both; exit 1' INT TERM HUP
        for stack in 4 6; do
            family "$stack"
            if ! install_one; then
                printf 'IPv%s TUN policy setup failed; reverting both stacks\n' "$stack" >&2
                clear_both
                exit 1
            fi
        done
        tun_ready && printf '%s\n' "$BOOT" >"$D/tun.state" || { clear_both; exit 1; }
        trap - INT TERM HUP ;;
    *) printf 'Usage: tun.sh guard|unguard|apps|check|ready|enable|enable-checked|disable|status\n' >&2; exit 2 ;;
esac
