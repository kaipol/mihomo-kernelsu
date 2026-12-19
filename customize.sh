#!/system/bin/sh
[ "$ARCH" = arm64 ] || [ "$(getprop ro.product.cpu.abi)" = arm64-v8a ] || abort '仅支持 Android arm64-v8a'
[ "$BOOTMODE" = true ] || abort '请从 KernelSU 或 Magisk 管理器安装'
umask 077
ui_print '- Mihomo FlClash WebUI · arm64-v8a'
for f in service.sh boot-completed.sh action.sh script/runtime.sh script/tproxy.sh script/tun.sh bin/mihomo bin/qjs bin/busybox bin/curl bin/appmeta.dex script/runner.js script/manager.js script/features.js script/basic.js script/geo.js script/js-yaml.min.js data/Location.mmdb ui/index.html ui/basic.js ui/basic.css ui/catalog.js ui/catalog.css ui/diagnostics.css ui/redesign.css ui/controls.js ui/backup.js ui/diagnostics.js ui/apps.js; do
    [ -s "$MODPATH/$f" ] || abort "缺少组件: $f"
done
mkdir -p "$MODPATH/data/profiles" || abort '无法创建配置目录'
OLD=/data/adb/modules/mihomo_flclash_webui
if [ "$OLD" != "$MODPATH" ] && [ -d "$OLD/data" ]; then
    ui_print '- 保留本地订阅、选择、密钥和自定义脚本'
    for f in profiles.json profiles active_config.yaml basic.json key bypass.txt apps.mode traffic.json device-traffic.json tproxy.off; do
        if [ -e "$OLD/data/$f" ]; then cp -af "$OLD/data/$f" "$MODPATH/data/" || abort '无法迁移已有配置'; fi
    done
    if [ -s "$OLD/script/override.js" ]; then
        cp -f "$OLD/script/override.js" "$MODPATH/script/override.js" || abort '无法迁移覆写脚本'
    fi
fi
set_perm_recursive "$MODPATH" 0 0 0755 0644
set_perm_recursive "$MODPATH/data" 0 0 0700 0600
for dir in bin script ui/cgi-bin; do set_perm_recursive "$MODPATH/$dir" 0 0 0755 0755; done
for f in service.sh boot-completed.sh action.sh uninstall.sh customize.sh; do set_perm "$MODPATH/$f" 0 0 0755; done
for f in "$MODPATH"/bin/*; do
    case $f in *.dex) chmod 0644 "$f" ;; *) chmod 0755 "$f" ;; esac || abort 'chmod 失败'
done
for f in "$MODPATH"/script/* "$MODPATH"/ui/cgi-bin/*; do chmod 0755 "$f" || abort 'chmod 失败'; done
"$MODPATH/bin/busybox" true || abort 'BusyBox 与此系统不兼容'
# Migrate only the exact stock template. Leave user-supplied scripts and policies alone.
if [ -s "$MODPATH/data/active_config.yaml" ]; then
    template_sha=$("$MODPATH/bin/busybox" sha256sum "$MODPATH/script/override.js")
    case "$template_sha" in
        b43774af42c4d2d65ab209625c978efa088185a9e11f732865919d46e91425dc\ *)
            : >"$MODPATH/data/upgrade-sniffer"
            : >"$MODPATH/data/upgrade-dns" ;;
    esac
fi
normalize_lf() {
    f=$1
    [ -f "$f" ] || return 0
    tmp="$f.mfw-lf"
    "$MODPATH/bin/busybox" tr -d '\015' <"$f" >"$tmp" || abort "无法规范化脚本行尾: $f"
    mv -f "$tmp" "$f" || abort "无法替换规范化脚本: $f"
    chmod 0755 "$f" || abort "无法恢复脚本执行权限: $f"
}
for f in service.sh boot-completed.sh action.sh customize.sh uninstall.sh script/runtime.sh script/tproxy.sh script/tun.sh ui/cgi-bin/api.sh; do
    normalize_lf "$MODPATH/$f"
done
"$MODPATH/bin/qjs" --std -e 'if (typeof os.exec !== "function") std.exit(1)' || abort 'QuickJS 缺少 os.exec'
"$MODPATH/bin/curl" -q --version >/dev/null || abort 'curl 与此系统不兼容'
"$MODPATH/bin/mihomo" -v >/dev/null || abort 'Mihomo 与此系统不兼容'
printf '%s\n' 'v1.2.18 通用默认模板与 TUN UID 策略路由修复。' >"$MODPATH/data/install.log" || abort '模块数据目录不可写'
ui_print '- 重启后点「操作」检查启动；缺少服务时会补启动并显示诊断。'
ui_print '- 本机面板 http://127.0.0.1:9090/ui/ ，管理密钥切勿分享。'
ui_print '- 首次激活有效订阅前不接管流量。请勿与其他全局 VPN/代理模块同时启用。'
