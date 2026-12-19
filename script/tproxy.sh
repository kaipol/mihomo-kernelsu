#!/system/bin/sh
# Only locally originated sockets. OUTPUT marks; TPROXY is legal only at PREROUTING.
set -u
umask 077
M=$(cd "$(dirname "$0")/.." && pwd) || exit 1
D=$M/data
BB=$M/bin/busybox
MARK=0x80000000/0x80000000
LEGACY_MARK=1/0xffffffff
TABLE=100
PREF=100
PORT=7893
DNS_PORT=1053
V4='0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 224.0.0.0/4 240.0.0.0/4'
V6='::/128 ::1/128 fc00::/7 fe80::/10 ff00::/8'
BOOT=$("$BB" cat /proc/sys/kernel/random/boot_id) || exit 1
[ -n "$BOOT" ] || exit 1
mkdir -p "$D" || exit 1
LOCKED=0
case ${1:-} in
    apps)
        # Listing installed packages is read-only and must not wait behind firewall writes.
        ;;
    __locked)
        LOCKED=1
        shift
        lock_dir=$(CDPATH='' cd "$D" && pwd -P) || exit 1
        lock=$lock_dir/firewall.lock
        lock=$("$BB" readlink -f "$lock") || exit 1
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
        [ "$found" -eq 1 ] || { printf '%s\n' '无法定位 BusyBox firewall.lock 描述符' >&2; exit 1; }
        ;;
    *)
        exec "$BB" flock -x "$D/firewall.lock" /system/bin/sh "$0" __locked "$@"
        ;;
esac

socket_owned() {
    socket_pid=$1
    socket_inode=$2
    case "$socket_pid:$socket_inode" in *[!0-9:]*) return 1 ;; esac
    for socket_fd in /proc/"$socket_pid"/fd/*; do
        socket_target=$("$BB" readlink "$socket_fd" 2>/dev/null) || continue
        [ "$socket_target" = "socket:[$socket_inode]" ] && return 0
    done
    return 1
}
dns_listener_ready() {
    dns_pid=$("$BB" cat "$D/core.pid" 2>/dev/null) || return 1
    case $dns_pid in ''|*[!0-9]*) return 1 ;; esac
    udp_inode=$("$BB" awk '$2 == "0100007F:041D" && $4 == "07" { print $10; found=1; exit } END { if (!found) exit 1 }' /proc/net/udp) || return 1
    tcp_inode=$("$BB" awk '$2 == "0100007F:041D" && $4 == "0A" { print $10; found=1; exit } END { if (!found) exit 1 }' /proc/net/tcp) || return 1
    socket_owned "$dns_pid" "$udp_inode" && socket_owned "$dns_pid" "$tcp_inode"
}
family() {
    F=$1
    DNS_NAT=0
    DNS_ACTIVE=0
    case $F in
        4)
            XT=iptables; LOOP=127.0.0.1; SKIP=$V4
            if "$XT" -w 4 -t nat -nL OUTPUT >/dev/null 2>&1; then
                DNS_NAT=1
                dns_listener_ready && DNS_ACTIVE=1
            fi
            ;;
        6) XT=ip6tables; LOOP=::1; SKIP=$V6 ;;
    esac
    OWN=$D/fw.$F
    DNS_OWN=$D/dns.$F
}
xt() { "$XT" -w 4 -t "$@"; }
route() { ip "-$F" "$@"; }
# Chain names are private to this module. Never flush a built-in chain.
detach() {
    while xt "$1" -C "$2" -j "$3" >/dev/null 2>&1; do
        xt "$1" -D "$2" -j "$3" || return 1
    done
    if xt "$1" -nL "$3" >/dev/null 2>&1; then
        xt "$1" -F "$3" && xt "$1" -X "$3" || return 1
    fi
    return 0
}

guard_one() {
    # 9090 must be inaccessible from the LAN even when transparent routing is off.
    if xt filter -C INPUT -j MFW_GUARD >/dev/null 2>&1; then return 0; fi
    detach filter INPUT MFW_GUARD || return 1
    xt filter -N MFW_GUARD || return 1
    xt filter -A MFW_GUARD -i lo -j RETURN || return 1
    for p in 9090 9091 7890 7893 1053; do
        xt filter -A MFW_GUARD -p tcp --dport "$p" -j DROP || return 1
        case $p in
            7890|7893|1053) xt filter -A MFW_GUARD -p udp --dport "$p" -j DROP || return 1 ;;
        esac
    done
    xt filter -I INPUT 1 -j MFW_GUARD
}

# Android's shellCommand passes all three descriptors to the system service.
# Give it a pipe and /dev/null, never module data files. Capture its own exit code.
android_capture() {
    capture_file=$1
    shift
    capture_text=$("$BB" timeout -s KILL 3 "$@" </dev/null 2>&1)
    capture_rc=$?
    printf '%s\n' "$capture_text" >"$capture_file" || return 1
    unset capture_text
    [ "$capture_rc" -eq 0 ] && ! "$BB" grep -Eq '^(cmd: Failure|Error:|Exception occurred|Security exception:)' "$capture_file"
}

# Only a complete, freshly enumerated inventory may be used to resolve package names.
native_apps() {
    [ -s "$M/bin/appmeta.dex" ] || return 1
    /system/bin/sh "$M/script/runtime.sh" "$1" </dev/null >"$2" 2>/dev/null || return 1
    "$BB" awk -F '\t' '
        NF != 5 || $1 !~ /^[0-9]+$/ || $1+0<1 || $1+0>2147483647 || $2 !~ /^[A-Za-z_][A-Za-z0-9_.]*$/ || $3 !~ /^[01]$/ || $4 !~ /^[0-9]+$/ || int($1/100000)!=$4+0 {bad=1}
        END {exit (bad || !NR)}' "$2"
}

android_users() {
    output=$1
    users=''
    if android_capture "$output" cmd user list; then
        users=$("$BB" grep -o 'UserInfo{[0-9][0-9]*:' "$output" | "$BB" sed -e 's/^UserInfo{//' -e 's/:$//' | "$BB" sort -nu)
    fi
    if [ -z "$users" ]; then
        if ! android_capture "$output" pm list users; then return 1; fi
        users=$("$BB" grep -o 'UserInfo{[0-9][0-9]*:' "$output" | "$BB" sed -e 's/^UserInfo{//' -e 's/:$//' | "$BB" sort -nu)
    fi
    [ -n "$users" ] || return 1
    printf '%s\n' "$users"
}

resolve_uids() {
    # Resolve exact package names for every Android user. Do not save a partial map.
    users_file=$D/users.$$.tmp
    packages=$D/packages.$$.tmp
    : >"$D/uids.next" || return 1
    if apps_mode_invalid; then
        printf '%s\n' 'Invalid apps mode (expected bypass or only)' >&2; return 1
    fi
    [ -s "$D/bypass.txt" ] || return 0
    if ! "$BB" grep -q '[A-Za-z_]' "$D/bypass.txt"; then
        "$BB" awk '/^[0-9]+$/ && $0+0>0 && $0+0<=2147483647 {seen[$0+0]=1; next} /^$/ {next} {bad=1} END {for(u in seen) printf "%.0f\n",u; exit bad+0}' "$D/bypass.txt" >"$D/uids.next"
        return $?
    fi
    if native_apps inventory-uids "$users_file"; then
        "$BB" awk -F '\t' '{print $2, "uid:" $1, $4}' "$users_file" >"$packages" || {
            rm -f "$users_file" "$packages" "$D/uids.next"; return 1
        }
        rm -f "$users_file"
    elif ! shell_package_map; then
        rm -f "$users_file" "$packages" "$D/uids.next"
        return 1
    fi
    resolve_package_map
}

shell_package_map() {
    if ! users=$(android_users "$users_file"); then
        printf '%s\n' '未能完整枚举 Android 用户。请使用列表中显示的数字 UID，或稍后重试。' >&2
        "$BB" tail -n 3 "$users_file" >&2
        rm -f "$users_file" "$packages" "$D/uids.next"
        return 1
    fi
    rm -f "$users_file"
    user_count=0
    for user in $users; do user_count=$((user_count+1)); done
    if [ "$user_count" -gt 4 ]; then
        printf 'Android 用户数量过多（%s），拒绝对不完整名单进行校验\n' "$user_count" >&2
        rm -f "$packages" "$D/uids.next"
        return 1
    fi
    : >"$packages" || return 1
    for user in $users; do
        case "$user" in ''|*[!0-9]*) continue ;; esac
        user_packages=$D/packages.$$.${user}.tmp
        if ! android_capture "$user_packages" cmd package list packages -U --user "$user"; then
            printf '无法读取 Android 用户 %s 的应用 UID 列表（超时或权限错误）\n' "$user" >&2
            "$BB" tail -n 3 "$user_packages" >&2
            rm -f "$user_packages" "$packages" "$D/uids.next"
            return 1
        fi
        if ! "$BB" grep -q '^package:' "$user_packages" ||
           ! "$BB" awk -v u="$user" '/^package:/ {packages++; ok=0; for(i=2;i<=NF;i++) if($i~/^uid:[0-9]+$/) {id=substr($i,5)+0; if(id<1 || id>2147483647 || int(id/100000)!=u) bad=1; else ok=1} if(ok) valid++} END {exit !(!bad && packages>0 && packages==valid)}' "$user_packages"; then
            printf 'Android 用户 %s 的包名/UID 输出为空或格式不完整\n' "$user" >&2
            "$BB" tail -n 3 "$user_packages" >&2
            rm -f "$user_packages" "$packages" "$D/uids.next"
            return 1
        fi
        "$BB" awk -v u="$user" '/^package:/ {sub(/^package:/,"",$1); for(i=2;i<=NF;i++) if($i~/^uid:[0-9]+$/) print $1, $i, u}' "$user_packages" >>"$packages" || {
            rm -f "$user_packages" "$packages" "$D/uids.next"
            return 1
        }
        rm -f "$user_packages"
    done
}

resolve_package_map() {
    if ! "$BB" awk 'NF==3 && $1~/^[^[:space:]]+$/ && $2~/^uid:[0-9]+$/ && $3~/^[0-9]+$/ {valid++} END {exit !valid}' "$packages"; then
        printf '%s\n' '未能从 PackageManager 输出解析到有效 UID，拒绝保存应用名单' >&2
        rm -f "$packages" "$D/uids.next"
        return 1
    fi
    "$BB" awk -v pkgfile="$packages" '
        FILENAME == pkgfile {pkg=$1; uid=$2; sub(/^uid:/,"",uid); if(uid~/^[0-9]+$/ && uid+0>0) map[pkg]=map[pkg] " " uid; next}
        { sub(/\r$/, "") }
        /^$/ {next}
        /^[0-9]+$/ && $0+0<=2147483647 {seen[$0+0]=1; next}
        ($0 in map) {n=split(map[$0],a," "); for(i=1;i<=n;i++) if(a[i]~/^[0-9]+$/) seen[a[i]+0]=1; next}
        {print "Unrecognized package or UID: " $0 > "/dev/stderr"; bad=1}
        END {for(u in seen) if(u+0>0) printf "%.0f\n",u; exit bad+0}
    ' "$packages" "$D/bypass.txt" >"$D/uids.next"
    rc=$?
    rm -f "$packages"
    if [ "$rc" -ne 0 ]; then rm -f "$D/uids.next"; fi
    return "$rc"
}


has_rule() {
    route rule show | "$BB" grep -Eiq "^[[:space:]]*$PREF:.*fwmark (0x0*80000000|2147483648)(/0x0*80000000|/2147483648)? .*lookup $TABLE([[:space:]]|$)"
}
has_legacy_rule() {
    route rule show | "$BB" grep -Eiq "^[[:space:]]*$PREF:.*fwmark (0x0*1|1)/0xffffffff .*lookup $TABLE([[:space:]]|$)"
}
apps_mode() {
    # First line of $D/apps.mode; missing/empty file means bypass (default).
    appsmode=''
    if [ -f "$D/apps.mode" ]; then
        IFS= read -r appsmode <"$D/apps.mode" || :
    fi
    appsmode=$(printf '%s' "$appsmode" | "$BB" tr -d '\r\n' | "$BB" sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
    [ -n "$appsmode" ] || appsmode=bypass
    printf '%s\n' "$appsmode"
}
apps_mode_invalid() {
    case "$(apps_mode)" in
        bypass|only) return 1 ;;
        *) return 0 ;;
    esac
}
apps_list() {
    # Native rows include labels. A partial read can only offer explicit UIDs, never a
    # package mapping that would imply coverage of users we did not enumerate.
    tmp=$D/apps_list.$$.tmp
    users_file=$D/apps_users.$$.tmp
    if native_apps inventory "$tmp"; then
        "$BB" cat "$tmp"
        result=$?
        rm -f "$tmp"
        return "$result"
    fi
    partial=0
    if ! users=$(android_users "$users_file"); then
        partial=1
        users=0
        if native_apps inventory-owner "$tmp"; then
            printf '%s\n' '@uid-only'
            "$BB" cat "$tmp"
            printf '%s\n' '仅能读取主用户。新勾选项将按 UID 保存。' >&2
            rm -f "$tmp" "$users_file"
            return 0
        fi
    fi
    rm -f "$users_file"
    : >"$tmp" || return 1
    user_count=0
    for user in $users; do
        user_count=$((user_count+1))
        if [ "$user_count" -gt 4 ]; then partial=1; break; fi
        syslist=$D/system.$user.$$.tmp
        package_list=$D/packages.$user.$$.tmp
        if ! android_capture "$package_list" cmd package list packages -U --user "$user" ||
           ! "$BB" grep -q '^package:' "$package_list"; then
            partial=1
            rm -f "$package_list"
            continue
        fi
        android_capture "$syslist" cmd package list packages -s --user "$user" || : >"$syslist"
        "$BB" awk -v u="$user" -v syslist="$syslist" '
            FILENAME==syslist {sub(/^package:/,"",$1); systemPkg[$1]=1; next}
            /^package:/ {
                sub(/^package:/,"",$1); pkg=$1; valid=0
                for(i=2;i<=NF;i++) if($i~/^uid:[0-9]+$/) {
                    uid=substr($i,5)+0
                    if(uid<=0 || int(uid/100000)!=u) continue
                    valid=1
                    printf "%.0f\t%s\t%d\t%s\n",uid,pkg,((pkg in systemPkg) || uid%100000<10000),u
                }
                if(!valid) bad=1
            }
            END {exit bad+0}' "$syslist" "$package_list" >>"$tmp" || partial=1
        rm -f "$syslist" "$package_list"
    done
    if [ ! -s "$tmp" ] && [ -r /data/system/packages.list ]; then
        # Last resort for ROMs without a working service shell. Never expose data paths.
        partial=1
        "$BB" awk '$1~/^[A-Za-z_][A-Za-z0-9_.]*$/ && $2~/^[0-9]+$/ && $2>0 && $2<100000 {printf "%s\t%s\t%d\t0\n",$2,$1,($2<10000)}' /data/system/packages.list >"$tmp"
    fi
    if [ ! -s "$tmp" ]; then
        printf '%s\n' '系统未返回可用的应用清单，请稍后刷新或手动填写 UID。' >&2
    elif [ "$partial" -ne 0 ]; then
        printf '%s\n' '@uid-only'
        printf '%s\n' '仅能读取部分系统登记信息。新勾选项将按 UID 保存，应用重装后请重新选择。' >&2
    fi
    "$BB" sort -u "$tmp"
    result=$?
    rm -f "$tmp"
    return "$result"
}
has_route() {
    route route show table "$TABLE" 2>/dev/null | "$BB" grep -Eq '^local (default|0\.0\.0\.0/0|::/0) dev lo([[:space:]]|$)'
}
remove_one() {
    failed=0
    owned=$("$BB" cat "$OWN" 2>/dev/null)
    dns_owned=$("$BB" cat "$DNS_OWN" 2>/dev/null)
    if [ "$F" = 4 ] && [ -n "$dns_owned" ]; then
        if [ "$dns_owned" = "$BOOT" ]; then
            if [ "$DNS_NAT" -eq 1 ]; then
                detach nat OUTPUT MFW_DNS || failed=1
            else
                printf '%s\n' 'IPv4 DNS NAT table unavailable; keeping DNS ownership state for retry.' >&2
                failed=1
            fi
        elif [ "$DNS_NAT" -eq 1 ]; then
            if xt nat -nL MFW_DNS >/dev/null 2>&1; then
                printf '%s\n' 'Stale DNS ownership marker does not match this boot; refusing to remove MFW_DNS.' >&2
                failed=1
            else
                :
            fi
        else
            printf '%s\n' 'IPv4 DNS NAT table unavailable; keeping stale ownership state for retry.' >&2
            failed=1
        fi
    fi
    if [ "$owned" = "$BOOT" ]; then
        detach mangle OUTPUT MFW_OUT || failed=1
        detach mangle PREROUTING MFW_PRE || failed=1
        if has_rule; then route rule del pref "$PREF" fwmark "$MARK" lookup "$TABLE" || failed=1; fi
        # Remove the previous full-width mark only when this module owned the route in this boot.
        if has_legacy_rule; then route rule del pref "$PREF" fwmark "$LEGACY_MARK" lookup "$TABLE" || failed=1; fi
        if has_route; then route route del local default dev lo table "$TABLE" || failed=1; fi
    elif xt mangle -nL MFW_OUT >/dev/null 2>&1 || xt mangle -nL MFW_PRE >/dev/null 2>&1 || has_rule || has_route; then
        printf '%s\n' 'TPROXY chains or routes exist without current-boot ownership; refusing to remove them.' >&2
        failed=1
    fi
    if [ "$failed" -eq 0 ]; then rm -f "$OWN" "$DNS_OWN"; else return 1; fi
}
clear_both() {
    rc=0
    for stack in 4 6; do family "$stack"; remove_one || rc=1; done
    if [ "$rc" -eq 0 ]; then rm -f "$D/tproxy.state" || rc=1; fi
    return "$rc"
}
active_one() {
    xt mangle -C OUTPUT -j MFW_OUT >/dev/null 2>&1 &&
    xt mangle -C PREROUTING -j MFW_PRE >/dev/null 2>&1 && has_rule && has_route || return 1
    if [ "$DNS_NAT" -eq 1 ]; then
        if [ -s "$DNS_OWN" ]; then
            [ "$DNS_ACTIVE" -eq 1 ] || return 1
            xt nat -C OUTPUT -j MFW_DNS >/dev/null 2>&1 || return 1
        elif [ "$DNS_ACTIVE" -eq 1 ]; then
            return 1
        fi
    fi
}
dns_redirect_one() {
    [ "$DNS_ACTIVE" -eq 1 ] || return 0
    if xt nat -nL MFW_DNS >/dev/null 2>&1; then
        printf '%s\n' 'DNS NAT chain MFW_DNS already exists without current ownership; refusing to replace it.' >&2
        return 1
    fi
    printf '%s\n' "$BOOT" >"$DNS_OWN" || return 1
    xt nat -N MFW_DNS || return 1
    xt nat -A MFW_DNS -o lo -j RETURN || return 1
    xt nat -A MFW_DNS -m owner --uid-owner 0 -j RETURN || return 1
    for net in $SKIP; do xt nat -A MFW_DNS -d "$net" -j RETURN || return 1; done
    if [ "$(apps_mode)" = 'only' ]; then
        while IFS= read -r uid; do
            [ -n "$uid" ] || continue
            [ "$uid" != '0' ] || continue
            case "$uid" in ''|*[!0-9]*) continue ;; esac
            for proto in tcp udp; do
                xt nat -A MFW_DNS -p "$proto" --dport 53 -m owner --uid-owner "$uid" \
                    -j REDIRECT --to-ports "$DNS_PORT" || return 1
            done
        done <"$D/uids.next"
    else
        while IFS= read -r uid; do
            [ -n "$uid" ] || continue
            [ "$uid" != '0' ] || continue
            case "$uid" in ''|*[!0-9]*) continue ;; esac
            for proto in tcp udp; do
                xt nat -A MFW_DNS -p "$proto" --dport 53 -m owner --uid-owner "$uid" -j RETURN || return 1
            done
        done <"$D/uids.next"
        for proto in tcp udp; do
            xt nat -A MFW_DNS -p "$proto" --dport 53 -j REDIRECT --to-ports "$DNS_PORT" || return 1
        done
    fi
    xt nat -A MFW_DNS -j RETURN || return 1
    xt nat -I OUTPUT 1 -j MFW_DNS
}
install_one() {
    # table 100 may already belong to a VPN or netd. Refuse to replace it.
    if [ -n "$(route route show table "$TABLE" 2>/dev/null)" ] ||
       route rule show | "$BB" grep -Eq "lookup $TABLE([[:space:]]|$)|^[[:space:]]*$PREF:"; then
        printf 'IPv%s: table %s or rule preference %s already in use\n' "$F" "$TABLE" "$PREF" >&2
        return 1
    fi
    if xt mangle -nL MFW_OUT >/dev/null 2>&1 || xt mangle -nL MFW_PRE >/dev/null 2>&1; then
        printf 'IPv%s: existing MFW TPROXY chain has no clear ownership; refusing to replace it.\n' "$F" >&2
        return 1
    fi
    printf '%s\n' "$BOOT" >"$OWN" || return 1
    xt mangle -N MFW_OUT && xt mangle -N MFW_PRE || return 1
    xt mangle -A MFW_OUT -o lo -j RETURN || return 1
    xt mangle -A MFW_OUT -m owner --uid-owner 0 -j RETURN || return 1
    if [ "$(apps_mode)" = 'only' ]; then
        for net in $SKIP; do
            xt mangle -A MFW_OUT -d "$net" -j RETURN || return 1
        done
        while IFS= read -r uid; do
            [ -n "$uid" ] || continue
            [ "$uid" != '0' ] || continue
            case "$uid" in
                ''|*[!0-9]*) continue ;;
            esac
            for proto in tcp udp; do
                if [ "$DNS_ACTIVE" -eq 1 ]; then
                    xt mangle -A MFW_OUT -p "$proto" --dport 53 -m owner --uid-owner "$uid" -j RETURN || return 1
                fi
                xt mangle -A MFW_OUT -p "$proto" -m owner --uid-owner "$uid" -j MARK --set-xmark "$MARK" || return 1
            done
        done <"$D/uids.next"
    else
        while IFS= read -r uid; do
            [ -n "$uid" ] || continue
            [ "$uid" != '0' ] || continue
            case "$uid" in
                ''|*[!0-9]*) continue ;;
            esac
            xt mangle -A MFW_OUT -m owner --uid-owner "$uid" -j RETURN || return 1
        done <"$D/uids.next"
        for net in $SKIP; do
            xt mangle -A MFW_OUT -d "$net" -j RETURN || return 1
        done
        for proto in tcp udp; do
            if [ "$DNS_ACTIVE" -eq 1 ]; then
                xt mangle -A MFW_OUT -p "$proto" --dport 53 -j RETURN || return 1
            fi
            xt mangle -A MFW_OUT -p "$proto" -j MARK --set-xmark "$MARK" || return 1
        done
    fi
    xt mangle -A MFW_PRE -i lo -d "$LOOP" -p tcp --dport "$DNS_PORT" -j RETURN || return 1
    xt mangle -A MFW_PRE -i lo -d "$LOOP" -p udp --dport "$DNS_PORT" -j RETURN || return 1
    for proto in tcp udp; do
        xt mangle -A MFW_PRE -i lo -m mark --mark "$MARK" -p "$proto" -j TPROXY \
            --on-ip "$LOOP" --on-port "$PORT" --tproxy-mark "$MARK" || return 1
    done
    dns_redirect_one || return 1
    route route add local default dev lo table "$TABLE" || return 1
    route rule add pref "$PREF" fwmark "$MARK" lookup "$TABLE" || return 1
    xt mangle -I PREROUTING 1 -j MFW_PRE && xt mangle -A OUTPUT -j MFW_OUT && active_one || return 1
    case $F:$DNS_ACTIVE in
        4:1) printf '%s\n' 'IPv4 TCP/UDP DNS port 53 redirected to local Mihomo DNS.' ;;
        4:0) printf '%s\n' 'Warning: local DNS listener or IPv4 nat table unavailable; port 53 remains on the normal proxy path.' ;;
        6:*) printf '%s\n' 'Note: IPv6 DNS port 53 remains on the normal proxy path; this module does not install an IPv6 DNS redirect.' ;;
    esac
}


case ${1:-} in
    guard)
        for stack in 4 6; do
            family "$stack"
            if ! guard_one; then
                for stack in 4 6; do family "$stack"; detach filter INPUT MFW_GUARD; done
                exit 1
            fi
        done ;;
    unguard) rc=0; for stack in 4 6; do family "$stack"; detach filter INPUT MFW_GUARD || rc=1; done; exit "$rc" ;;
    check) resolve_uids ;;
    apps) apps_list ;;
    disable) clear_both ;;
    status) for stack in 4 6; do family "$stack"; active_one || exit 1; done ;;
    enable|enable-checked)
        printf '%s\n' '旧 TPROXY 接管已禁用；请使用 tun.sh enable。' >&2
        exit 2 ;;
    *) printf 'Usage: tproxy.sh guard|unguard|check|apps|disable|status\n' >&2; exit 2 ;;
esac
