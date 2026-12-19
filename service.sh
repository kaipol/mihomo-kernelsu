#!/system/bin/sh
# The manager may source a hook: $0 can belong to the calling shell, not the module.
umask 077
PATH=/system/bin:/system/xbin:/vendor/bin
export PATH
M=/data/adb/modules/mihomo_flclash_webui
D=$M/data
case ${1:-} in action|completed) trigger=$1 ;; *) trigger=service ;; esac
case $0 in */modules_update/*) printf '%s\n' '这是待安装目录，请先重启手机。'; exit 2 ;; esac
if [ ! -f "$M/module.prop" ] || { [ "$trigger" = action ] && [ -f /data/adb/modules_update/mihomo_flclash_webui/module.prop ]; }; then
    printf '%s\n' '模块尚未生效或有待应用的升级。请重启手机后再点「操作」。'
    exit 2
fi
if [ -e "$M/disable" ] || [ -e "$M/remove" ]; then
    printf '%s\n' '模块已停用或待卸载，不启动。'
    exit 2
fi
if [ "$trigger" = action ]; then
    if /system/bin/sh "$M/script/runtime.sh" managed; then exit 0; fi
    if [ ! -s "$D/service.log" ]; then
        printf '%s\n' '未找到开机日志。'
        if [ -s "$D/install.log" ]; then printf '%s\n' '已有安装记录，未发现开机入口写入的日志。'; fi
    fi
    printf '%s\n' '服务未完整运行，尝试补启动一次…'
fi

log_error() {
    printf '启动失败：%s。检查 %s 的权限和剩余空间。\n' "$1" "$D" >&2
    printf '%s\n' "$1" >"$M/startup-error.log"
    exit 2
}
# Create the log synchronously, before waiting for Android or executing any bundled binary.
mkdir -p "$D" && chmod 0700 "$D" || log_error '无法准备模块数据目录'
printf '\n[%s] 入口=%s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$trigger" >>"$D/service.log" || log_error '无法写入 service.log'
waited=0
until [ "$(/system/bin/getprop sys.boot_completed 2>>"$D/service.log")" = 1 ]; do
    if [ "$trigger" != service ] || [ "$waited" -ge 180 ]; then
        printf '%s\n' '系统尚未报告开机完成（sys.boot_completed != 1），稍后再点「操作」。' >>"$D/service.log"
        printf '%s\n' '系统尚未报告开机完成，稍后再点「操作」。'
        exit 2
    fi
    sleep 2 || exit 1
    waited=$((waited+2))
done
# Both late_start and boot-completed hooks are non-blocking stages in the manager.
# Keep this shell alive until the runtime has opened its own logs and completed bootstrap.
/system/bin/sh "$M/script/runtime.sh" boot "$trigger" </dev/null >>"$D/service.log" 2>&1
rc=$?
printf '入口=%s 退出码=%s\n' "$trigger" "$rc" >>"$D/service.log"
# Reserve 2 for a deliberate preflight refusal, not runtime/shell syntax errors.
[ "$rc" -ne 2 ] || rc=1
exit "$rc"
