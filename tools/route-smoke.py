"""Optional loopback-only check with host QuickJS and Mihomo. No device or remote node required."""
import http.client
import json
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
QJS, ENGINE = [Path(s).resolve(strict=True) for s in sys.argv[1:3]]
HOST = '127.0.0.1'
GROUP = '🚀 节点/选择'
CATALOG_JS = (ROOT / 'ui/catalog.js').read_text(encoding='utf-8')
CATALOG_CSS = (ROOT / 'ui/catalog.css').read_text(encoding='utf-8')
APP_JS = (ROOT / 'ui/app.js').read_text(encoding='utf-8')
assert '延迟测速目标为' not in CATALOG_JS and '目标 gstatic' not in CATALOG_JS, 'fixed delay-target hint remains in the proxy UI'
assert "if (parsed.protocol !== 'https:'" in APP_JS and 'return parsed.href;' in APP_JS, 'custom HTTPS delay target normalization must use the parsed URL'
assert "mode === 'direct' || !['rule','global'].includes(mode) || !state.listData?.active_id" in APP_JS, 'dashboard IP lookup must skip direct or unconfirmed modes'
assert 'const next = !data.enabled;' in APP_JS and "sw.setAttribute('aria-checked', expected ? 'true' : 'false');" in APP_JS, 'TUN switch must toggle desired state when actual capture is unavailable'
assert "const params = new URLSearchParams({timeout:String(state.listData?.delay_timeout || 5000),url});" in APP_JS and "params.set('expected',expected);" in APP_JS, 'node delay query must encode the selected target URL and expected status'
assert "item.url === state.delayUrl" in APP_JS and 'url,delay:value' in CATALOG_JS, 'delay history must be isolated by target URL'
assert "localStorage.getItem('mihomo-delay-cache-v1')" in CATALOG_JS and "localStorage.setItem('mihomo-delay-cache-v1'" in CATALOG_JS, 'node delay results must persist locally'
assert "String(state.listData?.active_id || '')" in CATALOG_JS and 'cachedDelayValue(name)' in CATALOG_JS and 'rememberDelay(name,value,url)' in CATALOG_JS, 'delay cache must be scoped to profile, node and URL'
assert 'const opensUp =' in CATALOG_JS and "bottomLimit = Math.min(bottomLimit,fabRect.top - margin)" in CATALOG_JS and "document.body.appendChild(list)" in CATALOG_JS and "list.classList.add('profile-menu-portal')" in CATALOG_JS and '.profile-menu-list.profile-menu-portal {\n  position: fixed;\n  z-index: 1000;' in CATALOG_CSS, 'subscription menu must portal above cards and avoid FAB/navigation'
assert 'addFileInput' in (ROOT / 'ui/index.html').read_text(encoding='utf-8') and 'file.text()' in APP_JS and "cgi('profile-upload'" in APP_JS, 'local subscriptions must use the system picker and authenticated upload'
assert 'profile-upload' in (ROOT / 'ui/cgi-bin/api.sh').read_text(encoding='utf-8') and 'remoteProfileName(headers, path)' in (ROOT / 'script/manager.js').read_text(encoding='utf-8'), 'upload size allowance and remote name detection must be wired'


class Sink(BaseHTTPRequestHandler):
    def log_message(self, *args): pass

    def do_GET(self):
        self.server.destinations.append(self.path)
        self.send_response(204)
        self.end_headers()

    def do_CONNECT(self):
        self.connection.settimeout(4)
        self.server.destinations.append(self.path)
        self.send_response(200)
        self.end_headers()
        self.close_connection = True
        while self.rfile.readline(4096) not in (b'', b'\r\n'):
            pass
        self.wfile.write(b'HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n')


def port():
    with socket.socket() as s:
        s.bind((HOST, 0))
        return s.getsockname()[1]


def run():
    with tempfile.TemporaryDirectory(prefix='mfw-route-') as temp, ExitStack() as stack:
        home = Path(temp)
        for name in ('GeoSite.dat','Country.mmdb'):
            shutil.copyfile(ROOT / 'data' / name, home / name)
        sinks = []
        for _ in range(2):
            sink = stack.enter_context(ThreadingHTTPServer((HOST,0), Sink))
            sink.destinations = []
            threading.Thread(target=sink.serve_forever, daemon=True).start()
            stack.callback(sink.shutdown)
            sinks.append(sink)
        controller, mixed = port(), port()
        code = '''std.loadScript('script/runner.js');
const cfg=makeConfig({proxies:[{type:'http',name:'test',server:'example.invalid',port:80}]}, 'unused', '');
print(JSON.stringify(cfg.sniffer));'''
        sniffer = json.loads(subprocess.check_output([QJS, '--std', '-e', code], cwd=ROOT, timeout=5))
        names = ['出口 A', '出口 B + / ✨']
        auto_group = '♻️ 自动/选择 ✨'
        config = {'mixed-port':mixed, 'allow-lan':False, 'external-controller':f'{HOST}:{controller}',
                  'sniffer':sniffer, 'mode':'rule', 'log-level':'debug',
                  'proxies':[{'name':name, 'type':'http', 'server':HOST, 'port':sink.server_port}
                             for name, sink in zip(names, sinks)],
                  'proxy-groups':[{'name':GROUP, 'type':'select', 'proxies':names},
                                  {'name':auto_group,'type':'url-test','url':'http://probe-check.invalid/204','interval':3600,'tolerance':1000,'proxies':names}],
                  'rules':['DOMAIN,probe.example.invalid,' + GROUP, 'DOMAIN,auto.probe.example.invalid,' + auto_group, 'MATCH,REJECT']}
        path = home / 'config.yaml'
        path.write_text(json.dumps(config, ensure_ascii=False), encoding='utf-8')
        proc = subprocess.Popen([ENGINE,'-d',home,'-f',path],cwd=home,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)

        def api(method='GET', payload=None, group=GROUP):
            conn = http.client.HTTPConnection(HOST,controller,timeout=3)
            try:
                url = '/proxies' if method == 'GET' else '/proxies/' + quote(group,safe='')
                conn.request(method,url,json.dumps(payload).encode() if payload else None,{'Content-Type':'application/json'})
                response = conn.getresponse()
                raw = response.read()
                assert response.status == (200 if method == 'GET' else 204), (response.status,raw)
                return json.loads(raw)['proxies'][group] if raw else None
            finally:
                conn.close()

        try:
            deadline = time.monotonic()+8
            while True:
                try:
                    current = api()
                    break
                except OSError:
                    if proc.poll() is not None or time.monotonic()>deadline: raise
                    time.sleep(.08)
            assert current['now'] == names[0], current
            for idx, name in enumerate(names):
                if idx: api('PUT',{'name':name})
                group = api()
                assert group['now'] == name, group
                sink = sinks[1]
                with socket.create_connection((HOST,mixed),timeout=4) as client:
                    stream = client.makefile('rb')
                    client.sendall(b'\x05\x01\x00')
                    assert stream.read(2) == b'\x05\x00'
                    client.sendall(b'\x05\x01\x00\x01\xc0\x00\x02\x2a\x00\x50')
                    reply=stream.read(4)
                    assert reply[:2] == b'\x05\x00', reply
                    stream.read(6 if reply[3] == 1 else 18)
                    client.sendall(b'GET / HTTP/1.1\r\nHost: probe.example.invalid\r\nConnection: close\r\n\r\n')
                    status = stream.readline(128)
                    stream.close()
                    assert b' 204 ' in status, status
            targets = [s.destinations for s in sinks]
            print('Loopback: selected A then B, both HTTP 204, CONNECT destinations:', targets)
            assert all(t[-1] == 'probe.example.invalid:80' for t in targets), 'SELECT matched the domain but dialed the wrong destination: ' + repr(targets)
            selected = api('GET',group=auto_group)
            assert selected['type'] == 'URLTest', selected
            api('PUT',{'name':names[1]},auto_group)
            selected = api('GET',group=auto_group)
            assert selected.get('fixed') == names[1], 'URLTest manual selection was not saved: ' + repr(selected)
            with socket.create_connection((HOST,mixed),timeout=4) as client:
                stream=client.makefile('rb'); client.sendall(b'\x05\x01\x00'); assert stream.read(2)==b'\x05\x00'
                client.sendall(b'\x05\x01\x00\x01\xc0\x00\x02\x2a\x00\x50')
                reply=stream.read(4); assert reply[:2]==b'\x05\x00',reply; stream.read(6 if reply[3]==1 else 18)
                client.sendall(b'GET / HTTP/1.1\r\nHost: auto.probe.example.invalid\r\nConnection: close\r\n\r\n')
                status=stream.readline(128); stream.close(); assert b' 204 ' in status,status
            targets = [s.destinations for s in sinks]
            assert targets[1][-1] == 'auto.probe.example.invalid:80', 'URLTest manual member did not produce the configured host response: ' + repr(targets)
            api('DELETE',group=auto_group)
            assert not api('GET',group=auto_group).get('fixed'), 'automatic selection reset failed'
            print('Loopback: selector/readback, URLTest fixed/reset, and host-preserving outbound OK')
        finally:
            if proc.poll() is None: proc.terminate()
            log = proc.communicate(timeout=4)[0]
            if sys.exc_info()[0]: print(log.decode('utf-8','replace')[-750:])


if __name__ == '__main__': run()
