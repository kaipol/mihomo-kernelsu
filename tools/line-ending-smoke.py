"""Exercise the exact installer LF normalizer after executable permissions are fixed."""
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
customize = (ROOT / 'customize.sh').read_text(encoding='utf-8')
chmod_at = customize.index('set_perm_recursive "$MODPATH/$dir" 0 0 0755 0755')
busybox_at = customize.index('"$MODPATH/bin/busybox" true')
normalizer_at = customize.index('normalize_lf() {')
assert chmod_at < busybox_at < normalizer_at, 'LF normalization must follow chmod and BusyBox probe'
assert customize.count('normalize_lf() {') == 1, 'normalizer definition must be unique'
assert customize.count('normalize_lf "$MODPATH/$f"') == 1, 'normalizer must run once'
tr_line = next(line for line in customize.splitlines() if ' tr -d ' in line)
assert tr_line.count('\\') == 1, 'octal escape must contain one backslash'

start = normalizer_at
end = customize.index('\n"$MODPATH/bin/qjs"', start)
normalizer = customize[start:end]
assert 'chmod 0755 "$f" || abort' in normalizer, 'normalizer must restore script execute permissions'
files = ['service.sh', 'boot-completed.sh', 'action.sh', 'customize.sh', 'uninstall.sh',
         'script/runtime.sh', 'script/tproxy.sh', 'script/tun.sh', 'ui/cgi-bin/api.sh']

with tempfile.TemporaryDirectory(prefix='mfw-lf-') as temp:
    root = Path(temp)
    for name in files:
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes((ROOT / name).read_bytes().replace(b'\n', b'\r\n'))
    (root / 'bin').mkdir(exist_ok=True)
    busybox = root / 'bin/busybox'
    busybox.write_text('''#!/bin/sh
case $1 in
    true) exit 0 ;;
    tr) shift; exec tr "$@" ;;
    *) exit 99 ;;
esac
''', encoding='utf-8', newline='\n')
    busybox.chmod(0o644)
    installer = root / 'installer-order-smoke.sh'
    installer.write_text('''#!/bin/sh
set -eu
MODPATH=$1
abort() { printf '%s\\n' "$*" >&2; exit 1; }
chmod 0755 "$MODPATH"/*.sh "$MODPATH"/script/*.sh "$MODPATH"/ui/cgi-bin/*.sh "$MODPATH"/bin/*
"$MODPATH/bin/busybox" true
''' + normalizer + '\n', encoding='utf-8', newline='\n')
    installer.chmod(0o755)
    subprocess.run(['sh', str(installer), str(root)], check=True, timeout=10)
    for name in files:
        data = (root / name).read_bytes()
        assert b'\r' not in data, name
        assert data == (ROOT / name).read_bytes(), name
print('Installer order/LF normalization: chmod, BusyBox probe, then single-call CRLF conversion OK')
