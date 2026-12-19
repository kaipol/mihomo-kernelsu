"""Reproducible ZIP. Whitelist entries; a live module directory can contain secrets."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / 'tools/inputs.sha256'
VENDOR = {p: digest for digest, p in (line.split() for line in LOCK.read_text().splitlines() if line.strip())}
OWN = ['module.prop', 'service.sh', 'boot-completed.sh', 'action.sh', 'customize.sh', 'uninstall.sh',
       'bin/appmeta.dex', 'script/tproxy.sh', 'script/tun.sh', 'script/runtime.sh', 'script/runner.js', 'script/manager.js', 'script/override.js',
       'script/features.js', 'script/geo.js', 'script/basic.js', 'ui/basic.js', 'ui/basic.css',
       'ui/index.html', 'ui/style.css', 'ui/redesign.css', 'ui/app.js', 'ui/logo.svg', 'ui/cgi-bin/api.sh',
       'ui/apps.js', 'ui/apps.css', 'ui/diagnostics.js', 'ui/diagnostics.css',
       'ui/controls.js', 'ui/controls.css', 'ui/backup.js', 'ui/catalog.js', 'ui/catalog.css',
       'META-INF/com/google/android/updater-script', 'README.md']
UI_ROUTES = ('dashboard','proxies','profiles','setting','setting/script','setting/basic','setting/apps',
             'setting/requests','setting/connections','setting/geo','setting/network','setting/resources',
             'setting/backup','setting/theme','setting/language')
def route_pages():
    source = (ROOT / 'ui/index.html').read_text(encoding='utf-8')
    pages = {}
    for route in UI_ROUTES:
        prefix = '../' * len(route.split('/'))
        html = source.replace('href="', 'href="' + prefix).replace('src="', 'src="' + prefix)
        pages['ui/' + route + '/index.html'] = html.encode('utf-8')
    return pages
ROUTE_PAGES = route_pages()
NAMES = sorted([*OWN, *VENDOR, *ROUTE_PAGES])
VERSION = next(line[8:] for line in (ROOT / 'module.prop').read_text(encoding='utf-8').splitlines() if line.startswith('version='))
OUTPUT = ROOT / 'dist' / f'mihomo-flclash-webui-{VERSION}-arm64-v8a.zip'


def validate(name):
    if name in ROUTE_PAGES:
        return ROUTE_PAGES[name]
    file = ROOT / name
    if not file.is_file() or file.is_symlink() or file.resolve() != file or not file.stat().st_size:
        raise SystemExit(f'Missing or invalid input: {name}. Restore the file or run bash build.sh --fetch')
    data = file.read_bytes()
    if name in VENDOR and hashlib.sha256(data).hexdigest() != VENDOR[name]:
        raise SystemExit(f'Pinned upstream checksum mismatch: {name}')
    if name.endswith('.sh') or name.endswith('update-binary'):
        if b'\r' in data or not data.startswith(b'#!'):
            raise SystemExit(f'{name} requires LF and a shebang')
        subprocess.run(['sh', '-n', str(file)], check=True)
    if name == 'module.prop' and b'id=mihomo_flclash_webui\n' not in data:
        raise SystemExit('Module ID mismatch')
    return data


def build():
    if len(sys.argv) > 1:
        raise SystemExit('Usage: bash build.sh [--fetch]')
    OUTPUT.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUTPUT.parent) as tempdir:
        tmp = Path(tempdir) / 'module.zip'
        with zipfile.ZipFile(tmp, 'x') as archive:
            for name in NAMES:
                raw = validate(name)
                mode = 0o644 if name.endswith('.dex') else 0o755 if name.startswith(('bin/', 'script/', 'ui/cgi-bin/')) or name.endswith(('.sh', 'update-binary')) else 0o644
                info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = (0o100000 | mode) << 16
                archive.writestr(info, raw, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
        with zipfile.ZipFile(tmp) as archive:
            if archive.testzip() is not None or archive.namelist() != NAMES:
                raise SystemExit('ZIP integrity check failed')
        digest = hashlib.sha256(tmp.read_bytes()).hexdigest()
        if OUTPUT.exists() and hashlib.sha256(OUTPUT.read_bytes()).hexdigest() != digest:
            print('Replacing previous generated package:', OUTPUT)
        os.replace(tmp, OUTPUT)
        checksum = OUTPUT.with_suffix('.zip.sha256')
        if checksum.exists():
            print('Updating:', checksum.name, checksum.read_text(encoding='ascii').strip()[:64])
        checksum.write_text(digest + '  ' + OUTPUT.name + '\n', encoding='ascii')
        print(f'{OUTPUT} ({OUTPUT.stat().st_size:,} bytes, {len(NAMES)} files, CRC OK)')
        print('SHA256:', digest)


if __name__ == '__main__':
    build()
