// QuickJS helpers loaded by manager.js. All mutating calls hold data/control.lock.
'use strict';
function interval(value) {
    if (!Number.isInteger(value) || value < 3600 || value > 604800) fail('更新周期必须在 1 小时到 7 天之间');
    return value;
}
function validName(name) {
    if (typeof name !== 'string' || !name.trim() || name.length > 100 || /[\x00-\x1f\x7f]/.test(name)) fail('订阅名应为 1–100 个字符');
    return name.trim();
}
function nextUpdate(p) {
    if (!p.auto_update) return 0;
    if (p.retry_at) return p.retry_at;
    return (p.updated_at || p.added_at || 0) + p.update_interval;
}
function subscriptionInfo(headers) {
    // A redirect can have a different account or no quota at all. Only use the final response.
    const block = headers.trim().split(/\r?\n\r?\n/).pop();
    const match = /^subscription-userinfo\s*:\s*([^\r\n]+)/im.exec(block);
    if (!match) return null;
    const fields = {};
    for (const entry of match[1].split(';')) {
        const pair = /^\s*(upload|download|total|expire)\s*=\s*(\d+)\s*$/i.exec(entry);
        if (pair && Number.isSafeInteger(+pair[2])) fields[pair[1].toLowerCase()] = +pair[2];
    }
    return Object.keys(fields).length ? fields : null;
}
function recordSuccess(p) {
    p.updated_at = now();
    delete p.retry_at; delete p.update_error; delete p.failures;
}
function autoRefresh() {
    if (exists(JOURNAL)) return;
    const db = loadDB();
    const due = db.profiles.filter(p => p.auto_update && nextUpdate(p) <= now()).sort((a,b) => nextUpdate(a) - nextUpdate(b));
    if (!due.length) return;
    const p = due[0];
    try {
        rebuild(db, p, {pull: true, scheduled: true});
    } catch (e) {
        // Never write a partially mutated object back after an unsuccessful transaction.
        if (exists(JOURNAL)) throw e;
        const saved = loadDB();
        const failed = saved.profiles.find(v => v.id === p.id);
        if (failed) {
            failed.failures = Math.min(6, (failed.failures || 0) + 1);
            failed.retry_at = now() + Math.min(3600, 300 * 2 ** (failed.failures - 1));
            failed.update_error = e.code === 502 ? '下载或重载失败' : '读取或校验失败';
            put(DB, JSON.stringify(saved));
        }
    }
    if (due.length > 1) std.exit(10); // release the lock between profiles
}

function currentDay() {
    const value = std.getenv('MFW_DAY') || '';
    return /^\d{4}-\d\d-\d\d$/.test(value) ? value : new Date().toISOString().slice(0, 10);
}
function readTotals(path = TRAFFIC, archive = true) {
    if (!exists(path)) return {days:{}};
    try {
        const data = JSON.parse(read(path));
        const valid = n => Number.isSafeInteger(n) && n >= 0;
        if (data?.days && typeof data.days === 'object' && !Array.isArray(data.days) &&
            valid(data.up) && valid(data.down) && Object.entries(data.days).every(([date, row]) =>
                /^\d{4}-\d\d-\d\d$/.test(date) && valid(row?.up) && valid(row?.down))) return data;
    } catch (_) { /* Malformed history must not prevent unlocking the control panel. */ }
    if (archive && os.rename(path, path + '.invalid-' + now()) === 0) std.err.puts('Invalid traffic history archived; restarting counters\n');
    return {days:{}};
}
function updateTotals(data, day, session, up, down) {
    if (![up,down].every(n => Number.isSafeInteger(n) && n >= 0)) fail('流量快照无效');
    const row = data.days[day] || {up:0,down:0};
    const same = data.session === session;
    row.up += same && up >= data.up ? up - data.up : up;
    row.down += same && down >= data.down ? down - data.down : down;
    data.days[day] = row;
    for (const old of Object.keys(data.days).sort().slice(0,-35)) delete data.days[old];
    return Object.assign(data, {session, up, down, updated_at:now()});
}
function coreSession() {
    return read(D + '/started','').trim() + ':' + read(D + '/core.pid','').trim();
}
function sampleUsage() {
    const file = D + '/counters.tmp';
    try {
        if (!runtimeTo('counters', file) || !exists(file)) throw Error('内核流量接口不可用');
        const counters = JSON.parse(read(file));
        const pair = {upTotal:counters.uploadTotal, downTotal:counters.downloadTotal};
        const data = readTotals();
        const session = coreSession();
        if (data.session === session && data.up === pair.upTotal && data.down === pair.downTotal && data.days[currentDay()]) return;
        put(TRAFFIC, JSON.stringify(updateTotals(data, currentDay(), session, pair.upTotal, pair.downTotal)));
    } catch (_) { std.err.puts('Traffic sample skipped; previous counters retained\n'); }
    finally { os.remove(file); }
}
function outboundCheck() {
    const file = D + '/outbound-check.' + requestId;
    const tun = exists(D + '/tun.state') && runtime('tun-ready');
    const routing = routingSettings();
    const empty = routing.mode === 'only' && !routing.entries.length;
    try {
        if (!runtimeTo('test-outbound', file)) fail('内核未运行或本机混合端口不可用',503);
        const match = /^(\d{3}) (\d{1,3})$/.exec(read(file,'').trim());
        if (!match) fail('未收到完整的出口检测结果',502);
        const status = +match[1], code = +match[2];
        const errors = {5:'本机代理解析失败',6:'测试域名解析失败',7:'无法连接本机混合端口',28:'等待出口响应超时',35:'TLS 握手失败',56:'代理隧道建立失败或连接中断',60:'TLS 证书验证失败',63:'测试响应超过限制'};
        const reachable = !code && status === 204;
        const result = reachable ? 'HTTP 204：当前配置出站可达' : code ? (errors[code] || '连接失败') + '（curl ' + code + '）' : '测试站返回 HTTP ' + status;
        return {tun, empty, reachable, result, mode:routing.mode, entryCount:routing.entries.length};
    } finally { os.remove(file); }
}
function publicIpAction() {
    const output = D + '/public-ip.' + requestId + '.out';
    const err = D + '/public-ip.' + requestId + '.err';
    try {
        std.loadScript(S + '/geo.js');
        if (!runtimeTo('public-ip-proxy', output, err)) fail('当前 Mihomo 出站无法查询公网 IP', 502);
        const ip = read(output, '').trim();
        if (!/^[\da-fA-F:.]{3,45}$/.test(ip)) fail('当前 Mihomo 出站未返回有效 IP', 502);
        const place = mfwGeo(ip, D + '/Location.mmdb');
        if (place.kind !== 'public') fail('当前 Mihomo 出站返回的不是公网 IP', 502);
        return {ip, route:'proxy', source:'当前规则出站', country:place.country, region:place.region,
            country_code:/^[A-Z]{2}$/.test(place.code) ? place.code : ''};
    } finally { os.remove(output); os.remove(err); }
}
const DEVICE_IFACE = /^(?:wlan|swlan|eth|rmnet_data|rmnet|ccmni|pdp|wwan)\d+$/;
function interfaceCounters(lines) {
    const counters = {};
    for (const line of lines) {
        const match = /^\s*([^:]+):\s*(.*)$/.exec(line);
        if (!match || !DEVICE_IFACE.test(match[1])) continue;
        const fields = match[2].split(/\s+/);
        const down = Number(fields[0]), up = Number(fields[8]);
        if (fields.length >= 16 && [down,up].every(n => Number.isSafeInteger(n) && n >= 0)) counters[match[1]] = {up,down};
    }
    return counters;
}
function kernelLines(path) {
    // procfs and sysfs entries can report size 0 even when data is available.
    const file = std.open(path, 'r');
    if (!file) return [];
    const lines = [];
    try {
        let line;
        while (lines.length < 512 && (line = file.getline()) !== null) lines.push(line);
    } finally { file.close(); }
    return lines;
}
function readInterfaces() {
    const counters = interfaceCounters(kernelLines('/proc/net/dev'));
    if (Object.keys(counters).length) return counters;
    const [names] = os.readdir('/sys/class/net');
    for (const name of names || []) {
        if (!DEVICE_IFACE.test(name)) continue;
        const dir = '/sys/class/net/' + name + '/statistics/';
        const up = Number(kernelLines(dir + 'tx_bytes')[0]), down = Number(kernelLines(dir + 'rx_bytes')[0]);
        if ([up,down].every(n => Number.isSafeInteger(n) && n >= 0)) counters[name] = {up,down};
    }
    return counters;
}
function projectDevice(data, day, boot, interfaces) {
    const same = boot === data.session;
    const previous = same ? data.interfaces || {} : {};
    let up = same ? data.up : 0, down = same ? data.down : 0;
    // A disappearing Wi-Fi interface must not reset the cellular baseline (or vice versa).
    for (const [name, row] of Object.entries(interfaces)) {
        const last = previous[name];
        const delta = key => last && row[key] >= last[key] ? row[key] - last[key] : row[key];
        up += delta('up'); down += delta('down');
    }
    data.interfaces = {...previous, ...interfaces};
    return updateTotals(data, day, boot, up, down);
}
function deviceTraffic(persist) {
    const boot = kernelLines('/proc/sys/kernel/random/boot_id')[0];
    const interfaces = readInterfaces();
    if (!boot || !Object.keys(interfaces).length) fail('设备网卡计数暂不可用', 503);
    const day = currentDay();
    const data = projectDevice(readTotals(DEVICE_TRAFFIC, persist), day, boot, interfaces);
    // The worker owns writes. Foreground requests only project deltas from its snapshot.
    if (persist) put(DEVICE_TRAFFIC, JSON.stringify(data));
    return {uploadTotal:data.up, downloadTotal:data.down, usage:periodTotals(data, day)};
}
function sampleDevice() {
    try { deviceTraffic(true); }
    catch (_) { /* The system may not have created a network interface yet. */ }
}
function periodTotals(data, day) {
    const month = day.slice(0,7);
    const today = data.days[day] || {up:0, down:0};
    const monthly = {up:0, down:0};
    for (const [key, row] of Object.entries(data.days)) {
        if (key.startsWith(month)) { monthly.up += row.up; monthly.down += row.down; }
    }
    return {day, today, monthly, updated_at:data.updated_at || 0};
}
function usageView() {
    const data = readTotals();
    const same = data.session === coreSession();
    return {...periodTotals(data, currentDay()), baseline:{up:same ? data.up : 0, down:same ? data.down : 0}};
}

function validateApps(mode, entries) {
    if (!['only','bypass'].includes(mode) || !Array.isArray(entries) || entries.length > 512) fail('应用分流模式或名单无效，最多 512 项');
    for (const s of entries) {
        if (typeof s !== 'string' || s.length > 255 || !(/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*$/.test(s) || (/^\d{1,10}$/.test(s) && +s > 0 && +s <= 2147483647))) fail('请输入应用包名或有效数字 UID（不含 root）');
    }
    const value = [...new Set(entries)].join('\n');
    return [[BYPASS, value ? value + '\n' : ''], [APPS_MODE, mode + '\n']];
}
function routingSettings() {
    return {mode:appsMode(), entries:read(BYPASS, '').split(/\r?\n/).filter(Boolean)};
}
function appsAction(body) {
    if (!Object.hasOwn(body,'entries')) return {...routingSettings(), ...appRows()};
    const changes = validateApps(body.mode, body.entries);
    const checkLog = D + '/apps-check.' + requestId + '.log';
    let networkRestored = true, attemptedSwitch = false;
    try {
        commit(changes, () => {
            if (!run('tun', 'check', null, null, checkLog)) {
                const detail = readOptional(checkLog).trim().split(/\r?\n/).slice(-3).join(' ').replace(/\s+/g, ' ').slice(0, 240);
                fail('应用名单校验失败，请检查包名和 UID' + (detail ? '：' + detail : ''));
            }
            attemptedSwitch = true;
            if (!runtime('network-checked')) fail('应用分流切换失败，已回退');
        }, () => {
            if (!attemptedSwitch) return;
            networkRestored = runtime('network');
            if (!networkRestored) {
                firewall('disable');
                put(D + '/warning', '应用分流配置已回滚，但网络规则恢复失败；已尝试撤销透明代理，请检查 data/firewall.log。');
            }
        });
    } catch (error) {
        if (!networkRestored) fail('应用分流配置已回滚，但网络恢复失败；已尝试撤销接管。原错误：' + error.message, 500);
        throw error;
    } finally { os.remove(checkLog); os.remove(D + '/uids.next'); }
    return {message:body.mode === 'only' ? '仅接管所选应用，其他应用直连' : '所选应用直连，其他应用按规则处理'};
}
function geoAction(body) {
    if (typeof body.ip !== 'string' || !body.ip.trim() || body.ip.length > 64) fail('请输入 IPv4 或 IPv6 地址');
    std.loadScript(S + '/geo.js');
    const place = mfwGeo(body.ip.trim(), D + '/Location.mmdb');
    if (place.kind === 'unknown') fail('IP 格式无效');
    if (place.code && !/^[A-Z]{2}$/.test(place.code)) {
        place.organization = place.organization || place.code;
        if (place.country.toUpperCase() === place.code) place.country = '';
        place.code = '';
    }
    return place;
}

// Only user settings and source YAML cross the local CGI. The Web Crypto key never does.
function backupAction(db, activeOnly) {
    const sources = {};
    let total = 0;
    const profiles = db.profiles.map(p => {
        const {id,name,type,uri,auto_update,update_interval,updated_at,node_count} = p;
        if ((!activeOnly || id === db.active_id) && exists(cache(p))) {
            total += os.stat(cache(p))[0].size;
            if (total > MAX_BACKUP) fail('备份太大，请选择仅包含当前订阅缓存');
            sources[id] = read(cache(p));
        }
        return {id,name,type,uri,auto_update,update_interval,updated_at,node_count};
    });
    if (db.active_id && !sources[db.active_id]) fail('当前订阅缺少缓存，请先刷新');
    const payload = {format:'mfw-settings/1', created_at:now(), profiles, active_id:db.active_id,
        script:read(SCRIPT), routing:routingSettings(), enabled:!exists(D + '/tproxy.off'), sources};
    if (exists(BASIC)) payload.basic = basicForBackup(loadBasic());
    // Match Web Crypto's UTF-8 byte limit, including escapes, without writing a plaintext temp file.
    const json = JSON.stringify(payload);
    let bytes = json.length;
    for (let i = 0; i < json.length && bytes <= MAX_BACKUP; ++i) {
        const code = json.charCodeAt(i);
        if (code < 0x80) continue;
        if (code >= 0xd800 && code <= 0xdbff) ++i;
        bytes += code < 0x800 ? 1 : 2;
    }
    if (bytes > MAX_BACKUP) fail('备份太大，请选择仅包含当前订阅缓存');
    return {payload};
}
function restoreAction(previous, body) {
    const v = body.payload;
    if (!v || v.format !== 'mfw-settings/1' || !Array.isArray(v.profiles) || !v.sources || typeof v.sources !== 'object' ||
        typeof v.script !== 'string' || !v.script.trim() || v.script.length > 524288 || !v.routing || typeof v.enabled !== 'boolean') fail('备份缺少必要字段');
    const ids = new Set(), cached = new Set();
    const route = body.keep_routing === true ? routingSettings() : v.routing;
    const changes = validateApps(route.mode, route.entries);
    const profiles = v.profiles.map(p => {
        if (!p || typeof p.id !== 'string' || !/^p\d{1,20}$/.test(p.id) || ids.has(p.id) || typeof p.auto_update !== 'boolean') fail('备份包含重复或无效的订阅');
        ids.add(p.id);
        source(p.type, p.uri);
        const item = {id:p.id, name:validName(p.name), type:p.type, uri:p.uri, added_at:now(),
            auto_update:p.auto_update, update_interval:interval(p.update_interval), updated_at:0, node_count:0};
        if (Object.hasOwn(v.sources, p.id)) {
            const yaml = v.sources[p.id];
            if (typeof yaml !== 'string' || !yaml.trim() || yaml.length > 8388608) fail('备份中的订阅缓存无效');
            cached.add(p.id); changes.push([cache(item), yaml]);
            if (Number.isSafeInteger(p.node_count) && p.node_count >= 0) item.node_count = p.node_count;
            if (Number.isSafeInteger(p.updated_at) && p.updated_at > 0) item.updated_at = Math.min(now(),p.updated_at);
        }
        return item;
    });
    if (typeof v.active_id !== 'string' || (v.active_id && !cached.has(v.active_id))) fail('激活订阅或其缓存缺失');
    const db = {profiles,active_id:v.active_id};
    const active = current(db);
    let result = null;
    if (active) result = sandbox({script:v.script, yaml:v.sources[active.id], name:active.name});
    else sandbox({script:v.script, syntaxOnly:true});
    const restoredBasic = Object.hasOwn(v,'basic') ? validateBasic(v.basic) : (exists(BASIC) ? loadBasic() : null);
    const prefs = restoredBasic && basicForBackup(restoredBasic);
    if (prefs) changes.push([BASIC, JSON.stringify(prefs)]);
    const {encoded, count} = checkedConfig(result, prefs);
    if (active) active.node_count = count;
    changes.push([DB, JSON.stringify(db)], [SCRIPT, v.script], [A, encoded], [D + '/tproxy.off', v.enabled ? null : 'off\n']);
    for (const p of previous.profiles) if (!cached.has(p.id) && exists(cache(p))) changes.push([cache(p), null]);
    const running = runtime('running');
    commit(changes, () => {
        if (!firewall('check')) fail('备份含本机不存在的应用，请先选择保留本机分流设置');
        if (running && !runtime('reload')) fail('恢复时内核拒绝配置，已回退');
        if (running && prefs && !portsApplied(prefs)) fail('恢复时混合端口未能正常监听，已回退',502);
        if ((running || !v.enabled || !active) && !runtime('network')) fail('分流规则恢复失败，已回退');
    }, () => {
        if (running && !runtime('reload')) { firewall('disable'); return; }
        if (running) runtime('network');
    });
    return {message:running ? '已恢复配置并重载内核' : '已恢复配置，启动内核后生效'};
}
