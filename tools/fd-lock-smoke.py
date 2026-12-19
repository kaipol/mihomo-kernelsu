"""Ensure selective flock-FD closure preserves an Android-style script fd 10."""
from pathlib import Path
import os
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / 'script/runtime.sh').read_text(encoding='utf-8')
start = source.index('close_lock_fd() {')
end = source.index('\n}', start) + 2
helper = source[start:end]
assert 'eval "exec ${fd}>&-"' in helper
assert 'target' in helper and '"$lock"' in helper
helper = helper.replace('for path in /proc/$$/fd/*; do', 'for path in "$FDROOT"/*; do')
assert helper != source[start:end], 'test fd directory was not injected'


def shell_path(path):
    result = subprocess.run(
        ['sh', '-c', 'cd "$1" && pwd -P', 'sh', str(path)],
        capture_output=True, text=True, check=True, timeout=5)
    return result.stdout.strip()


def shell_file(path):
    return shell_path(path.parent) + '/' + path.name


with tempfile.TemporaryDirectory(prefix='mfw-fd-') as temp:
    root = Path(temp)
    data = root / 'data'
    data.mkdir()
    script = root / 'runtime.sh'
    lock = data / 'control.lock'
    script.write_bytes(b'script-fd-sentinel\n')
    lock.write_bytes(b'lock-fd-sentinel\n')
    decoy = root / 'other/data/control.lock'
    decoy.parent.mkdir(parents=True)
    decoy.write_bytes(b'decoy-fd-sentinel\n')
    fdroot = root / 'proc/fd'
    fdroot.mkdir(parents=True)
    (fdroot / '3').touch()
    (fdroot / '10').touch()
    (fdroot / '11').touch()
    busybox = root / 'busybox'
    busybox.write_text('''#!/bin/sh
case $1 in
    readlink)
        case $2 in
            -f) printf '%s\\n' "$LOCK_PATH_CANON" ;;
            *)
                case ${2##*/} in
                    3) printf '%s\\n' "$LOCK_TARGET" ;;
                    10) printf '%s\\n' "$SCRIPT_TARGET" ;;
                    11) printf '%s\\n' '/not/the/data/control.lock' ;;
                    *) exit 1 ;;
                esac ;;
        esac ;;
    *) exit 99 ;;
esac
''', encoding='utf-8', newline='\n')
    busybox.chmod(0o755)
    env = {**os.environ,
           'B': shell_file(busybox),
           'FDROOT': shell_path(fdroot),
           'LOCK_PATH': shell_file(lock),
           'LOCK_PATH_CANON': shell_file(lock),
           'SCRIPT_PATH': shell_file(script),
           'DECOY_PATH': shell_file(decoy),
           'LOCK_TARGET': shell_file(lock),
           'SCRIPT_TARGET': shell_file(script)}
    command = '''
B=$B
exec 3<"$LOCK_PATH"
exec 10<"$SCRIPT_PATH"
exec 11<"$DECOY_PATH"
''' + helper + '''
close_lock_fd "$LOCK_PATH" || exit 20
if { IFS= read -r value <&3; } 2>/dev/null; then
    printf 'lock descriptor 3 remained open\\n' >&2
    exit 21
fi
IFS= read -r value <&10 || exit 22
[ "$value" = script-fd-sentinel ] || exit 23
IFS= read -r value <&11 || exit 24
[ "$value" = decoy-fd-sentinel ] || exit 25
printf 'lock fd 3 closed; script fd 10 and same-suffix decoy fd 11 preserved\\n'
'''
    result = subprocess.run(['sh', '-c', command], env=env, capture_output=True,
                            text=True, timeout=10)
    if result.returncode:
        raise AssertionError(f'fd close test failed ({result.returncode}): {result.stderr} {result.stdout}')
    print(result.stdout.strip())
