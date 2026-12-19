#!/system/bin/sh
umask 077
M=/data/adb/modules/mihomo_flclash_webui
D=$M/data
printf '%s\n' 'Mihomo FlClash WebUI · v1.2.18'
if [ ! -f "$M/service.sh" ]; then
    printf '未找到 %s/service.sh，安装后请先重启手机。\n' "$M"
    exit 1
fi
/system/bin/sh "$M/service.sh" action
rc=$?
case $rc in
    2) printf '模块数据目录：%s\n' "$D"; exit 1 ;;
    75) printf '%s\n' '管理锁正忙，请稍后再点「操作」。' ;;
    0) ;;
    *) printf '启动未完成（退出码 %s）。\n' "$rc" ;;
esac
if [ -s "$D/start.stage" ]; then
    IFS= read -r stage <"$D/start.stage"
    printf '最近启动阶段：%s\n' "$stage"
fi
printf '启动日志：%s/service.log\n' "$D"
[ "$rc" -ne 75 ] || exit 0
if /system/bin/sh "$M/script/runtime.sh" status && [ -s "$D/key" ]; then
    printf '\n管理密钥（仅自己使用，勿分享截图）：\n'
    "$M/bin/busybox" cat "$D/key"
else
    printf '%s\n' '管理服务未就绪，请保留上方诊断文字，勿发送密钥或订阅。'
    exit 1
fi
