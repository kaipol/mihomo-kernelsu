// Trusted preferences are merged after the isolated profile transform.
'use strict';
const BASIC = D + '/basic.json';
const BASIC_DEFAULTS = Object.freeze({
    mixedPort:7890, hosts:'', ipv6:true, lan:false, lanAddress:'', lanClient:'',
    unifiedDelay:false, systemDns:false, findProcess:false, tcpConcurrent:false,
    geoLowMemory:true, sniff:true, overrideDestination:true, useSystemHosts:true, storeSelected:true,
    respectRules:true,
    mode:'rule', logLevel:'info', delayTimeout:5000, keepAlive:0
});
const BASIC_CHOICES = {
    mode:['rule','global','direct'], logLevel:['silent','error','warning','info','debug'],
    delayTimeout:[2000,3000,5000,8000,10000,15000], keepAlive:[0,15,30,60,120]
};
function parseHosts(text) {
    if (text.length > 16384 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) fail('Hosts 内容过长或含非法字符');
    if (!globalThis.mfwGeo && text.trim()) std.loadScript(S + '/geo.js');
    const hosts = Object.create(null);
    const address = s => /^[0-9a-fA-F:.]{2,45}$/.test(s) && mfwGeo(s, '').kind !== 'unknown';
    let count = 0;
    for (const [i, line] of text.split(/\r?\n/).entries()) {
        const value = line.split('#')[0].trim();
        if (!value) continue;
        if (++count > 128) fail('Hosts 最多 128 条');
        const parts = value.split(/\s+/);
        if (parts.length !== 2) fail('Hosts 第 ' + (i+1) + ' 行需要一个域名和一个 IP 地址');
        let [host, ip] = parts;
        if (address(host)) [host,ip] = [ip,host];
        host = host.toLowerCase();
        if (host.length > 253 || !/^(?:[+*]\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host) ||
            /^\d+(?:\.\d+)*$/.test(host) || !address(ip) || Object.hasOwn(hosts,host)) fail('Hosts 第 ' + (i+1) + ' 行域名重复或格式无效');
        hosts[host] = ip;
    }
    return hosts;
}
function privateV4(value) {
    return /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(value) && value.split('.').length === 4 &&
        value.split('.').every(s => /^(?:0|[1-9]\d{0,2})$/.test(s) && +s <= 255);
}
function validateBasic(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('基本配置格式无效');
    const prefs = {...BASIC_DEFAULTS};
    for (const [k,v] of Object.entries(value)) {
        if (!Object.hasOwn(prefs,k) || typeof v !== typeof prefs[k] || (Object.hasOwn(BASIC_CHOICES,k) && !BASIC_CHOICES[k].includes(v))) fail('基本配置包含未知选项或无效值');
        prefs[k] = v;
    }
    const port = prefs.mixedPort;
    if (!Number.isInteger(port) || port < 1024 || port > 49151 || [1053,7892,7893,9090,9091].includes(port)) fail('端口须为 1024–49151，不能占用 1053、7892、7893、9090 或 9091');
    const hosts = parseHosts(prefs.hosts);
    prefs.hosts = Object.entries(hosts).map(([name,ip]) => name + ' ' + ip).join('\n');
    if (prefs.lan) {
        if (!privateV4(prefs.lanAddress) || !privateV4(prefs.lanClient) || prefs.lanClient === prefs.lanAddress) fail('局域网共享需选择本机 Wi-Fi 地址并填写另一台设备的私有 IPv4');
    } else prefs.lanAddress = prefs.lanClient = '';
    return prefs;
}
function inspectBasic() {
    if (!exists(BASIC)) return {settings:{...BASIC_DEFAULTS}};
    try { return {settings:validateBasic(JSON.parse(read(BASIC)))}; }
    catch (_) {
        return {settings:{...BASIC_DEFAULTS}, warning:'基本配置文件无法读取，当前显示默认值。请检查后保存以修复。'};
    }
}
function loadBasic() {
    const result = inspectBasic();
    if (result.warning) fail(result.warning, 500);
    return result.settings;
}
function basicForBackup(prefs) {
    return {...prefs, lan:false, lanAddress:'', lanClient:''};
}
function configWithBasic(result, prefs) {
    yamlLib();
    const out = makeConfig(result, ROOT, key());
    // Before the first explicit save, keep any defaults supplied by an existing override.
    if (!prefs) return out;
    Object.assign(out, {
        'mixed-port':prefs.mixedPort, ipv6:prefs.ipv6, mode:prefs.mode, 'log-level':prefs.logLevel,
        'unified-delay':prefs.unifiedDelay, 'tcp-concurrent':prefs.tcpConcurrent,
        'find-process-mode':prefs.findProcess ? 'always' : 'strict',
        'geodata-loader':prefs.geoLowMemory ? 'memconservative' : 'standard',
        profile:{...out.profile,'store-selected':prefs.storeSelected}
    });
    if (prefs.keepAlive) out['keep-alive-interval'] = prefs.keepAlive;
    if (out.sniffer || result) out.sniffer = {...out.sniffer, enable:prefs.sniff, 'override-destination':prefs.overrideDestination};
    if (prefs.hosts) out.hosts = {...out.hosts, ...parseHosts(prefs.hosts)};
    if (out.dns || prefs.systemDns || prefs.hosts || prefs.respectRules) {
        const dns = out.dns = {...out.dns, enable:true, ipv6:prefs.ipv6, 'use-system-hosts':prefs.useSystemHosts,
            'respect-rules':prefs.respectRules, listen:'127.0.0.1:1053'};
        if (prefs.respectRules) {
            dns['prefer-h3'] = false;
            // Bootstrap proxy node hostnames over plain DNS to avoid a DNS/proxy dependency cycle.
            dns['proxy-server-nameserver'] = ['223.5.5.5','119.29.29.29'];
        }
        if (prefs.hosts) dns['use-hosts'] = true;
        if (prefs.systemDns) {
            dns.enable = true;
            const servers = Array.isArray(dns.nameserver) ? dns.nameserver : [];
            if (!servers.some(s => ['system','system://','dhcp://system'].includes(s))) dns.nameserver = [...servers, 'system'];
        }
    }
    // Keep the native TUN capture local. The optional Wi-Fi listener is separately allowlisted below.
    out['lan-allowed-ips'] = ['127.0.0.1/32','::1/128'];
    if (prefs.lan) {
        out['lan-allowed-ips'].push(prefs.lanClient + '/32');
        out.listeners = Array.isArray(out.listeners) ? out.listeners : [];
        out.listeners.push({name:'mfw-wifi', type:'mixed', listen:prefs.lanAddress, port:7892, udp:false});
    }
    return out;
}
function wifiAddresses() {
    const file = D + '/wifi-addresses.tmp';
    try {
        if (!runtimeTo('wifi-addresses',file)) return [];
        return [...new Set(read(file,'').trim().split(/\s+/).filter(privateV4))];
    } finally { os.remove(file); }
}
function portsApplied(prefs) {
    const file = D + '/basic-status.tmp';
    try {
        if (!runtimeTo('basic-status',file)) return false;
        const info = JSON.parse(read(file));
        if (info['mixed-port'] !== prefs.mixedPort || info['allow-lan'] !== false) return false;
        if (!prefs.lan) return true;
        if (!Array.isArray(info['lan-allowed-ips']) || !info['lan-allowed-ips'].includes(prefs.lanClient + '/32')) return false;
        const hex = prefs.lanAddress.split('.').reverse().map(n => (+n).toString(16).padStart(2,'0')).join('').toUpperCase();
        return kernelLines('/proc/net/tcp').some(line => {
            const fields = line.trim().split(/\s+/);
            return fields[1] === hex + ':1ED4' && fields[3] === '0A';
        });
    } catch (_) { return false; }
    finally { os.remove(file); }
}
function basicAction(body, db) {
    const {settings:previous, warning} = inspectBasic();
    if (!Object.hasOwn(body,'settings')) return {settings:previous, warning, defaults:BASIC_DEFAULTS, wifi:wifiAddresses()};
    if (Boolean(warning) !== (body.repair === true)) fail('基本配置文件状态已改变，请重新读取后再保存',409);
    if (body.expected && JSON.stringify(validateBasic(body.expected)) !== JSON.stringify(previous)) fail('设置已在其他页面更新，请重新读取后再保存',409);
    const prefs = validateBasic(body.settings);
    if (prefs.lan && (body.confirmLan !== true || !wifiAddresses().includes(prefs.lanAddress))) fail('请重新确认当前 Wi-Fi 地址和获准共享的设备');
    const active = current(db);
    if (active && !exists(cache(active))) fail('当前订阅缺少缓存，请先更新订阅');
    const result = active ? sandbox({script:read(SCRIPT), yaml:read(cache(active)), name:active.name}) : null;
    const {encoded} = checkedConfig(result,prefs);
    const running = runtime('running');
    let attempted = false;
    commit([[BASIC, JSON.stringify(prefs)], [A,encoded]], () => {
        if (!running) return;
        attempted = true;
        if (!runtime('reload')) fail('内核未接受基本配置，已回退',502);
        if (!portsApplied(prefs)) fail('端口未正常监听或被占用，已回退',502);
    }, () => {
        if (attempted && !runtime('reload')) {
            put(D + '/warning', '基本配置已回滚，但内核重载失败，请在备用管理页重启内核。');
            fail('已回滚文件，内核状态未确认，请检查 data/core.log',500);
        }
    });
    return {settings:prefs, message:running ? '基本配置已保存并重载' : '基本配置已保存，内核启动后生效'};
}
