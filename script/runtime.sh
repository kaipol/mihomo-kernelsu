#!/system/bin/sh
# A sleeping worker samples aggregate counters and checks due subscriptions every five minutes.
set -u
umask 077
PATH=/system/bin:/system/xbin:/vendor/bin
export PATH
M=$(cd "$(dirname "$0")/.." && pwd) || exit 1
D=$M/data
B=$M/bin/busybox
Q=$M/bin/qjs
C=$M/bin/curl
K_DEFAULT=$M/bin/mihomo
K=$K_DEFAULT
T=$M/script/tun.sh
LEGACY_T=$M/script/tproxy.sh
SELF=$M/script/runtime.sh
export HOME="$D" SAFE_PATHS="$M/ui" TMPDIR="$D"
cd "$M" || exit 1
select_core() {
    K=$K_DEFAULT
    if [ -x "$D/mihomo" ] && "$D/mihomo" -v >/dev/null 2>&1; then K=$D/mihomo; fi
}
recover_core_update() {
    if [ -e "$D/core-update.inprogress" ]; then
        if [ -e "$D/mihomo.previous" ]; then
            rm -f "$D/mihomo" || return 1
            mv -f "$D/mihomo.previous" "$D/mihomo" || return 1
        else
            rm -f "$D/mihomo" || return 1
        fi
        rm -f "$D/core-update.inprogress" || return 1
    elif [ -e "$D/mihomo.previous" ] && [ ! -e "$D/mihomo" ]; then
        mv -f "$D/mihomo.previous" "$D/mihomo" || return 1
    fi
}
select_core
enabled() { [ ! -e "$M/disable" ] && [ ! -e "$M/remove" ]; }
# Close only BusyBox flock's lock descriptor. Android mksh may read this script
# through fd 10, so closing a numeric range can truncate the running script.
close_lock_fd() {
    lock=$1
    lock_dir=${lock%/*}
    lock_base=${lock##*/}
    lock_dir=$(CDPATH='' cd "$lock_dir" && pwd -P) || return 1
    lock=$lock_dir/$lock_base
    lock=$("$B" readlink -f "$lock") || return 1
    found=0
    for path in /proc/$$/fd/*; do
        target=$("$B" readlink "$path" 2>/dev/null) || continue
        case $target in *' (deleted)') target=${target% (deleted)} ;; esac
        [ "$target" = "$lock" ] || continue
        fd=${path##*/}
        case $fd in ''|*[!0-9]*) continue ;; esac
        eval "exec ${fd}>&-" || return 1
        found=1
    done
    [ "$found" -eq 1 ]
}
manager() {
    task=$1
    set -- "$Q" --std --memory-limit 192M --script "$M/script/manager.js" "$@"
    case $task in init|tun-config-ready) set -- "$B" timeout -s KILL 90 "$@" ;; name) set -- "$B" timeout -s KILL 20 "$@" ;; esac
    MFW_DAY=$(date +%Y-%m-%d) "$@"
}
try_locked() {
    lock=$1
    shift
    exec 3>&1
    lock_error=$("$B" flock -n "$lock" "$@" 2>&1 1>&3)
    rc=$?
    exec 3>&-
    if [ "$rc" -eq 1 ] && [ -z "$lock_error" ]; then
        printf '%s\n' '管理锁正忙，本次不重复启动。' >&2
        exit 75
    fi
    [ -z "$lock_error" ] || printf '%s\n' "$lock_error" >&2
    exit "$rc"
}
# Entry-point operations use BusyBox's supported FILE + PROG form. The
# __locked child closes the descriptor inherited from flock; the flock parent
# keeps the lock until this child exits.
if [ "${1:-}" = __locked ]; then
    shift
    export MFW_CONTROL_HELD=1
    case ${1:-} in
        maintenance) close_lock_fd "$D/worker.lock" || { printf '无法定位 BusyBox worker.lock 描述符\n' >&2; exit 1; } ;;
        boot|stop|restart|cleanup|apply-late|maintenance-tick)
            close_lock_fd "$D/control.lock" || { printf '无法定位 BusyBox control.lock 描述符\n' >&2; exit 1; } ;;
        *) exit 2 ;;
    esac
else
    case ${1:-} in
        boot) mkdir -p "$D" || exit 1; try_locked "$D/control.lock" /system/bin/sh "$SELF" __locked boot ;;
        stop|restart) mkdir -p "$D" || exit 1; exec "$B" flock -x "$D/control.lock" /system/bin/sh "$SELF" __locked "$1" ;;
        maintenance) mkdir -p "$D" || exit 1; exec "$B" flock -nx "$D/worker.lock" /system/bin/sh "$SELF" __locked maintenance ;;
    esac
fi
if [ "${1:-}" = boot ]; then
    recover_core_update || { printf '%s\n' '无法恢复中断的内核更新' >&2; exit 1; }
    select_core
fi
warn() { printf '%s\n' "$*" >"$D/warning"; printf '%s\n' "$*" >&2; }
log_capture() { /system/bin/sh "$T" "$1" >>"$D/firewall.log" 2>&1; }
log_legacy_tproxy() { /system/bin/sh "$LEGACY_T" "$1" >>"$D/firewall.log" 2>&1; }

# Check the executable as well as the PID; never stop a second installation.
core_exe_owned() {
    case "$1" in
        "$M/bin/mihomo"|"$M/bin/mihomo (deleted)"|"$D/mihomo"|"$D/mihomo (deleted)"|"$D/mihomo.previous"|"$D/mihomo.previous (deleted)"|"$D/mihomo.next"|"$D/mihomo.next (deleted)") return 0 ;;
        *) return 1 ;;
    esac
}
alive() {
    pid=$("$B" cat "$D/$1.pid" 2>/dev/null) || return 1
    case $pid in ''|*[!0-9]*|0|1) return 1 ;; esac
    exe=$("$B" readlink "/proc/$pid/exe" 2>/dev/null) || return 1
    if [ "$1" = core ]; then
        core_exe_owned "$exe" || return 1
    else
        [ "$exe" = "$2" ] || return 1
    fi
    if [ "$1" = httpd ]; then
        "$B" tr '\000' '\n' <"/proc/$pid/cmdline" | "$B" grep -Fxq "$M/ui" || return 1
    fi
    kill -0 "$pid" 2>/dev/null
}
stop_process() {
    if alive "$1" "$2"; then
        old=$pid
        kill -TERM "$old" || return 1
        i=0
        while alive "$1" "$2" && [ "$pid" = "$old" ]; do
            i=$((i+1))
            if [ "$i" -gt 60 ]; then kill -KILL "$old" || return 1; break; fi
            "$B" sleep 0.1
        done
    else
        stale=$("$B" cat "$D/$1.pid" 2>/dev/null) || stale=''
        case $stale in
            ''|*[!0-9]*|0|1) ;;
            *)
                if kill -0 "$stale" 2>/dev/null; then
                    printf '拒绝清除仍在运行但身份不匹配的 %s PID %s。\n' "$1" "$stale" >&2
                    return 1
                fi
                ;;
        esac
    fi
    rm -f "$D/$1.pid"
}

api() {
    "$C" -q --silent --show-error --fail --noproxy '*' --connect-timeout 2 \
        --header "@$D/auth.header" --output /dev/null "$@"
}
ready() { alive core "$K" && api --max-time 3 'http://127.0.0.1:9090/version' 2>/dev/null; }
tun_ready() {
    link=$(ip -o link show dev mfw-tun 2>/dev/null) || return 1
    printf '%s\n' "$link" | "$B" grep -Eq '<[^>]*,UP([,>])'
}
apply_network() {
    checked=${1:-}
    if [ -f "$D/tproxy.off" ] || ! manager active; then
        log_capture disable || return 1
        rm -f "$D/warning"
        return 0
    fi
    tries=0
    while { ! ready || ! tun_ready; } && [ "$tries" -lt 20 ]; do
        "$B" sleep 0.3
        tries=$((tries+1))
    done
    if ! ready || ! tun_ready; then
        log_capture disable || :
        warn 'Mihomo native TUN mfw-tun 尚未就绪，未接管流量。请检查 data/core.log。'
        return 1
    fi
    if [ "$checked" = checked ]; then
        log_capture enable-checked || { warn 'TUN 未启用，应用分流名单验证结果未能应用；详见 data/firewall.log。'; return 1; }
    else
        log_capture enable || { warn 'TUN 未启用。检查设备 TUN、表 100、优先级 100 与分流名单，详见 data/firewall.log。'; return 1; }
    fi
    rm -f "$D/warning"
}

# Record only fixed stage names: the action page must not dump shell logs or credentials.
stage() {
    printf '%s\n' "$1" >"$D/start.stage"
    printf '阶段：%s\n' "$1"
}
managed() {
    [ -s "$D/key" ] && alive httpd "$B" && alive core "$K" || return 1
    [ -e "$D/tproxy.off" ] && return 0
    manager active || return 0
    "$T" status >/dev/null 2>&1
}
bootstrap() {
    stage '创建配置与隔离目录'
    mkdir -p "$D/profiles" "$D/jail" || return 1
    chmod 0700 "$D" "$D/profiles" || return 1
    stage '准备管理密钥与本机认证文件'
    if [ ! -s "$D/key" ]; then
        key=$("$B" xxd -p -l 16 /dev/urandom) || return 1
        [ "${#key}" -eq 32 ] || return 1
        printf '%s\n' "$key" >"$D/key.new" && mv -f "$D/key.new" "$D/key" || return 1
    fi
    key=$("$B" cat "$D/key") || return 1
    case $key in ''|*[!0-9a-f]*) return 1 ;; esac
    [ "${#key}" -eq 32 ] || return 1
    printf 'Authorization: Bearer %s\n' "$key" >"$D/auth.header" || return 1
    chmod 0600 "$D/key" "$D/auth.header" || return 1
    stage '准备 QuickJS 隔离文件'
    # Only the static interpreter and two trusted files live in the read-only jail.
    # No bind mounts, network helper, module data or /proc inside it.
    cp -f "$Q" "$M/script/runner.js" "$M/script/js-yaml.min.js" "$D/jail/" || return 1
    chmod 0755 "$D/jail" "$D/jail/qjs" || return 1
    chmod 0644 "$D/jail/runner.js" "$D/jail/js-yaml.min.js" || return 1
    stage 'QuickJS 初始化订阅与运行配置'
    manager init
}
start_httpd() {
    if alive httpd "$B"; then return 0; fi
    "$B" setsid "$B" httpd -f -p 127.0.0.1:9091 -h "$M/ui" -c /dev/null </dev/null >"$D/httpd.log" 2>&1 9>&- &
    http_pid=$!
    printf '%s\n' "$http_pid" >"$D/httpd.pid"
    tries=0
    while [ "$tries" -lt 10 ]; do
        "$B" sleep 0.2
        alive httpd "$B" && return 0
        kill -0 "$http_pid" 2>/dev/null || break
        tries=$((tries+1))
    done
    warn 'BusyBox HTTPD 启动失败，请检查 data/httpd.log 或端口 9091。'
    return 1
}
supervise() {
    # The child must not inherit CGI pipes or request locks. wait sleeps until exit.
    ulimit -Sn 65535 2>/dev/null || ulimit -Sn "$(ulimit -Hn)" 2>/dev/null || :
    "$K" -d "$D" -f "$D/active_config.yaml" </dev/null >"$D/core.log" 2>&1 &
    child=$!
    printf '%s\n' "$child" >"$D/core.pid"
    "$B" date +%s >"$D/started"
    wait "$child"
    # Serialize crash cleanup against restart. A new child may already have taken over.
    "$B" flock -x "$D/control.lock" /system/bin/sh "$SELF" __locked cleanup "$child" || exit 1
}
cleanup() {
    child=$1
    if [ "$("$B" cat "$D/core.pid" 2>/dev/null)" = "$child" ]; then
        log_capture disable || :
        rm -f "$D/core.pid"
        warn '内核已退出，TUN 接管已撤销。可在 9091 备用管理页重启。'
    fi
}
start_core() {
    manager tun-config-ready || { warn '活动配置不是 TUN-only 配置，拒绝启动核心；请检查 data/warning 并重新激活订阅。'; return 1; }
    if ready; then
        if log_capture status; then return 0; fi
        apply_network || return 1
        return 0
    fi
    if alive core "$K"; then warn '已有内核进程，尚未就绪。'; return 1; fi
    log_legacy_tproxy guard || { warn '无法建立非本机访问防护，拒绝开放 9090。'; return 1; }
    "$B" setsid /system/bin/sh "$SELF" supervise </dev/null >>"$D/supervisor.log" 2>&1 9>&- &
    i=0
    while [ "$i" -lt 90 ]; do
        "$B" sleep 0.5
        if ready; then apply_network || return 1; return 0; fi
        i=$((i+1))
        if [ "$i" -gt 5 ] && ! alive core "$K"; then break; fi
    done
    # Provider initialization can outlast the synchronous startup window. Give the
    # same child a bounded second chance without holding the web control lock.
    if alive core "$K"; then
        "$B" setsid /system/bin/sh "$SELF" late-ready "$pid" </dev/null >>"$D/supervisor.log" 2>&1 9>&- &
    fi
    warn '内核启动未就绪，未接管流量。详见 data/core.log。'
    return 1
}
late_ready() {
    attempt=0
    while [ "$attempt" -lt 60 ] && alive core "$K" && [ "$pid" = "$1" ]; do
        "$B" sleep 2
        if ready && tun_ready; then
            "$B" flock -x "$D/control.lock" /system/bin/sh "$SELF" __locked apply-late "$1" || exit 1
            return
        fi
        attempt=$((attempt+1))
    done
}
apply_late() {
    if enabled && alive core "$K" && [ "$pid" = "$1" ]; then apply_network; fi
}
stop_core() {
    if alive core "$K"; then manager sample || :; fi
    log_capture disable || return 1
    stop_process core "$K" || return 1
}

# One sleeping process, not a permanent JS runtime. The control lock is never
# held over a sleep or across multiple subscriptions. No wake lock on Android.
reconcile_network() {
    [ -f "$D/tproxy.off" ] && return 0
    alive core "$K" || return 0
    manager active || return 0
    log_capture status && return 0
    apply_network || warn '透明代理或本机 DNS 接管状态未能恢复，详见 data/firewall.log。'
}
maintenance_tick() {
    delay=$1
    [ ! -f "$D/worker.stop" ] && enabled || exit 0
    reconcile_network || :
    if [ "$delay" -ne 5 ]; then manager sample; fi
    manager scheduled
}
maintenance() {
    printf '%s\n' "$$" >"$D/worker.pid"
    trap 'exit 0' TERM INT HUP
    delay=45
    while [ -d "$D" ] && enabled && [ ! -f "$D/worker.stop" ]; do
        "$B" sleep "$delay"
        [ ! -f "$D/worker.stop" ] && enabled || break
        "$B" flock -nx "$D/control.lock" /system/bin/sh "$SELF" __locked maintenance-tick "$delay"
        case $? in 10) delay=5 ;; 1) delay=60 ;; *) delay=300 ;; esac
    done
}
start_worker() {
    rm -f "$D/worker.stop"
    "$B" setsid /system/bin/sh "$SELF" maintenance </dev/null >"$D/worker.log" 2>&1 9>&- &
}
stop_worker() {
    : >"$D/worker.stop"
    worker=$("$B" cat "$D/worker.pid" 2>/dev/null) || return 0
    case $worker in ''|0|1|*[!0-9]*) return 0 ;; esac
    if [ -r "/proc/$worker/cmdline" ] &&
        "$B" tr '\000' '\n' <"/proc/$worker/cmdline" | "$B" grep -Fxq "$SELF" &&
        "$B" tr '\000' '\n' <"/proc/$worker/cmdline" | "$B" grep -Fxq maintenance; then
        kill -TERM "$worker" 2>/dev/null || :
    fi
    rm -f "$D/worker.pid"
}

case ${1:-} in
    boot)
        enabled || { printf '%s\n' '模块已停用或待卸载，取消启动。' >&2; exit 1; }
        mkdir -p "$D" || exit 1
        "$B" true || { stage '无法执行 bin/busybox，请检查安装和文件权限'; exit 1; }
        managed && exit 0
        if [ -s "$D/key" ] && alive httpd "$B" && alive core "$K"; then
            manager tun-config-ready || { warn '活动配置不是 TUN-only 配置，拒绝重新接管；请检查 data/warning 并重新激活订阅。'; exit 1; }
            stage '重新应用透明代理规则'
            apply_network || exit 1
            stage '管理服务与透明代理已就绪'
            exit 0
        fi
        rm -f "$D/warning"
        bootstrap || { warn '初始化失败，见上方阶段和启动日志。'; exit 1; }
        enabled || { stage '模块已停用或待卸载，取消启动'; printf '%s\n' '模块已停用或待卸载，取消启动。' >&2; exit 1; }
        stage '启动本机管理页 9091'
        start_httpd || exit 1
        enabled || { stage '模块已停用或待卸载，不启动内核'; printf '%s\n' '模块已停用或待卸载，不启动内核。' >&2; exit 1; }
        start_worker
        stage '检查端口防护并启动 Mihomo 9090'
        start_core || exit 1
        stage '管理页与内核已就绪' ;;
    managed) managed ;;
    maintenance) maintenance ;;
    counters)
        alive core "$K" || exit 1
        exec "$C" -q --no-buffer --silent --fail --noproxy '*' --connect-timeout 2 --max-time 5 --max-filesize 4194304 \
            --header "@$D/auth.header" 'http://127.0.0.1:9090/connections' ;;
    supervise) supervise ;;
    late-ready) late_ready "$2" ;;
    cleanup) cleanup "$2" ;;
    apply-late) apply_late "$2" ;;
    maintenance-tick) maintenance_tick "$2" ;;
    running) alive core "$K" ;;
    tun-ready) alive core "$K" && tun_ready && log_capture status ;;
    test-outbound)
        # Fixed destination, no subscription URL or management header on this connection.
        port=${MFW_MIXED_PORT:-7890}
        case "$port" in ''|*[!0-9]*|1053|7892|7893|9090|9091) exit 1 ;; esac
        [ "$port" -ge 1024 ] && [ "$port" -le 49151 ] || exit 1
        alive core "$K" || exit 1
        "$C" -q --silent --output /dev/null --write-out '%{http_code}' --proto '=https' \
            --connect-timeout 4 --max-time 8 --proxy "http://127.0.0.1:$port" --noproxy '' \
            --max-filesize 4096 'https://www.gstatic.com/generate_204'
        printf ' %s\n' "$?" ;;
    status)
        if [ -s "$D/profiles.json" ]; then
            printf '当前订阅：'; manager name 2>/dev/null || printf '索引读取失败\n'
        else
            printf '当前订阅：尚未初始化\n'
        fi
        if ready; then
            printf '内核：运行中\n本机面板：http://127.0.0.1:9090/ui/\n'
        else
            printf '内核：未就绪\n'
        fi
        if [ -s "$D/key" ] && alive core "$K" && tun_ready && log_capture status; then printf 'TUN：已开启\n'; else printf 'TUN：未接管\n'; fi
        if [ -s "$D/warning" ]; then "$B" cat "$D/warning"; fi
        if alive httpd "$B"; then
            printf '管理服务：运行中\n备用管理页：http://127.0.0.1:9091/\n'
        else
            printf '管理服务：未就绪（9091）\n'
            exit 1
        fi ;;
    restart) stop_core && start_core ;;
    stop)
        stop_worker
        log_capture disable || exit 1
        stop_process httpd "$B" || exit 1
        stop_process core "$K" || exit 1
        log_legacy_tproxy unguard ;;
    reload)
        if ! alive core "$K"; then start_core; exit $?; fi
        api --max-time 120 -X PUT -H 'Content-Type: application/json' --data-binary '{}' \
            'http://127.0.0.1:9090/configs?force=true' ;;
        network) apply_network ;;
        network-checked) apply_network checked ;;

    verify) "$B" timeout -s KILL 45 "$K" -t -d "$D" -f "$D/candidate.yaml" >"$D/check.log" 2>&1 ;;
    transform)
        # stdin/out are already-open private files. Drop privileges before reading input.
        ulimit -f 32768 || exit 1
        exec "$B" timeout -s KILL 12 "$B" chpst -/ "$D/jail" -u 9999:9999 \
            /qjs --std --memory-limit 128M --script /runner.js transform ;;
    download)
        mixed_port=${MFW_MIXED_PORT:-7890}
        case $mixed_port in ''|*[!0-9]*|1053|7892|7893|9090|9091) exit 1 ;; esac
        [ "$mixed_port" -ge 1024 ] && [ "$mixed_port" -le 49151 ] || exit 1
        # Keep the URL in the private curl config; try system DNS, pinned DNS, then local proxy.
        ulimit -f 16384 2>/dev/null || { printf '%s\n' '无法为订阅响应设置 8 MiB 输出上限' >&2; exit 1; }
        if "$C" -q --silent --fail --location --max-redirs 5 --compressed \
            --proto '=http,https' --proto-redir '=http,https' --noproxy '*' \
            --connect-timeout 5 --max-time 12 --max-filesize 8388608 --globoff \
            --user-agent 'FlClash/v0.9.6 clash-verge Platform/android' --dump-header "$D/response.headers" \
            --output "$D/new.yaml" --config "$D/source.curl" 2>/dev/null; then
            exit 0
        fi
        rm -f "$D/new.yaml" "$D/response.headers"
        if "$C" -q --silent --fail --location --max-redirs 5 --compressed \
            --proto '=http,https' --proto-redir '=http,https' --noproxy '*' \
            --connect-timeout 5 --max-time 15 --max-filesize 8388608 --globoff \
            --dns-servers 223.5.5.5,119.29.29.29 --user-agent 'FlClash/v0.9.6 clash-verge Platform/android' \
            --dump-header "$D/response.headers" --output "$D/new.yaml" --config "$D/source.curl" 2>/dev/null; then
            exit 0
        fi
        rm -f "$D/new.yaml" "$D/response.headers"
        if "$C" -q --silent --fail --location --max-redirs 5 --compressed \
            --proto '=http,https' --proto-redir '=http,https' --proxy "http://127.0.0.1:$mixed_port" --noproxy '' \
            --connect-timeout 5 --max-time 45 --max-filesize 8388608 --globoff \
            --user-agent 'FlClash/v0.9.6 clash-verge Platform/android' \
            --dump-header "$D/response.headers" --output "$D/new.yaml" --config "$D/source.curl" 2>/dev/null; then
            exit 0
        fi
        rm -f "$D/new.yaml" "$D/response.headers"
        printf '%s\n' 'Subscription download failed with system DNS, pinned DNS and the local proxy' >&2
        exit 1 ;;
    public-ip-direct|app-meta|inventory|inventory-uids|inventory-owner)
        [ -s "$M/bin/appmeta.dex" ] || { printf '%s\n' '缺少 Android 辅助程序' >&2; exit 1; }
        export CLASSPATH="$M/bin/appmeta.dex"
        case $1 in
            public-ip-direct) set -- 5 public-ip ;;
            app-meta) set -- 8 ;;
            inventory|inventory-owner) set -- 7 "$1" ;;
            inventory-uids) set -- 5 inventory-uids ;;
        esac
        seconds=$1
        shift
        exec "$B" timeout -s KILL "$seconds" /system/bin/app_process /system/bin com.mfw.appmeta.MfwAppMetadata "$@" ;;
    public-ip-ipip)
        exec "$C" -q --silent --fail --proto '=https' --noproxy '*' --connect-timeout 3 --max-time 4 --max-filesize 1024 \
            --dns-servers 223.5.5.5,119.29.29.29 'https://myip.ipip.net/' ;;
    public-ip-ipify)
        exec "$C" -q --silent --fail --proto '=https' --noproxy '*' --connect-timeout 3 --max-time 4 --max-filesize 128 \
            --dns-servers 223.5.5.5,119.29.29.29 'https://api64.ipify.org/' ;;
    public-ip-proxy)
        port=${MFW_MIXED_PORT:-7890}
        case "$port" in ''|*[!0-9]*|1053|7892|7893|9090|9091) exit 1 ;; esac
        [ "$port" -ge 1024 ] && [ "$port" -le 49151 ] || exit 1
        alive core "$K" || exit 1
        exec "$C" -q --silent --fail --proto '=https' --proxy "http://127.0.0.1:$port" --noproxy '' \
            --connect-timeout 4 --max-time 8 --max-filesize 128 'https://api.ipify.org/' ;;
    wifi-addresses)
        "$B" timeout -s KILL 2 ip -o -4 addr show scope global 2>/dev/null |
            "$B" awk '$2 ~ /^(wlan|swlan)[0-9]+$/ && $3=="inet" {split($4,a,"/"); print a[1]}' ;;
    basic-status)
        exec "$C" -q --silent --fail --noproxy '*' --connect-timeout 2 --max-time 4 --max-filesize 1048576 \
            --header "@$D/auth.header" 'http://127.0.0.1:9090/configs' ;;
    local-address)
        ipv4=$("$B" timeout -s KILL 2 ip route get 1.1.1.1 2>/dev/null |
            "$B" awk '{for(i=1;i<NF;i++) if($i=="src") {print $(i+1); exit}}')
        ipv6=$("$B" timeout -s KILL 2 ip -6 route get 2606:4700:4700::1111 2>/dev/null |
            "$B" awk '{for(i=1;i<NF;i++) if($i=="src") {print $(i+1); exit}}')
        printf '%s\n%s\n' "$ipv4" "$ipv6" ;;
    core-info|core-info-mirror)
        port=${MFW_MIXED_PORT:-7890}
        case "$port" in ''|*[!0-9]*|1053|7892|7893|9090|9091) exit 1 ;; esac
        [ "$port" -ge 1024 ] && [ "$port" -le 49151 ] || exit 1
        release_url='https://api.github.com/repos/MetaCubeX/mihomo/releases/latest'
        if [ "$1" = core-info-mirror ]; then release_url='https://ghfast.top/https://api.github.com/repos/MetaCubeX/mihomo/releases/latest'; fi
        exec "$C" -q --silent --show-error --fail --location --max-redirs 3 \
            --proto '=https' --proto-redir '=https' --proxy "http://127.0.0.1:$port" --noproxy '' \
            --connect-timeout 8 --max-time 16 --max-filesize 4194304 --globoff \
            --user-agent 'mihomo-flclash-webui/1.2.15' \
            --header 'Accept: application/vnd.github+json' \
            --output "$D/core-release.json" "$release_url" ;;
    core-download|core-download-mirror)
        port=${MFW_MIXED_PORT:-7890}
        case "$port" in ''|*[!0-9]*|1053|7892|7893|9090|9091) exit 1 ;; esac
        [ "$port" -ge 1024 ] && [ "$port" -le 49151 ] || exit 1
        exec "$C" -q --silent --show-error --fail --location --max-redirs 4 \
            --proto '=https' --proto-redir '=https' --proxy "http://127.0.0.1:$port" --noproxy '' \
            --connect-timeout 8 --max-time 120 --max-filesize 67108864 --globoff \
            --user-agent 'mihomo-flclash-webui/1.2.15' \
            --output "$D/core-update.gz" --config "$D/core-update.curl" ;;
    core-sha256)
        "$B" sha256sum "$D/core-update.gz" | "$B" awk '{print $1}' ;;
    core-version)
        "$K" -v 2>&1 ;;
    core-install)
        rm -f "$D/mihomo.next"
        "$B" gunzip -c "$D/core-update.gz" >"$D/mihomo.next" || { rm -f "$D/mihomo.next"; exit 1; }
        chmod 0755 "$D/mihomo.next" || { rm -f "$D/mihomo.next"; exit 1; }
        "$D/mihomo.next" -v >"$D/core-update.version" 2>&1 || { rm -f "$D/mihomo.next"; exit 1; }
        "$B" grep -Eiq 'mihomo|meta' "$D/core-update.version" || { rm -f "$D/mihomo.next"; exit 1; }
        ;;
    core-activate)
        [ -x "$D/mihomo.next" ] || exit 1
        [ ! -e "$D/mihomo.previous" ] || exit 1
        if [ -e "$D/mihomo" ]; then mv -f "$D/mihomo" "$D/mihomo.previous" || exit 1; fi
        : >"$D/core-update.inprogress" || { [ ! -e "$D/mihomo.previous" ] || mv -f "$D/mihomo.previous" "$D/mihomo"; exit 1; }
        if ! mv -f "$D/mihomo.next" "$D/mihomo"; then
            [ ! -e "$D/mihomo.previous" ] || mv -f "$D/mihomo.previous" "$D/mihomo"
            rm -f "$D/core-update.inprogress"
            exit 1
        fi
        chmod 0755 "$D/mihomo" || { rm -f "$D/mihomo"; [ ! -e "$D/mihomo.previous" ] || mv -f "$D/mihomo.previous" "$D/mihomo"; rm -f "$D/core-update.inprogress"; exit 1; } ;;
    core-commit)
        rm -f "$D/mihomo.previous" || exit 1
        rm -f "$D/core-update.inprogress" ;;
    core-rollback)
        rm -f "$D/mihomo.next" "$D/mihomo"
        if [ -e "$D/mihomo.previous" ]; then mv -f "$D/mihomo.previous" "$D/mihomo" || exit 1; fi
        rm -f "$D/core-update.inprogress" ;;
    webdav-put)
        exec "$C" -q --silent --show-error --fail --location --max-redirs 3 \
            --proto '=https' --proto-redir '=https' --noproxy '*' \
            --connect-timeout 10 --max-time 120 --max-filesize 25165824 --globoff \
            --user-agent 'mihomo-flclash-webui/1.2.15' --config "$D/webdav.curl" \
            --upload-file "$D/webdav.payload" ;;
    webdav-get)
        exec "$C" -q --silent --show-error --fail --location --max-redirs 3 \
            --proto '=https' --proto-redir '=https' --noproxy '*' \
            --connect-timeout 10 --max-time 120 --max-filesize 25165824 --globoff \
            --user-agent 'mihomo-flclash-webui/1.2.15' --config "$D/webdav.curl" \
            --output "$D/webdav.result" ;;
    *) exit 2 ;;
esac
