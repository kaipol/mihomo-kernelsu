#!/system/bin/sh
# BusyBox HTTPD runs CGI with cwd=cgi-bin and may pass a basename as $0.
umask 077
PATH=/system/bin:/system/xbin:/vendor/bin
export PATH
export MFW_DAY="$(date +%Y-%m-%d)"
M=/data/adb/modules/mihomo_flclash_webui
D=$M/data
BB=$M/bin/busybox
cd "$M" || exit 1
headers() {
    printf 'Content-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n'
    case ${HTTP_ORIGIN:-} in
        http://127.0.0.1:9090|http://127.0.0.1:9091) printf 'Access-Control-Allow-Origin: %s\r\nVary: Origin\r\n' "$HTTP_ORIGIN" ;;
        '') ;;
    esac
    printf '\r\n'
}
reject() { headers; printf '{"ok":false,"code":%s,"error":"%s"}\n' "$1" "$2"; exit 0; }
case ${HTTP_ORIGIN:-} in http://127.0.0.1:9090|http://127.0.0.1:9091|'') ;; *) reject 403 'Origin rejected' ;; esac
[ "${REMOTE_ADDR:-}" = 127.0.0.1 ] || reject 403 'Loopback only'
case ${HTTP_HOST:-} in 127.0.0.1:9091|'') ;; *) reject 403 'Invalid host' ;; esac
case ${REQUEST_METHOD:-} in
    POST) case ${CONTENT_LENGTH:-} in ''|*[!0-9]*) reject 400 'Missing length' ;; esac
          limit=2097152
          case ${QUERY_STRING:-} in
              action=restore|action=webdav-upload) limit=26214400 ;;
              action=profile-upload) limit=20971520 ;;
          esac
          [ "$CONTENT_LENGTH" -le "$limit" ] || reject 413 'Request too large' ;;
    GET) ;;
    *) reject 405 'GET or POST only' ;;
esac
if [ "${REQUEST_METHOD:-}" = POST ] && { [ "${QUERY_STRING:-}" = action=apps-list ] || [ "${QUERY_STRING:-}" = action=apps-icons ] || [ "${QUERY_STRING:-}" = action=public-ip ] || [ "${QUERY_STRING:-}" = action=outbound-check ] || [ "${QUERY_STRING:-}" = action=device-traffic ]; }; then
    headers
    ulimit -Sn 512 2>/dev/null || :
    MFW_CGI_ID=$$
    export MFW_CGI_ID
    exec "$M/bin/qjs" --std --memory-limit 192M --script "$M/script/manager.js" cgi 2>>"$D/cgi.log"
fi
# BusyBox flock on Android supports FILE + PROG; emit CGI headers only once after locking.
if [ "${1:-}" != __locked ]; then
    "$BB" flock -n "$D/control.lock" /system/bin/sh "$M/ui/cgi-bin/api.sh" __locked
    rc=$?
    [ "$rc" -eq 0 ] || reject 409 '管理操作正在进行，请稍后重试'
    exit 0
fi
shift
# The flock parent retains the lock; close only its descriptor, not mksh's script fd.
lock_dir=$(CDPATH='' cd "$D" && pwd -P) || reject 500 '无法解析管理锁路径'
lock=$lock_dir/control.lock
lock=$("$BB" readlink -f "$lock") || reject 500 '无法解析管理锁目标'
found=0
for fd_path in /proc/$$/fd/*; do
    target=$("$BB" readlink "$fd_path" 2>/dev/null) || continue
    case $target in *' (deleted)') target=${target% (deleted)} ;; esac
    [ "$target" = "$lock" ] || continue
    lock_fd=${fd_path##*/}
    case $lock_fd in ''|*[!0-9]*) continue ;; esac
    eval "exec ${lock_fd}>&-" || reject 500 '无法关闭管理锁描述符'
    found=1
done
[ "$found" -eq 1 ] || reject 500 '无法定位管理锁描述符'
headers
# Bound the close-fd loop in musl QuickJS, without lowering the hard limit inherited by Mihomo.
ulimit -Sn 512 2>/dev/null || :
exec "$M/bin/qjs" --std --memory-limit 192M --script "$M/script/manager.js" cgi 2>>"$D/cgi.log"
