"""Host test helper that mirrors BusyBox flock FILE PROG semantics."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time


def acquire(file, nonblock):
    file.parent.mkdir(parents=True, exist_ok=True)
    file.touch(exist_ok=True)
    lock = file.open('r+b')
    lock.seek(0)
    if file.stat().st_size == 0:
        lock.write(b'\0')
        lock.flush()
    if os.name == 'nt':
        import msvcrt
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK if nonblock else msvcrt.LK_LOCK, 1)
        except OSError:
            lock.close()
            return None
    else:
        import fcntl
        try:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | (fcntl.LOCK_NB if nonblock else 0))
        except BlockingIOError:
            lock.close()
            return None
    return lock


def helper(args):
    args = list(args)
    opts = ''
    while args and args[0].startswith('-') and args[0] != '-':
        opts += args.pop(0)[1:]
    if not args:
        return 2
    lock = acquire(Path(args.pop(0)), 'n' in opts)
    if lock is None:
        return 1
    try:
        if not args:
            return 0
        return subprocess.run(args, check=False).returncode
    finally:
        lock.close()


def check(condition, message):
    if not condition:
        raise AssertionError(message)


if len(sys.argv) > 1 and sys.argv[1] == '--helper':
    raise SystemExit(helper(sys.argv[2:]))

with tempfile.TemporaryDirectory(prefix='mfw-flock-') as temp:
    root = Path(temp)
    lock = root / 'control.lock'
    ready = root / 'ready'
    called = root / 'must-not-run'
    code = 'from pathlib import Path; import time; Path(r"' + str(ready) + '").write_text("ready"); time.sleep(1.5)'
    holder = subprocess.Popen([sys.executable, __file__, '--helper', '-x', str(lock), sys.executable, '-c', code])
    deadline = time.monotonic() + 5
    while not ready.exists() and time.monotonic() < deadline:
        time.sleep(0.02)
    check(ready.exists(), 'lock holder did not start')
    contender = subprocess.run([sys.executable, __file__, '--helper', '-nx', str(lock), sys.executable, '-c',
                                'from pathlib import Path; Path(r"' + str(called) + '").touch()'], check=False)
    check(contender.returncode == 1 and not called.exists(), 'nonblocking lock did not refuse contention')
    check(holder.wait(timeout=5) == 0, 'lock holder failed')
    status = subprocess.run([sys.executable, __file__, '--helper', '-x', str(lock), sys.executable, '-c', 'raise SystemExit(7)'], check=False)
    check(status.returncode == 7, 'lock wrapper did not preserve child exit status')
    check(helper(['-nx', str(lock), sys.executable, '-c', 'pass']) == 0, 'lock was not released after child exit')

print('BusyBox flock FILE PROG semantics: exclusive lock, nonblocking contention, child status and release OK')
