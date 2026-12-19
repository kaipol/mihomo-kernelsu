// Run only in the disposable home created by smoke.py. Stub Android commands, not transactions.
'use strict';
if (scriptArgs[1] !== 'init' || !std.loadFile('test-fixture')) throw Error('Use tools/smoke.py');
std.loadScript('script/manager.js');
function check(value, label) { if (!value) throw Error(label); }
const same = (x,y) => JSON.stringify(x) === JSON.stringify(y);
let refuseReload = false, downloads = 0;
const ipCalls = [];
run = function(name, cmd, input, output) {
    if (name === 'runtime' && cmd === 'basic-status') {
        const cfg = jsyaml.load(read(A));
        put(output, JSON.stringify({'mixed-port':cfg['mixed-port'], 'allow-lan':cfg['allow-lan']})); return true;
    }
    if (name === 'runtime' && cmd === 'wifi-addresses') { put(output, '192.168.0.8\n'); return true; }
    if (name === 'runtime' && cmd === 'counters') {
        put(output, JSON.stringify({uploadTotal:130,downloadTotal:220})); return true;
    }
    if (name === 'runtime' && cmd === 'test-outbound') { put(output,'204 0\n'); return true; }
    if (name === 'runtime' && cmd === 'tun-ready') return true;
    if (name === 'runtime' && cmd.startsWith('public-ip-')) {
        ipCalls.push(cmd);
        if (cmd === 'public-ip-proxy') put(output, '9.9.9.9\n');
        else throw Error('Unexpected direct IP command: ' + cmd);
        return true;
    }
    if (cmd === 'download') { downloads++; return false; }
    if (cmd === 'reload' && refuseReload) { refuseReload = false; return false; }
    if (['running','network','verify','reload','check'].includes(cmd)) return true;
    throw Error('Unexpected runtime command: ' + cmd);
};
sandbox = req => req.syntaxOnly ? {valid:true} : {proxies:[{name:'Test',type:'http',server:'example.org',port:443}],rules:['MATCH,DIRECT']};
const base = loadDB();
for (const p of base.profiles) p.auto_update = false;
const chosen = base.profiles[0];
chosen.auto_update = true; chosen.updated_at = 1;
base.active_id = chosen.id;
put(DB, JSON.stringify(base)); put(cache(chosen), 'proxies: []');
const configBefore = read(A), scriptBefore = read(SCRIPT);
autoRefresh();
const after = loadDB();
check(downloads === 1 && after.profiles[0].retry_at > now() && read(A) === configBefore, 'scheduled failure isolation');
autoRefresh(); check(downloads === 1, 'backoff');
const payload = backupAction(after,false).payload;
check(!(JSON.stringify(payload).includes(key())), 'key included');
payload.profiles[0].name = 'Restored'; payload.routing = {mode:'only',entries:['10235']};
payload.enabled = false;
const before = read(DB);
refuseReload = true;
let error;
try { restoreAction(after, {payload}); } catch (e) { error=e; }
check(error && /内核拒绝/.test(error.message), 'missing reload failure: ' + String(error));
check(read(DB) === before, 'rollback: subscription index');
check(read(A) === configBefore, 'rollback: active YAML (before ' + configBefore.length + ', after ' + read(A).length + ')');
check(read(SCRIPT) === scriptBefore, 'rollback: original JS');
check(!exists(APPS_MODE), 'rollback: app mode');
check(!exists(JOURNAL), 'rollback: journal');
check(!exists(D+'/tproxy.off'), 'rollback: TPROXY status');
restoreAction(after, {payload});
check(current(loadDB()).name === 'Restored' && same(routingSettings(), payload.routing) && exists(D+'/tproxy.off'), 'restored selection, mode or flag');
check(read(A).includes(key()), 'local key not reinjected');
const previousFetch = fetchProfile;
const beforeBasic = read(A);
const changedBasic = {mixedPort:17880, hosts:'router.test 192.168.1.1\nexample.test 2400:3200::1', ipv6:false, unifiedDelay:true,
    systemDns:true, findProcess:true, tcpConcurrent:true, geoLowMemory:false, sniff:true, overrideDestination:true, respectRules:true, logLevel:'info', mode:'direct', delayTimeout:8000, storeSelected:false};
for (const invalid of [{mixedPort:9090},{mixedPort:7893},{mixedPort:'1080'},{hosts:'one.test 999.1.2.3'}, {ipv6:1}, {lan:true}, {controller:'bad'}]) {
    let rejected = false;
    try { basicAction({settings:invalid}, loadDB()); } catch (e) { rejected = e.code === 400; }
    check(rejected && read(A) === beforeBasic, 'bad preference was not rejected: ' + Object.keys(invalid));
}
refuseReload = true;
let reloadRejected = false;
try { basicAction({settings:changedBasic}, loadDB()); } catch (e) { reloadRejected = /回退/.test(e.message); }
check(reloadRejected && read(A) === beforeBasic && !exists(JOURNAL) && loadBasic().mixedPort === 7890, 'basic rollback');
basicAction({settings:changedBasic}, loadDB());
const configured = jsyaml.load(read(A));
check(configured['mixed-port'] === 17880 && configured.hosts['router.test'] === '192.168.1.1' && !configured.ipv6, 'port/hosts/IPv6');
check(configured['find-process-mode'] === 'always' && configured.dns.enable === true && configured.dns.nameserver.includes('system') && configured['tcp-concurrent'] === true && configured['unified-delay'] === true, 'network preferences');
check(configured.dns['respect-rules'] === true && configured.dns['prefer-h3'] === false && same(configured.dns['proxy-server-nameserver'],['223.5.5.5','119.29.29.29']), 'DNS must follow proxy rules with bootstrap resolvers');
check(configured.sniffer['override-destination'] === true, 'sniffed host was matched without using the routed name for dialing');
check(configured['geodata-loader'] === 'standard' && !configured.profile['store-selected'] && configured.mode === 'direct', 'profile preferences');
check(backupAction(loadDB(), false).payload.basic.mixedPort === 17880, 'basic options not backed up');
const sharePrefs = validateBasic({...changedBasic,lan:true,lanAddress:'192.168.0.8',lanClient:'192.168.0.20'});
const shareConfig = configWithBasic(sandbox({}),sharePrefs);
check(shareConfig['allow-lan'] === false && shareConfig.listeners.some(l => l.type === 'mixed' && l.listen === sharePrefs.lanAddress && l.port === 7892) && shareConfig['lan-allowed-ips'].includes('192.168.0.20/32'), 'scoped LAN configuration');
check(!basicForBackup(sharePrefs).lan && !basicForBackup(sharePrefs).lanClient, 'shared listener leaked into backup');
put(D+'/basic-test.yaml',toYaml(shareConfig));
const beforePortFailure = read(A), goodRun = run;
run = (name,cmd,...args) => cmd === 'basic-status' ? false : goodRun(name,cmd,...args);
let portRejected = false;
try { basicAction({settings:{...changedBasic,mixedPort:18080}},loadDB()); } catch (e) { portRejected = /端口/.test(e.message); }
run = goodRun;
check(portRejected && read(A) === beforePortFailure && loadBasic().mixedPort === 17880 && !exists(JOURNAL), 'port failure did not roll back both files');
const oldPayload = backupAction(loadDB(),false).payload; delete oldPayload.basic;
restoreAction(loadDB(), {payload:oldPayload});
check(loadBasic().mixedPort === 17880 && jsyaml.load(read(A))['mixed-port'] === 17880, 'legacy restore erased local preferences');
basicAction({settings:{}}, loadDB());
check(loadBasic().mixedPort === 7890 && !jsyaml.load(read(A)).hosts, 'basic reset');
put(BASIC, '{broken');
const recover = basicAction({},loadDB());
check(recover.warning && recover.settings.mixedPort === 7890 && read(BASIC) === '{broken', 'reading damaged preferences must not overwrite them');
basicAction({settings:recover.settings, expected:recover.settings, repair:true}, loadDB());
check(!inspectBasic().warning && loadBasic().mixedPort === 7890, 'explicit repair failed');
print('Basic settings: validation, port rollback, legacy restore, reset and repair OK');
fetchProfile = p => {
    if (p.uri.includes('download-fail')) throw Error('mock download failure');
    return 'test yaml';
};
sandbox = req => ({proxies:[{name:'Test',type:'http',server:'example.org',port:443}],rules:['MATCH,DIRECT']});
checkedConfig = () => ({encoded:'validated-test-config',count:1});
const beforeAddCount = loadDB().profiles.length;
let addError;
try {
    addProfileAction({name:'Download failure',type:'http',uri:'https://example.org/download-fail.yaml',auto_update:false,update_interval:86400}, loadDB());
} catch (e) { addError = e; }
check(addError && /mock download failure/.test(addError.message), 'failed subscription download was not reported');
check(loadDB().profiles.length === beforeAddCount, 'failed subscription was added to the index');
const added = addProfileAction({name:'Verified source',type:'http',uri:'https://example.org/good.yaml',auto_update:false,update_interval:86400}, loadDB());
const addedItem = loadDB().profiles.find(p => p.name === 'Verified source');
check(addedItem && exists(cache(addedItem)) && read(cache(addedItem)) === 'test yaml' && addedItem.node_count === 1, 'verified subscription was not committed with its cache');
let editError;
try {
    editProfileAction(addedItem.id, {name:'Changed source',type:'http',uri:'https://example.org/download-fail.yaml',auto_update:false,update_interval:86400}, loadDB());
} catch (e) { editError = e; }
const unchanged = loadDB().profiles.find(p => p.id === addedItem.id);
check(editError && unchanged.uri === addedItem.uri && read(cache(unchanged)) === 'test yaml', 'failed source edit overwrote the existing subscription');
editProfileAction(addedItem.id, {name:'Edited name',type:'http',uri:addedItem.uri,auto_update:false,update_interval:86400}, loadDB());
check(loadDB().profiles.find(p => p.id === addedItem.id).name === 'Edited name', 'subscription name edit failed');
check(remoteProfileName('HTTP/2 302\r\nLocation: https://cdn.example/\r\n\r\nHTTP/2 200\r\nContent-Disposition: attachment; filename*=UTF-8\'\'%E8%AE%A2%E9%98%85-A.yaml\r\n\r\n', 'https://example.org/sub') === '订阅-A', 'RFC 5987 remote subscription name was not decoded');
check(remoteProfileName('HTTP/2 200\r\nContent-Disposition: attachment; filename="linuxdo+%E7%B2%BE%E9%80%89.yaml"\r\n\r\n','https://example.org/sub') === 'linuxdo 精选', 'percent-encoded Chinese subscription filename was not decoded');
fetchProfile = p => {
    if (p.type === 'file' && exists(D + '/upload-profile.tmp')) return read(D + '/upload-profile.tmp');
    if (p.auto_name) p.name = remoteProfileName('HTTP/2 200\r\nContent-Disposition: attachment; filename="Remote-A.yaml"\r\n\r\n',p.uri);
    if (p.uri.includes('download-fail')) throw Error('mock download failure');
    return 'test yaml';
};
const autoAdded = addProfileAction({name:'',type:'http',uri:'https://example.org/sub.yaml',auto_update:false,update_interval:86400},loadDB());
const autoItem = loadDB().profiles.find(p => p.id === autoAdded.id) || loadDB().profiles.find(p => p.name === 'Remote-A');
check(autoItem && autoItem.name === 'Remote-A' && autoItem.auto_name === true, 'remote subscription name was not saved');
const upload = profileUploadAction('',{filename:'picked.yaml',content:'local YAML'},loadDB());
let uploaded = loadDB().profiles.find(p => p.uri === 'picker:picked.yaml');
const uploadedId = uploaded?.id;
check(uploaded && uploaded.type === 'file' && read(cache(uploaded)) === 'local YAML' && !uploaded.auto_update, 'system file upload cache was not committed');
profileUploadAction(uploadedId,{filename:'picked.yaml',content:'replacement YAML',name:uploaded.name},loadDB());
uploaded = loadDB().profiles.find(p => p.id === uploadedId);
check(read(cache(uploaded)) === 'replacement YAML', 're-importing the same file name did not replace cached YAML');
fetchProfile = previousFetch;
const totals = {days:{}};
updateTotals(totals,'2026-11-30','a',100,200);
updateTotals(totals,'2026-12-01','a',130,220);
updateTotals(totals,'2026-12-01','b',50,140);
check(same(totals.days['2026-12-01'],{up:80,down:160}), 'counter rollover');
const net = interfaceCounters(['lo: 999 0 0 0 0 0 0 0 999 0 0 0 0 0 0 0', ' tun0: 999 0 0 0 0 0 0 0 999 0 0 0 0 0 0 0', ' wlan0: 40 0 0 0 0 0 0 0 60 0 0 0 0 0 0 0', 'rmnet_data0: 15 0 0 0 0 0 0 0 12 0 0 0 0 0 0 0']);
const dev = projectDevice({days:{}}, '2026-11-30', 'boot-a', net);
check(dev.up === 72 && dev.down === 55, 'Wi-Fi/cellular totals or loopback exclusion');
projectDevice(dev, '2026-12-01', 'boot-a', {rmnet_data0:{up:17,down:21}});
projectDevice(dev, '2026-12-01', 'boot-a', {wlan0:{up:64,down:41}, rmnet_data0:{up:2,down:1}});
check(dev.up === 83 && dev.down === 63 && same(periodTotals(dev,'2026-12-01').monthly,{up:11,down:8}), 'per-interface reset or network switch');
projectDevice(dev, '2026-12-01', 'boot-b', {wlan0:{up:1,down:2}});
check(dev.up === 1 && dev.down === 2 && same(dev.days['2026-12-01'],{up:12,down:10}), 'reboot rollover');
const sampleDay = currentDay();
put(D+'/started', 'sample'); put(D+'/core.pid', '1');
put(TRAFFIC, JSON.stringify({days:{[sampleDay]:{up:5,down:7}},session:'sample:1',up:100,down:200,updated_at:now()}));
sampleUsage();
const sampled = readTotals();
check(sampled.up === 130 && sampled.down === 220 && same(sampled.days[sampleDay],{up:35,down:27}), 'connection totals were not sampled');
check(outboundCheck().reachable === true, 'local outbound check failed despite an HTTP 204 response');
const exitIP = publicIpAction();
check(exitIP.ip === '9.9.9.9' && exitIP.route === 'proxy' && same(ipCalls,['public-ip-proxy']), 'current-rule IP check must use only the proxy egress');
const stock = defaultSniffer();
const stockBlock = toYaml({sniffer:{enable:true,'parse-pure-ip':true,'override-destination':false,sniff:stock.sniff}});
const oldYaml = 'mode: rule\n' + stockBlock + 'mixed-port: 7890\n';
const upgraded = migrateDefaultSniffer(oldYaml);
check(upgraded.includes('override-destination: true') && migrateDefaultSniffer(upgraded) === upgraded, 'upgrade stock sniffer once');
const customYaml = oldYaml.replace('  sniff:', '  force-dns-mapping: false\n  sniff:');
check(migrateDefaultSniffer(customYaml) === customYaml, 'custom sniffer changed');
const savedBasic = read(BASIC);
const legacyBasic = JSON.parse(savedBasic); delete legacyBasic.respectRules;
put(BASIC,JSON.stringify(legacyBasic));
const oldDnsYaml = 'mode: rule\n' + toYaml({dns:{enable:true,'respect-rules':false,'prefer-h3':true,'nameserver':['https://doh.pub/dns-query'],
    'proxy-server-nameserver':['https://dns.alidns.com/dns-query','https://doh.pub/dns-query','https://doh.360.cn/dns-query',
        'https://1.1.1.1/dns-query','https://1.0.0.1/dns-query','https://208.67.222.222/dns-query',
        'https://208.67.220.220/dns-query','https://doh.apad.pro/dns-query','https://dns.adguard.com/dns-query']}}) + 'mixed-port: 7890\n';
const migratedDns = migrateDefaultDns(oldDnsYaml);
const migratedDnsObject = jsyaml.load(migratedDns);
check(migratedDnsObject.dns['respect-rules'] === true && migratedDnsObject.dns['prefer-h3'] === false &&
    same(migratedDnsObject.dns['proxy-server-nameserver'],['223.5.5.5','119.29.29.29']) && migrateDefaultDns(migratedDns) === migratedDns, 'stock DNS migration');
put(BASIC,JSON.stringify({...legacyBasic,respectRules:false}));
check(migrateDefaultDns(oldDnsYaml) === oldDnsYaml, 'explicit DNS routing preference overwritten');
put(BASIC,savedBasic);
const generatedTun = toYaml(makeConfig({proxies:[{name:'test',type:'http',server:'example.org',port:443}],rules:['MATCH,DIRECT']}, ROOT, 'fixture'));
check(tunConfigReady(generatedTun) && !needsTunMigration(generatedTun), 'generated config must satisfy TUN-only readiness');
check(needsTunMigration('mode: rule\ntproxy-port: 7893\n'), 'legacy TPROXY config must be detected for migration');
const oldMixedTun = generatedTun.replace('stack: gvisor','stack: mixed');
check(needsTunMigration(oldMixedTun), 'v1.2.12 mixed stack config must migrate to gVisor');
const savedActiveForTun = read(A), savedCacheForTun = read(cache(chosen)), savedDBForTun = read(DB);
put(cache(chosen), 'proxies: []\n');
checkedConfig = () => ({encoded:generatedTun,count:1});
put(A, oldMixedTun);
main();
check(read(A) === generatedTun && !needsTunMigration(read(A)) && !read(D+'/warning','').includes('TUN-only'), 'init must migrate legacy active config to checked TUN-only YAML');
checkedConfig = () => ({encoded:'validated-test-config',count:1});
put(A, savedActiveForTun); put(cache(chosen), savedCacheForTun); put(DB, savedDBForTun);
const savedWarningForTun = exists(D+'/warning') ? read(D+'/warning') : null;
put(A, oldYaml); os.remove(cache(chosen)); put(D+'/upgrade-sniffer',''); put(D+'/upgrade-dns','');
main();
check(read(A) === oldYaml && /旧活动配置.*(?:未自动改写|未能安全迁移)/.test(read(D+'/warning','')) && !exists(D+'/upgrade-sniffer') && !exists(D+'/upgrade-dns'), 'failed TUN migration must preserve old YAML and skip unrelated rewrites');
put(A, savedActiveForTun); put(cache(chosen), savedCacheForTun); put(DB, savedDBForTun);
if (savedWarningForTun === null) os.remove(D+'/warning'); else put(D+'/warning', savedWarningForTun);
const originalRun = run;
ipCalls.length = 0;
run = (name, cmd, input, output) => {
    ipCalls.push(cmd);
    if (cmd === 'public-ip-proxy') { put(output, '8.8.4.4'); return true; }
    throw Error('unexpected current-node IP command ' + cmd);
};
const currentNodeIp = publicIpAction();
check(currentNodeIp.ip === '8.8.4.4' && currentNodeIp.route === 'proxy' && currentNodeIp.source === '当前规则出站' && same(ipCalls,['public-ip-proxy']), 'dashboard IP check must not probe direct egress');
run = originalRun;
check(subscriptionInfo('HTTP/2 302\r\nSubscription-Userinfo: total=888\r\n\r\nHTTP/2 200\r\nsubscription-userinfo: upload=100; download=1829; total=9012; expire=1234\r\n\r\n').total === 9012, 'quota redirect');
const releaseDigest = 'ab'.repeat(32), coreCalls = [];
let coreApiUnavailable = true, mirrorApiUnavailable = false, wrongMirrorDigest = false;
function releaseJson(digest = releaseDigest) {
    return JSON.stringify({tag_name:'v1.19.36',assets:[{name:'mihomo-android-arm64-v8-v1.19.36.gz',browser_download_url:'https://github.com/MetaCubeX/mihomo/releases/download/v1.19.36/mihomo-android-arm64-v8-v1.19.36.gz',digest:'sha256:'+digest,size:1024}]});
}
run = (name,cmd,input,output) => {
    coreCalls.push(cmd);
    if (cmd === 'core-info-mirror') {
        if (mirrorApiUnavailable) return false;
        put(CORE_RELEASE,releaseJson()); return true;
    }
    if (cmd === 'core-info') {
        if (coreApiUnavailable) return false;
        put(CORE_RELEASE,releaseJson()); return true;
    }
    if (cmd === 'core-version') { put(output,'Mihomo version v1.19.35'); return true; }
    if (cmd === 'core-download') return false;
    if (cmd === 'core-download-mirror') {
        check(read(CORE_CURL).includes('https://ghfast.top/https://github.com/MetaCubeX/mihomo/'), 'mirror URL was not restricted to the official GitHub asset');
        put(CORE_UPDATE,'mock gz bytes'); return true;
    }
    if (cmd === 'core-sha256') { put(output,(wrongMirrorDigest ? '00'.repeat(32) : releaseDigest)+'  core-update.gz\n'); return true; }
    if (cmd === 'core-install') return true;
    if (['core-activate','restart','core-commit'].includes(cmd)) return true;
    throw Error('unexpected core update command: '+cmd);
};
coreApiUnavailable = true;
const mirrorInfo = coreInfoAction();
check(mirrorInfo.source === 'GitHub 镜像' && mirrorInfo.digestTrusted === false && coreCalls[0] === 'core-info-mirror' && coreCalls.includes('core-info'), 'update check did not try mirror first then official API');
let noDigestRejected = false;
try { coreUpdateAction({version:'v1.19.36'}); } catch (e) { noDigestRejected = /SHA-256/.test(e.message); }
check(noDigestRejected && !coreCalls.includes('core-download'), 'untrusted mirror digest allowed an update without a separately supplied checksum');
coreCalls.length = 0; wrongMirrorDigest = true;
let bytesRejected = false;
try { coreUpdateAction({version:'v1.19.36',sha256:releaseDigest}); } catch (e) { bytesRejected = /SHA-256/.test(e.message); }
check(bytesRejected && !coreCalls.includes('core-install'), 'mirror returned bytes with an invalid digest but update continued');
coreCalls.length = 0; wrongMirrorDigest = false;
const updated = coreUpdateAction({version:'v1.19.36',sha256:releaseDigest});
check(updated.mirrored === true && /手动摘要校验通过/.test(updated.message) && coreCalls.includes('core-download-mirror'), 'manual checksum did not permit the verified mirror asset fallback');
coreCalls.length = 0; mirrorApiUnavailable = true; coreApiUnavailable = false;
const officialInfo = coreInfoAction();
check(officialInfo.source === 'GitHub 官方 API' && officialInfo.digestTrusted === true && officialInfo.digest === releaseDigest, 'direct GitHub API fallback not trusted');
coreApiUnavailable = true;
const cachedRelease = coreInfoAction();
check(cachedRelease.cached === true && cachedRelease.digestTrusted === true && cachedRelease.digest === releaseDigest && cachedRelease.version === 'v1.19.36', 'GitHub outage did not use the validated release cache');
run = originalRun;
print('Core update: mirror-first check, untrusted metadata gate, checksum enforcement and official cache fallback OK');
print('Core update: mirror fallback remains bound to GitHub API SHA-256 OK');
print('Mock Android: add/edit rollback, retries, counters, public IP and restore OK');
