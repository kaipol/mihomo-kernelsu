// Define main function (script entry)
// Clash Verge Rev 全局扩展脚本（兼容新版 Mihomo / CVR Service）
// 修复旧模板中与新版 Windows Service runtime bundle / Mihomo provider 相关的问题。
// 已适配：南京大学苏州校区校园网 + Windows 原生远程桌面 (RDP 3389) + TUN 防冲突。

const addConfig = (name, usage, config, filename) => {
    const matcher = name instanceof RegExp ? name : new RegExp(String(name));
    matcher.lastIndex = 0;

    if (!matcher.test(String(filename ?? ''))) {
        return;
    }

    const subConfig = Sub[usage] ?? {};

    for (const key of Object.keys(subConfig)) {
        config[key] = subConfig[key];
    }

    const extraConfig = Extra[usage] ?? {};

    for (const item of extraConfig.preExtra ?? []) {
        if (Array.isArray(item) && item.length >= 2) {
            prepend(config, item[0], item[1]);
        }
    }

    for (const item of extraConfig.appExtra ?? []) {
        if (Array.isArray(item) && item.length >= 2) {
            append(config, item[0], item[1]);
        }
    }
};


/**
 * prepend
 *
 * 支持：
 * 1. Array：用于 proxies / proxy-groups / rules 等数组型字段
 * 2. Object：用于 rule-providers 等对象型字段
 */
const prepend = (config, type, content) => {
    if (!config || content == null) {
        return;
    }

    // 数组型字段
    if (Array.isArray(content)) {
        if (!Array.isArray(config[type])) {
            config[type] = [];
        }

        config[type] = [
            ...content,
            ...config[type]
        ];

        return;
    }

    // 对象型字段
    if (content && typeof content === 'object') {
        const oldValue =
            config[type] &&
                typeof config[type] === 'object' &&
                !Array.isArray(config[type])
                ? config[type]
                : {};

        // prepend：新内容优先，但不覆盖已有同名配置
        config[type] = {
            ...content,
            ...oldValue
        };
    }
};


/**
 * append
 *
 * 支持：
 * 1. Array：用于 proxies / proxy-groups / rules 等数组型字段
 * 2. Object：用于 rule-providers 等对象型字段
 */
const append = (config, type, content) => {
    if (!config || content == null) {
        return;
    }

    // 数组型字段
    if (Array.isArray(content)) {
        if (!Array.isArray(config[type])) {
            config[type] = [];
        }

        config[type] = [
            ...config[type],
            ...content
        ];

        return;
    }

    // 对象型字段
    if (content && typeof content === 'object') {
        const oldValue =
            config[type] &&
                typeof config[type] === 'object' &&
                !Array.isArray(config[type])
                ? config[type]
                : {};

        config[type] = {
            ...oldValue,
            ...content
        };
    }
};


const sanitizeProviderPaths = (config) => {
    if (!config || typeof config !== 'object') {
        return;
    }

    const usedPaths = new Set();

    /**
     * Provider 名称安全化
     */
    const sanitizeName = (value) => {
        return String(value ?? 'provider')
            .trim()
            .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
            .replace(/\s+/g, '_')
            .replace(/_+/g, '_')
            .replace(/^\.+$/, 'provider')
            .slice(0, 80) || 'provider';
    };

    const isAbsoluteWindowsPath = (value) => {
        return (
            /^[A-Za-z]:[\\/]/.test(value) ||
            /^\\\\/.test(value)
        );
    };


    /**
     * 根据 Provider 类型生成扩展名
     */
    const extensionFor = (provider) => {
        const format = String(
            provider?.format ?? ''
        ).toLowerCase();

        if (format === 'text') {
            return 'txt';
        }

        if (format === 'mrs') {
            return 'mrs';
        }

        return 'yaml';
    };


    /**
     * 生成唯一 Provider 路径
     */
    const uniquePath = (
        kind,
        providerName,
        provider
    ) => {
        const base =
            `./providers/cvr/${kind}/${sanitizeName(providerName)}`;

        const ext = extensionFor(provider);

        let candidate = `${base}.${ext}`;

        let n = 2;

        while (
            usedPaths.has(
                candidate.toLowerCase()
            )
        ) {
            candidate =
                `${base}-${n}.${ext}`;

            n += 1;
        }

        usedPaths.add(
            candidate.toLowerCase()
        );

        return candidate;
    };


    /**
     * 处理一个 Provider 集合
     */
    const processCollection = (
        collectionName,
        kind
    ) => {
        const collection =
            config?.[collectionName];

        if (
            !collection ||
            typeof collection !== 'object' ||
            Array.isArray(collection)
        ) {
            return;
        }

        for (
            const providerName of Object.keys(collection)
        ) {
            const provider =
                collection[providerName];

            if (
                !provider ||
                typeof provider !== 'object' ||
                Array.isArray(provider)
            ) {
                continue;
            }

            const providerType =
                String(
                    provider.type ?? ''
                ).toLowerCase();

            // 这里只处理 HTTP Provider
            if (providerType !== 'http') {
                continue;
            }

            const rawPath =
                typeof provider.path === 'string'
                    ? provider.path.trim()
                    : '';

            const pathKey =
                rawPath.toLowerCase();


            /**
             * 没有 path：
             *
             * 保持省略。
             * 新版 Mihomo 可以根据 URL 自动管理缓存。
             */
            if (rawPath === '') {
                continue;
            }

            const invalid =
                rawPath === '.' ||
                rawPath === './' ||
                rawPath.endsWith('/') ||
                rawPath.endsWith('\\') ||
                isAbsoluteWindowsPath(rawPath) ||
                usedPaths.has(pathKey);


            if (invalid) {
                provider.path =
                    uniquePath(
                        kind,
                        providerName,
                        provider
                    );
            } else {
                provider.path = rawPath;

                usedPaths.add(
                    pathKey
                );
            }
        }
    };


    /**
     * 先处理 proxy-providers
     */
    processCollection(
        'proxy-providers',
        'proxy'
    );


    /**
     * 再处理 rule-providers
     */
    processCollection(
        'rule-providers',
        'rule'
    );
};


/**
 * 修补 TUN 模式配置，避免劫持校园网直连与 RDP 回程流量。
 * 仅在 config.tun 已存在时修补，不改变 GUI 中的 TUN 启用开关状态。
 */
const patchTunForCampusRdp = (config) => {
    if (!config || !config.tun || typeof config.tun !== 'object') {
        return;
    }

    // 关闭严格路由，避免 Windows 强主机模型下入站远程连接回包异常
    config.tun['strict-route'] = false;

    const excludeCidrs = [
        '10.0.0.0/8',
        '172.16.0.0/12',
        '192.168.0.0/16',
        '100.64.0.0/10',
        'fc00::/7',
        'fe80::/10'
        // 若 ipconfig 显示南大分配了非上述私网段的教育网 IPv4 或 IPv6 前缀，
        // 可将对应网段（如 'xxx.xxx.0.0/16' 或 '2001:da8:xxxx::/48'）追加在这里
    ];

    const existing = Array.isArray(config.tun['route-exclude-address'])
        ? config.tun['route-exclude-address']
        : [];

    config.tun['route-exclude-address'] = [
        ...new Set([...existing, ...excludeCidrs])
    ];
};


/* ============================================================
 * DNS
 * ============================================================
 */

// 国内 DNS 服务器
const domesticNameservers = [
    "https://dns.alidns.com/dns-query",
    "https://doh.pub/dns-query",
    "https://doh.360.cn/dns-query"
];


// 国外 DNS 服务器
const foreignNameservers = [
    "https://1.1.1.1/dns-query",
    "https://1.0.0.1/dns-query",
    "https://208.67.222.222/dns-query",
    "https://208.67.220.220/dns-query",
    "https://doh.apad.pro/dns-query",
    "https://dns.adguard.com/dns-query"
];

const Sub = {

    /* --------------------------------------------------------
     * 家用
     * --------------------------------------------------------
     */
    '家用': {},


    /* --------------------------------------------------------
     * 公司用
     * --------------------------------------------------------
     */
    '公司用': {

        /* ====================================================
         * DNS
         * ====================================================
         */
        'dns': {

            'enable': true,

            'listen': '0.0.0.0:53',

            'ipv6': true,

            'prefer-h3': false,

            'use-hosts': true,

            'use-system-hosts': true,

            'respect-rules': true,

            'cache-algorithm': 'arc',

            'enhanced-mode': 'fake-ip',

            'fake-ip-range': '198.18.0.1/16',


            /* --------------------------------------------
             * Fake-IP 例外
             * --------------------------------------------
             */
            'fake-ip-filter': [

                // 本地主机 / 局域网
                '+.lan',
                '+.local',

                // 南京大学校园网
                '+.nju.edu.cn',

                // Windows 网络出现小地球图标
                '+.msftconnecttest.com',
                '+.msftncsi.com',

                // QQ 快速登录检测
                'localhost.ptlogin2.qq.com',
                'localhost.sec.qq.com',

                // 企业微信快速登录检测
                'localhost.work.weixin.qq.com'
            ],


            /* --------------------------------------------
             * 默认 DNS
             * --------------------------------------------
             */
            'default-nameserver': [
                '223.5.5.5',
                '119.29.29.29',
                '1.1.1.1',
                '8.8.8.8'
            ],


            /* --------------------------------------------
             * 普通 DNS
             * --------------------------------------------
             */
            'nameserver': [
                ...domesticNameservers,
                ...foreignNameservers
            ],


            /* --------------------------------------------
             * Proxy Server DNS
             * --------------------------------------------
             */
            'proxy-server-nameserver': [
                '223.5.5.5',
                '119.29.29.29'
            ],


            /* --------------------------------------------
             * DNS Policy
             * --------------------------------------------
             */
            'nameserver-policy': {
                '+.gstatic.com': foreignNameservers,
                '+.googleapis.com': foreignNameservers,
                'geosite:private,cn,geolocation-cn': domesticNameservers,
                'geosite:google,youtube,telegram,gfw,geolocation-!cn':
                    foreignNameservers
            }
        },


        /* ====================================================
         * GeoData
         * ====================================================
         */

        'geodata-mode': false,

        'geodata-loader': 'memconservative',

        'geox-url': {

            'geoip':
                'https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geoip-lite.dat',

            'geosite':
                'https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geosite.dat',

            'mmdb':
                'https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/country-lite.mmdb'
        },


        /* ====================================================
         * Proxy Groups
         * ====================================================
         */

        'proxy-groups': [

            /* --------------------------------------------
             * 节点选择
             * --------------------------------------------
             */
            {
                'name': '🚀 节点选择',

                'type': 'select',

                'include-all-proxies': true,

                'proxies': [
                    '♻️ 自动选择',
                    '负载均衡',
                    'DIRECT'
                ]
            },


            /* --------------------------------------------
             * 负载均衡
             * --------------------------------------------
             */
            {
                'name': '负载均衡',

                'type': 'load-balance',

                'url':
                    'https://www.gstatic.com/generate_204',

                'interval': 300,

                'strategy': 'round-robin',

                'tolerance': 50,

                'include-all-proxies': true,

                'proxies': []
            },


            /* --------------------------------------------
             * 自动选择
             * --------------------------------------------
             */
            {
                'name': '♻️ 自动选择',

                'type': 'url-test',

                'url':
                    'https://www.gstatic.com/generate_204',

                'interval': 300,

                'tolerance': 50,

                'include-all-proxies': true,

                'proxies': []
            },


            /* --------------------------------------------
             * 国外媒体
             * --------------------------------------------
             */
            {
                'name': '🌍 国外媒体',

                'type': 'select',

                'proxies': [
                    '🚀 节点选择',
                    '♻️ 自动选择',
                    '🎯 全球直连'
                ]
            },


            /* --------------------------------------------
             * Telegram
             * --------------------------------------------
             */
            {
                'name': '📲 电报信息',

                'type': 'select',

                'proxies': [
                    '🚀 节点选择',
                    '🎯 全球直连'
                ]
            },


            /* --------------------------------------------
             * Microsoft
             * --------------------------------------------
             */
            {
                'name': 'Ⓜ️ 微软服务',

                'type': 'select',

                'proxies': [
                    '🎯 全球直连',
                    '🚀 节点选择'
                ]
            },


            /* --------------------------------------------
             * Apple
             * --------------------------------------------
             */
            {
                'name': '🍎 苹果服务',

                'type': 'select',

                'proxies': [
                    '🎯 全球直连',
                    '🚀 节点选择'
                ]
            },


            /* --------------------------------------------
             * Google FCM
             * --------------------------------------------
             */
            {
                'name': '📢 谷歌FCM',

                'type': 'select',

                'proxies': [
                    '🚀 节点选择',
                    '🎯 全球直连',
                    '♻️ 自动选择'
                ]
            },


            /* --------------------------------------------
             * 全球直连
             * --------------------------------------------
             */
            {
                'name': '🎯 全球直连',

                'type': 'select',

                'proxies': [
                    'DIRECT'
                ]
            },


            /* --------------------------------------------
             * 全球拦截
             * --------------------------------------------
             */
            {
                'name': '🛑 全球拦截',

                'type': 'select',

                'proxies': [
                    'REJECT',
                    'DIRECT'
                ]
            },


            /* --------------------------------------------
             * 应用净化
             * --------------------------------------------
             */
            {
                'name': '🍃 应用净化',

                'type': 'select',

                'proxies': [
                    'REJECT',
                    'DIRECT'
                ]
            },


            /* --------------------------------------------
             * 漏网之鱼
             * --------------------------------------------
             */
            {
                'name': '🐟 漏网之鱼',

                'type': 'select',

                'proxies': [
                    '🚀 节点选择',
                    '🎯 全球直连',
                    '♻️ 自动选择'
                ]
            }
        ],


        /* ====================================================
         * Rules
         * ====================================================
         *
         * 注意：
         * MATCH 必须放在最后。
         */
        'rules': [

            /* --------------------------------------------
             * 墙外规则
             * --------------------------------------------
             */

            'DOMAIN-SUFFIX,onedrive.com,🚀 节点选择',

            'DOMAIN-SUFFIX,onedrive.live.com,🚀 节点选择',

            'DOMAIN-SUFFIX,dl.google.com,🚀 节点选择',

            'DOMAIN-SUFFIX,github.com,🚀 节点选择',

            'DOMAIN-SUFFIX,githubusercontent.com,🚀 节点选择',

            'DOMAIN-SUFFIX,mypikpak.com,🚀 节点选择',

            'DOMAIN-SUFFIX,pikpak.com,🚀 节点选择',

            'DOMAIN-SUFFIX,cloudflare.com,🚀 节点选择',

            'DOMAIN-SUFFIX,pikpakdrive.com,🚀 节点选择',

            'DOMAIN-SUFFIX,v2rayse.com,🚀 节点选择',

            'DOMAIN-SUFFIX,gstatic.com,🚀 节点选择',
            'DOMAIN-SUFFIX,googleapis.com,🚀 节点选择',

            'DOMAIN,app.cloudlion.me,🚀 节点选择',

            'DOMAIN-SUFFIX,xvideos.com,🚀 节点选择',

            'DOMAIN-SUFFIX,recaptcha.net,🚀 节点选择',


            'DOMAIN-SUFFIX,cdn-mineru.openxlab.org.cn,🎯 全球直连',

            'DOMAIN-SUFFIX,mineru.net,🎯 全球直连',

            /* --------------------------------------------
             * 直连规则
             * --------------------------------------------
             */

            'DOMAIN-SUFFIX,hybgzs.com,🎯 全球直连',
            'DOMAIN,api2.futureppo.top,🎯 全球直连',

            'DOMAIN-SUFFIX,dash.cloudflare.com,🎯 全球直连',

            'DOMAIN-SUFFIX,www.sheapi.top,🎯 全球直连',

            'DOMAIN-SUFFIX,api.astrdark.cyou,🎯 全球直连',

            'DOMAIN-SUFFIX,discovery.intern-ai.org.cn,🎯 全球直连',

            'DOMAIN-SUFFIX,elysia.h-e.top,🎯 全球直连',

            'DOMAIN-SUFFIX,superapi.buzz,🎯 全球直连',


            /* --------------------------------------------
             * Process
             * --------------------------------------------
             */

            'PROCESS-NAME,Reqable.exe,🎯 全球直连',

            'PROCESS-NAME,wemeetapp.exe,🎯 全球直连',

            'PROCESS-NAME,Overwatch.exe,🎯 全球直连',

            'PROCESS-NAME,GameViewer.exe,🎯 全球直连',

            'PROCESS-NAME,Jantama_MahjongSoul.exe,🎯 全球直连',

            'PROCESS-NAME,PhoneExperienceHost.exe,🎯 全球直连',


            /* --------------------------------------------
             * 科研 / 学术
             * --------------------------------------------
             */

            'DOMAIN-SUFFIX,runanytime.hxi.me,🎯 全球直连',

            'DOMAIN-SUFFIX,science.org,🚀 节点选择',

            'DOMAIN-SUFFIX,wiley.scienceconnect.io,🎯 全球直连',

            'DOMAIN-SUFFIX,onlinelibrary.wiley.com,🎯 全球直连',

            'DOMAIN-SUFFIX,reaxys.com,🎯 全球直连',

            'DOMAIN-SUFFIX,cnki.net,🎯 全球直连',

            'DOMAIN,pubmed.ncbi.nlm.nih.gov,🎯 全球直连',

            'DOMAIN-SUFFIX,sciencedirect.com,🎯 全球直连',


            'DOMAIN-SUFFIX,nju.edu.cn,🎯 全球直连',

            'DOMAIN-SUFFIX,nature.com,🎯 全球直连',

            'DOMAIN-SUFFIX,apikey.casa,🎯 全球直连',

            'DOMAIN,pubs.rsc.org,🎯 全球直连',

            'DOMAIN,pubs.acs.org,🎯 全球直连',

            'DOMAIN-SUFFIX,webofscience.com,🎯 全球直连',

            'DOMAIN-SUFFIX,webofknowledge.com,🎯 全球直连',


            /* --------------------------------------------
             * 国内规则集
             * --------------------------------------------
             */

            'RULE-SET,applications,🎯 全球直连',

            'RULE-SET,private,🎯 全球直连',

            'RULE-SET,lancidr,🎯 全球直连',

            'RULE-SET,cncidr,🎯 全球直连',

            'RULE-SET,LocalAreaNetwork,🎯 全球直连',

            'RULE-SET,UnBan,🎯 全球直连',

            'RULE-SET,GoogleCN,🎯 全球直连',

            'RULE-SET,SteamCN,🎯 全球直连',

            'RULE-SET,ChinaDomain,🎯 全球直连',

            'RULE-SET,ChinaCompanyIp,🎯 全球直连',


            /* --------------------------------------------
             * GEOIP
             * --------------------------------------------
             */

            'GEOIP,LAN,🎯 全球直连,no-resolve',

            'GEOIP,CN,🎯 全球直连,no-resolve',


            /* --------------------------------------------
             * Apple
             * --------------------------------------------
             */

            'RULE-SET,Apple,🍎 苹果服务',

            'RULE-SET,icloud,🍎 苹果服务',

            'RULE-SET,apple,🍎 苹果服务',


            /* --------------------------------------------
             * Google FCM
             * --------------------------------------------
             */

            'RULE-SET,GoogleFCM,📢 谷歌FCM',

            'RULE-SET,google,📢 谷歌FCM',


            /* --------------------------------------------
             * Media
             * --------------------------------------------
             */

            'RULE-SET,ProxyMedia,🌍 国外媒体',


            /* --------------------------------------------
             * Microsoft
             * --------------------------------------------
             */

            'RULE-SET,Microsoft,Ⓜ️ 微软服务',


            /* --------------------------------------------
             * Telegram
             * --------------------------------------------
             */

            'RULE-SET,Telegram,📲 电报信息',

            'RULE-SET,telegramcidr,📲 电报信息',

            'RULE-SET,tld-not-cn,📲 电报信息',


            /* --------------------------------------------
             * 广告拦截
             * --------------------------------------------
             */

            'RULE-SET,BanAD,🛑 全球拦截',

            'RULE-SET,AD,🛑 全球拦截',

            'RULE-SET,EasyList,🛑 全球拦截',

            'RULE-SET,EasyListChina,🛑 全球拦截',

            'RULE-SET,EasyPrivacy,🛑 全球拦截',

            'RULE-SET,ProgramAD,🍃 应用净化',

            'RULE-SET,reject,🛑 全球拦截',

            'RULE-SET,BanProgramAD,🍃 应用净化',

            /* --------------------------------------------
             * 内网 / 保留地址
             * --------------------------------------------
             */

            'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',

            'IP-CIDR,0.0.0.0/8,DIRECT,no-resolve',

            'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',

            'IP-CIDR,100.64.0.0/10,DIRECT,no-resolve',

            'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',

            'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',

            'IP-CIDR,198.18.0.0/16,DIRECT,no-resolve',

            'IP-CIDR,224.0.0.0/4,DIRECT,no-resolve',

            'IP-CIDR6,::1/128,DIRECT,no-resolve',

            'IP-CIDR6,fc00::/7,DIRECT,no-resolve',

            'IP-CIDR6,fe80::/10,DIRECT,no-resolve',

            'IP-CIDR6,fd00::/8,DIRECT,no-resolve',


            /* --------------------------------------------
             * 最终匹配
             * --------------------------------------------
             *
             * MATCH 必须最后。
             */
            'MATCH,🐟 漏网之鱼'
        ],


        /* ====================================================
         * Rule Providers
         * ====================================================
         *
         * 这里不再强制指定 path。
         *
         * 原因：
         * 新版 Mihomo 可以在 HTTP Provider 中省略 path，
         * 从而避免旧式 path 与 Windows Service runtime
         * bundle 发生冲突。
         */
        'rule-providers': {

            /* --------------------------------------------
             * ACL4SSR
             * --------------------------------------------
             */

            'LocalAreaNetwork': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/LocalAreaNetwork.yaml'
            },


            'UnBan': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/UnBan.yaml'
            },


            'GoogleCN': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/Ruleset/GoogleCN.yaml'
            },


            'Microsoft': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/Ruleset/Microsoft.yaml'
            },


            'SteamCN': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/Ruleset/SteamCN.yaml'
            },


            'ChinaDomain': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/ChinaDomain.yaml'
            },


            'ChinaCompanyIp': {
                'type': 'http',
                'behavior': 'ipcidr',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/ChinaCompanyIp.yaml'
            },


            'BanAD': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/BanAD.yaml'
            },


            'BanProgramAD': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/BanProgramAD.yaml'
            },


            'GoogleFCM': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/Ruleset/GoogleFCM.yaml'
            },


            'Apple': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/Apple.yaml'
            },


            'Telegram': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/Ruleset/Telegram.yaml'
            },


            'ProxyMedia': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/ProxyMedia.yaml'
            },


            'ProxyLite': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/ACL4SSR/ACL4SSR@master/Clash/Providers/ProxyLite.yaml'
            },


            /* --------------------------------------------
             * 自定义广告规则
             * --------------------------------------------
             */

            'AD': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://raw.githubusercontent.com/earoftoast/clash-rules/main/AD.yaml'
            },


            'EasyList': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://raw.githubusercontent.com/earoftoast/clash-rules/main/EasyList.yaml'
            },


            'EasyListChina': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://raw.githubusercontent.com/earoftoast/clash-rules/main/EasyListChina.yaml'
            },


            'EasyPrivacy': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'yaml',
                'interval': 86400,

                'url':
                    'https://raw.githubusercontent.com/earoftoast/clash-rules/main/EasyPrivacy.yaml'
            },


            'ProgramAD': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'yaml',
                'interval': 86400,

                // 修复旧版本中：
                // 'path': ' ./rules/ProgramAD.yaml'
                //
                // 前面多一个空格的问题。
                // 现在直接省略 path。
                'url':
                    'https://raw.githubusercontent.com/earoftoast/clash-rules/main/ProgramAD.yaml'
            },


            /* --------------------------------------------
             * Loyalsoldier
             * --------------------------------------------
             */

            'reject': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'text',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/reject.txt'
            },


            'icloud': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'text',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/icloud.txt'
            },


            'apple': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'text',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/apple.txt'
            },


            'direct': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'text',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/direct.txt'
            },


            'private': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'text',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/private.txt'
            },


            'cncidr': {
                'type': 'http',
                'behavior': 'ipcidr',
                'format': 'text',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/cncidr.txt'
            },


            'lancidr': {
                'type': 'http',
                'behavior': 'ipcidr',
                'format': 'text',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/lancidr.txt'
            },


            'applications': {
                'type': 'http',
                'behavior': 'classical',
                'format': 'text',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/applications.txt'
            },


            'google': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'text',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/google.txt'
            },


            'tld-not-cn': {
                'type': 'http',
                'behavior': 'domain',
                'format': 'text',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/tld-not-cn.txt'
            },


            'telegramcidr': {
                'type': 'http',
                'behavior': 'ipcidr',
                'format': 'text',
                'interval': 86400,

                'url':
                    'https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/telegramcidr.txt'
            }
        }
    }
};


/* ============================================================
 * Extra
 * ============================================================
 *
 * Extra：
 * 对 rules / proxies / rule-providers
 * 执行 prepend / append。
 */
const Extra = {

    /* --------------------------------------------------------
     * 家用
     * --------------------------------------------------------
     */
    '家用': {

        preExtra: [],

        appExtra: []
    },


    /* --------------------------------------------------------
     * 公司用
     * --------------------------------------------------------
     */
    '公司用': {

        preExtra: [

            /* --------------------------------------------
             * Rules（最高优先级前置规则）
             * --------------------------------------------
             */
            [
                'rules',
                [
                    // 校园网 / 局域网常见私网段提前直连
                    'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
                    'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
                    'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
                    'IP-CIDR,100.64.0.0/10,DIRECT,no-resolve',

                    // 若后续改用 Apollo/Sunshine 或 RustDesk，取消下面注释即可：
                    'PROCESS-NAME,crossdesk.exe,DIRECT',
                    'PROCESS-NAME,kuku-remote-app.exe,DIRECT',
                    'SRC-PORT,52888,DIRECT',
                    'DST-PORT,52888,DIRECT',
                ]
            ],


            /* --------------------------------------------
             * Reqable 节点
             * --------------------------------------------
             */
            [
                'proxies',
                [
                    {
                        name: 'Reqable',

                        type: 'http',

                        server: '127.0.0.1',

                        port: 9000
                    }
                ]
            ],


            /* --------------------------------------------
             * Rule Providers
             * --------------------------------------------
             *
             * 对象型字段，现在 prepend 已支持。
             */
            [
                'rule-providers',
                {}
            ]
        ],


        appExtra: [

            /* --------------------------------------------
             * Rules
             * --------------------------------------------
             */
            [
                'rules',
                []
            ],


            /* --------------------------------------------
             * Proxies
             * --------------------------------------------
             */
            [
                'proxies',
                []
            ],


            /* --------------------------------------------
             * Rule Providers
             * --------------------------------------------
             */
            [
                'rule-providers',
                {}
            ]
        ]
    }
};


/* ============================================================
 * main
 * ============================================================
 *
 * Clash Verge Rev 全局扩展脚本入口。
 */
function main(config, profileName) {

    /*
     * 对所有订阅使用“公司用”配置。
     *
     * /^.*$/：
     * 匹配所有配置文件名称。
     */
    addConfig(
        /^.*$/,
        '公司用',
        config,
        profileName
    );


    /*
     * 执行 Provider path 清理。
     *
     * 非常重要：
     * 必须放在所有 Sub / Extra 修改完成以后。
     *
     * 这样：
     *
     * 原订阅 proxy-providers
     *        +
     * 原订阅 rule-providers
     *        +
     * 脚本新增 rule-providers
     *
     * 都会统一检查。
     */
    sanitizeProviderPaths(config);


    /*
     * 修补 TUN 模式路由，防止劫持校园网直连与 RDP 3389 回包。
     */
    patchTunForCampusRdp(config);


    /*
     * 返回最终配置
     */
    return config;
}