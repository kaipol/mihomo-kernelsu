"""Check the Android entry points without opening sockets or touching system routes."""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile
import time
import json

ROOT = Path(__file__).resolve().parents[1]
QJS = Path(sys.argv[1]).resolve(strict=True)


def script(path, text):
    path.write_bytes(text.encode('utf-8'))
    path.chmod(0o755)


def shell_path(path):
    p = subprocess.run(['sh', '-c', 'cd "$1" && pwd -P', 'sh', str(path)],
                       capture_output=True, text=True, check=True, timeout=5)
    return p.stdout.strip()


with tempfile.TemporaryDirectory(prefix='mfw-boot-') as temp:
    base = Path(temp)
    fixture_path = shell_path(base)
    home = base / 'modules/mihomo_flclash_webui'
    data = home / 'data'
    (home / 'script').mkdir(parents=True)
    (home / 'bin').mkdir()
    (home / 'ui/cgi-bin').mkdir(parents=True)
    shutil.copy(ROOT / 'module.prop', home)
    for name in ('manager.js', 'runner.js', 'features.js', 'basic.js', 'geo.js', 'js-yaml.min.js', 'override.js', 'tproxy.sh', 'tun.sh'):
        shutil.copy(ROOT / 'script' / name, home / 'script')
    manager = home / 'script/manager.js'
    manager_src = manager.read_text(encoding='utf-8')
    manager_src = manager_src.replace(
        "const ok = run('tun', 'apps', input, tmp, err);",
        "put(tmp, '10001\\tcom.example.settings\\t0\\t0\\tSettings\\n'); put(err, ''); const ok = true;")
    manager_src = manager_src.replace(
        'function appMetadata(apps, icons) {',
        'function appMetadata(apps, icons) { return null;')
    manager.write_text(manager_src, encoding='utf-8')
    api = (ROOT / 'ui/cgi-bin/api.sh').read_text(encoding='utf-8')
    api = api.replace('M=/data/adb/modules/mihomo_flclash_webui', 'M="$FIXTURE/modules/mihomo_flclash_webui"')
    api = api.replace('/system/bin/sh', '/bin/sh')
    api = api.replace('PATH=/system/bin:/system/xbin:/vendor/bin', 'PATH=/usr/bin:/bin')
    api = api.replace('/proc/$$/fd/*', '"$FIXTURE"/mock-fd/*')
    script(home / 'ui/cgi-bin/api.sh', api)
    tproxy = (ROOT / 'script/tproxy.sh').read_text(encoding='utf-8')
    tproxy = tproxy.replace('/proc/sys/kernel/random/boot_id', '"$FIXTURE/proc/sys/kernel/random/boot_id"')
    tproxy = tproxy.replace('/system/bin/sh', '/bin/sh')
    tproxy = tproxy.replace('/proc/$$/fd/*', '"$FIXTURE"/mock-fd/*')
    script(home / 'script/tproxy.sh', tproxy)
    proc = base / 'proc/sys/kernel/random'
    proc.mkdir(parents=True)
    (proc / 'boot_id').write_text('fixture-boot-id\\n', encoding='ascii')
    fd_mock = base / 'mock-fd'
    fd_mock.mkdir()
    (fd_mock / '3').touch()
    (fd_mock / '10').touch()
    fakebin = base / 'fakebin'
    fakebin.mkdir()
    for name in ('iptables', 'ip6tables'):
        script(fakebin / name, '''#!/bin/sh
printf '%s %s\\n' "${0##*/}" "$*" >>"$FW_CALL_LOG"
case " $* " in *' -C '*|*' -nL '*) exit 1 ;; *) exit 0 ;; esac
''')
    script(fakebin / 'cmd', '''#!/bin/sh
# Android's service shell must receive a pipe, not the module's private output file.
if [ -f /proc/$$/fd/1 ] || [ -f /proc/$$/fd/2 ] || [ -f /proc/$$/fd/0 ]; then
    printf '%s\\n' 'cmd: Failure calling service package: Failed transaction (2147483646)' >&2
    exit 1
fi
case $1 in
    user)
        [ "${FAIL_CMD_USERS:-}" != 1 ] || { printf '%s\\n' 'cmd user list unavailable' >&2; exit 1; }
        printf 'Users: UserInfo{0:Owner:13} UserInfo{10:Work:30}\\n' ;;
    package)
        user=${6:-0}
        [ "${FAIL_USER:-}" != "$user" ] || exit 1
        case $user in
            0) printf 'package:com.twitter.android uid:10123\\npackage:com.android.settings uid:1000\\n' ;;
            10) printf 'package:com.twitter.android uid:1010123\\npackage:com.example.work uid:1010124\\n' ;;
            *) exit 1 ;;
        esac ;;
esac
''')
    script(fakebin / 'pm', '''#!/bin/sh
[ "${FAIL_PM_USERS:-}" != 1 ] || { printf '%s\\n' 'pm list users unavailable' >&2; exit 1; }
[ "$1 $2" = 'list users' ] || exit 1
printf 'Users: UserInfo{0:Owner:13} UserInfo{10:Work:30} running\\n'
''')
    # Use the real init/status JS. Replace Android-only processes and getprop in the fixture.
    script(home / 'bin/qjs', '''#!/bin/sh
[ "${FAIL_INIT:-}" != 1 ] || exit 1
if [ "${STOP_INIT:-}" = 1 ]; then : >disable; fi
exec "$HOST_QJS" "$@"
''')
    script(home / 'bin/busybox', '''#!/bin/sh
case $1 in
    flock)
        [ "${BUSY:-}" != 1 ] || exit 1
        case $2 in -*) lock=$3 ;; *) lock=$2 ;; esac
        lock_dir=${lock%/*}; lock_base=${lock##*/}
        LOCK_TARGET=$(CDPATH='' cd "$lock_dir" && printf '%s/%s\\n' "$(pwd -P)" "$lock_base") || exit 1
        export LOCK_TARGET
        shift
        exec "$HOST_PYTHON" "$LOCK_HELPER" --helper "$@" ;;
    readlink)
        case $2 in
            -f) printf '%s\\n' "$LOCK_TARGET" ;;
            *)
                case ${2##*/} in
                    3) [ "${NO_LOCK_FD:-}" = 1 ] && { printf '%s\\n' '/not/the/lock/file'; exit 0; }; printf '%s\\n' "$LOCK_TARGET" ;;
                    10) printf '%s\\n' '/not/the/lock/file' ;;
                    *) exit 1 ;;
                esac ;;
        esac ;;
    xxd) printf '%032x\\n' 123 ;;
    timeout) shift 4; exec "$@" ;;
    true|cat) "$@" ;;
    *) command "$@" ;;
esac
''')
    script(fakebin / 'app_process', '''#!/bin/sh
case "${3:-}" in
    public-ip) printf '9.9.9.9\\n' ;;
    inventory|inventory-uids|inventory-owner)
        [ "${MFW_NATIVE_TEST:-}" = "$3" ] || exit 1
        printf '10123\\tcom.twitter.android\\t0\\t0\\tTest App\\n'
        [ "$3" = inventory-owner ] || printf '1010123\\tcom.twitter.android\\t0\\t10\\tWork App\\n' ;;
    *) exit 1 ;;
esac
''')
    (home / 'bin/appmeta.dex').write_bytes(b'fixture only')
    script(home / 'bin/curl', '''#!/bin/sh
printf '%s\\n' "$*" >>"${CURL_CALL_LOG:-/dev/null}"
proxy=''; output=''; headers=''; url=''
while [ "$#" -gt 0 ]; do
    case $1 in
        --proxy) proxy=${2:-}; shift 2 ;;
        --output) output=${2:-}; shift 2 ;;
        --dump-header) headers=${2:-}; shift 2 ;;
        --dns-servers) shift 2 ;;
        https://*) url=$1; shift ;;
        *) shift ;;
    esac
done
if [ -z "$proxy" ] && [ "${CURL_FAIL_DIRECT:-}" = 1 ]; then exit 7; fi
if [ -n "$proxy" ] && [ "${CURL_FAIL_PROXY:-}" = 1 ]; then exit 7; fi
case $url in
    https://api.ipify.org|https://api.ipify.org/)
        body=${CURL_DIRECT_BODY:-9.9.9.9}
        [ -z "$proxy" ] || body=${CURL_PROXY_BODY:-9.9.9.9}
        if [ -n "$output" ]; then printf '%s\\n' "$body" >"$output"; else printf '%s\\n' "$body"; fi ;;
    *) [ -z "$output" ] || printf 'proxies: []\\n' >"$output" ;;
esac
[ -z "$headers" ] || printf 'HTTP/1.1 200 OK\\n' >"$headers"
''')
    script(base / 'getprop', '#!/bin/sh\nprintf "%s\\n" "${BOOT_READY:-1}"\n')
    mocks = '''
alive() { [ -f "$M/test.$1" ]; }
ready() { alive core; }
log_capture() { return 1; }
log_legacy_tproxy() { return 0; }
tun_ready() { return 0; }
start_httpd() { : >"$M/test.httpd"; }
start_worker() { :; }
start_core() { printf 'start\\n' >>"$M/test.core"; }
ulimit() { :; }
'''
    for name in ('action.sh', 'boot-completed.sh', 'service.sh', 'script/runtime.sh'):
        src = (ROOT / name).read_text(encoding='utf-8')
        src = src.replace('/data/adb/', '"$FIXTURE"/').replace('/system/bin/sh', '/bin/sh')
        src = src.replace('/system/bin/getprop', '"$FIXTURE/getprop"').replace('PATH=/system/bin:/system/xbin:/vendor/bin', 'PATH=/usr/bin:/bin')
        src = src.replace('/proc/$$/fd/*', '"$FIXTURE"/mock-fd/*')
        if name == 'script/runtime.sh':
            needle = 'case ${1:-} in'
            pos = src.rfind(needle)
            assert pos >= 0
            src = src.replace('/system/bin/app_process', '"$FIXTURE/fakebin/app_process"')
            src = src[:pos] + mocks + src[pos:]
        script(home / name, src)

    def run(hook='action.sh', expected=0, **flags):
        env = {**os.environ, 'FIXTURE': fixture_path, 'HOST_QJS': QJS.as_posix(), 'HOST_PYTHON': sys.executable,
               'LOCK_HELPER': str(ROOT / 'tools/flock-smoke.py'), **flags}
        p = subprocess.run(['sh', 'modules/mihomo_flclash_webui/' + hook],
                           cwd=base, env=env, capture_output=True, timeout=12)
        if p.returncode != expected:
            print(p.stderr.decode('utf-8', 'replace'))
            if (data / 'service.log').is_file():
                print((data / 'service.log').read_text(encoding='utf-8'))
            raise AssertionError(f'{hook}: expected {expected}, got {p.returncode}')
        return p.stdout.decode('utf-8')

    (home / 'disable').touch()
    assert '停用' in run(expected=1) and not data.exists()
    (home / 'disable').unlink()
    assert '未报告开机完成' in run(expected=1, BOOT_READY='0')
    log = data / 'service.log'
    assert log.is_file() and not (data / 'key').exists()
    no_lock = run(expected=1, NO_LOCK_FD='1')
    assert 'control.lock 描述符' in log.read_text(encoding='utf-8') and not (data / 'key').exists(), repr(no_lock) + '\\n' + log.read_text(encoding='utf-8')
    assert '管理锁正忙' in run(BUSY='1') and not (data / 'key').exists()
    failed = run(expected=1, FAIL_INIT='1')
    assert 'QuickJS 初始化' in failed and not (home / 'test.core').exists(), repr(failed) + '\n' + log.read_text(encoding='utf-8') + '\n' + (base / 'readlink.log').read_text(encoding='utf-8')
    key = (data / 'key').read_bytes()
    stopped = run(expected=1, STOP_INIT='1')
    assert '取消启动' in stopped and not (home / 'test.httpd').exists(), repr(stopped) + '\n' + log.read_text(encoding='utf-8')
    (home / 'disable').unlink()
    out = run()
    assert '未激活' in out and '内核：运行中' in out and 'TUN：未接管' in out
    assert (data / 'active_config.yaml').is_file() and (data / 'profiles.json').is_file()
    unknown = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/runtime.sh', '__locked', 'unknown'],
                             cwd=base, env={**os.environ, 'FIXTURE': fixture_path},
                             capture_output=True, timeout=5)
    assert unknown.returncode == 2, 'unknown locked command must be rejected'
    run('service.sh')
    run('boot-completed.sh')
    curl_log = base / 'curl-calls.log'
    (data / 'source.curl').write_text('url = "https://example.org/sub.yaml"\n', encoding='utf-8')
    curl_env = {**os.environ, 'FIXTURE':fixture_path, 'CURL_CALL_LOG':str(curl_log), 'CURL_FAIL_DIRECT':'1', 'MFW_MIXED_PORT':'17880'}
    fetched = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/runtime.sh', 'download'],
                             cwd=base, env=curl_env, capture_output=True, timeout=15)
    assert fetched.returncode == 0 and (data / 'new.yaml').read_text() == 'proxies: []\n', 'subscription proxy fallback failed: ' + fetched.stderr.decode('utf-8', 'replace')
    calls = curl_log.read_text(encoding='utf-8').splitlines()
    assert len(calls) == 3 and '--proxy http://127.0.0.1:17880' in calls[2], 'subscription proxy did not use the configured port: ' + repr(calls)
    assert '--compressed' in calls[0] and '--compressed' in calls[1] and '--compressed' in calls[2], 'subscription fetch did not negotiate/decompress compressed responses'
    assert all('--user-agent FlClash/v0.9.6 clash-verge Platform/android' in call for call in calls), 'subscription UA is not FlClash-compatible'
    assert '--dns-servers' not in calls[0] and '--dns-servers 223.5.5.5,119.29.29.29' in calls[1], 'subscription resolver fallback order changed: ' + repr(calls)
    curl_log.unlink()
    direct_ip = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/runtime.sh', 'public-ip-direct'],
                               cwd=base, env=curl_env, capture_output=True, timeout=15)
    assert direct_ip.returncode == 0 and direct_ip.stdout.strip() == b'9.9.9.9' and not curl_log.exists(), 'Android native direct probe not dispatched'
    proxy_ip = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/runtime.sh', 'public-ip-proxy'],
                              cwd=base, env=curl_env, capture_output=True, timeout=15)
    assert proxy_ip.returncode == 0 and proxy_ip.stdout.strip() == b'9.9.9.9', 'current proxy IP probe failed: ' + proxy_ip.stderr.decode('utf-8','replace')
    proxy_calls = curl_log.read_text(encoding='utf-8').splitlines()
    assert len(proxy_calls) == 1 and '--proxy http://127.0.0.1:17880' in proxy_calls[0] and '--noproxy' in proxy_calls[0], proxy_calls
    curl_log.unlink()
    for command, host in [('public-ip-ipip', 'myip.ipip.net'), ('public-ip-ipify', 'api64.ipify.org')]:
        result = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/runtime.sh', command],
                                cwd=base, env=curl_env, capture_output=True, timeout=15)
        assert result.returncode != 0, 'mock connection error not returned'
        calls = curl_log.read_text(encoding='utf-8').splitlines()
        assert len(calls) == 1 and host in calls[0] and '--noproxy *' in calls[0] and '--proxy ' not in calls[0], calls
        curl_log.unlink()
    assert '补启动' not in run() and (home / 'test.core').read_bytes().splitlines() == [b'start']
    assert key == (data / 'key').read_bytes() and key.strip() not in log.read_bytes()
    assert all('入口=' + name in log.read_text(encoding='utf-8') for name in ('action', 'service', 'completed'))

    def api_call(no_lock=False, action='script'):
        body = json.dumps({'key': key.decode().strip()}).encode()
        env = {**os.environ, 'FIXTURE': fixture_path, 'HOST_QJS': QJS.as_posix(), 'HOST_PYTHON': sys.executable,
               'LOCK_HELPER': str(ROOT / 'tools/flock-smoke.py'), 'REQUEST_METHOD': 'POST',
               'QUERY_STRING': 'action=' + action, 'CONTENT_LENGTH': str(len(body)),
               'REMOTE_ADDR': '127.0.0.1', 'HTTP_HOST': '127.0.0.1:9091'}
        if no_lock:
            env['NO_LOCK_FD'] = '1'
        p = subprocess.run(['sh', 'modules/mihomo_flclash_webui/ui/cgi-bin/api.sh'], cwd=base,
                           env=env, input=body, capture_output=True, timeout=15)
        text = p.stdout.decode('utf-8', 'replace')
        if text.count('Content-Type:') != 1:
            raise AssertionError('CGI response headers duplicated: ' + repr(text))
        if p.returncode:
            raise AssertionError(p.stderr.decode('utf-8', 'replace'))
        header, sep, payload = text.partition('\r\n\r\n')
        if not sep:
            header, sep, payload = text.partition('\n\n')
        if not sep:
            raise AssertionError('CGI response missing header separator: ' + repr(text) + p.stderr.decode('utf-8', 'replace'))
        if not payload:
            raise AssertionError('CGI response body empty: ' + repr(text) + p.stderr.decode('utf-8', 'replace'))
        try:
            result = json.loads(payload)
        except ValueError as error:
            raise AssertionError('CGI JSON invalid: ' + repr(text) + p.stderr.decode('utf-8', 'replace')) from error
        return result

    assert api_call()['ok'] is True, 'CGI path lock failed to dispatch request'
    failed_lock = api_call(no_lock=True)
    assert failed_lock.get('code') == 500 and '管理锁描述符' in failed_lock.get('error', ''), failed_lock
    ready = base / 'cgi-lock-ready'
    code = 'from pathlib import Path; import time; Path(r"' + str(ready) + '").write_text("ready"); time.sleep(1)'
    holder = subprocess.Popen([sys.executable, str(ROOT / 'tools/flock-smoke.py'), '--helper', '-x',
                              str(data / 'control.lock'), sys.executable, '-c', code])
    deadline = time.monotonic() + 5
    while not ready.exists() and time.monotonic() < deadline:
        time.sleep(0.02)
    assert ready.exists(), 'CGI lock holder did not start'
    try:
        assert api_call().get('code') == 409, 'CGI did not return 409 while control lock was held'
        apps_list_result = api_call(action='apps-list')
        assert apps_list_result['ok'] is True, 'read-only app inventory must not wait on the control lock: ' + repr(apps_list_result) + '\\n' + (data / 'cgi.log').read_text(encoding='utf-8', errors='replace')
        assert apps_list_result['apps'][0]['label'] == 'Settings', apps_list_result
    finally:
        if holder.poll() is None:
            holder.terminate()
        holder.wait(timeout=5)
    assert api_call()['ok'] is True, 'CGI lock was not released after request'
    assert api_call()['ok'] is True, 'CGI response header was not emitted once'
    resolver_env = {**os.environ, 'FIXTURE': fixture_path, 'HOST_PYTHON': sys.executable,
                    'LOCK_HELPER': str(ROOT / 'tools/flock-smoke.py'), 'FW_CALL_LOG': str(base / 'firewall-resolve.log'),
                    'PATH': str(fakebin) + os.pathsep + os.environ.get('PATH', '')}
    apps_result = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/tproxy.sh', 'apps'],
                                 cwd=base, env=resolver_env, capture_output=True, timeout=15)
    assert apps_result.returncode == 0, apps_result.stderr.decode('utf-8', 'replace')
    app_rows = [line.split('\t') for line in apps_result.stdout.decode('utf-8', 'replace').splitlines()]
    assert any(row[1] == 'com.twitter.android' and row[3] == '0' for row in app_rows), 'user 0 app listing missing'
    assert any(row[1] == 'com.twitter.android' and row[3] == '10' for row in app_rows), 'work profile app listing missing'
    fallback_apps = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/tproxy.sh', 'apps'],
                                   cwd=base, env={**resolver_env, 'FAIL_CMD_USERS':'1'}, capture_output=True, timeout=15)
    assert fallback_apps.returncode == 0 and b'com.twitter.android' in fallback_apps.stdout, 'pm list users fallback did not recover the app inventory'
    failed_apps = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/tproxy.sh', 'apps'],
                                 cwd=base, env={**resolver_env, 'FAIL_CMD_USERS':'1', 'FAIL_PM_USERS':'1'}, capture_output=True, timeout=15)
    assert failed_apps.returncode == 0 and failed_apps.stdout.startswith(b'@uid-only') and b'com.twitter.android' in failed_apps.stdout, 'user 0 inventory must survive both user-service errors'
    native_env = {**resolver_env, 'FAIL_CMD_USERS':'1', 'FAIL_PM_USERS':'1', 'FAIL_USER':'0'}
    native = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/tproxy.sh', 'apps'], cwd=base,
                            env={**native_env, 'MFW_NATIVE_TEST':'inventory'}, capture_output=True, timeout=15)
    assert native.returncode == 0 and b'Test App' in native.stdout and b'Work App' in native.stdout and not native.stderr, (native.stdout, native.stderr)
    owner = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/tproxy.sh', 'apps'], cwd=base,
                           env={**native_env, 'MFW_NATIVE_TEST':'inventory-owner'}, capture_output=True, timeout=15)
    assert owner.stdout.startswith(b'@uid-only') and b'Test App' in owner.stdout and b'Work App' not in owner.stdout, owner
    (data / 'bypass.txt').write_text('com.twitter.android\n', encoding='ascii')
    (data / 'apps.mode').write_text('bypass\n', encoding='ascii')
    resolved = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/tproxy.sh', 'check'],
                              cwd=base, env=resolver_env, capture_output=True, timeout=15)
    assert resolved.returncode == 0, resolved.stderr.decode('utf-8', 'replace')
    resolved_uids = set((data / 'uids.next').read_text(encoding='ascii').splitlines())
    assert resolved_uids == {'10123', '1010123'}, 'multi-user package UID mapping failed: ' + repr(resolved_uids) + '\\n' + resolved.stderr.decode('utf-8', 'replace')
    resolved_native = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/tproxy.sh', 'check'], cwd=base,
                                     env={**native_env, 'MFW_NATIVE_TEST':'inventory-uids'}, capture_output=True, timeout=15)
    assert resolved_native.returncode == 0 and set((data / 'uids.next').read_text().splitlines()) == resolved_uids, resolved_native
    partial = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/tproxy.sh', 'check'], cwd=base,
                             env={**native_env, 'MFW_NATIVE_TEST':'inventory-owner'}, capture_output=True, timeout=15)
    assert partial.returncode != 0 and not (data / 'uids.next').exists(), 'owner-only read must not authorize a partial package map'
    failed_resolver = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/tproxy.sh', 'check'],
                                     cwd=base, env={**resolver_env, 'FAIL_USER':'10'}, capture_output=True, timeout=15)
    assert failed_resolver.returncode != 0 and '用户 10'.encode() in failed_resolver.stderr, 'incomplete user UID map was not rejected with a user-specific diagnostic'
    assert not (data / 'uids.next').exists(), 'partial UID map remained after PackageManager failure'
    (data / 'bypass.txt').unlink(); (data / 'apps.mode').unlink()
    fw_log = base / 'firewall-mock.log'
    env = {**os.environ, 'FIXTURE': fixture_path, 'HOST_PYTHON': sys.executable,
           'LOCK_HELPER': str(ROOT / 'tools/flock-smoke.py'), 'FW_CALL_LOG': str(fw_log),
           'PATH': str(fakebin) + os.pathsep + os.environ.get('PATH', '')}
    fw = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/tproxy.sh', 'guard'],
                        cwd=base, env=env, capture_output=True, timeout=15)
    if fw.returncode:
        raise AssertionError(fw.stderr.decode('utf-8', 'replace'))
    no_lock_env = {**env, 'NO_LOCK_FD': '1', 'FW_CALL_LOG': str(base / 'firewall-no-lock.log')}
    no_lock_fw = subprocess.run(['sh', 'modules/mihomo_flclash_webui/script/tproxy.sh', 'guard'],
                                cwd=base, env=no_lock_env, capture_output=True, timeout=15)
    assert no_lock_fw.returncode != 0 and '无法定位 BusyBox firewall.lock 描述符'.encode() in no_lock_fw.stderr
    assert not (base / 'firewall-no-lock.log').exists(), 'firewall commands ran without their lock'
    assert (data / 'firewall.lock').is_file() and fw_log.read_text().count('MFW_GUARD') >= 2
    print('CGI FILE PROG lock: authenticated request, 409 contention and release OK')
    print('Legacy guard FILE PROG lock: IPv4/IPv6 management-port protection OK (mock firewall only)')
    print('Isolated boot: disabled, missing data, boot wait, busy lock, init failure, action recovery, duplicate hooks OK')

