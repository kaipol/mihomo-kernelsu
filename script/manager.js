// Trusted control plane. Do not evaluate editable JS, source shell data or expand user paths here.
'use strict';
const ROOT = os.getcwd()[0].replace(/\\/g, '/');
const D = ROOT + '/data', S = ROOT + '/script', A = D + '/active_config.yaml';
const DB = D + '/profiles.json', SCRIPT = S + '/override.js', BYPASS = D + '/bypass.txt';
const APPS_MODE = D + '/apps.mode', TRAFFIC = D + '/traffic.json', JOURNAL = D + '/transaction.json';
const DEVICE_TRAFFIC = D + '/device-traffic.json';
const LOG = D + '/cgi.log', MAX_BACKUP = 16777216;
const MAX_WEBDAV = 25165824;
const CORE_OVERRIDE = D + '/mihomo', CORE_UPDATE = D + '/core-update.gz';
const CORE_NEXT = D + '/mihomo.next', CORE_PREVIOUS = D + '/mihomo.previous';
const CORE_RELEASE = D + '/core-release.json', CORE_CURL = D + '/core-update.curl';
const CORE_RELEASE_CACHE = D + '/core-release.info.json', CORE_MIRROR = 'https://ghfast.top/';
const WEBDAV_CURL = D + '/webdav.curl', WEBDAV_PAYLOAD = D + '/webdav.payload';
const WEBDAV_RESULT = D + '/webdav.result';
const action = scriptArgs[1];
const requestId = /^[0-9]{1,20}$/.test(std.getenv('MFW_CGI_ID') || '') ? std.getenv('MFW_CGI_ID') : 'local';
const now = () => Math.floor(Date.now() / 1000);
const exists = path => os.stat(path)[1] === 0;
const read = (path, fallback) => {
    const content = std.loadFile(path);
    if (content !== null) return content;
    if (fallback !== undefined) return fallback;
    throw Error('缺少文件：' + path.split('/').pop());
};
function move(from, to) {
    if (os.rename(from, to) === 0) return;
    // Windows CRT rename cannot replace a file (host smoke tests only).
    if (os.platform === 'win32' && exists(to) && os.rename(to, to + '.win-old') === 0) {
        if (os.rename(from, to) === 0) { os.remove(to + '.win-old'); return; }
        os.rename(to + '.win-old', to);
    }
    throw Error('写入失败：' + to.split('/').pop());
}
function put(path, text) {
    // Binary mode preserves existing CRLFs when staging a previous file for rollback.
    const tmp = path + '.tmp';
    const file = std.open(tmp, 'wb');
    if (!file) fail('无法写入临时配置', 500);
    try {
        file.puts(text);
        file.flush();
        if (file.error()) fail('配置写入失败，请检查剩余存储空间', 500);
    } finally { file.close(); }
    move(tmp, path);
}
function fail(msg, code = 400) { const e = new Error(msg); e.code = code; throw e; }
function run(name, arg, input, output, err = LOG) {
    const inf = std.open(input || '/dev/null', 'rb');
    const outf = std.open(output || '/dev/null', 'wb');
    const errf = std.open(err, err.endsWith('/transform.log') ? 'wb' : 'ab');
    if (!inf || !outf || !errf) fail('无法打开命令输入或日志', 500);
    try {
        const env = { PATH:'/system/bin:/system/xbin:/vendor/bin', HOME:D, TMPDIR:D, ANDROID_ROOT:'/system', ANDROID_DATA:'/data' };
        // The standalone ART launcher needs the device's boot class path and modular runtime roots.
        if (name === 'tproxy' || name === 'tun' || arg === 'app-meta' || arg === 'public-ip-direct') {
            for (const k of ['BOOTCLASSPATH','DEX2OATBOOTCLASSPATH','ANDROID_ART_ROOT','ANDROID_I18N_ROOT','ANDROID_TZDATA_ROOT','ANDROID_RUNTIME_ROOT']) {
                const value = std.getenv(k);
                if (value) env[k] = value;
            }
        }
        if (['download','test-outbound','public-ip-proxy','core-info','core-info-mirror','core-download','core-download-mirror'].includes(arg)) env.MFW_MIXED_PORT = String(loadBasic().mixedPort);
        return os.exec(['/system/bin/sh', S + '/' + name + '.sh', arg], {
            stdin: inf.fileno(), stdout: outf.fileno(), stderr: errf.fileno(), env
        }) === 0;
    } finally { inf.close(); outf.close(); errf.close(); }
}
const runtime = cmd => run('runtime', cmd);
const runtimeTo = (cmd, output, err = LOG) => run('runtime', cmd, null, output, err);
const firewall = cmd => run('tun', cmd, null, null, D + '/firewall.log');
function readOptional(path) { return exists(path) ? read(path) : ''; }
function appsMode() { const v = readOptional(APPS_MODE).trim(); return v === 'only' ? 'only' : 'bypass'; }
function profileView(p) {
    return { ...p, next_update: nextUpdate(p) };
}
function validateDB(db) {
    if (!db || !Array.isArray(db.profiles) || typeof db.active_id !== 'string') fail('订阅索引损坏', 500);
    for (const p of db.profiles) {
        if (!p || !/^p[0-9]+$/.test(p.id) || typeof p.name !== 'string' || !['http', 'file'].includes(p.type) || typeof p.uri !== 'string') fail('订阅索引损坏', 500);
        if (typeof p.auto_update !== 'boolean') p.auto_update = false;
        if (typeof p.auto_name !== 'boolean') p.auto_name = false;
        if (!Number.isInteger(p.update_interval) || p.update_interval < 3600 || p.update_interval > 604800) p.update_interval = 86400;
        if (!Number.isInteger(p.updated_at) || p.updated_at < 0) p.updated_at = 0;
    }
    if (db.active_id && !db.profiles.some(p => p.id === db.active_id)) db.active_id = '';
    return db;
}
function loadDB() {
    return validateDB(JSON.parse(read(DB)));
}
const cache = p => D + '/profiles/' + p.id + '.yaml';
const current = db => db.profiles.find(p => p.id === db.active_id);
function yamlLib() {
    if (!globalThis.jsyaml) {
        std.loadScript(S + '/js-yaml.min.js');
        std.loadScript(S + '/runner.js');
    }
}
const key = () => read(D + '/key').trim();
function curlValue(value) {
    if (typeof value !== 'string' || /[\x00-\x1f\x7f]/.test(value)) fail('远程参数包含非法控制字符');
    return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}
function coreVersion() {
    const output = D + '/core-version.out';
    try {
        if (!runtimeTo('core-version', output, D + '/core-update.log')) return '未知';
        const value = read(output, '').trim().replace(/[\r\n]+/g, ' ');
        const version = /\bv[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?\b/.exec(value);
        return version ? version[0] : (value.slice(0, 160) || '未知');
    } finally { os.remove(output); }
}
function parseCoreRelease(source, trusted) {
    let release;
    try { release = JSON.parse(read(CORE_RELEASE)); } catch (_) { fail(source + '发行信息不是有效 JSON', 502); }
    const tag = typeof release?.tag_name === 'string' ? release.tag_name : '';
    const assets = Array.isArray(release?.assets) ? release.assets : [];
    const asset = assets.find(v => v && typeof v.name === 'string' &&
        /^mihomo-android-arm64-v8-v[0-9][A-Za-z0-9._-]*\.gz$/.test(v.name));
    if (!/^v[0-9][A-Za-z0-9._-]*$/.test(tag) || !asset || typeof asset.browser_download_url !== 'string') {
        fail(source + '没有可用的 Android arm64 内核', 502);
    }
    const match = /^mihomo-android-arm64-v8-(v[0-9][A-Za-z0-9._-]*)\.gz$/.exec(asset.name);
    const digest = typeof asset.digest === 'string' && /^sha256:[0-9a-f]{64}$/i.test(asset.digest)
        ? asset.digest.slice(7).toLowerCase() : '';
    const url = 'https://github.com/MetaCubeX/mihomo/releases/download/' + tag + '/' + asset.name;
    if (asset.browser_download_url !== url) fail(source + '资产 URL 与 tag 不一致', 502);
    const info = {tag, version:match[1], name:asset.name, url,
        digest, digestTrusted:trusted && !!digest, source, size:Number.isSafeInteger(asset.size) ? asset.size : 0,
        fetched_at:now()};
    if (info.digestTrusted) put(CORE_RELEASE_CACHE, JSON.stringify(info));
    return info;
}
function coreReleaseFromApi(command, source, trusted) {
    if (!runtime(command) || !exists(CORE_RELEASE)) fail('无法读取 ' + source + ' Mihomo 发行信息', 502);
    return parseCoreRelease(source,trusted);
}
function cachedCoreRelease() {
    if (!exists(CORE_RELEASE_CACHE)) return null;
    try {
        const info = JSON.parse(read(CORE_RELEASE_CACHE));
        if (!info || !/^v[0-9][A-Za-z0-9._-]*$/.test(info.tag) || !/^v[0-9][A-Za-z0-9._-]*$/.test(info.version) ||
            info.name !== 'mihomo-android-arm64-v8-' + info.version + '.gz' ||
            info.url !== 'https://github.com/MetaCubeX/mihomo/releases/download/' + info.tag + '/' + info.name ||
            typeof info.digest !== 'string' || !/^[0-9a-f]{64}$/.test(info.digest) ||
            !Number.isSafeInteger(info.fetched_at) || info.fetched_at > now() || now() - info.fetched_at > 30 * 86400) return null;
        return {...info, digestTrusted:true, source:'GitHub 官方 API 缓存', size:Number.isSafeInteger(info.size) ? info.size : 0, cached:true};
    } catch (_) { return null; }
}
function coreRelease() {
    try {
        let mirrorInfo = null;
        try { mirrorInfo = coreReleaseFromApi('core-info-mirror','GitHub 镜像',false); }
        catch (_) { /* Try the official API if the mirror does not provide valid release metadata. */ }
        if (mirrorInfo) {
            const cached = cachedCoreRelease();
            if (cached && cached.tag === mirrorInfo.tag && cached.name === mirrorInfo.name &&
                (!mirrorInfo.digest || cached.digest === mirrorInfo.digest)) {
                return {...mirrorInfo,digest:cached.digest,digestTrusted:true,source:'镜像版本 + 已缓存官方摘要',cached:true,current:coreVersion()};
            }
            try { return {...coreReleaseFromApi('core-info','GitHub 官方 API',true),current:coreVersion(),cached:false}; }
            catch (_) { return {...mirrorInfo,current:coreVersion()}; }
        }
        try { return {...coreReleaseFromApi('core-info','GitHub 官方 API',true),current:coreVersion(),cached:false}; }
        catch (error) {
            const cached = cachedCoreRelease();
            if (!cached) throw error;
            return {...cached,current:coreVersion()};
        }
    } finally { os.remove(CORE_RELEASE); }
}
function coreInfoAction() {
    return coreRelease();
}
function coreUpdateAction(body) {
    const info = coreRelease();
    const requested = body && body.version === undefined ? info.version : String(body?.version || '');
    if (requested !== info.version) fail('发行版本已变化，请重新检查更新');
    const suppliedDigest = String(body?.sha256 || '').trim().toLowerCase();
    if (info.digestTrusted && suppliedDigest && suppliedDigest !== info.digest) fail('填写的 SHA-256 与可信缓存摘要不一致，拒绝安装');
    const digest = info.digestTrusted ? (info.digest || suppliedDigest) : suppliedDigest;
    if (!/^[0-9a-f]{64}$/.test(digest)) {
        fail(info.source === 'GitHub 镜像' ? '镜像仅用于检查候选版本；请从官方发布渠道核对并填写 SHA-256 后更新' : '缺少可信 SHA-256 摘要，拒绝安装未知内核');
    }
    put(CORE_CURL, 'url = ' + curlValue(info.url) + '\n');
    let mirrored = false;
    try {
        if (!runtime('core-download') || !exists(CORE_UPDATE)) {
            os.remove(CORE_UPDATE);
            put(CORE_CURL, 'url = ' + curlValue(CORE_MIRROR + info.url) + '\n');
            if (!runtime('core-download-mirror') || !exists(CORE_UPDATE)) fail('GitHub 与镜像均无法下载 Mihomo 内核', 502);
            mirrored = true;
        }
        const hashFile = D + '/core-update.sha256';
        if (!runtimeTo('core-sha256', hashFile, D + '/core-update.log')) fail('无法计算内核 SHA-256', 502);
        const actual = read(hashFile, '').trim().split(/\s+/)[0].toLowerCase();
        os.remove(hashFile);
        if (actual !== digest) fail('内核 SHA-256 校验失败，未替换现有内核', 502);
        if (!runtime('core-install')) fail('下载文件不是可运行的 Android arm64 Mihomo', 502);
        if (!runtime('core-activate')) fail('无法准备内核替换', 500);
        if (!runtime('restart')) {
            runtime('core-rollback');
            runtime('restart');
            fail('新内核启动失败，已回滚到上一版本', 502);
        }
        if (!runtime('core-commit')) {
            runtime('core-rollback');
            runtime('restart');
            fail('无法提交内核更新标记，已尝试回滚', 500);
        }
        put(D + '/core.version', info.version + '\n');
        const via = mirrored ? '；资产经 GitHub 镜像传输' : '';
        const trust = info.digestTrusted ? '缓存/官方摘要校验通过' : '手动摘要校验通过';
        return {message:'Mihomo 已更新并重启' + via + '（' + trust + '）', version:info.version, current:coreVersion(), mirrored, cached:!!info.cached};
    } finally {
        os.remove(CORE_CURL); os.remove(CORE_UPDATE); os.remove(CORE_NEXT);
    }
}
function webdavRequest(body, download) {
    const url = typeof body?.url === 'string' ? body.url.trim() : '';
    const user = typeof body?.user === 'string' ? body.user : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const filename = body?.filename === undefined ? 'mihomo.mfwbackup.b64' : String(body.filename);
    if (!/^https:\/\/[^\s"'\\]+$/i.test(url) || /@/.test(url.split('/')[2] || '') || /[?#]/.test(url) || url.length > 2048) fail('WebDAV 地址无效');
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(filename)) fail('WebDAV 文件名无效');
    if (user.length > 256 || user.includes(':') || password.length > 512 || /[\x00-\x1f\x7f]/.test(user + password)) fail('WebDAV 账号或口令无效');
    const endpoint = url.replace(/\/+$/, '') + '/' + filename;
    put(WEBDAV_CURL, 'url = ' + curlValue(endpoint) + '\nuser = ' + curlValue(user + ':' + password) + '\n');
    try {
        if (!download) {
            const data = typeof body.data === 'string' ? body.data.trim() : '';
            if (!data || data.length > MAX_WEBDAV || !/^[A-Za-z0-9+\/]*={0,2}$/.test(data)) fail('WebDAV 备份数据无效');
            put(WEBDAV_PAYLOAD, data + '\n');
            if (!runtime('webdav-put')) fail('WebDAV 上传失败，请检查地址、账号和网络', 502);
            return {message:'已上传加密备份到 WebDAV', filename};
        }
        if (!runtime('webdav-get') || !exists(WEBDAV_RESULT)) fail('WebDAV 下载失败，请检查地址、账号和网络', 502);
        const data = read(WEBDAV_RESULT, '').trim();
        if (!data || data.length > MAX_WEBDAV || !/^[A-Za-z0-9+\/]*={0,2}$/.test(data)) fail('WebDAV 返回的备份文件无效', 502);
        return {data, filename};
    } finally { os.remove(WEBDAV_CURL); os.remove(WEBDAV_PAYLOAD); os.remove(WEBDAV_RESULT); }
}
function finishTransaction(rollback) {
    const entries = JSON.parse(read(JOURNAL));
    for (const { path, previous } of entries) {
        if (rollback) {
            if (!previous) os.remove(path);
            else if (exists(path + '.bak')) move(path + '.bak', path);
        } else os.remove(path + '.bak');
        os.remove(path + '.next');
    }
    os.remove(JOURNAL);
}
function commit(changes, apply, undo) {
    // Journal is written last during staging. A reboot mid-apply rolls back before starting Mihomo.
    const entries = changes.map(([path, value]) => ({ path, previous: exists(path), remove:value === null }));
    for (const [path, value] of changes) {
        if (exists(path)) put(path + '.bak', read(path));
        if (value !== null) put(path + '.next', value);
    }
    put(JOURNAL, JSON.stringify(entries));
    try {
        for (const {path,remove,previous} of entries) {
            if (!remove) move(path + '.next', path);
            else if (previous && os.remove(path) !== 0) fail('无法移除旧配置文件', 500);
        }
        if (apply) apply();
    } catch (err) {
        finishTransaction(true);
        if (undo) undo();
        throw err;
    }
    // Unlink is the commit point: do not leave an ambiguous journal while removing backups.
    if (os.remove(JOURNAL) !== 0) fail('提交失败，请重启以恢复配置', 500);
    for (const { path } of entries) os.remove(path + '.bak');
}
function source(type, uri) {
    if (typeof uri !== 'string' || uri.length > 8192 || /[\x00-\x1f\x7f]/.test(uri)) fail('订阅地址无效');
    if (type === 'http') {
        if (!/^https?:\/\/[^\s/"\\@#?]+(?:[/?][^\s"\\]*)?$/i.test(uri)) fail('仅支持 http(s) 订阅 URL');
        return uri;
    }
    if (type !== 'file') fail('未知订阅类型');
    if (uri.startsWith('picker:')) {
        const filename = uri.slice(7);
        if (!filename || filename.length > 255 || /[\\/\x00-\x1f\x7f]/.test(filename) || !/\.ya?ml$/i.test(filename)) fail('本地订阅文件名无效');
        return 'picker:' + filename;
    }
    const name = uri.replace(/^\/sdcard\//, '/storage/emulated/0/');
    if (!name.startsWith('/storage/emulated/0/Download/') || /(?:^|\/)\.\.?(?:\/|$)|\\/.test(name) || !/\.ya?ml$/i.test(name)) {
        fail('请选择手机 Download 目录下的 .yaml 或 .yml 文件');
    }
    return name;
}
function bounded(path, max, message) {
    const [st, err] = os.stat(path);
    if (err || (st.mode & os.S_IFMT) !== os.S_IFREG || !st.size || st.size > max) fail(message);
    return read(path);
}
function decodeRemoteName(value, plusAsSpace) {
    let name = String(value || '').trim().replace(/^['"]|['"]$/g, '');
    if (/%[0-9a-f]{2}/i.test(name)) {
        try { name = decodeURIComponent(plusAsSpace ? name.replace(/\+/g, ' ') : name); } catch (_) { /* keep the undecoded header value */ }
    }
    return name;
}
function remoteProfileName(headers, uri) {
    const block = String(headers || '').trim().split(/\r?\n\r?\n/).pop();
    let candidate = '';
    const title = /^(?:profile-title|subscription-name|x-subscription-name)\s*:\s*([^\r\n]+)/im.exec(block);
    if (title) candidate = decodeRemoteName(title[1], true);
    if (!candidate) {
        const disposition = /^content-disposition\s*:\s*([^\r\n]+)/im.exec(block);
        const value = disposition && disposition[1];
        if (value) {
            const star = /filename\*\s*=\s*([^;]+)/i.exec(value);
            const plain = /filename\s*=\s*(?:"([^"]*)"|'([^']*)'|([^;]*))/i.exec(value);
            const filename = star ? decodeRemoteName(star[1].trim().replace(/^UTF-8''/i, ''), false) :
                plain ? decodeRemoteName(plain[1] || plain[2] || plain[3] || '', true) : '';
            candidate = filename.replace(/\\/g, '/').split('/').pop().replace(/\.ya?ml$/i, '');
        }
    }
    if (!candidate) {
        const host = /^https?:\/\/([^/:?#]+)/i.exec(uri);
        candidate = host ? host[1] : '远程订阅';
    }
    candidate = candidate.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0,100);
    return validName(candidate || '远程订阅');
}
function fetchProfile(p) {
    const path = source(p.type, p.uri);
    if (p.type === 'file') {
        if (path.startsWith('picker:')) {
            const upload = D + '/upload-profile.tmp';
            if (exists(upload)) return bounded(upload, 8388608, '请选择非空且不超过 8 MiB 的 YAML 文件');
            if (exists(cache(p))) return bounded(cache(p), 8388608, '本地订阅缓存无效，请重新选择文件');
            fail('请重新选择本地订阅文件');
        }
        const [real, err] = os.realpath(path);
        if (err || !real.startsWith('/storage/emulated/0/Download/')) fail('本地文件不存在或超出 Download 目录');
        return bounded(real, 8388608, '请选择非空且不超过 8 MiB 的 YAML 文件');
    }
    try {
        put(D + '/source.curl', 'url = "' + path + '"\n');
        if (!runtime('download')) fail('订阅下载失败，请检查地址、TLS、网络及文件大小', 502);
        const headers = readOptional(D + '/response.headers');
        p.quota = subscriptionInfo(headers);
        if (p.auto_name) p.name = remoteProfileName(headers, path);
        return bounded(D + '/new.yaml', 8388608, '订阅为空或超过 8 MiB');
    } finally { os.remove(D + '/source.curl'); os.remove(D + '/new.yaml'); os.remove(D + '/response.headers'); }
}
function sandbox(req) {
    const input = D + '/transform.in', output = D + '/transform.out', errors = D + '/transform.log';
    try {
        put(input, JSON.stringify(req));
        if (!run('runtime', 'transform', input, output, errors)) {
            const detail = read(errors, '').split('\n')[0].slice(0, 200);
            fail('覆写失败：' + (detail || '运行超时、内存不足或隔离环境不可用'));
        }
        const json = bounded(output, 16777216, '覆写结果为空或超过 16 MiB');
        try { return JSON.parse(json); } catch (_) { fail('脚本输出不是合法对象，请勿向标准输出写入内容'); }
    } finally { os.remove(input); os.remove(output); }
}
function checkedConfig(result, prefs = exists(BASIC) ? loadBasic() : null) {
    const config = configWithBasic(result, prefs);
    const encoded = toYaml(config);
    try {
        put(D + '/candidate.yaml', encoded);
        if (!runtime('verify')) fail('Mihomo 配置校验失败，原配置未改动。详见 data/check.log');
    } finally { os.remove(D + '/candidate.yaml'); }
    return {encoded, count:config.proxies.length};
}
function rebuild(db, p, options) {
    const script = options.script ?? read(SCRIPT);
    const yaml = options.pull ? fetchProfile(p) : read(cache(p));
    if (options.scheduled && yaml === readOptional(cache(p))) {
        recordSuccess(p);
        put(DB, JSON.stringify(db));
        return {message:'订阅内容未变化'};
    }
    const {encoded,count} = checkedConfig(sandbox({script, yaml, name:p.name}));
    const changes = [];
    if (options.pull) {
        changes.push([cache(p), yaml]);
        recordSuccess(p);
    }
    p.node_count = count;
    if (options.activate) db.active_id = p.id;
    const live = db.active_id === p.id;
    changes.push([DB, JSON.stringify(db)]);
    if (options.script !== undefined) changes.push([SCRIPT, script]);
    if (live) changes.push([A, encoded]);
    const wasRunning = live && runtime('running');
    commit(changes, () => {
        if (live && !runtime('reload')) fail('内核未接受配置，已回退。请检查 data/core.log 与 data/cgi.log', 502);
    }, () => {
        if (wasRunning && !runtime('reload')) {
            firewall('disable');
            put(D + '/warning', '旧配置恢复后内核仍未就绪，已撤销接管，请重新启动内核。');
        }
    });
    // A firewall failure must not prevent fixing a profile from the loopback UI.
    if (live && !runtime('network')) return { message: '配置已生效，但 TUN 接管未开启，请查看连接与设置' };
    return { message: options.message || (options.script !== undefined ? '脚本已保存，当前订阅已重载' : (live ? '已应用 ' : '已更新 ') + p.name) };
}
function settings(body, db) {
    const enabled = !exists(D + '/tproxy.off');
    if (typeof body.enabled !== 'boolean') fail('enabled 应为布尔值');
    if (body.enabled && !current(db)) fail('请先激活一份订阅');
    if (body.enabled) os.remove(D + '/tproxy.off'); else put(D + '/tproxy.off', 'off\n');
    if (!runtime('network')) {
        if (enabled) os.remove(D + '/tproxy.off'); else put(D + '/tproxy.off', 'off\n');
        fail('TUN 接管切换失败，详见 data/firewall.log', 500);
    }
    return {};
}
function localAddressView() {
    const path = D + '/local-address.' + requestId;
    try {
        if (!runtimeTo('local-address', path)) return { ipv4:'', ipv6:'' };
        const parts = read(path, '').split(/\r?\n/);
        const valid = value => /^(?:[0-9a-fA-F:.]+|未连接)$/.test(value || '') && value.length <= 45 ? value : '';
        return { ipv4:valid(parts[0]) || '未连接', ipv6:valid(parts[1]) };
    } finally { os.remove(path); }
}
function appMetadata(apps, icons) {
    const suffix = icons ? 'icons' : 'labels';
    const input = D + '/appmeta.' + requestId + '.' + suffix + '.in';
    const output = D + '/appmeta.' + requestId + '.' + suffix + '.out';
    const err = D + '/appmeta.' + requestId + '.' + suffix + '.err';
    try {
        put(input, JSON.stringify({icons:!!icons, apps}));
        if (!run('runtime', 'app-meta', input, output, err)) return null;
        let data;
        try { data = JSON.parse(bounded(output, icons ? 2097152 : 4194304, '应用元数据响应无效')); }
        catch (_) { return null; }
        return Array.isArray(data.apps) ? data.apps : null;
    } finally { os.remove(input); os.remove(output); os.remove(err); }
}
function appRows() {
    const input = D + '/apps.input.' + requestId;
    const tmp = D + '/apps.list.' + requestId;
    const err = D + '/apps.error.' + requestId;
    try {
        put(input, '');
        const ok = run('tun', 'apps', input, tmp, err);
        const rows = [];
        let uidOnly = false, needsLabels = false;
        if (ok && exists(tmp)) {
            for (const line of read(tmp, '').split(/\r?\n/)) {
                if (line === '@uid-only') { uidOnly = true; continue; }
                const parts = line.split('\t');
                if (parts.length < 4 || parts.length > 5 || !/^\d+$/.test(parts[0]) || !/^[01]$/.test(parts[2]) || !/^\d+$/.test(parts[3])) continue;
                if (!parts[4]) needsLabels = true;
                rows.push({ uid:Number(parts[0]), package:parts[1], label:parts[4] || parts[1].split('.').pop(), system:parts[2] === '1', user:Number(parts[3]) });
            }
        }
        let warning = readOptional(err).trim().slice(0, 220);
        if (!rows.length && !warning) warning = '应用列表读取失败，请刷新或手动填写 UID';
        if (needsLabels && rows.length && rows.length <= 2048) {
            const metadata = appMetadata(rows.map(row => ({package:row.package, user:row.user})), false);
            if (metadata) {
                const labels = new Map(metadata.map(row => [String(row.user) + '\0' + String(row.package), row.label]));
                for (const row of rows) row.label = labels.get(String(row.user) + '\0' + row.package) || row.label;
            } else {
                warning = [warning, '系统应用名称读取不可用，显示包名简称'].filter(Boolean).join('；');
            }
        } else if (needsLabels && rows.length > 2048) {
            warning = [warning, '应用数量较多，暂用包名简称显示'].filter(Boolean).join('；');
        }
        return {apps:rows, warning, uid_only:uidOnly};
    } finally { os.remove(input); os.remove(tmp); os.remove(err); }
}
function appIconsAction(body) {
    if (!Array.isArray(body.apps) || body.apps.length > 40) fail('图标查询数量无效');
    const apps = [], seen = new Set();
    for (const item of body.apps) {
        const pkg = item && typeof item.package === 'string' ? item.package : '';
        const user = Number(item && item.user);
        if (!/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*$/.test(pkg) || pkg.length > 255 ||
            !Number.isInteger(user) || user < 0 || user > 21474) fail('应用图标查询参数无效');
        const key = user + '\0' + pkg;
        if (!seen.has(key)) { seen.add(key); apps.push({package:pkg, user}); }
    }
    const metadata = appMetadata(apps, true);
    if (!metadata) fail('Android 应用图标暂不可用，请稍后重试', 503);
    const icons = metadata.filter(row => row && typeof row.package === 'string' && typeof row.icon === 'string' && row.icon.length <= 44000)
        .map(row => ({package:row.package, user:Number(row.user), icon:row.icon}));
    return {icons, available:icons.length > 0};
}
function parseRequest() {
    const query = Object.create(null);
    for (const part of (std.getenv('QUERY_STRING') || '').split('&')) {
        const i = part.indexOf('=');
        if (i > 0) query[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1));
    }
    const post = std.getenv('REQUEST_METHOD') === 'POST';
    let body = {};
    if (post) {
        const length = Number(std.getenv('CONTENT_LENGTH'));
        const max = query.action === 'restore' || query.action === 'webdav-upload' ? MAX_WEBDAV + 1048576 :
            query.action === 'profile-upload' ? 20 * 1048576 : 2097152;
        if (!Number.isInteger(length) || length < 2 || length > max) fail('请求长度无效');
        try { body = JSON.parse(std.in.readAsString(length)); } catch (_) { fail('JSON 请求格式错误'); }
    }
    if (!body || Array.isArray(body) || typeof body !== 'object') fail('请求体应为 JSON 对象');
    // GET compatibility for native clients. Never accept a password in the URL.
    const supplied = post ? body.key : std.getenv('HTTP_X_MFW_KEY');
    const expected = key();
    if (!expected || typeof supplied !== 'string' || expected !== supplied) fail('管理密钥错误', 401);
    return { op: query.action, body, id: body.id || query.id, post };
}
function cgi() {
    const { op, body, id, post } = parseRequest();
    if (op === 'apps-list' && post) return { ...routingSettings(), ...appRows() };
    if (op === 'apps-icons' && post) return appIconsAction(body);
    if (op === 'public-ip' && post) return publicIpAction();
    if (op === 'outbound-check' && post) return outboundCheck();
    if (op === 'device-traffic' && post) return deviceTraffic(false);
    if (exists(JOURNAL)) fail('上一次操作意外中断，请重启以恢复配置', 503);
    const db = loadDB();
    if (post && op === 'basic') return basicAction(body, db);
    if (op === 'list') {
        const running = runtime('running');
        return { ...db, delay_timeout:inspectBasic().settings.delayTimeout, tun_ready:running && runtime('tun-ready'), profiles: db.profiles.map(profileView), usage:usageView(), routing:routingSettings(), local_ip:localAddressView(), running, uptime: running ? Math.max(0, now() - Number(read(D + '/started', now()))) : 0,
            enabled: !exists(D + '/tproxy.off'), tun: running && exists(D + '/tun.state') && runtime('tun-ready'),
            warning: read(D + '/warning', '').trim() };
    }
    if (op === 'usage') return usageView();
    if (op === 'geo') return geoAction(body);
    if (op === 'core-info') return coreInfoAction();
    if (post && op === 'core-update') return coreUpdateAction(body);
    if (post && op === 'webdav-upload') return webdavRequest(body, false);
    if (post && op === 'webdav-download') return webdavRequest(body, true);
    if (op === 'apps') return appsAction(body);
    if (op === 'bypass') {
        const routing = routingSettings();
        if (!Object.hasOwn(body,'bypass')) return {bypass:routing.entries, mode:routing.mode};
        if (routing.mode === 'only') fail('请使用应用分流页修改仅代理名单');
        return appsAction({mode:'bypass', entries:body.bypass});
    }
    if (post && op === 'backup') return backupAction(db, body.active_only === true);
    if (post && op === 'restore') return restoreAction(db, body);
    if (post && op === 'profile-edit') return editProfileAction(id, body, db);
    if (post && op === 'profile-settings') {
        const p = db.profiles.find(v => v.id === id);
        if (!p) fail('订阅不存在', 404);
        if (typeof body.auto_update !== 'boolean') fail('自动更新参数无效');
        p.auto_update = body.auto_update;
        p.update_interval = interval(body.update_interval);
        if (!p.added_at) p.added_at = now();
        delete p.update_error; delete p.retry_at; delete p.failures;
        put(DB, JSON.stringify(db));
        return {message:p.auto_update ? '已开启自动更新' : '已关闭自动更新'};
    }
    if (op === 'script') {
        if (!Object.hasOwn(body, 'script')) return { script: read(SCRIPT) };
        if (typeof body.script !== 'string' || !body.script.trim() || body.script.length > 524288) fail('请输入有效脚本，最多 524288 个字符');
        if (current(db)) return rebuild(db, current(db), { script: body.script });
        sandbox({ script: body.script, syntaxOnly: true });
        put(SCRIPT, body.script);
        return { message: '脚本已保存，激活订阅时执行' };
    }
    if (op === 'delete' || op === 'refresh' || op === 'activate') {
        const p = db.profiles.find(v => v.id === id);
        if (!p) fail('订阅不存在', 404);
        if (op === 'delete') {
            if (id === db.active_id) fail('请先切换到另一份订阅', 409);
            db.profiles = db.profiles.filter(v => v.id !== id);
            put(DB, JSON.stringify(db));
            os.remove(cache(p));
            return {};
        }
        // Activation uses the last verified cache. An explicit refresh replaces it.
        return rebuild(db, p, { pull: op === 'refresh' || !exists(cache(p)), activate: op === 'activate' });
    }
    if (!post) fail('该操作需要 POST', 405);
    if (op === 'add') return addProfileAction(body, db);
    if (post && op === 'profile-upload') return profileUploadAction(id, body, db);
    if (op === 'tun' || op === 'tproxy') return settings(body, db);
    if (op === 'reload' && current(db)) return rebuild(db, current(db), {});
    if (op === 'restart' || op === 'reload') {
        if (!runtime(op)) fail('内核操作失败，详见 data/core.log', 502);
        return {};
    }
    fail('未知操作', 404);
}
function editProfileAction(id, body, db) {
    const p = db.profiles.find(v => v.id === id);
    if (!p) fail('订阅不存在', 404);
    const name = validName(body.name);
    const type = body.type;
    const normalized = source(type, body.uri);
    if (typeof body.auto_update !== 'boolean') fail('自动更新参数无效');
    const contentChanged = p.name !== name || p.type !== type || p.uri !== normalized || body.uploaded === true;
    if (p.name !== name || p.type !== type) p.auto_name = false;
    if (!contentChanged && exists(cache(p))) {
        p.auto_update = body.auto_update;
        p.update_interval = interval(body.update_interval);
        if (!p.added_at) p.added_at = now();
        delete p.update_error; delete p.retry_at; delete p.failures;
        put(DB, JSON.stringify(db));
        return {message:'订阅信息已更新'};
    }
    const pull = body.uploaded === true || p.type !== type || p.uri !== normalized || !exists(cache(p));
    p.name = name;
    p.type = type;
    p.uri = normalized;
    p.auto_update = body.auto_update;
    p.update_interval = interval(body.update_interval);
    delete p.update_error; delete p.retry_at; delete p.failures;
    return rebuild(db, p, {pull, message:'订阅信息已更新，来源已校验'});
}
function addProfileAction(body, db) {
    const { type, uri } = body;
    const normalized = source(type, uri);
    const autoName = type === 'http' && (typeof body.name !== 'string' || !body.name.trim());
    const name = autoName ? remoteProfileName('', normalized) : validName(body.name);
    let serial = Date.now();
    while (db.profiles.some(v => v.id === 'p' + serial)) serial++;
    const item = { id:'p' + serial, name, type, uri:normalized, node_count:0, updated_at:0, added_at:now(),
        auto_name:autoName,
        auto_update:body.auto_update === undefined ? type === 'http' : body.auto_update === true,
        update_interval:interval(body.update_interval ?? 86400) };
    db.profiles.push(item);
    return rebuild(db, item, {pull:true, message:autoName ? '远程订阅已识别名称、下载并校验后添加' : '订阅已下载并校验后添加'});
}
function profileUploadAction(id, body, db) {
    if (typeof body.content !== 'string' || !body.content.length || body.content.length > 8388608 || body.content.includes(String.fromCharCode(0))) {
        fail('本地 YAML 文件为空、过大或包含 NUL 字符');
    }
    const uri = source('file', 'picker:' + String(body.filename || ''));
    const filename = uri.slice(7);
    const autoName = typeof body.name !== 'string' || !body.name.trim();
    const name = autoName ? validName(filename.replace(/\.ya?ml$/i, '').slice(0,100) || '本地订阅') : validName(body.name);
    put(D + '/upload-profile.tmp', body.content);
    try {
        const fields = {name, type:'file', uri, auto_update:false, update_interval:86400, uploaded:true};
        return id ? editProfileAction(id, fields, db) : addProfileAction(fields, db);
    } finally { os.remove(D + '/upload-profile.tmp'); }
}
// Only migrate the exact block emitted by the stock v1.2.6 template. Never parse
// untrusted subscription YAML in the privileged process or rerun scripts at boot.
function migrateDefaultSniffer(yaml) {
    yamlLib();
    const sniffer = defaultSniffer();
    const old = {enable:true, 'parse-pure-ip':true, 'override-destination':false, sniff:sniffer.sniff};
    const before = toYaml({sniffer:old});
    const start = yaml.indexOf('\n' + before);
    if (start < 0 || /^[ \t]/.test(yaml.slice(start + before.length + 1))) return yaml;
    return yaml.slice(0,start+1) + toYaml({sniffer}) + yaml.slice(start+1+before.length);
}
function migrateDefaultDns(yaml) {
    if (exists(BASIC)) {
        try {
            const saved = JSON.parse(read(BASIC));
            if (Object.hasOwn(saved,'respectRules')) return yaml;
        } catch (_) { return yaml; }
    }
    const lines = yaml.split('\n');
    const start = lines.findIndex(line => line === 'dns:');
    if (start < 0) return yaml;
    let end = start + 1;
    while (end < lines.length && (!lines[end].trim() || /^[ \t]/.test(lines[end]) || /^#/.test(lines[end]))) end++;
    const block = lines.slice(start,end);
    const respect = block.findIndex(line => line === '  respect-rules: false');
    const h3 = block.findIndex(line => line === '  prefer-h3: true');
    const proxyDns = block.findIndex(line => line === '  proxy-server-nameserver:');
    if (respect < 0 || h3 < 0 || proxyDns < 0) return yaml;
    let dnsEnd = proxyDns + 1;
    while (dnsEnd < block.length && /^    - /.test(block[dnsEnd])) dnsEnd++;
    const oldProxyDns = block.slice(proxyDns + 1,dnsEnd).map(line => line.slice(6).replace(/^['"]|['"]$/g,''));
    const expectedProxyDns = ['https://dns.alidns.com/dns-query','https://doh.pub/dns-query','https://doh.360.cn/dns-query',
        'https://1.1.1.1/dns-query','https://1.0.0.1/dns-query','https://208.67.222.222/dns-query',
        'https://208.67.220.220/dns-query','https://doh.apad.pro/dns-query','https://dns.adguard.com/dns-query'];
    if (JSON.stringify(oldProxyDns) !== JSON.stringify(expectedProxyDns)) return yaml;
    block[respect] = '  respect-rules: true';
    block[h3] = '  prefer-h3: false';
    block.splice(proxyDns,dnsEnd-proxyDns,'  proxy-server-nameserver:','    - 223.5.5.5','    - 119.29.29.29');
    lines.splice(start,end-start,...block);
    return lines.join('\n');
}
function tunConfigReady(yaml) {
    const match = /(?:^|\n)tun:\s*\n([\s\S]*?)(?=\n[^\s]|\s*$)/.exec(yaml);
    if (!match) return false;
    const block = match[1];
    return /(?:^|\n)  enable: true(?:\r?\n|$)/.test(block) &&
        /(?:^|\n)  device: mfw-tun(?:\r?\n|$)/.test(block) &&
        /(?:^|\n)  stack: gvisor(?:\r?\n|$)/.test(block) &&
        /(?:^|\n)  ['"]?auto-route['"]?: false(?:\r?\n|$)/.test(block) &&
        /(?:^|\n)  ['"]?auto-redirect['"]?: false(?:\r?\n|$)/.test(block) &&
        /(?:^|\n)  ['"]?dns-mode['"]?: disabled(?:\r?\n|$)/.test(block) &&
        block.includes('any:53') && block.includes('tcp://any:53');
}
function needsTunMigration(yaml) {
    return !tunConfigReady(yaml) || /(?:^|\n)(?:['"]?(?:tproxy-port|redir-port|transproxy-port)['"]?\s*:)|type:\s*['"]?tproxy\b|mfw-ipv6/i.test(yaml);
}
function rebuildActiveForTun(db) {
    const profile = current(db);
    if (!profile || !exists(SCRIPT) || !exists(cache(profile))) {
        return {warning:'旧活动配置缺少可重建的订阅缓存或覆写脚本，未自动改写。请在面板重新激活订阅。'};
    }
    try {
        const result = sandbox({script:read(SCRIPT), yaml:bounded(cache(profile), 8388608, '活动订阅缓存为空或超过 8 MiB'), name:profile.name});
        const checked = checkedConfig(result, exists(BASIC) ? loadBasic() : null);
        return {yaml:checked.encoded, count:checked.count};
    } catch (error) {
        return {warning:'旧活动配置未能安全迁移为 TUN-only：' + String(error.message || error).slice(0, 180)};
    }
}
function main() {
    switch (action) {
        case 'init': {
            if (exists(JOURNAL)) finishTransaction(true);
            if (!exists(DB)) put(DB, JSON.stringify({ active_id: '', profiles: [] }));
            const db = loadDB();
            if (!exists(A) || !current(db)) {
                const initial = configWithBasic(null, exists(BASIC) ? inspectBasic().settings : null);
                put(A, toYaml(initial));
            } else {
                const previous = read(A);
                let migrated = previous;
                let tunMigrationFailed = false;
                const warnings = [];
                if (needsTunMigration(migrated)) {
                    const tun = rebuildActiveForTun(db);
                    if (tun.yaml) {
                        migrated = tun.yaml;
                        const profile = current(db);
                        if (profile && Number.isInteger(tun.count)) profile.node_count = tun.count;
                        put(DB, JSON.stringify(db));
                    } else if (tun.warning) {
                        tunMigrationFailed = true;
                        warnings.push(tun.warning);
                    }
                }
                if (!tunMigrationFailed && exists(D + '/upgrade-sniffer')) migrated = migrateDefaultSniffer(migrated);
                if (!tunMigrationFailed && exists(D + '/upgrade-dns')) migrated = migrateDefaultDns(migrated);
                if (migrated !== previous) put(A,migrated);
                if (warnings.length) put(D + '/warning', warnings.join('；'));
                else if (migrated === previous && (exists(D + '/upgrade-sniffer') || exists(D + '/upgrade-dns'))) {
                    put(D + '/warning','未识别可安全迁移的旧默认配置，未自动改变 DNS/嗅探规则。请到“工具 → 基本配置”检查 DNS 遵循规则与按域名路由后保存应用。');
                }
            }
            os.remove(D + '/upgrade-sniffer');
            os.remove(D + '/upgrade-dns');
            sampleDevice();
            break;
        }
        case 'sample': if (!exists(JOURNAL)) { sampleDevice(); sampleUsage(); } break;
        case 'scheduled': autoRefresh(); break;
        case 'active': std.exit(current(loadDB()) ? 0 : 1); break;
        case 'tun-config-ready': {
            const config = read(A, '');
            if (!config || needsTunMigration(config)) fail('活动配置不是有效的 TUN-only 配置；请检查 data/warning 并重新激活订阅', 503);
            break;
        }
        case 'name': print(current(loadDB())?.name || '未激活'); break;
        case 'cgi': print(JSON.stringify({ ok: true, ...cgi() })); break;
        default: fail('未知命令');
    }
}
std.loadScript(S + '/features.js');
std.loadScript(S + '/basic.js');
try { main(); } catch (e) {
    if (action === 'cgi') {
        const code = Number.isInteger(e.code) ? e.code : 500;
        if (code === 500) std.err.puts(String(e) + '\n' + e.stack + '\n');
        print(JSON.stringify({ ok: false, code, error: String(e.message || e).slice(0, 350) }));
    } else { std.err.puts(String(e) + '\n'); std.exit(1); }
}
