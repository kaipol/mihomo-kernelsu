"""Fetch pinned upstream inputs; never run an installer or unpack an archive tree."""
import base64
import concurrent.futures
import gzip
import hashlib
import io
from pathlib import Path
import shutil
import struct
import sys
import tarfile
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
M = 'https://github.com/MetaCubeX/mihomo/releases/download/v1.19.35/'
Q = 'https://github.com/quickjs-ng/quickjs/releases/download/v0.18.0/'
G = 'https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/'
RAW = 'https://raw.githubusercontent.com/'
# name -> (url, digest of original file, {installed file: archive member})
BB = 'busybox-1.38.0-aarch64-linux-musl/'
CURL = 'https://github.com/stunnel/static-curl/releases/download/8.24.0/'
INPUTS = {
    'busybox': ('https://github.com/thejjw/busybox-static/releases/download/v1.38.0/busybox-1.38.0-aarch64-linux-musl.tar.gz',
                '9ecc36970a720c54e92b69e770c375cbdc51b5247a6147efe6759ce3bac4857d',
                {'bin/busybox': BB + 'busybox', 'licenses/busybox.txt': BB + 'LICENSE',
                 'licenses/musl.txt': BB + 'LICENSE.musl', 'licenses/busybox.config': BB + 'config'}),
    'curl': (CURL + 'curl-linux-aarch64-musl-8.24.0.tar.xz',
             '1ff775b469c890c308c60aa00ce4f1cd418540087ec505ddf3b918515b9c1fe0', {'bin/curl': 'curl'}),
    'curl-licenses': (CURL + 'curl-linux-aarch64-dev-8.24.0.tar.xz',
                      '5d71cc897d0fcf67bd73a1b8b3a4db873661f4036de5ac1a681361a735e60e55',
                      {'licenses/curl.txt': ':licenses'}),
    'mihomo': (M + 'mihomo-android-arm64-v8-v1.19.35.gz', 'e4392f29e9f9858772570c5bac5e5e21d64e8cd7794759c2fdffad17a3201824', {'bin/mihomo': ':gzip'}),
    'qjs': (Q + 'qjs-linux-aarch64', '2c005c7171424a598d31c53c8dc4a0ae2e4958eb6fbb37908c885a307c78187c', {'bin/qjs': ''}),
    'yaml': ('https://registry.npmjs.org/js-yaml/-/js-yaml-4.3.3.tgz',
             'sha512-Ba8qCsNXxvfnGJyExbqwstn5IFwq8XC2HkzWmJasttDy0B+wDPhZ6CfwcSpSUcgjChic8VBPQG0yumFhofT0rQ==',
             {'script/js-yaml.min.js': 'package/dist/js-yaml.min.js', 'licenses/js-yaml.txt': 'package/LICENSE'}),
    'mihomo-license': (RAW + 'MetaCubeX/mihomo/v1.19.35/LICENSE', '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986', {'licenses/mihomo.txt': ''}),
    'quickjs-license': (RAW + 'quickjs-ng/quickjs/v0.18.0/LICENSE', '96f73f9d2a16c21a36b418f06073be26e7d6d5e7c1bc99756b21a4f2c74ef171', {'licenses/quickjs.txt': ''}),
    'installer': (RAW + 'topjohnwu/Magisk/v30.6/scripts/module_installer.sh', 'bcf4b1d9913f3af17755569c853e0b5a75b8005f6a18eb3f86dadcc0e968c29d', {'META-INF/com/google/android/update-binary': ''}),
    'location': (G + 'country.mmdb', 'c03dce77031b24ae3fe1aa1c2206cedf8cbbbd0b563002f6e83f71d72a8584aa', {'data/Location.mmdb': ''}),
    'country': (G + 'country-lite.mmdb', '7364ce9a355fa182ffaee88a86f3c8035041ad25e35863015f83d33cb06c6ecf', {'data/Country.mmdb': ''}),
    'geosite': (G + 'geosite.dat', '346e6ea9fe56ad1d72d5b1b9a91cd849fdfae705c09c4c2619e283d53e7fbf4d', {'data/GeoSite.dat': ''}),
}
HOST = {
    'test-qjs': (Q + 'qjs-windows-x86_64.exe', 'ff03398d74ea6e6bd3a8e58058f7003225abcac229d7d57775b7aaae812a49c7', {'qjs.exe': ''}),
    'test-mihomo': (M + 'mihomo-windows-amd64-compatible-v1.19.35.zip', 'ef7dd4dfd66a3c0f89325b6a69a946ca0962f5419c2e35df70d64647cde5dc6a', {'mihomo.exe': ':exe'}),
}


def arm64(data, filename):
    if data[:6] != b'\x7fELF\x02\x01' or struct.unpack_from('<H', data, 18)[0] != 183:
        raise ValueError(f'{filename}: expected little-endian AArch64 ELF')
    offset = struct.unpack_from('<Q', data, 32)[0]
    stride, count = struct.unpack_from('<HH', data, 54)
    for i in range(count):
        kind, _, off, _, _, size = struct.unpack_from('<IIQQQQ', data, offset + stride * i)
        if kind == 3:
            interp = data[off:off + size].rstrip(b'\0')
            if interp != b'/system/bin/linker64':
                raise ValueError(f'{filename}: incompatible interpreter {interp!r}')
            print(f'{filename}: Android linker64')
            return
    print(f'{filename}: no external ELF interpreter')


def extract(data, member):
    if not member:
        return data
    if member == ':gzip':
        return gzip.decompress(data)
    if member == ':exe':
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            name, = (f for f in z.namelist() if f.lower().endswith('.exe'))
            return z.read(name)
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:*') as t:
        if member == ':licenses':
            return b''.join(f'\n--- {m.name} ---\n'.encode() + t.extractfile(m).read()
                            for m in t if m.isfile() and '/licenses/' in m.name)
        return t.extractfile(member).read()


def fetch(name):
    url, expected, targets = (HOST if name in HOST else INPUTS)[name]
    with tempfile.TemporaryDirectory(prefix='mfw-download-') as tmp:
        src = Path(tmp, 'asset')
        with urllib.request.urlopen(url, timeout=90) as response, src.open('xb') as dst:
            if not response.url.startswith('https://'):
                raise ValueError('Non-HTTPS response')
            shutil.copyfileobj(response, dst)
        raw = src.read_bytes()
        if expected.startswith('sha512-'):
            digest = 'sha512-' + base64.b64encode(hashlib.sha512(raw).digest()).decode()
        else:
            digest = hashlib.sha256(raw).hexdigest()
        if digest != expected:
            raise ValueError(f'{name}: digest mismatch, got {digest}. Do not install; verify upstream first.')
        for filename, member in targets.items():
            data = extract(raw, member)
            if filename.startswith('bin/'):
                arm64(data, filename)
            root = Path(tempfile.mkdtemp(prefix='mfw-host-')) if name in HOST else ROOT
            target = root / filename
            target.parent.mkdir(parents=True, exist_ok=True)
            if target.exists():
                if target.read_bytes() != data:
                    raise ValueError(f'Existing file differs: {target}. Move it aside first.')
            else:
                with target.open('xb') as f:
                    f.write(data)
            print(name, target, hashlib.sha256(data).hexdigest(), flush=True)


if __name__ == '__main__':
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        jobs = [pool.submit(fetch, name) for name in sys.argv[1:] or INPUTS]
        for job in jobs:
            job.result()
