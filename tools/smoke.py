"""Optional host-side check. Use matching Windows/Linux binaries, never the handset builds."""
from pathlib import Path
import argparse
import json
import os
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('qjs', type=Path)
parser.add_argument('mihomo', type=Path)
args = parser.parse_args()
qjs = [args.qjs.resolve(), '--std', '--script', ROOT / 'script/runner.js']
engine = args.mihomo.resolve()


def stage(cmd, payload, cwd):
    run = subprocess.run([*qjs, cmd], cwd=cwd, input=json.dumps(payload).encode(), capture_output=True, timeout=15)
    if run.returncode:
        raise SystemExit(run.stderr.decode('utf-8', 'replace'))
    return run.stdout


with tempfile.TemporaryDirectory(prefix='mfw-test-') as work:
    w = Path(work)
    for fname in ['GeoSite.dat', 'Country.mmdb']:
        shutil.copyfile(ROOT / 'data' / fname, w / fname)
    (w / 'ui').mkdir()
    (w / 'ui/index.html').write_text('test', encoding='utf-8')
    (w / 'data').mkdir()
    (w / 'data/profiles').mkdir()
    (w / 'script').mkdir()
    for file in ('runner.js', 'js-yaml.min.js', 'override.js', 'features.js', 'geo.js', 'basic.js'):
        shutil.copyfile(ROOT / 'script' / file, w / 'script' / file)
    manager_src = (ROOT / 'script/manager.js').read_text(encoding='utf-8')
    manager_src = manager_src.replace(
        'function fetchProfile(p) {',
        "function fetchProfile(p) { if (p.uri.indexOf('download-fail') !== -1) throw Error('模拟下载失败'); return 'test yaml';")
    manager_src = manager_src.replace(
        'function sandbox(req) {',
        "function sandbox(req) { return {proxies:[{name:'test'}],rules:['MATCH,DIRECT']};")
    manager_src = manager_src.replace(
        'function checkedConfig(result, prefs = exists(BASIC) ? loadBasic() : null) {',
        "function checkedConfig(result) { return {encoded:'test-config',count:1};")
    (w / 'script/manager.js').write_text(manager_src, encoding='utf-8')
    (w / 'data/key').write_text('temporary-validator', encoding='utf-8')
    manager = [*qjs[:-1], w / 'script/manager.js']
    subprocess.run([*manager, 'init'], cwd=w, check=True, timeout=10)

    def cgi(op, **kw):
        body = json.dumps({'key': 'temporary-validator', **kw}).encode()
        env = {**os.environ, 'REQUEST_METHOD': 'POST', 'QUERY_STRING': 'action=' + op, 'CONTENT_LENGTH': str(len(body))}
        r = subprocess.run([*manager, 'cgi'], cwd=w, input=body, capture_output=True, timeout=10, env=env, check=True)
        return json.loads(r.stdout)

    assert cgi('script', key='wrong')['code'] == 401
    assert not cgi('add', name='bad', type='file', uri='/sdcard/Download/../test.yaml')['ok']
    before_add = json.loads((w / 'data/profiles.json').read_bytes())['profiles']
    failed_add = cgi('add', name='Download failure', type='http', uri='https://example.org/download-fail.yaml')
    assert not failed_add['ok'] and len(json.loads((w / 'data/profiles.json').read_bytes())['profiles']) == len(before_add), failed_add
    for i in range(13):
        item = cgi('add', name='Test ' + str(i), type='file' if i % 2 else 'http',
                   uri='/sdcard/Download/test.yaml' if i % 2 else 'https://example.org/test.yaml')
        assert item['ok'], item
    profiles = json.loads((w / 'data/profiles.json').read_bytes())['profiles']
    item_id = profiles[-1]['id']
    assert (w / 'data/profiles' / (item_id + '.yaml')).read_text(encoding='utf-8') == 'test yaml'
    assert profiles[-1]['node_count'] == 1
    assert cgi('delete', id=item_id)['ok']
    assert len(json.loads((w / 'data/profiles.json').read_bytes())['profiles']) == 12
    print('CGI logic: auth, local path validation, 13 additions, deletion OK')
    shutil.copyfile(ROOT / 'data/Location.mmdb', w / 'data/Location.mmdb')
    assert cgi('geo', ip='9.9.9.9')['code'] == 'US'
    assert cgi('geo', ip='2400:3200::1')['code'] == 'CN'
    assert cgi('geo', ip='192.168.1.5')['kind'] == 'private'
    assert not cgi('geo', ip='invalid')['ok']
    first = json.loads((w / 'data/profiles.json').read_bytes())['profiles'][0]
    assert first['auto_update'] and first['update_interval'] == 86400
    assert cgi('profile-settings', id=first['id'], auto_update=True, update_interval=3600)['ok']
    assert not cgi('profile-settings', id=first['id'], auto_update=True, update_interval=10)['ok']
    payload = cgi('backup')['payload']
    assert payload['profiles'][0]['update_interval'] == 3600
    assert 'temporary-validator' not in json.dumps(payload)
    assert not cgi('restore', payload={**payload, 'active_id':'p9999'})['ok']
    assert cgi('usage')['today']['down'] == 0
    print('Offline geo, schedule validation, backup exclusions and missing-source rejection OK')
    (w / 'data/profiles').mkdir(exist_ok=True)
    (w / 'test-fixture').write_text('isolated', encoding='utf-8')
    shutil.copyfile(ROOT / 'script/manager.js', w / 'script/manager.js')
    subprocess.run([*qjs[:-1], ROOT / 'tools/state-smoke.js', 'init'], cwd=w, check=True, timeout=15)
    src = (ROOT / 'script/override.js').read_text(encoding='utf-8-sig')
    sample = '''proxies:
  - {name: demo, type: http, server: example.org, port: 443}
  - {name: local, type: socks5, server: 127.0.0.1, port: 8888}
external-controller: 0.0.0.0:1234
listeners: [{name: nonportable}]
'''
    result = json.loads(stage('transform', {'name': '手机测试', 'script': src, 'yaml': sample}, w))
    assert [p['name'] for p in result['proxies']] == ['demo']
    assert not any('.exe,' in r.lower() for r in result['rules'])
    assert result['rules'][-1].startswith('MATCH,')
    assert result['rule-providers']['lancidr']['format'] == 'yaml'
    assert result['dns']['nameserver-policy'] and result['proxy-groups']
    explicit = stage('finalize', {'root':w.as_posix(), 'config':{**result,'sniffer':{'enable':True,'override-destination':False}}, 'secret':'fixture'}, w)
    assert b'override-destination: false' in explicit, 'custom destination policy changed'
    provider_yaml = '''proxy-providers:
  remote:
    type: http
    url: https://example.org/provider.yaml
    interval: 3600
'''
    blocked = subprocess.run([*qjs, 'transform'], cwd=w,
                             input=json.dumps({'name':'provider test','script':src,'yaml':provider_yaml}).encode(),
                             capture_output=True, timeout=15)
    assert blocked.returncode != 0 and b'HTTP proxy-provider' in blocked.stderr, 'remote proxy-provider bypassed validation'
    print('CVR ->', len(result['proxy-groups']), 'groups,', len(result['rules']), 'rules,', len(result['rule-providers']), 'providers')
    for label, obj in [('bootstrap', None), ('active', result), ('basic + scoped Wi-Fi', None)]:
        if label == 'basic + scoped Wi-Fi':
            data = (w / 'data/basic-test.yaml').read_bytes()
            assert b'mixed-port: 17880' in data and b'port: 7892' in data and b'router.test' in data
        else:
            data = stage('finalize', {'root': w.as_posix(), 'config': obj, 'secret': 'temporary-validator'}, w)
            assert b'mixed-port: 7890' in data
            assert b'tun:' in data and b'device: mfw-tun' in data and b'stack: gvisor' in data and b'auto-route: false' in data
            assert b'auto-redirect: false' in data and b'dns-mode' in data and b'any:53' in data and b'tcp://any:53' in data
            assert b'tproxy-port:' not in data and b'type: tproxy' not in data and b'type: "tproxy"' not in data
        assert b'allow-lan: false' in data and b'0.0.0.0:9090' in data and b'nonportable' not in data
        if obj:
            assert b'127.0.0.1:1053' in data
        dest = w / 'active_config.yaml'
        dest.write_bytes(data)
        test = subprocess.run([engine, '-t', '-d', w, '-f', dest], cwd=w, capture_output=True,
                              env={**os.environ, 'SAFE_PATHS': str(w / 'ui')}, timeout=40)
        if test.returncode:
            print((test.stdout + test.stderr).decode('utf-8', 'replace'))
            raise SystemExit(test.returncode)
        print(label, 'mihomo -t OK')
