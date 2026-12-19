// qjs --std --script runner.js transform  (chroot, uid 9999, request on stdin)
// qjs --std --script runner.js finalize   (trusted outer stage, no user code)
// This file is also loaded by manager.js to use makeConfig() without eval.
'use strict';
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
const arrayOf = v => Array.isArray(v) ? v : [];
const loopback = server => {
    const s = String(server || '').trim().toLowerCase().replace(/^\[|\]$|\.$/g, '');
    return /^(?:localhost|localhost\.localdomain|0\.0\.0\.0|127(?:\.|$)|::1$|::ffff:127\.|0:0:0:0:0:0:0:1$)/.test(s);
};
function cleanProviders(source, kind) {
    const result = Object.create(null);
    if (!isMap(source)) return result;
    for (const [name, value] of Object.entries(source)) {
        if (!isMap(value) || !['http', 'inline'].includes(value.type)) continue;
        if (value.type === 'http' && kind === 'proxy') {
            throw Error('为避免远程提供器绕过节点安全校验，本模块不支持 HTTP proxy-provider；请使用 proxies 或 inline provider');
        }
        if (value.type === 'http' && !/^https?:\/\/[^\s]+$/i.test(value.url || '')) continue;
        const p = { ...value };
        // Never let a subscription choose a root-writable destination, even relatively.
        delete p.path;
        if (kind === 'proxy' && Array.isArray(p.payload)) {
            p.payload = p.payload.filter(n => isMap(n) && !loopback(n.server));
        }
        if (kind === 'rule' && /\/Loyalsoldier\/clash-rules@release\/[^/]+\.txt$/i.test(p.url || '')) {
            p.format = 'yaml'; // these .txt files contain a YAML `payload:`
        }
        result[name] = p;
    }
    return result;
}

function portable(config) {
    if (!isMap(config)) throw Error('main() 必须返回配置对象');
    const removed = new Set();
    config.proxies = arrayOf(config.proxies).filter(n => {
        if (!isMap(n) || !n.name || !n.type) return false;
        if (loopback(n.server)) { removed.add(n.name); return false; }
        return true;
    });
    const providers = cleanProviders(config['proxy-providers'], 'proxy');
    config['proxy-providers'] = providers;
    const remote = Object.keys(providers).length !== 0;
    if (!config.proxies.length && !remote) throw Error('订阅中没有可用的非回环节点或内联节点提供器');
    for (const group of arrayOf(config['proxy-groups'])) {
        if (Array.isArray(group.proxies)) group.proxies = group.proxies.filter(n => !removed.has(n));
        if (group['include-all-proxies'] && remote) group['include-all-providers'] = true;
    }
    config['rule-providers'] = cleanProviders(config['rule-providers'], 'rule');
    config.rules = arrayOf(config.rules).filter(r => typeof r === 'string' &&
        !/PROCESS-(?:NAME|PATH)(?:-REGEX|-WILDCARD)?\s*,\s*[^,]*\.exe(?:\$)?\s*,/i.test(r));
    if (!config.rules.length) config.rules = ['MATCH,DIRECT'];
    return config;
}

function transform(request) {
    // Only this stage parses remote YAML or evaluates an edited script. It has no
    // secret, no module filesystem, and cannot override the administrative sockets.
    const fn = new Function('"use strict";\n' + request.script + '\n;return typeof main === "function" ? main : null;')();
    if (!fn) throw Error('未找到 main(config, profileName)');
    if (request.syntaxOnly) return { valid: true };
    const raw = jsyaml.load(request.yaml, { schema: jsyaml.DEFAULT_SCHEMA, maxDepth: 80, maxAliases: 256 });
    if (!isMap(raw)) throw Error('需要含 proxies 或 proxy-providers 的 Clash YAML');
    // Do not import `listeners`, `external-*`, paths or executable settings from an untrusted profile.
    const input = {
        proxies: arrayOf(raw.proxies).filter(n => isMap(n) && !loopback(n.server)),
        'proxy-providers': cleanProviders(raw['proxy-providers'], 'proxy')
    };
    return portable(fn(input, request.name));
}

function defaultSniffer() {
    return {
        enable: true, 'parse-pure-ip': true, 'override-destination': true,
        'skip-domain': ['localhost','+.localhost','+.local','+.lan','+.home.arpa'],
        sniff: { HTTP: { ports: [80, '8080-8880'] }, TLS: { ports: [443, 8443] }, QUIC: { ports: [443, 8443] } }
    };
}

function makeConfig(result, root, secret) {
    const out = {};
    if (result !== null) {
        const safe = portable(result);
        for (const k of ['proxies', 'proxy-providers', 'proxy-groups', 'rules', 'rule-providers',
            'dns', 'hosts', 'geodata-mode', 'geodata-loader', 'geox-url', 'ipv6', 'profile',
            'sniffer', 'find-process-mode', 'unified-delay', 'tcp-concurrent']) {
            if (Object.prototype.hasOwnProperty.call(safe, k)) out[k] = safe[k];
        }
        if (isMap(out.dns)) out.dns.listen = '127.0.0.1:1053';
        // SniffHost alone matches rules but keeps the original IP for the outbound dial.
        // Only supply a default when the user's script did not define a sniffer.
        if (!out.sniffer) out.sniffer = defaultSniffer();
    } else {
        out.proxies = [];
        out.rules = ['MATCH,DIRECT'];
    }
    if (!isMap(out.dns)) out.dns = {};
    out.dns = {...out.dns, enable:true, listen:'127.0.0.1:1053',
        'enhanced-mode':out.dns['enhanced-mode'] || 'fake-ip', 'fake-ip-range':out.dns['fake-ip-range'] || '198.18.0.1/16'};
    return Object.assign(out, {
        mode: 'rule', ipv6: out.ipv6 !== false, 'log-level': 'info',
        'mixed-port': 7890, 'allow-lan': false,
        tun: { enable:true, device:'mfw-tun', stack:'gvisor', 'auto-route':false, 'auto-redirect':false,
            'dns-mode':'disabled', 'dns-hijack':['any:53','tcp://any:53'] },
        'external-controller': '0.0.0.0:9090',
        'external-ui': root + '/ui', 'external-ui-url': '', secret,
        'external-controller-cors': { 'allow-origins': ['http://127.0.0.1:9090', 'http://127.0.0.1:9091'] }
    });
}

function toYaml(obj) {
    return jsyaml.dump(obj, { noRefs: true, lineWidth: -1, noCompatMode: true, quotingType: "'" });
}

if (/runner\.js$/.test(scriptArgs[0])) {
    try {
        const dir = scriptArgs[0].replace(/[^/\\]+$/, '');
        std.loadScript(dir + 'js-yaml.min.js');
        const req = JSON.parse(std.in.readAsString());
        if (scriptArgs[1] === 'transform') {
            const emit = std.out.puts.bind(std.out);
            globalThis.console.log = (...args) => std.err.puts(args.join(' ') + '\n');
            emit(JSON.stringify(transform(req)));
        } else if (scriptArgs[1] === 'finalize' && req.root && req.secret) {
            std.out.puts(toYaml(makeConfig(req.config, req.root, req.secret)));
        } else throw Error('runner.js: transform | finalize');
    } catch (e) {
        std.err.puts(String(e.message || e).slice(0, 450) + '\n');
        std.exit(1);
    }
}
