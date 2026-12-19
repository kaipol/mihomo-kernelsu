/* Mihomo 面板 — 纯原生离线 SPA（不渲染远程 HTML，全部文本经转义后写入） */
'use strict';

/* ============ 工具 ============ */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  dashboard: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 9.5V20h11V9.5"/><path d="M10 20v-5h4v5"/>',
  proxies: '<path d="m12 3.5 8.5 4.5L12 12.5 3.5 8z"/><path d="m4.5 12.2 7.5 4 7.5-4"/><path d="m4.5 16 7.5 4 7.5-4"/>',
  folder: '<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  code: '<path d="m8 8-4.5 4L8 16"/><path d="m16 8 4.5 4L16 16"/><path d="M13.5 5l-3 14"/>',
  sliders: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
  tools: '<path d="m14.5 5.5 4-2 2 2-2 4M12 12l6.5 6.5M5 19l4.5-4.5M7 7l3 3M4 4l5 5"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20.5 3.5v5h-5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5 5l1.7 1.7M17.3 17.3 19 19M19 5l-1.7 1.7M6.7 17.3 5 19"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 8l-4 4 4 4"/><path d="M6 12h11"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 6.2A9.4 9.4 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-2.8 3.5M6.1 8.5A16.5 16.5 0 0 0 2.5 12S6 18 12 18c1.2 0 2.3-.2 3.2-.6"/><path d="M9.5 9.7a3 3 0 0 0 4.6 3.4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m4.5 12.5 5 5L19.5 7"/>',
  chevron: '<path d="m6 9.5 6 6 6-6"/>',
  gauge: '<path d="M4.5 19a9 9 0 1 1 15 0"/><path d="M12 14.5 15.5 9"/><circle cx="12" cy="14.5" r="1.4" fill="currentColor" stroke="none"/><path d="M3.8 19h16.4"/>',
  shuffle: '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
  devices: '<rect x="3" y="5" width="13" height="11" rx="1.5"/><path d="M7 20h5M9.5 16v4"/><rect x="18" y="9" width="4" height="9" rx="1"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
  zap: '<path d="M13 2.8 4.5 13.5H11L10 21.2l8.5-10.7H12z"/>',
  shield: '<path d="M12 3l7 3v5c0 4.6-3 8.2-7 10-4-1.8-7-5.4-7-10V6z"/><path d="m9 11.8 2.2 2.2 4.3-4.3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.4 2.6 3.6 5.7 3.6 9s-1.2 6.4-3.6 9c-2.4-2.6-3.6-5.7-3.6-9S9.6 5.6 12 3z"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  repeat: '<path d="M20 12a8 8 0 0 1-11.7 7.1M4 12a8 8 0 0 1 11.7-7.1"/><path d="M18.7 3.8v4.6h-4.6M5.3 20.2v-4.6h4.6"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 1 0-6.4-6.4l-1.5 1.5"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 1 0 6.4 6.4l1.5-1.5"/>',
  activity: '<path d="M3 12h4l2.5-6 4 12L16 12h5"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5"/><path d="M5 20h14"/>',
  upload: '<path d="M12 15V4M7 9l5-5 5 5"/><path d="M5 20h14"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  cpu: '<rect x="5" y="5" width="14" height="14" rx="3"/><rect x="9.5" y="9.5" width="5" height="5" rx="1.2"/><path d="M9 5V3M15 5V3M9 21v-2M15 21v-2M5 9H3M5 15H3M21 9h-2M21 15h-2"/>',
  power: '<path d="M12 3v8"/><path d="M6.3 6.5a8 8 0 1 0 11.4 0"/>',
  save: '<path d="M5 3.5h11L20 7.5v13H5z"/><path d="M8 3.5V9h7.5V3.5"/><path d="M8 20.5v-6h8v6"/>',
  trash: '<path d="M4.5 6.5h15M9.5 6V4h5v2M6.5 6.5l1 13.5h9l1-13.5"/><path d="M10 10.5v6M14 10.5v6"/>',
  alert: '<path d="M12 4.5 21 20H3z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r="0.6" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r="0.7" fill="currentColor" stroke="none"/>',
  file: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M9.5 12h6M9.5 15.5h6"/>',
  more: '<circle cx="12" cy="5" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.6" fill="currentColor" stroke="none"/>',
  sort: '<path d="M3 6h18M3 12h12M3 18h6"/>',
  latency: '<path d="M3 19h18M4 6l9 9 6-6"/><circle cx="19" cy="9" r="1.6" fill="currentColor"/>',
  arrowRight: '<path d="M4 12h15M14 6l6 6-6 6"/>'
};
function icon(name, cls) {
  return '<svg class="icon' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (ICONS[name] || '') + '</svg>';
}
function iconEl(name, cls) {
  const t = document.createElement('template');
  t.innerHTML = icon(name, cls);
  return t.content.firstElementChild;
}
let logoUid = 0;
function logoSVG(size) {
  logoUid += 1;
  const id = 'lg' + logoUid;
  return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 48 48" role="img" aria-label="Mihomo 标志" focusable="false">' +
    '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">' +
    '<stop offset="0" stop-color="#6366f1"/><stop offset="1" stop-color="#0d9488"/></linearGradient></defs>' +
    '<rect x="2" y="2" width="44" height="44" rx="14" fill="url(#' + id + ')"/>' +
    '<path d="M12 35V19.5c0-1.4 1.7-2.2 2.8-1.3L24 26l9.2-7.8c1.1-.9 2.8-.1 2.8 1.3V35" fill="none" stroke="#ffffff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle cx="24" cy="13.5" r="2.4" fill="#ffffff"/></svg>';
}
function fillLogos() {
  $$('[data-logo]').forEach((el) => {
    const size = el.closest('.unlock-brand') ? 58 : (el.closest('.mobile-topbar') ? 34 : 40);
    el.innerHTML = logoSVG(size);
  });
}

/* ============ 状态 ============ */
const SESSION_KEY = 'mihomo-key';
const THEME_KEY = 'mihomo-theme';
const DELAY_TARGET_KEY = 'mihomo-delay-target';
const DEFAULT_DELAY_URL = 'https://www.gstatic.com/generate_204';
const DELAY_TARGETS = [
  {label:'Google · 204',url:DEFAULT_DELAY_URL,expected:'204'},
  {label:'Cloudflare · 204',url:'https://cp.cloudflare.com/generate_204',expected:'204'},
  {label:'Android · 204',url:'https://connectivitycheck.gstatic.com/generate_204',expected:'204'}
];
function normalizeDelayUrl(value) {
  if (typeof value !== 'string' || value.length > 512) return '';
  try {
  const parsed = new URL(value.trim());
  const host = parsed.hostname.toLowerCase(), ipHost = host.replace(/^\[|\]$/g,'');
    const ipv4 = ipHost.split('.').map(Number);
    const privateV4 = ipv4.length === 4 && ipv4.every(n => Number.isInteger(n) && n >= 0 && n <= 255) &&
      (ipv4[0] === 0 || ipv4[0] === 10 || ipv4[0] === 127 || ipv4[0] >= 224 ||
       (ipv4[0] === 169 && ipv4[1] === 254) || (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31) ||
       (ipv4[0] === 192 && ipv4[1] === 168) || (ipv4[0] === 100 && ipv4[1] >= 64 && ipv4[1] <= 127));
    const privateV6 = ipHost === '::' || ipHost === '::1' || /^f[cd]/i.test(ipHost) || /^fe[89ab]/i.test(ipHost) || /^ff/i.test(ipHost);
    if (parsed.protocol !== 'https:' || !host || parsed.username || parsed.password || parsed.hash || privateV4 || privateV6 ||
        host === 'localhost' || /\.(?:localhost|local|lan|home\.arpa)$/.test(host)) return '';
    return parsed.href;
  } catch (_) { return ''; }
}
function readDelayUrl() {
  try { return normalizeDelayUrl(localStorage.getItem(DELAY_TARGET_KEY)) || DEFAULT_DELAY_URL; }
  catch (_) { return DEFAULT_DELAY_URL; }
}
function delayExpected(url) {
  return DELAY_TARGETS.find(target => target.url === url)?.expected || '200-299';
}
function delayTargetName(url) {
  const preset = DELAY_TARGETS.find(target => target.url === url);
  if (preset) return preset.label;
  try {
    const parsed = new URL(url);
    const suffix = parsed.pathname === '/' ? '' : parsed.pathname;
    return (parsed.hostname + suffix).slice(0,42);
  } catch (_) { return '自定义 HTTPS'; }
}
function testDelayTargetUrl(value) {
  if (normalizeDelayUrl(value)) return true;
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash && url.hostname.length <= 253 && url.href.length <= 512;
  } catch (_) { return false; }
}
const state = {
  key: null,
  locked: true,
  activePage: 'dashboard',
  listData: null,
  configData: null,
  dashboardRendered: false,
  proxiesData: null,
  proxiesRendered: false,
  proxySort: 'delay',
  delayUrl: readDelayUrl(),
  profileSort: 'default',
  selectingGroup: null,
  proxyCurrentGroup: '',
  proxySearchTerm: '',
  busyGroups: new Set(),
  busyNodes: new Set(),
  busyProfiles: new Set(),
  profilesRendered: false,
  scriptLoaded: false,
  scriptSaved: '',
  scriptDirty: false,
  scriptRendered: false,
  rulesData: [],
  ruleProviders: [],
  ruleProvidersError: '',
  rulesLoaded: false,
  rulesShown: 80,
  ruleSearchTerm: '',
  connList: [],
  connectionsLoaded: false,
  connError: null,
  connSearchTerm: '',
  busyConns: new Set(),
  settingsPanel: 'tools',
  tunBusy: false,
  outboundCheckBusy: false,
  outboundResult: null,
  modeBusy: false,
  trafficScope: 'device',
  deviceUsage: null,
  prevTotals: null,
  prevTs: 0,
  lastRates: null,
  totals: null,
  chartDown: [],
  chartUp: [],
  connCount: null,
  publicIp: '',
  publicIpPlace: '',
  publicIpCode: '',
  publicIpAt: 0,
  publicIpRequest: null,
  publicIpSource: '',
  publicIpRoute: '',
  publicIpError: '',
};

/* ============ 接口（契约固定） ============ */
const CORE_BASE = 'http://127.0.0.1:9090';
const CGI_BASE = 'http://127.0.0.1:9091/cgi-bin/api.sh';
class ApiError extends Error {
  constructor(message, code) { super(message); this.code = code || 0; }
}
async function fetchJson(url, options) {
  let resp;
  try {
    resp = await fetch(url, options);
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    throw new ApiError('网络请求失败，请确认后端服务已启动（' + (e && e.message ? e.message : '连接失败') + '）', 0);
  }
  const text = await resp.text();
  let data = null;
  if (text && text.trim()) {
    try { data = JSON.parse(text); } catch (e) { data = null; }
  }
  if (resp.status === 401) {
    handleUnauthorized();
    throw new ApiError((data && (data.error || data.message)) || '密钥无效或已失效（401）', 401);
  }
  if (!resp.ok) {
    throw new ApiError((data && (data.error || data.message)) || ('请求失败（HTTP ' + resp.status + '）'), resp.status);
  }
  if (data === null && text && text.trim()) {
    throw new ApiError('服务端返回了无法解析的响应', resp.status);
  }
  return data;
}
function coreRequest(method, path, body) {
  const opts = { method, headers: {}, cache: 'no-store' };
  if (state.key) opts.headers.Authorization = 'Bearer ' + state.key;
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  return fetchJson(CORE_BASE + path, opts);
}
function cgi(action, fields, requestOptions) {
  const payload = Object.assign({ key: state.key || '' }, fields || {});
  const options = {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify(payload)
  };
  if (requestOptions && requestOptions.signal) options.signal = requestOptions.signal;
  return fetchJson(CGI_BASE + '?action=' + encodeURIComponent(action), options).then((data) => {
    if (!data || typeof data.ok !== 'boolean') throw new ApiError('管理接口返回为空，请检查 data/cgi.log');
    if (data.ok === false) {
      if (data.code === 401) handleUnauthorized();
      throw new ApiError(data.error || '操作失败', data.code || 0);
    }
    return data;
  });
}
const api = {
  configs: async () => {
    const [cfg, version] = await Promise.all([coreRequest('GET', '/configs'), coreRequest('GET', '/version').catch(() => null)]);
    return { ...cfg, mode: String(cfg.mode || 'rule').toLowerCase(), version: version?.version };
  },
  patchConfigs: (body) => coreRequest('PATCH', '/configs', body),
  proxies: () => coreRequest('GET', '/proxies'),
  selectProxy: (group, node) => coreRequest('PUT', '/proxies/' + encodeURIComponent(group), { name: node }),
  nodeDelay: (name, target = state.delayUrl) => {
    const url = normalizeDelayUrl(target) || DEFAULT_DELAY_URL;
    const params = new URLSearchParams({timeout:String(state.listData?.delay_timeout || 5000),url});
    const expected = delayExpected(url);
    if (expected) params.set('expected',expected);
    return coreRequest('GET','/proxies/' + encodeURIComponent(name) + '/delay?' + params.toString());
  },
  unfixProxy: group => coreRequest('DELETE', '/proxies/' + encodeURIComponent(group)),
  rules: () => coreRequest('GET', '/rules'),
  ruleProviders: () => coreRequest('GET', '/providers/rules'),
  connections: () => coreRequest('GET', '/connections'),
  deleteConnection: (id) => coreRequest('DELETE', '/connections/' + encodeURIComponent(id)),
  deleteAllConnections: () => coreRequest('DELETE', '/connections')
};

/* ============ 通用 UI ============ */
function toast(message, type) {
  const region = $('#toastRegion');
  if (!region) return;
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' error' : '');
  el.appendChild(iconEl(type === 'error' ? 'alert' : 'check', 'sm'));
  const span = document.createElement('span');
  span.textContent = message;
  el.appendChild(span);
  region.appendChild(el);
  while (region.children.length > 3) region.firstChild.remove();
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 340); }, 3200);
}
function setBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) {
    if (btn.dataset.busy === '1') return;
    btn.dataset.busy = '1';
    btn.dataset.origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.classList.add('spinning');
    btn.innerHTML = '';
    const sp = document.createElement('span');
    sp.className = 'spinner';
    sp.setAttribute('aria-hidden', 'true');
    btn.appendChild(sp);
    if (label) {
      const s = document.createElement('span');
      s.className = 'btn-label';
      s.textContent = label;
      btn.appendChild(s);
    }
  } else {
    if (btn.dataset.busy !== '1') return;
    delete btn.dataset.busy;
    btn.disabled = false;
    btn.classList.remove('spinning');
    btn.innerHTML = btn.dataset.origHtml || '';
    delete btn.dataset.origHtml;
  }
}
function setBusyAll(action, busy, label) {
  $$('[data-action="' + action + '"]').forEach((b) => setBusy(b, busy, label));
}
function clearAlert(page) {
  const region = pageAlertRegion(page);
  if (region) region.innerHTML = '';
}
function pageAlertRegion(page) {
  return document.querySelector('[data-page="' + page + '"] [data-alert-region]');
}
function showAlert(page, type, titleText, descText, retryAction) {
  const region = pageAlertRegion(page);
  if (!region) return;
  region.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'alert ' + (type === 'error' ? 'alert-danger' : type === 'warn' ? 'alert-warn' : 'alert-info');
  box.setAttribute('role', type === 'error' ? 'alert' : 'status');
  box.appendChild(iconEl(type === 'error' ? 'alert' : (type === 'warn' ? 'alert' : 'info')));
  const body = document.createElement('div');
  body.style.flex = '1';
  body.style.minWidth = '0';
  if (titleText) {
    const b = document.createElement('b');
    b.textContent = titleText;
    body.appendChild(b);
  }
  if (descText) {
    const p = document.createElement('span');
    p.textContent = descText;
    if (titleText) body.appendChild(document.createElement('br'));
    body.appendChild(p);
  }
  box.appendChild(body);
  if (retryAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-outline';
    btn.dataset.action = retryAction;
    btn.appendChild(iconEl('refresh', 'sm'));
    const s = document.createElement('span');
    s.textContent = '重试';
    btn.appendChild(s);
    box.appendChild(btn);
  }
  region.appendChild(box);
}
function loadingHTML(text) {
  return '<div class="loading-box"><span class="spinner" aria-hidden="true" style="width:26px;height:26px;border-width:3px"></span><span>' + esc(text || '加载中…') + '</span></div>';
}
function errorStateHTML(titleText, descText, action, btnLabel) {
  return '<div class="empty-state"><span class="empty-ico">' + icon('alert', 'lg') + '</span><h3>' + esc(titleText) + '</h3><p>' + esc(descText || '') + '</p>' +
    (action ? '<button type="button" class="btn btn-primary" data-action="' + esc(action) + '">' + icon('refresh') + '<span>' + esc(btnLabel || '重试') + '</span></button>' : '') + '</div>';
}
function emptyStateHTML(iconName, titleText, descText, action, btnLabel, btnIcon) {
  return '<div class="empty-state"><span class="empty-ico">' + icon(iconName, 'lg') + '</span><h3>' + esc(titleText) + '</h3><p>' + esc(descText || '') + '</p>' +
    (action ? '<button type="button" class="btn btn-primary" data-action="' + esc(action) + '">' + icon(btnIcon || 'plus') + '<span>' + esc(btnLabel || '添加') + '</span></button>' : '') + '</div>';
}
function fmtBytes(n) {
  if (!isNum(n) || n < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return (i === 0 ? String(Math.round(v)) : v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)) + ' ' + units[i];
}
function fmtRateParts(n) {
  if (!isNum(n) || n < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return (i === 0 ? String(Math.round(v)) : v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)) + ' <small>' + units[i] + '/s</small>';
}
function fmtUptime(sec) {
  if (!isNum(sec) || sec < 0) return '—';
  const s = Math.floor(sec);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (d > 0) return d + ' 天 ' + h + ' 小时';
  if (h > 0) return h + ' 小时 ' + m + ' 分';
  if (m > 0) return m + ' 分 ' + ss + ' 秒';
  return ss + ' 秒';
}
function fmtDate(tsSec) {
  if (!isNum(tsSec) || tsSec <= 0) return '从未更新';
  try {
    return new Date(tsSec * 1000).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  } catch (e) { return '从未更新'; }
}
function fmtClock(d) {
  try { return d.toLocaleTimeString('zh-CN', { hour12: false }); } catch (e) { return ''; }
}
function delayInfo(delay) {
  if (!isNum(delay)) return { cls: '', text: '--' };
  if (delay <= 0) return { cls: 'bad', text: '超时' };
  if (delay <= 300) return { cls: 'good', text: delay + ' ms' };
  if (delay <= 800) return { cls: 'warn', text: delay + ' ms' };
  return { cls: 'bad', text: delay + ' ms' };
}
function nodeDelayValue(proxy) {
  if (proxy && Array.isArray(proxy.history) && proxy.history.length) {
    for (let i = proxy.history.length - 1; i >= 0; i--) {
      const item = proxy.history[i];
      if (item && item.url === state.delayUrl && isNum(item.delay)) return item.delay;
    }
  }
  if (state.delayUrl === DEFAULT_DELAY_URL && proxy && isNum(proxy.delay)) return proxy.delay;
  return null;
}

/* ============ 主题 ============ */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* 忽略 */ }
  refreshThemeButtons();
  requestAnimationFrame(drawChart);
}
function currentTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}
function refreshThemeButtons() {
  const dark = currentTheme() === 'dark';
  $$('[data-action="toggle-theme"]').forEach((btn) => {
    btn.innerHTML = icon(dark ? 'sun' : 'moon');
    btn.title = dark ? '切换到亮色' : '切换到暗色';
  });
}
window.refreshThemeButtons = refreshThemeButtons;
function initTheme() {
  let stored = null;
  try { stored = localStorage.getItem(THEME_KEY); } catch (e) { /* 忽略 */ }
  if (stored === 'dark' || stored === 'light') {
    document.documentElement.dataset.theme = stored;
  } else {
    const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }
}

/* ============ 导航与路由 ============ */
const NAV = [
  { page: 'dashboard', label: '仪表盘', icon: 'dashboard' },
  { page: 'proxies', label: '代理', icon: 'proxies' },
  { page: 'profiles', label: '配置', icon: 'folder' },
  { page: 'settings', label: '工具', icon: 'tools' }
];
const PAGE_TITLES = { dashboard: '仪表盘', proxies: '代理', profiles: '配置', script: '脚本与规则', settings: '工具' };
const PANEL_ROUTES = {tools:'',basic:'basic',apps:'apps',diagnostics:'requests',live:'connections',geo:'geo',network:'network',resources:'resources',backup:'backup',theme:'theme',language:'language'};
const ROUTE_PANELS = Object.fromEntries(Object.entries(PANEL_ROUTES).map(([panel, route]) => [route,panel]));
const ROUTE_BASE = window.location.pathname === '/ui' || window.location.pathname.startsWith('/ui/') ? '/ui' : '';
function uiRoute() {
  let route;
  if (state.activePage === 'settings') route = '/setting' + (PANEL_ROUTES[state.settingsPanel] ? '/' + PANEL_ROUTES[state.settingsPanel] : '');
  else if (state.activePage === 'script') route = '/setting/script';
  else route = '/' + (state.activePage === 'dashboard' ? 'dashboard' : state.activePage);
  return ROUTE_BASE + route + '/';
}
function syncUiRoute(replace = false) {
  const target = uiRoute();
  if (window.location.pathname === target && !window.location.search && !window.location.hash) return;
  if (replace) window.history.replaceState({mfw:true},'',target);
  else window.history.pushState({mfw:true},'',target);
}
function parseUiRoute() {
  let path = window.location.pathname;
  if ((path === '/' || path === '/ui' || path === '/ui/') && window.location.hash.startsWith('#/')) path = window.location.hash.slice(1);
  if (path === '/ui') path = '/';
  else if (path.startsWith('/ui/')) path = path.slice(3);
  const parts = path.split('/').filter(Boolean);
  if (!parts.length) return {page:'dashboard',panel:'tools'};
  if (parts[0] === 'setting') {
    if (parts[1] === 'script') return {page:'script',panel:'tools'};
    return {page:'settings',panel:ROUTE_PANELS[parts[1] || ''] || 'tools'};
  }
  if (['dashboard','proxies','profiles'].includes(parts[0])) return {page:parts[0],panel:'tools'};
  if (parts[0] === 'script') return {page:'script',panel:'tools'};
  return {page:'dashboard',panel:'tools'};
}
function applyUiRoute() {
  if (state.locked) return;
  const route = parseUiRoute();
  if (route.page === 'settings') {
    if (state.activePage !== 'settings') {
      state.settingsPanel = route.panel;
      enterPage('settings',true);
    } else if (state.settingsPanel !== route.panel) MfwControls.panel(route.panel,null,true);
  } else if (state.activePage !== route.page) enterPage(route.page,true);
}
window.syncUiRoute = syncUiRoute;
function buildNav() {
  $$('[data-nav]').forEach((container) => {
    const isBottom = container.classList.contains('bottom-nav');
    container.innerHTML = '';
    NAV.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav-btn' + (item.page === state.activePage ? ' active' : '');
      btn.dataset.navbtn = item.page;
      btn.setAttribute('aria-label', item.label);
      if (isBottom) {
        const wrap = document.createElement('span');
        wrap.className = 'nav-ico-wrap';
        wrap.appendChild(iconEl(item.icon));
        btn.appendChild(wrap);
        const lab = document.createElement('span');
        lab.className = 'nav-label';
        lab.textContent = ({ script: '脚本', settings: '工具' })[item.page] || item.label;
        btn.appendChild(lab);
      } else {
        btn.appendChild(iconEl(item.icon));
        const lab = document.createElement('span');
        lab.className = 'nav-label';
        lab.textContent = item.label;
        btn.appendChild(lab);
      }
      container.appendChild(btn);
    });
  });
}
function updateNavActive() {
  const activePage = state.activePage === 'script' ? 'settings' : state.activePage;
  $$('[data-navbtn]').forEach((btn) => {
    const on = btn.dataset.navbtn === activePage;
    btn.classList.toggle('active', on);
    if (on) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
  });
}
function enterPage(page, fromRoute = false) {
  if (!Object.prototype.hasOwnProperty.call(PAGE_TITLES, page)) page = 'dashboard';
  if (state.activePage === 'settings' && page !== 'settings') MfwControls.leave();
  if (state.activePage === 'dashboard' && page !== 'dashboard') cancelPublicIp();
  state.activePage = page;
  $('#profileAddFab').hidden = page !== 'profiles';
  $('#proxyDelayFab').hidden = page !== 'proxies';
  document.body.classList.toggle('catalog-active', page === 'profiles' || page === 'proxies');
  document.body.classList.toggle('dashboard-active', page === 'dashboard');
  document.body.classList.toggle('basic-active', page === 'settings' && state.settingsPanel === 'basic');
  document.body.classList.toggle('settings-child-active', page === 'script' || (page === 'settings' && state.settingsPanel !== 'tools'));
  $$('[data-page]').forEach((sec) => { sec.hidden = sec.dataset.page !== page; });
  updateNavActive();
  document.title = PAGE_TITLES[page] + ' · Mihomo 面板';
  stopPolling();
  if (page === 'dashboard') { loadDashboard(); startPollingFor('dashboard'); }
  else if (page === 'proxies') { loadProxies(); }
  else if (page === 'profiles') { loadProfiles(); }
  else if (page === 'script') { loadScriptPage(); }
  else if (page === 'settings') MfwControls.panel(state.settingsPanel || 'tools',null,fromRoute);
  window.scrollTo({ top: 0, behavior: 'auto' });
  if (!fromRoute) syncUiRoute();
}
function reloadCurrentPage() {
  const pages = state.activePage;
  if (pages === 'dashboard') loadDashboard();
  else if (pages === 'proxies') loadProxies();
  else if (pages === 'profiles') loadProfiles();
  else if (pages === 'script') {
    if (state.scriptDirty) toast('脚本有未保存的编辑，已保留当前内容');
    else loadScript(true);
    loadRules();
  } else if (pages === 'settings') {
    MfwControls.panel(state.settingsPanel || 'tools');
  }
}

/* ============ 轮询（仅可见页面，无后台轮询） ============ */
let pollTimer = null;
let trafficRequest = null;
let streamRetryAt = 0;
let connPolling = false;
function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  if (trafficRequest) trafficRequest.abort();
  trafficRequest = null;
  state.prevTotals = null;
}
function startPollingFor(page) {
  stopPolling();
  if (document.hidden || state.locked) return;
  if (page === 'dashboard') {
    tickDashboard();
    pollTimer = setInterval(tickDashboard, 1000);
  } else if (page === 'settings') {
    tickConnections();
    pollTimer = setInterval(() => { if (!document.hidden) tickConnections(); }, 2000);
  }
}
document.addEventListener('visibilitychange', () => {
  if (state.locked) return;
  if (document.hidden) { stopPolling(); cancelPublicIp(); return; }
  if (state.activePage === 'dashboard') { startPollingFor('dashboard'); refreshPublicIp(); }
  else if (state.activePage === 'settings' && state.settingsPanel === 'live') startPollingFor('settings');
});
let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(drawChart, 120);
});

/* ============ 核心列表（CGI list） ============ */
async function refreshList() {
  const data = await cgi('list');
  state.listData = data || {};
  state.listAt = performance.now();
  updateSideStatus();
  return state.listData;
}
function setStatusDot(running) {
  ['sideDot', 'topDot'].forEach((id) => {
    const dot = document.getElementById(id);
    if (!dot) return;
    dot.classList.toggle('on', running === true);
    dot.classList.toggle('off', running === false);
  });
}
function updateSideStatus() {
  const data = state.listData;
  const running = data ? !!data.running : null;
  setStatusDot(running);
  const text = document.getElementById('sideStatusText');
  if (text) text.textContent = data ? (running ? '内核运行中' : '内核未运行') : '未连接';
}

/* ============ 仪表盘 ============ */
function pushSample(down, up) {
  state.chartDown.push(down);
  state.chartUp.push(up);
  if (state.chartDown.length > 60) state.chartDown.shift();
  if (state.chartUp.length > 60) state.chartUp.shift();
}
function paintTrafficStats() {
  const set = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  if (state.lastRates) {
    set('statDownRate', fmtRateParts(state.lastRates.down));
    set('statUpRate', fmtRateParts(state.lastRates.up));
  }
  if (state.totals) {
    const down = Math.max(0, state.totals.down || 0);
    const up = Math.max(0, state.totals.up || 0);
    const sum = down + up;
    const ring = document.getElementById('dashboardUsageRing');
    if (ring) {
      ring.style.setProperty('--upload-pct', (sum ? up / sum * 100 : 50) + '%');
      ring.setAttribute('aria-label', (state.trafficScope === 'device' ? '本次开机上传 ' : '本次运行上传 ') + fmtBytes(up) + '，下载 ' + fmtBytes(down));
    }
    const downEl = document.getElementById('statTotalDown');
    const upEl = document.getElementById('statTotalUp');
    if (downEl) downEl.textContent = fmtBytes(down);
    if (upEl) upEl.textContent = fmtBytes(up);
  }
  const cc = document.getElementById('kernelConnCount');
  if (cc && state.connCount !== null) cc.textContent = String(state.connCount);
  const upEl = document.getElementById('kernelUptime');
  if (upEl && state.listData && isNum(state.listData.uptime)) {
    const elapsed = state.listData.running && state.listAt ? Math.floor((performance.now() - state.listAt) / 1000) : 0;
    upEl.textContent = fmtUptime(state.listData.uptime + elapsed);
  }
}
function applyTraffic(downRate, upRate, totalDown, totalUp) {
  state.lastRates = { down: downRate, up: upRate };
  state.totals = { down: totalDown, up: totalUp };
  MfwControls.updateUsage(state.listData, state.totals);
  pushSample(downRate, upRate);
  paintTrafficStats();
  drawChart();
}
function resetTraffic() {
  state.prevTotals = state.lastRates = state.totals = state.deviceUsage = null;
  state.chartDown = []; state.chartUp = [];
}
function switchTrafficScope(scope) {
  if (scope === state.trafficScope || state.locked || state.activePage !== 'dashboard') return;
  stopPolling();
  state.trafficScope = scope;
  resetTraffic();
  renderDashboardContent();
  startPollingFor('dashboard');
}
function showSample(data, rates) {
  const down = data.downloadTotal, up = data.uploadTotal;
  if (![down, up].every(v => Number.isSafeInteger(v) && v >= 0)) throw Error('累计流量无效');
  const now = performance.now();
  const dt = (now - state.prevTs) / 1000;
  const prev = state.prevTotals;
  if (!rates && prev && dt >= .2 && dt <= 10) {
    rates = {down: Math.max(0, down - prev.down) / dt, up: Math.max(0, up - prev.up) / dt};
  }
  state.prevTotals = {down, up};
  state.prevTs = now;
  if (data.usage && state.trafficScope === 'device') state.deviceUsage = data.usage;
  if (rates) applyTraffic(rates.down, rates.up, down, up);
  else {
    state.totals = {down, up};
    MfwControls.updateUsage(state.listData, state.totals);
    paintTrafficStats();
  }
  const stale = $('#trafficStale');
  if (stale) stale.hidden = true;
}
async function streamTraffic(request, heartbeat) {
  const response = await fetch(CORE_BASE + '/traffic', {
    headers:{Authorization:'Bearer ' + state.key}, cache:'no-store', signal:request.signal
  });
  if (response.status === 401) { if (request === trafficRequest) handleUnauthorized(); return; }
  if (!response.ok || !response.body?.getReader) throw Error('内核不支持实时流');
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let pending = '';
  try {
    while (request === trafficRequest && !request.signal.aborted) {
      const chunk = await reader.read();
      if (request !== trafficRequest) return;
      if (chunk.done) throw Error('实时流已结束');
      pending += decoder.decode(chunk.value, {stream:true});
      if (pending.length > 65536) throw Error('流量响应过长');
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const row = JSON.parse(line);
        if (![row.up,row.down].every(n => isNum(n) && n >= 0)) throw Error('实时速率无效');
        showSample({downloadTotal:row.downTotal, uploadTotal:row.upTotal}, row);
        heartbeat();
      }
    }
  } finally { reader.cancel().catch(() => {}); }
}
async function tickDashboard() {
  if (trafficRequest || document.hidden || state.locked || state.activePage !== 'dashboard') return;
  const request = new AbortController();
  trafficRequest = request;
  const device = state.trafficScope === 'device';
  const stream = !device && Date.now() >= streamRetryAt;
  let timer;
  const heartbeat = () => {
    clearTimeout(timer);
    timer = setTimeout(() => request.abort(), stream ? 4500 : 3000);
  };
  heartbeat();
  try {
    if (stream) return await streamTraffic(request, heartbeat);
    const data = device ? await cgi('device-traffic', {}, {signal:request.signal}) :
      await fetchJson(CORE_BASE + '/connections', {headers:{Authorization:'Bearer ' + state.key}, cache:'no-store', signal:request.signal});
    if (request !== trafficRequest) return;
    if (Array.isArray(data.connections)) state.connCount = data.connections.length;
    showSample(data);
  } catch (err) {
    if (request !== trafficRequest || state.locked) return;
    if (stream) streamRetryAt = Date.now() + 30000;
    if (device && err.code === 503) {
      switchTrafficScope('core');
      toast('设备网卡计数不可用，已切换至内核流量');
      return;
    }
    const stale = $('#trafficStale');
    if (stale) stale.hidden = false;
    state.lastRates = null;
    for (const el of $$('#statDownRate, #statUpRate')) el.textContent = '—';
  } finally {
    clearTimeout(timer);
    if (trafficRequest === request) trafficRequest = null;
  }
}
function drawChart() {
  const canvas = document.getElementById('trafficChart');
  if (!canvas || !canvas.isConnected) return;
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  if (!cssW || !cssH) return;
  const dpr = window.devicePixelRatio || 1;
  const tw = Math.round(cssW * dpr);
  const th = Math.round(cssH * dpr);
  if (canvas.width !== tw || canvas.height !== th) { canvas.width = tw; canvas.height = th; }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  const down = state.chartDown;
  const up = state.chartUp;
  const hint = document.getElementById('chartHint');
  if (down.length < 2) { if (hint) hint.hidden = false; return; }
  if (hint) hint.hidden = true;
  const rootStyle = getComputedStyle(document.documentElement);
  const colDown = (rootStyle.getPropertyValue('--chart-down') || '#4f5fd0').trim() || '#4f5fd0';
  const colUp = (rootStyle.getPropertyValue('--chart-up') || '#0d9488').trim() || '#0d9488';
  const colGrid = (rootStyle.getPropertyValue('--outline-strong') || '#b9c2d8').trim() || '#b9c2d8';
  const colText = (rootStyle.getPropertyValue('--on-surface-variant') || '#5b657c').trim() || '#5b657c';
  const padL = 8;
  const padR = 8;
  const padT = 16;
  const padB = 10;
  const W = cssW - padL - padR;
  const H = cssH - padT - padB;
  const peak = Math.max(0, ...down, ...up);
  const maxVal = Math.max(1, peak * 1.18);
  ctx.save();
  ctx.strokeStyle = colGrid;
  ctx.globalAlpha = 0.45;
  ctx.setLineDash([4, 5]);
  ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i += 1) {
    const y = padT + (H * i) / 3;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + W, y);
    ctx.stroke();
  }
  ctx.restore();
  ctx.setLineDash([]);
  ctx.fillStyle = colText;
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('峰值 ' + fmtBytes(peak) + '/s', padL + 2, 11);
  const X = (i) => padL + (W * i) / 59;
  const Y = (v) => padT + H - (v / maxVal) * H;
  function seriesPath(values) {
    const pts = values.map((v, i) => [X(i), Y(v)]);
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
    return pts;
  }
  function drawSeries(values, color) {
    const pts = seriesPath(values);
    const grad = ctx.createLinearGradient(0, padT, 0, padT + H);
    grad.addColorStop(0, color);
    grad.addColorStop(1, color);
    ctx.save();
    ctx.globalAlpha = 0.20;
    ctx.lineTo(pts[pts.length - 1][0], padT + H);
    ctx.lineTo(pts[0][0], padT + H);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();
    seriesPath(values);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  drawSeries(down, colDown);
  drawSeries(up, colUp);
}
function sourceLabel(profile) {
  if (profile.type === 'file') return profile.uri?.startsWith('picker:') ? '本地文件 · ' + profile.uri.slice(7) : profile.uri || '';
  try { return new URL(profile.uri).host; } catch (_) { return '在线订阅'; }
}
function typeLabel(type) {
  return type === 'file' ? '本地文件' : '在线订阅';
}
function renderDashboardContent() {
  const body = document.getElementById('dashboardBody');
  if (!body) return;
  const list = state.listData || {};
  const cfg = state.configData || {};
  const mode = typeof cfg.mode === 'string' && cfg.mode ? cfg.mode : 'rule';
  const device = state.trafficScope === 'device';
  body.innerHTML =
    '<section class="card dashboard-traffic" aria-label="网络速度">' +
      '<div class="card-head dash-traffic-head"><h3>' + icon('gauge') + '网络速度</h3>' +
        '<div class="dash-rates"><span>↑ <b id="statUpRate">—</b></span><span>↓ <b id="statDownRate">—</b></span></div></div>' +
      '<div class="traffic-scope"><div role="group" aria-label="统计范围">' +
        '<button type="button" data-action="traffic-device" aria-pressed="' + device + '">设备</button>' +
        '<button type="button" data-action="traffic-core" aria-pressed="' + !device + '">内核</button></div>' +
        '<small>' + (device ? '含直连 · 本次开机' : 'Mihomo · 本次运行') + '</small></div>' +
      '<p class="hint-text" id="trafficStale" hidden>实时流量连接中断，正在等待恢复…</p>' +
      '<div class="chart-wrap"><canvas id="trafficChart" aria-label="上下行速率曲线（近一分钟）"></canvas>' +
        '<div class="chart-hint" id="chartHint">等待流量采样…</div></div>' +
    '</section>' +
    '<div class="home-grid">' +
      '<section class="card dashboard-mode" aria-label="出站模式">' +
        '<div class="card-head"><h3>' + icon('shuffle') + '出站模式</h3></div>' +
        '<div class="seg" id="modeSeg" role="group" aria-label="代理模式">' +
          '<button type="button" data-mode-value="rule"><span class="mode-radio"></span><span>规则</span></button>' +
          '<button type="button" data-mode-value="global"><span class="mode-radio"></span><span>全局</span></button>' +
          '<button type="button" data-mode-value="direct"><span class="mode-radio"></span><span>直连</span></button>' +
        '</div>' +
      '</section>' +
        '<section class="card dashboard-ip" aria-label="网络检测">' +
        '<div class="card-head"><h3><span id="dashboardCountryFlag" class="country-flag" aria-hidden="true">🌐</span>网络检测</h3>' +
          '<button type="button" class="chip" id="dashboardIpState" data-action="ip-refresh" aria-label="刷新当前节点公网 IP">查询中</button></div>' +
        '<strong id="dashboardPublicIp" class="dashboard-ip-address" aria-live="polite">正在查询…</strong>' +
        '<p id="dashboardIpPlace" class="dashboard-ip-place">检测当前规则出站</p>' +
        '<p id="dashboardIpNote" class="dashboard-ip-note"></p>' +
      '</section>' +
      '<section class="card dashboard-local" aria-label="内网 IP">' +
        '<div class="card-head"><h3>' + icon('devices') + '内网 IP</h3></div>' +
        '<strong id="dashboardLocalIp" class="dashboard-ip-address mono">读取中…</strong>' +
      '</section>' +
      '<section class="card dashboard-usage" aria-label="流量统计">' +
        '<div class="card-head"><h3>' + icon('activity') + '流量统计</h3></div>' +
        '<div class="usage-main"><div id="dashboardUsageRing" class="usage-ring" role="img" aria-label="本次运行上下行流量占比"></div>' +
          '<div class="usage-legend"><span><i class="usage-key upload"></i>上传</span><span><i class="usage-key download"></i>下载</span></div></div>' +
        '<div class="usage-totals"><div class="usage-total-row"><span>↑</span><strong id="statTotalUp">0 B</strong><small>B</small></div>' +
          '<div class="usage-total-row"><span>↓</span><strong id="statTotalDown">0 B</strong><small>B</small></div></div>' +
        '<div class="usage-periods"><div class="usage-period" data-usage-key="today"><span>今日</span><strong>—</strong><small></small></div>' +
          '<div class="usage-period" data-usage-key="monthly"><span>本月</span><strong>—</strong><small></small></div></div>' +
      '</section>' +
    '</div>';
  const health = document.getElementById('dashboardHealth');
  if (health) {
    const active = !!list.tun;
    health.classList.toggle('on', active);
    health.classList.toggle('off', !active);
    health.setAttribute('title', active ? '透明代理已接管' : '透明代理未接管');
    health.setAttribute('aria-label', active ? '透明代理已接管' : '透明代理未接管');
  }
  const local = list.local_ip || {};
  const localEl = document.getElementById('dashboardLocalIp');
  if (localEl) localEl.textContent = local.ipv4 || local.ipv6 || '未连接';
  $$('#modeSeg [data-mode-value]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.modeValue === mode);
    btn.disabled = state.modeBusy || !state.configData;
  });
  MfwControls.dashboard(body, list, null);
  state.dashboardRendered = true;
  paintTrafficStats();
  requestAnimationFrame(drawChart);
  refreshPublicIp();
}

async function loadDashboard() {
  if (state.locked) return;
  const body = document.getElementById('dashboardBody');
  clearAlert('dashboard');
  if (!state.dashboardRendered && body) body.innerHTML = loadingHTML('正在加载仪表盘…');
  const results = await Promise.allSettled([
    api.configs(),
    refreshList()
  ]);
  if (state.locked) return;
  const cfgRes = results[0];
  const listRes = results[1];
  if (cfgRes.status === 'fulfilled') state.configData = cfgRes.value || {};
  if (cfgRes.status === 'rejected' && listRes.status === 'rejected') {
    if (body) body.innerHTML = errorStateHTML('仪表盘加载失败', '无法读取内核配置与模块状态，请确认后端已启动后重试。', 'dashboard-retry', '重新加载');
    setStatusDot(false);
    return;
  }
  if (cfgRes.status === 'rejected') {
    showAlert('dashboard', 'warn', '内核配置读取失败', String(cfgRes.reason && cfgRes.reason.message || '未知错误'), 'dashboard-retry');
  }
  if (listRes.status === 'rejected') {
    showAlert('dashboard', 'warn', '模块状态读取失败', String(listRes.reason && listRes.reason.message || '未知错误'), 'dashboard-retry');
  }
  renderDashboardContent();
}
function countryFlag(code) {
  if (!/^[A-Z]{2}$/.test(String(code || '').toUpperCase())) return '🌐';
  return String.fromCodePoint(...Array.from(String(code).toUpperCase(), c => 127397 + c.charCodeAt(0)));
}
function cancelPublicIp() {
  const request = state.publicIpRequest;
  state.publicIpRequest = null;
  if (request) request.abort();
}
function updatePublicIpView(status) {
  const ipEl = $('#dashboardPublicIp');
  if (!ipEl) return;
  const pending = status === 'pending', ok = status === 'online';
  const direct = status === 'direct', unavailable = status === 'unavailable';
  const button = $('#dashboardIpState');
  button.disabled = pending || direct || unavailable;
  button.textContent = pending ? '查询中' : ok ? '当前出站' : direct ? '直连模式' : unavailable ? '未查询' : '重试';
  button.classList.toggle('accent', ok);
  ipEl.textContent = pending ? '正在查询…' : ok ? state.publicIp : direct || unavailable ? '未查询' : '未取得 IP';
  $('#dashboardIpPlace').textContent = pending ? '查询当前规则出站 IP' : ok ? (state.publicIpPlace || '属地暂无记录') :
    direct ? '直连模式不查询节点 IP' : unavailable ? '未激活或无法确认当前节点' : (state.publicIpError || '当前出站检测失败');
  $('#dashboardCountryFlag').textContent = countryFlag(ok ? state.publicIpCode : '');
  $('#dashboardIpNote').textContent = pending ? '' : ok ? '当前规则出站 · ' + (state.publicIpSource || 'Mihomo') + ' · 点按刷新' :
    direct ? '直连模式 · 已跳过节点 IP 查询' : unavailable ? '未确认节点 · 已跳过节点 IP 查询' : '点按重新检测';
}
async function refreshPublicIp(force) {
  if (!$('#dashboardPublicIp') || state.locked || state.activePage !== 'dashboard' || document.hidden) return;
  const mode = String(state.configData?.mode || '');
  if (mode === 'direct' || !['rule','global'].includes(mode) || !state.listData?.active_id) {
    cancelPublicIp();
    state.publicIp = state.publicIpPlace = state.publicIpCode = state.publicIpSource = '';
    state.publicIpRoute = state.publicIpError = '';
    state.publicIpAt = 0;
    updatePublicIpView(mode === 'direct' ? 'direct' : 'unavailable');
    return;
  }
  if (state.publicIpRequest) { updatePublicIpView('pending'); return; }
  if (!force && state.publicIp && Date.now() - state.publicIpAt < 120000) {
    updatePublicIpView('online');
    return;
  }
  const request = new AbortController();
  state.publicIpRequest = request;
  const timer = setTimeout(() => request.abort(), 16000);
  updatePublicIpView('pending');
  try {
    const value = await cgi('public-ip', {}, {signal:request.signal});
    if (request !== state.publicIpRequest || state.locked) return;
    if (value.route !== 'proxy' || typeof value.ip !== 'string' || !/^[0-9a-fA-F:.]{3,45}$/.test(value.ip)) throw Error('未取得当前规则出站 IP');
    state.publicIp = value.ip;
    state.publicIpAt = Date.now();
    state.publicIpCode = value.country_code || '';
    state.publicIpPlace = [value.country, value.region].filter(Boolean).join(' · ');
    state.publicIpSource = value.source || 'Mihomo 当前规则出站';
    state.publicIpRoute = 'proxy';
    state.publicIpError = '';
    updatePublicIpView('online');
  } catch (err) {
    if (request !== state.publicIpRequest || state.locked) return;
    state.publicIp = '';
    state.publicIpAt = 0;
    state.publicIpRoute = '';
    state.publicIpError = err?.name === 'AbortError' ? '节点 IP 检测超时' : String(err?.message || '当前出站检测失败').slice(0,120);
    updatePublicIpView('failed');
  } finally {
    clearTimeout(timer);
    if (request === state.publicIpRequest) state.publicIpRequest = null;
  }
}
function invalidateCurrentEgressIp() {
  cancelPublicIp();
  state.publicIp = state.publicIpPlace = state.publicIpCode = state.publicIpSource = '';
  state.publicIpRoute = state.publicIpError = '';
  state.publicIpAt = 0;
  if (state.activePage === 'dashboard' && !document.hidden) refreshPublicIp(true);
}
window.invalidateCurrentEgressIp = invalidateCurrentEgressIp;
function networkChanged() {
  invalidateCurrentEgressIp();
}
window.addEventListener('online', networkChanged);
if (navigator.connection?.addEventListener) navigator.connection.addEventListener('change', () => {
  // Android also signals bandwidth estimates here. Do not probe on every estimate.
  if (!state.publicIpRequest && Date.now() - state.publicIpAt >= 120000) refreshPublicIp();
});
async function setMode(mode) {
  if (state.modeBusy || !state.configData) return;
  const current = state.configData.mode || 'rule';
  if (mode === current) return;
  state.modeBusy = true;
  $$('#modeSeg [data-mode-value]').forEach((b) => { b.disabled = true; });
  try {
    await api.patchConfigs({ mode });
    state.configData = Object.assign({}, state.configData, { mode });
    invalidateCurrentEgressIp();
    const labels = { rule: '规则（Rule）', global: '全局（Global）', direct: '直连（Direct）' };
    toast('模式已切换为：' + (labels[mode] || mode));
  } catch (e) {
    if (!state.locked) toast('模式切换失败：' + e.message, 'error');
  } finally {
    state.modeBusy = false;
    $$('#modeSeg [data-mode-value]').forEach((b) => {
      b.disabled = !state.configData;
      b.classList.toggle('active', !!state.configData && b.dataset.modeValue === (state.configData.mode || 'rule'));
    });
  }
}
async function reloadCore() {
  const ok = await confirmAction({ title: '重载配置', msg: '将重新加载当前激活的配置。现有连接可能短暂重建，确定继续吗？', okText: '重载', danger: false });
  if (!ok || state.locked) return;
  setBusyAll('dashboard-reload', true, '重载中…');
  try {
    const res = await cgi('reload');
    invalidateCurrentEgressIp();
    toast((res && res.message) || '配置已重载');
    await loadDashboard();
  } catch (e) {
    if (!state.locked) toast('重载失败：' + e.message, 'error');
  } finally {
    setBusyAll('dashboard-reload', false);
  }
}
async function restartCore() {
  const ok = await confirmAction({ title: '重启内核', msg: '重启期间网络会短暂中断，现有连接将断开。确定重启吗？', okText: '重启内核', danger: true });
  if (!ok || state.locked) return;
  setBusyAll('dashboard-restart', true, '重启中…');
  try {
    const res = await cgi('restart');
    invalidateCurrentEgressIp();
    toast((res && res.message) || '已发送重启指令');
    state.prevTotals = null;
    if (!state.locked && state.activePage === 'dashboard') await loadDashboard();
    else if (!state.locked && state.activePage === 'settings') await loadSettingsPanels();
  } catch (e) {
    if (!state.locked) toast('重启失败：' + e.message, 'error');
  } finally {
    setBusyAll('dashboard-restart', false);
  }
}

/* ============ 代理与紧凑订阅视图 ============ */
function renderProxies() { MfwCatalog.renderProxies(); }
function loadProxies() { return MfwCatalog.loadProxies(); }
function selectNode(group, node) { return MfwCatalog.selectNode(group, node); }
function testNodeDelay(group, node) { return MfwCatalog.testNodeDelay(group, node); }
function renderProfiles() { MfwCatalog.renderProfiles(); }
async function loadProfiles() {
  if (state.locked) return;
  const body = document.getElementById('profilesBody');
  clearAlert('profiles');
  if (!state.profilesRendered && body) body.innerHTML = loadingHTML('正在加载配置列表…');
  try {
    await refreshList();
    if (state.locked) return;
    renderProfiles();
  } catch (e) {
    if (state.locked) return;
    if (state.profilesRendered && state.listData) {
      showAlert('profiles', 'error', '配置列表刷新失败', e.message, 'profiles-retry');
    } else if (body) {
      body.innerHTML = '<div class="card">' + errorStateHTML('配置加载失败', e.message, 'profiles-retry', '重新加载') + '</div>';
    }
  }
}
async function activateProfile(id) {
  if (state.busyProfiles.has(id) || state.locked) return;
  state.busyProfiles.add(id);
  renderProfiles();
  try {
    const res = await cgi('activate', { id });
    invalidateCurrentEgressIp();
    toast((res && res.message) || '已激活');
    await refreshList().catch(() => null);
    if (state.locked) return;
    renderProfiles();
    if (state.activePage === 'settings') { renderTproxy(); }
  } catch (e) {
    if (!state.locked) toast('激活失败：' + e.message, 'error');
  } finally {
    state.busyProfiles.delete(id);
    if (!state.locked && state.activePage === 'profiles') renderProfiles();
  }
}
async function refreshProfile(id, btn) {
  if (state.busyProfiles.has(id) || state.locked) return;
  state.busyProfiles.add(id);
  renderProfiles();
  try {
    const res = await cgi('refresh', { id });
    toast((res && res.message) || '配置已刷新');
    await refreshList().catch(() => null);
    if (state.locked) return;
    renderProfiles();
  } catch (e) {
    if (!state.locked) toast('刷新失败：' + e.message, 'error');
  } finally {
    state.busyProfiles.delete(id);
    if (!state.locked && state.activePage === 'profiles') renderProfiles();
  }
}
async function deleteProfile(id) {
  if (state.busyProfiles.has(id) || state.locked) return;
  const list = state.listData || {};
  const target = (Array.isArray(list.profiles) ? list.profiles : []).find((p) => p.id === id);
  if (list.active_id && list.active_id === id) { toast('使用中的配置不可删除', 'error'); return; }
  const ok = await confirmAction({
    title: '删除配置',
    msg: '确定删除「' + (target ? (target.name || '该配置') : '该配置') + '」吗？本地文件本身不会被删除，此操作不可撤销。',
    okText: '删除',
    danger: true
  });
  if (!ok || state.locked) return;
  state.busyProfiles.add(id);
  renderProfiles();
  try {
    const res = await cgi('delete', { id });
    toast((res && res.message) || '已删除');
    await refreshList().catch(() => null);
    if (state.locked) return;
    renderProfiles();
  } catch (e) {
    if (!state.locked) toast('删除失败：' + e.message, 'error');
  } finally {
    state.busyProfiles.delete(id);
    if (!state.locked && state.activePage === 'profiles') renderProfiles();
  }
}
let addType = 'http';
let editingProfileId = '';
let selectedProfileFile = null;
function clearSelectedProfileFile() {
  selectedProfileFile = null;
  const input = document.getElementById('addFileInput'), name = document.getElementById('addFileName');
  if (input) input.value = '';
  if (name) name.textContent = '未选择文件';
}
function setAddType(type) {
  if (type !== 'file') clearSelectedProfileFile();
  addType = type;
  $('#addPeriod').value = type === 'http' ? '86400' : '0';
  $$('[data-add-type]').forEach((b) => b.classList.toggle('active', b.dataset.addType === type));
  const uriLabel = $('#addUriLabel');
  const uriInput = $('#addUri');
  const hint = $('#addUriHint');
  const picker = $('#addFilePickerRow');
  if (picker) picker.hidden = type !== 'file';
  if (type === 'file') {
    if (uriLabel) uriLabel.textContent = '本地文件路径（可选）';
    if (uriInput) uriInput.placeholder = '/sdcard/Download/config.yaml';
    if (hint) hint.textContent = '点“浏览本地 YAML 文件”打开系统文件选择器，或填写 Download 目录绝对路径。文件不超过 8 MiB。';
  } else {
    if (uriLabel) uriLabel.textContent = '订阅链接';
    if (uriInput) uriInput.placeholder = 'https://…';
    if (hint) hint.textContent = '建议使用 HTTPS；名称留空时优先读取远程订阅名称。';
  }
}
function openAddDialog() {
  const dlg = document.getElementById('addProfileDialog');
  if (!dlg) return;
  editingProfileId = '';
  const nameInput = document.getElementById('addName');
  const uriInput = document.getElementById('addUri');
  const err = document.getElementById('addError');
  $('#addProfileHeading').textContent = '添加订阅';
  $('#addSubmitLabel').textContent = '下载并添加';
  if (nameInput) nameInput.value = '';
  if (uriInput) uriInput.value = '';
  clearSelectedProfileFile();
  if (err) err.hidden = true;
  setAddType('http');
  setBusy(document.getElementById('addSubmitBtn'), false);
  if (!dlg.open) dlg.showModal();
  setTimeout(() => { if (nameInput) nameInput.focus(); }, 60);
}
function openEditProfile(id) {
  const dlg = document.getElementById('addProfileDialog');
  const p = (state.listData?.profiles || []).find(item => item.id === id);
  if (!dlg || !p || state.busyProfiles.has(id)) return;
  editingProfileId = id;
  clearSelectedProfileFile();
  $('#addProfileHeading').textContent = '编辑订阅';
  $('#addSubmitLabel').textContent = '保存修改';
  $('#addName').value = p.name || '';
  $('#addUri').value = p.uri?.startsWith('picker:') ? '' : p.uri || '';
  $('#addError').hidden = true;
  setAddType(p.type === 'file' ? 'file' : 'http');
  if (p.type === 'file' && p.uri?.startsWith('picker:')) $('#addFileName').textContent = '已导入缓存：' + p.uri.slice(7);
  $('#addPeriod').value = String(p.auto_update ? p.update_interval : 0);
  setBusy(document.getElementById('addSubmitBtn'), false);
  if (!dlg.open) dlg.showModal();
  setTimeout(() => { $('#addName').focus(); }, 60);
}
async function submitAddProfile(ev) {
  ev.preventDefault();
  const nameInput = document.getElementById('addName');
  const uriInput = document.getElementById('addUri');
  const errBox = document.getElementById('addError');
  const btn = document.getElementById('addSubmitBtn');
  const name = (nameInput.value || '').trim();
  const editId = editingProfileId;
  const current = editId && (state.listData?.profiles || []).find(p => p.id === editId);
  const file = addType === 'file' ? selectedProfileFile : null;
  const rawUri = (uriInput.value || '').trim();
  const uri = rawUri || (!file && current?.type === 'file' && current.uri?.startsWith('picker:') ? current.uri : '');
  const showErr = (msg) => {
    if (errBox) { errBox.textContent = msg; errBox.hidden = false; }
    const dlg = document.getElementById('addProfileDialog');
    if (dlg) { dlg.classList.remove('shake'); void dlg.offsetWidth; dlg.classList.add('shake'); }
  };
  if (!name && !(addType === 'http' || file)) { showErr('请填写名称'); nameInput.focus(); return; }
  if (addType === 'http' && !uri) { showErr('请填写订阅链接'); uriInput.focus(); return; }
  if (addType === 'file' && !file && !uri) { showErr('请选择本地 YAML 文件或填写 Download 目录路径'); return; }
  if (addType === 'http') {
    let urlObj = null;
    try { urlObj = new URL(uri); } catch (e) { urlObj = null; }
    if (urlObj && (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:')) {
      showErr('订阅链接仅支持 http / https');
      return;
    }
    if (!urlObj || urlObj.username || urlObj.password || /\s/.test(uri)) {
      showErr('请填写完整订阅 URL，不要包含空格或内嵌账号密码'); return;
    }
  } else if (!file && !uri.startsWith('/') && !uri.startsWith('picker:')) {
    showErr('请选择本地 YAML 文件，或填写 Download 目录绝对路径');
    return;
  }
  if (file && (!/\.ya?ml$/i.test(file.name) || file.size < 1 || file.size > 8388608)) {
    showErr('请选择非空且不超过 8 MiB 的 .yaml 或 .yml 文件'); return;
  }
  if (errBox) errBox.hidden = true;
  if (current && current.id === state.listData?.active_id && (file || current.type !== addType || current.uri !== uri)) {
    const ok = await confirmAction({title:'更新当前订阅来源',msg:'将先下载并校验新的订阅内容，成功后重载当前配置；失败时保留原来源和运行配置。继续吗？',okText:'校验并更新'});
    if (!ok || state.locked) return;
  }
  setBusy(btn, true, editId ? '校验并保存中…' : '下载并校验中…');
  try {
    let res;
    if (file) {
      const content = await file.text();
      if (!content || content.length > 8388608 || content.includes(String.fromCharCode(0))) throw Error('本地 YAML 为空、超过 8 MiB 或含非法 NUL 字符');
      res = await cgi('profile-upload', {id:editId || undefined, name, filename:file.name, content});
    } else {
      const fields = { name, type:addType, uri, ...MfwControls.schedule($('#addPeriod')) };
      res = editId ? await cgi('profile-edit', {id:editId, ...fields}) : await cgi('add', fields);
    }
    const dlg = document.getElementById('addProfileDialog');
    if (dlg && dlg.open) dlg.close();
    editingProfileId = '';
    clearSelectedProfileFile();
    toast((res && res.message) || (editId ? '订阅已更新' : '订阅已下载并校验后添加'));
    await refreshList().catch(() => null);
    if (state.locked) return;
    if (state.activePage === 'profiles') renderProfiles();
    else if (state.activePage === 'dashboard') loadDashboard();
  } catch (e) {
    if (!state.locked) showErr(e.message);
  } finally {
    setBusy(btn, false);
  }
}

/* ============ 脚本与规则 ============ */
function updateGutter(textarea) {
  const gutter = document.querySelector('.code-gutter');
  if (!gutter || !textarea) return;
  const lines = textarea.value.split('\n').length;
  let text = '';
  for (let i = 1; i <= lines; i += 1) text += (i === lines ? String(i) : i + '\n');
  gutter.textContent = text;
  gutter.scrollTop = textarea.scrollTop;
}
function setScriptStatus(mode, text) {
  const el = document.getElementById('scriptStatus');
  if (!el) return;
  el.classList.toggle('dirty', mode === 'dirty');
  el.classList.toggle('error', mode === 'error');
  const span = el.querySelector('span:last-child');
  if (span) span.textContent = text;
}
function renderScriptEditor() {
  const body = document.getElementById('scriptBody');
  if (!body) return;
  const wrap = document.createElement('div');
  wrap.className = 'card';
  const alertBox = document.createElement('div');
  alertBox.className = 'alert alert-warn';
  alertBox.style.marginBottom = '16px';
  alertBox.appendChild(iconEl('shield'));
  const alertText = document.createElement('div');
  const b = document.createElement('b');
  b.textContent = '仅可信脚本';
  const rest = document.createElement('span');
  rest.textContent = '：只使用可信代码。保存后会校验并重载当前订阅；校验失败时保留原配置。';
  alertText.appendChild(b);
  alertText.appendChild(rest);
  alertBox.appendChild(alertText);
  wrap.appendChild(alertBox);

  const shell = document.createElement('div');
  shell.className = 'editor-shell';
  const gutter = document.createElement('div');
  gutter.className = 'code-gutter';
  gutter.setAttribute('aria-hidden', 'true');
  gutter.textContent = '1';
  shell.appendChild(gutter);
  const ta = document.createElement('textarea');
  ta.className = 'code-area';
  ta.id = 'scriptEditor';
  ta.spellcheck = false;
  ta.autocomplete = 'off';
  ta.setAttribute('aria-label', '覆写脚本编辑器');
  ta.placeholder = '# 在此编辑覆写脚本';
  ta.value = state.scriptSaved || '';
  shell.appendChild(ta);
  wrap.appendChild(shell);

  const row = document.createElement('div');
  row.style.display = 'flex';
  row.style.alignItems = 'center';
  row.style.gap = '12px';
  row.style.marginTop = '14px';
  row.style.flexWrap = 'wrap';
  const status = document.createElement('span');
  status.className = 'editor-status';
  status.id = 'scriptStatus';
  const dot = document.createElement('span');
  dot.className = 'dot';
  const statusText = document.createElement('span');
  statusText.textContent = '已加载';
  status.appendChild(dot);
  status.appendChild(statusText);
  row.appendChild(status);
  const spacer = document.createElement('span');
  spacer.style.flex = '1';
  row.appendChild(spacer);
  const hint = document.createElement('span');
  hint.className = 'hint-text';
  hint.textContent = 'Tab 缩进 · Ctrl+S 保存';
  row.appendChild(hint);
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn btn-primary';
  saveBtn.dataset.action = 'save-script';
  saveBtn.innerHTML = icon('save') + '<span>保存脚本</span>';
  row.appendChild(saveBtn);
  wrap.appendChild(row);

  body.innerHTML = '';
  body.appendChild(wrap);
  state.scriptRendered = true;
  updateGutter(ta);
}
async function loadScript(force) {
  if (state.locked) return;
  const body = document.getElementById('scriptBody');
  if (state.scriptLoaded && !force) return;
  if (state.scriptDirty && !force) return; /* 保留未保存编辑 */
  if (!state.scriptRendered && body) body.innerHTML = loadingHTML('正在加载脚本…');
  try {
    const data = await cgi('script');
    if (state.locked) return;
    state.scriptSaved = data && typeof data.script === 'string' ? data.script : '';
    state.scriptLoaded = true;
    if (!state.scriptDirty) {
      state.scriptDirty = false;
      renderScriptEditor();
      setScriptStatus('', '已加载');
    } else {
      // A fetch may finish after typing has already started.
      setScriptStatus('dirty', '已保留本地修改');
    }
  } catch (e) {
    if (state.locked) return;
    if (state.scriptRendered) {
      setScriptStatus('error', '脚本刷新失败');
      toast('脚本加载失败：' + e.message, 'error');
    } else if (body) {
      body.innerHTML = '<div class="card">' + errorStateHTML('脚本加载失败', e.message, 'script-retry', '重新加载') + '</div>';
    }
  }
}
async function saveScript() {
  const ta = document.getElementById('scriptEditor');
  const btn = $('[data-action="save-script"]');
  if (!ta || state.locked) return;
  const text = ta.value;
  setBusy(btn, true, '保存中…');
  try {
    const res = await cgi('script', { script: text });
    if (state.locked) return;
    state.scriptSaved = text;
    state.scriptLoaded = true;
    state.scriptDirty = ta.value !== text;
    setScriptStatus('', state.scriptDirty ? '还有未保存的修改' : '已保存 ' + fmtClock(new Date()));
    toast((res && res.message) || '脚本已保存');
    loadRules();
  } catch (e) {
    if (state.locked) return;
    setScriptStatus('error', '保存失败');
    toast('脚本保存失败：' + e.message, 'error');
  } finally {
    setBusy(btn, false);
  }
}
function renderRuleProviders() {
  const body = document.getElementById('ruleProvidersBody');
  const chip = document.getElementById('ruleProvidersCount');
  if (!body) return;
  const providers = state.ruleProviders;
  if (chip) {
    chip.hidden = !state.rulesLoaded;
    chip.textContent = providers.length + ' 个';
  }
  if (!state.rulesLoaded) return;
  if (state.ruleProvidersError) {
    body.innerHTML = '<div class="alert alert-warn" role="status">无法读取已加载规则集：' + esc(state.ruleProvidersError) + '</div>';
    return;
  }
  if (!providers.length) {
    body.innerHTML = '<p class="hint-text">当前没有已加载的 rule-providers。规则条目仍显示在下方；脚本定义的规则集在 Mihomo 配置重载后列于此处。</p>';
    return;
  }
  const list = document.createElement('div');
  list.className = 'card rule-provider-list';
  providers.forEach((provider) => {
    const row = document.createElement('div');
    row.className = 'rule-provider-row';
    const name = document.createElement('strong');
    name.className = 'rule-provider-name';
    name.textContent = provider.name;
    row.appendChild(name);
    const detail = document.createElement('span');
    detail.className = 'rule-provider-detail';
    const values = [provider.vehicleType, provider.behavior, provider.format].filter(Boolean);
    if (provider.ruleCount !== null) values.push(provider.ruleCount + ' 条规则');
    if (provider.updatedAt) values.push(provider.updatedAt);
    detail.textContent = values.join(' · ') || '已加载';
    row.appendChild(detail);
    list.appendChild(row);
  });
  body.replaceChildren(list);
}
function parseRuleProviders(data) {
  const source = data && data.providers && typeof data.providers === 'object' ? data.providers : data;
  const entries = Array.isArray(source) ? source.map((row) => [row && row.name, row]) :
    source && typeof source === 'object' ? Object.entries(source) : [];
  return entries.filter(([name, row]) => typeof name === 'string' && name && row && typeof row === 'object')
    .map(([name, row]) => ({
      name,
      vehicleType:String(row.vehicleType || row.vehicle_type || row.type || ''),
      behavior:String(row.behavior || ''),
      format:String(row.format || ''),
      ruleCount:Number.isSafeInteger(row.ruleCount) && row.ruleCount >= 0 ? row.ruleCount :
        Number.isSafeInteger(row.rule_count) && row.rule_count >= 0 ? row.rule_count : null,
      updatedAt:typeof row.updatedAt === 'string' ? row.updatedAt : typeof row.updated_at === 'string' ? row.updated_at : ''
    })).sort((a,b) => a.name.localeCompare(b.name,'zh-CN'));
}
function filteredRules() {
  const term = state.ruleSearchTerm.trim().toLowerCase();
  if (!term) return state.rulesData;
  return state.rulesData.filter((r) => {
    const hay = [r.type, r.payload, r.proxy].join(' ').toLowerCase();
    return hay.includes(term);
  });
}
function renderRules() {
  const body = document.getElementById('rulesBody');
  if (!body) return;
  const chip = document.getElementById('rulesCountChip');
  renderRuleProviders();
  const all = state.rulesData;
  const filtered = filteredRules();
  if (chip) {
    chip.hidden = !state.rulesLoaded;
    chip.textContent = filtered.length === all.length ? '共 ' + all.length + ' 条' : filtered.length + ' / ' + all.length + ' 条';
  }
  if (!state.rulesLoaded) return;
  if (!all.length) {
    body.innerHTML = '<div class="card">' + errorStateHTML('暂无规则', '当前配置没有可显示的规则。激活订阅后将在这里列出。', '', '') + '</div>';
    return;
  }
  if (!filtered.length) {
    body.innerHTML = '<div class="card">' + emptyStateHTML('code', '没有匹配的规则', '没有规则匹配「' + state.ruleSearchTerm.trim() + '」。换个关键词试试。') + '</div>';
    return;
  }
  const shown = filtered.slice(0, state.rulesShown);
  const list = document.createElement('div');
  list.className = 'card';
  list.style.padding = '6px 18px';
  shown.forEach((r) => {
    const row = document.createElement('div');
    row.className = 'rule-row';
    const typeEl = document.createElement('span');
    typeEl.className = 'rule-type';
    typeEl.textContent = r.type || '—';
    row.appendChild(typeEl);
    const payload = document.createElement('span');
    payload.className = 'rule-payload mono';
    payload.textContent = r.payload || '';
    row.appendChild(payload);
    const arrow = document.createElement('span');
    arrow.className = 'hint-text';
    arrow.innerHTML = icon('arrowRight', 'sm');
    row.appendChild(arrow);
    const proxy = document.createElement('span');
    proxy.className = 'chip primary rule-proxy';
    proxy.textContent = r.proxy || '—';
    row.appendChild(proxy);
    list.appendChild(row);
  });
  const wrap = document.createElement('div');
  wrap.appendChild(list);
  if (state.rulesShown < filtered.length) {
    const moreRow = document.createElement('div');
    moreRow.className = 'rules-more-row';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-tonal';
    btn.dataset.action = 'rules-more';
    btn.innerHTML = icon('plus') + '<span>加载更多（剩余 ' + (filtered.length - state.rulesShown) + ' 条）</span>';
    moreRow.appendChild(btn);
    wrap.appendChild(moreRow);
    const note = document.createElement('p');
    note.className = 'hint-text';
    note.style.textAlign = 'center';
    note.style.marginTop = '8px';
    note.textContent = '已显示 ' + shown.length + ' / ' + filtered.length + ' 条';
    wrap.appendChild(note);
  }
  body.innerHTML = '';
  body.appendChild(wrap);
}
async function loadRules() {
  if (state.locked) return;
  const body = document.getElementById('rulesBody');
  if (!state.rulesLoaded && body) body.innerHTML = loadingHTML('正在加载规则…');
  try {
    const [data, providerResult] = await Promise.all([
      api.rules(),
      api.ruleProviders().then(value => ({value})).catch(error => ({error}))
    ]);
    if (state.locked) return;
    const rules = data && Array.isArray(data.rules) ? data.rules : null;
    if (!rules) throw new ApiError('规则数据无效');
    state.rulesData = rules.map((r) => ({
      type: r && r.type ? String(r.type) : '',
      payload: r && r.payload != null ? String(r.payload) : '',
      proxy: r && r.proxy ? String(r.proxy) : ''
    }));
    state.ruleProvidersError = providerResult.error ? providerResult.error.message || '接口暂不可用' : '';
    state.ruleProviders = providerResult.value ? parseRuleProviders(providerResult.value) : [];
    state.rulesLoaded = true;
    renderRules();
  } catch (e) {
    if (state.locked) return;
    if (state.rulesLoaded) {
      toast('规则刷新失败：' + e.message, 'error');
    } else if (body) {
      body.innerHTML = '<div class="card">' + errorStateHTML('规则加载失败', e.message, 'rules-retry', '重新加载') + '</div>';
    }
  }
}
function loadScriptPage() {
  loadScript(false);
  loadRules();
}

/* ============ 连接 ============ */
function normalizeConnection(raw) {
  const meta = (raw && raw.metadata) || {};
  const network = String(meta.network || 'tcp').toUpperCase() === 'UDP' ? 'UDP' : 'TCP';
  const host = meta.host || meta.sniffHost || meta.destinationIP || '';
  const destPort = meta.destinationPort || '';
  const title = host ? (destPort ? host + ':' + destPort : host) : (meta.sniffHost || '未知目标');
  let processName = meta.process || '';
  if (!processName && meta.processPath) {
    const pp = String(meta.processPath);
    processName = pp.split('/').pop() || pp;
  }
  const chains = Array.isArray(raw.chains) ? raw.chains.map(String) : [];
  return {
    id: raw && raw.id != null ? String(raw.id) : '',
    network,
    title: String(title),
    process: String(processName),
    chains,
    rule: [raw.rule || meta.rule, raw.rulePayload || meta.rulePayload].filter(Boolean).join(' · '),
    ip: String(meta.destinationIP || raw.remoteDestination || ''),
    upload: isNum(raw.upload) ? raw.upload : 0,
    download: isNum(raw.download) ? raw.download : 0
  };
}
function renderConnections() {
  const body = document.getElementById('connectionsBody');
  if (!body) return;
  const listEl = document.getElementById('connectionsList');
  const statsEl = document.getElementById('connectionsStats');
  const errEl = document.getElementById('connectionsError');
  if (!listEl || !statsEl) return;
  /* 错误条就地显示，保留已有列表 */
  if (errEl) {
    if (state.connError) {
      errEl.hidden = false;
      errEl.innerHTML = '';
      const box = document.createElement('div');
      box.className = 'alert alert-danger';
      box.style.marginBottom = '14px';
      box.appendChild(iconEl('alert'));
      const t = document.createElement('span');
      t.textContent = '连接列表刷新失败：' + state.connError;
      box.appendChild(t);
      errEl.appendChild(box);
    } else {
      errEl.hidden = true;
      errEl.innerHTML = '';
    }
  }
  const term = state.connSearchTerm.trim().toLowerCase();
  const tcpCount = state.connList.filter((c) => c.network === 'TCP').length;
  const udpCount = state.connList.filter((c) => c.network === 'UDP').length;
  statsEl.innerHTML =
    '<span class="chip primary">' + icon('link', 'sm') + '共 ' + state.connList.length + ' 个连接</span>' +
    '<span class="chip">TCP ' + tcpCount + '</span>' +
    '<span class="chip">UDP ' + udpCount + '</span>';
  const filtered = term
    ? state.connList.filter((c) => [c.title, c.ip, c.process, c.network, c.id, c.chains.join(' ')].join(' ').toLowerCase().includes(term))
    : state.connList;
  listEl.innerHTML = '';
  if (!state.connectionsLoaded) {
    listEl.innerHTML = loadingHTML('正在加载连接列表…');
    return;
  }
  if (!state.connList.length) {
    listEl.innerHTML = '<div class="empty-state"><span class="empty-ico">' + icon('activity', 'lg') + '</span><h3>暂无活动连接</h3><p>当前没有活动的 TCP / UDP 连接。</p></div>';
    return;
  }
  if (!filtered.length) {
    listEl.innerHTML = '<div class="empty-state"><span class="empty-ico">' + icon('activity', 'lg') + '</span><h3>没有匹配的连接</h3><p>没有连接匹配「' + esc(state.connSearchTerm.trim()) + '」。换个关键词试试。</p></div>';
    return;
  }
  const frag = document.createDocumentFragment();
  filtered.forEach((c) => {
    const row = document.createElement('div');
    row.className = 'conn-row';
    const chip = document.createElement('span');
    chip.className = 'net-chip' + (c.network === 'UDP' ? ' udp' : '');
    chip.textContent = c.network;
    row.appendChild(chip);
    const main = document.createElement('div');
    main.className = 'conn-main';
    const titleEl = document.createElement('div');
    titleEl.className = 'conn-title';
    titleEl.textContent = c.title;
    titleEl.title = c.title;
    main.appendChild(titleEl);
    const metaParts = [];
    if (c.process) metaParts.push(c.process);
    if (c.chains.length) metaParts.push(c.chains.join(' → '));
    if (c.rule) metaParts.push(c.rule);
    const metaEl = document.createElement('div');
    metaEl.className = 'conn-meta';
    metaEl.textContent = metaParts.join(' · ') || '—';
    metaEl.title = metaParts.join(' · ');
    main.appendChild(metaEl);
    if (c.ip) main.appendChild(Object.assign(document.createElement('div'), {className:'conn-meta mono',textContent:c.ip}));
    row.appendChild(main);
    const flow = document.createElement('div');
    flow.className = 'conn-flow';
    flow.innerHTML = '↑ <b>' + esc(fmtBytes(c.upload)) + '</b><br>↓ <b>' + esc(fmtBytes(c.download)) + '</b>';
    row.appendChild(flow);
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn-icon danger conn-close';
    closeBtn.dataset.connClose = c.id;
    closeBtn.setAttribute('aria-label', '关闭连接 ' + c.title);
    closeBtn.title = '关闭此连接';
    if (state.busyConns.has(c.id)) {
      closeBtn.disabled = true;
      const sp = document.createElement('span');
      sp.className = 'spinner';
      closeBtn.appendChild(sp);
    } else {
      closeBtn.innerHTML = icon('x');
    }
    row.appendChild(closeBtn);
    frag.appendChild(row);
  });
  listEl.appendChild(frag);
}
async function fetchConnections() {
  if (connPolling || state.locked) return;
  connPolling = true;
  try {
    const data = await api.connections();
    if (state.locked) return;
    const rawList = data && Array.isArray(data.connections) ? data.connections : (data && data.connections == null ? [] : null);
    if (!rawList) throw new ApiError('连接数据无效');
    state.connList = rawList.map(normalizeConnection);
    state.connCount = state.connList.length;
    state.connectionsLoaded = true;
    state.connError = null;
    if (state.activePage === 'settings') renderConnections();
    const cc = document.getElementById('kernelConnCount');
    if (cc) cc.textContent = String(state.connCount);
  } catch (e) {
    if (state.locked) return;
    state.connError = e.message;
    if (state.activePage === 'settings') {
      if (!state.connectionsLoaded) {
        const listEl = document.getElementById('connectionsList');
        if (listEl) listEl.innerHTML = '<div class="empty-state"><span class="empty-ico">' + icon('alert', 'lg') + '</span><h3>连接列表加载失败</h3><p>' + esc(e.message) + '</p><button type="button" class="btn btn-primary" data-action="connections-retry">' + icon('refresh') + '<span>重新加载</span></button></div>';
        const statsEl = document.getElementById('connectionsStats');
        if (statsEl) statsEl.innerHTML = '';
      } else {
        renderConnections();
      }
    }
  } finally {
    connPolling = false;
  }
}
function tickConnections() {
  if (state.locked || state.activePage !== 'settings' || state.settingsPanel !== 'live') return;
  fetchConnections();
}
async function closeConnection(id) {
  if (!id || state.busyConns.has(id) || state.locked) return;
  state.busyConns.add(id);
  renderConnections();
  try {
    await api.deleteConnection(id);
    if (state.locked) return;
    toast('连接已关闭');
    await fetchConnections();
  } catch (e) {
    if (!state.locked) toast('关闭连接失败：' + e.message, 'error');
  } finally {
    state.busyConns.delete(id);
    if (!state.locked) renderConnections();
  }
}
async function closeAllConnections(btn) {
  if (state.locked) return;
  const ok = await confirmAction({ title: '关闭全部连接', msg: '将关闭当前全部 ' + state.connList.length + ' 个活动连接，确定继续吗？', okText: '全部关闭', danger: true });
  if (!ok || state.locked) return;
  setBusy(btn, true, '关闭中…');
  try {
    await api.deleteAllConnections();
    if (state.locked) return;
    toast('全部连接已关闭');
    await fetchConnections();
  } catch (e) {
    if (!state.locked) toast('关闭全部连接失败：' + e.message, 'error');
  } finally {
    setBusy(btn, false);
  }
}

/* ============ 设置：TUN 与绕过名单 ============ */
function renderTproxy() {
  const body = document.getElementById('tproxyBody');
  const chip = document.getElementById('tproxyChip');
  if (!body) return;
  const data = state.listData;
  if (!data) { body.innerHTML = loadingHTML('正在加载…'); if (chip) chip.hidden = true; return; }
  const hasActive = !!data.active_id;
  const tunOn = !!data.tun;
  const expected = !!data.enabled;
  if (chip) {
    chip.hidden = false;
    chip.className = 'chip' + (tunOn ? ' accent' : '');
    chip.textContent = tunOn ? '已接管' : expected ? '未接管' : '已关闭';
  }
  let desc;
  if (!hasActive) desc = '尚未激活订阅，核心为空配置。请先在配置页激活订阅，再开启 TUN。';
  else if (tunOn && expected) desc = 'TUN 接管已开启，流量将按当前配置分流。';
  else if (!tunOn && expected) desc = '已请求开启，但目前没有接管流量。可关闭开关取消后续自动重试，或查看提示后再重试。';
  else if (tunOn && !expected) desc = 'TUN 当前仍在接管，但期望状态为关闭；正在等待规则撤销。';
  else desc = 'TUN 接管已关闭。模块不再接管应用流量，手动配置的本地代理仍可用。';

  const wrap = document.createDocumentFragment();
  if (typeof data.warning === 'string' && data.warning.trim()) {
    const alertBox = document.createElement('div');
    alertBox.className = 'alert alert-warn';
    alertBox.style.marginBottom = '14px';
    alertBox.appendChild(iconEl('alert'));
    const t = document.createElement('span');
    t.textContent = data.warning;
    alertBox.appendChild(t);
    wrap.appendChild(alertBox);
  }
  const row = document.createElement('div');
  row.className = 'setting-row preference-row';
  row.appendChild(iconEl('shield', 'preference-icon'));
  const grow = document.createElement('div');
  grow.className = 'grow';
  const title = document.createElement('div');
  title.className = 'setting-title';
  title.textContent = 'TUN 开关';
  grow.appendChild(title);
  const descEl = document.createElement('p');
  descEl.className = 'setting-desc';
  descEl.style.margin = '3px 0 0';
  descEl.textContent = desc;
  grow.appendChild(descEl);
  row.appendChild(grow);
  const sw = document.createElement('button');
  sw.type = 'button';
  sw.className = 'switch';
  sw.id = 'tunSwitch';
  sw.dataset.action = 'tun-toggle';
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-checked', expected ? 'true' : 'false');
  sw.setAttribute('aria-label', 'TUN 透明代理开关');
  sw.disabled = !hasActive || state.tunBusy;
  const thumb = document.createElement('span');
  thumb.className = 'thumb';
  sw.appendChild(thumb);
  row.appendChild(sw);
  wrap.appendChild(row);
  if (state.tunBusy) {
    const p = document.createElement('p');
    p.className = 'hint-text';
    p.style.marginTop = '8px';
    p.textContent = '正在更新 TUN 状态…';
    wrap.appendChild(p);
  }
  if (state.outboundResult) {
    const summary = ['出口检查：' + state.outboundResult.result,
      state.outboundResult.tun ? 'TUN 规则已启用' : 'TUN 未就绪',
      state.outboundResult.empty ? '仅名单接管为空；请先添加应用' : '分流模式：' + (state.outboundResult.mode === 'only' ? '仅名单接管' : '直连名单') + '（' + state.outboundResult.entryCount + ' 项）',
      '检查目标为测试域名；应用请求需结合请求页日志判断实际规则。'].join(' · ');
      const result = document.getElementById('outboundResult');
      if (result) { result.hidden = false; result.textContent = summary; }
  }
  body.innerHTML = '';
  body.appendChild(wrap);
}
async function checkOutbound(button) {
  if (state.locked || state.outboundCheckBusy) return;
  const requestKey = state.key;
  const output = document.getElementById('outboundResult');
  state.outboundCheckBusy = true;
  if (button) setBusy(button,true,'检查中…');
  if (output) output.textContent = '正在通过本机混合端口测试当前出站规则…';
  try {
    const result = await cgi('outbound-check');
    if (state.locked || requestKey !== state.key) return;
    state.outboundResult = result;
    const summary = [result.result,
      result.tun ? 'TUN 规则已安装' : 'TUN 未就绪',
      result.empty ? '仅名单为空：所有应用直连' : '分流模式：' + (result.mode === 'only' ? '仅名单接管' : '直连名单') + '（' + result.entryCount + ' 项）',
      '检查目标为测试域名；具体应用规则请查看请求日志。'].join(' · ');
    if (output) output.textContent = summary;
    toast(result.reachable ? '测试域名连接成功' : result.result,result.reachable ? undefined : 'error');
  } catch (error) {
    if (state.locked || requestKey !== state.key) return;
    if (output) output.textContent = '检查失败：' + (error.message || '本机出口未响应') + '。该结果不能定位到特定应用。';
    toast('连通性检查失败：' + (error.message || '本机出口未响应'),'error');
  } finally {
    state.outboundCheckBusy = false;
    if (button) setBusy(button,false);
  }
}
async function toggleTun() {
  const data = state.listData;
  if (!data || state.tunBusy || state.locked) return;
  if (!data.active_id) { toast('请先在配置页激活订阅，再开启 TUN', 'error'); return; }
  const next = !data.enabled;
  state.tunBusy = true;
  renderTproxy();
  try {
    const res = await cgi('tun', { enabled: next });
    invalidateCurrentEgressIp();
    toast((res && res.message) || (next ? 'TUN 已开启' : 'TUN 已关闭'));
    await refreshList().catch(() => null);
    if (state.locked) return;
    renderTproxy();
  } catch (e) {
    if (!state.locked) toast('TUN 更新失败：' + e.message, 'error');
  } finally {
    state.tunBusy = false;
    if (!state.locked) renderTproxy();
  }
}
async function loadSettingsPanels() {
  if (state.locked) return;
  /* TUN 面板依赖 list */
  renderTproxy();
  MfwControls.routing(state.listData);
  try {
    await refreshList();
    if (state.locked) return;
    renderTproxy();
  } catch (e) {
    if (!state.locked && !state.listData) {
      showAlert('settings', 'error', '网络状态读取失败', e.message, 'connections-retry');
    }
  }
  MfwControls.routing(state.listData);
}

/* ============ 确认对话框 ============ */
let confirmResolve = null;
function closeConfirm(result) {
  const dlg = document.getElementById('confirmDialog');
  if (dlg && dlg.open) dlg.close();
  const resolve = confirmResolve;
  confirmResolve = null;
  if (resolve) resolve(result);
}
function confirmAction(opts) {
  return new Promise((resolve) => {
    const dlg = document.getElementById('confirmDialog');
    const msg = document.getElementById('confirmMsg');
    const okBtn = document.getElementById('confirmOk');
    const titleEl = document.getElementById('confirmTitleText');
    if (!dlg) { resolve(false); return; }
    confirmResolve = resolve;
    if (titleEl) titleEl.textContent = opts.title || '确认操作';
    else {
      const h = document.getElementById('confirmTitle');
      if (h) { h.childNodes.forEach((n) => { if (n.nodeType === 3) n.textContent = ''; }); h.appendChild(document.createTextNode(opts.title || '确认操作')); }
    }
    if (msg) msg.textContent = opts.msg || '';
    if (okBtn) {
      okBtn.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
      okBtn.textContent = opts.okText || '确认';
    }
    if (!dlg.open) dlg.showModal();
  });
}

/* ============ 鉴权与锁定 ============ */
function showUnlockError(message) {
  const err = document.getElementById('unlockError');
  if (err) { err.textContent = message; err.hidden = false; }
  const card = document.getElementById('unlockCard');
  if (card) { card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); }
}
function hideUnlockError() {
  const err = document.getElementById('unlockError');
  if (err) err.hidden = true;
}
function lockApp(reason) {
  stopPolling();
  cancelPublicIp();
  state.publicIp = state.publicIpPlace = state.publicIpCode = state.publicIpSource = '';
  state.publicIpAt = 0;
  resetTraffic();
  state.dashboardRendered = false;
  $('#dashboardBody').replaceChildren();
  MfwControls.lock();
  MfwCatalog.lock();
  state.settingsPanel = 'tools'; state.connList = []; state.listData = null;
  $('#connectionsList').replaceChildren();
  state.locked = true;
  state.key = null;
  try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* 忽略 */ }
  $('#app').hidden = true;
  $('#unlockScreen').hidden = false;
  const keyInput = document.getElementById('unlockKey');
  if (keyInput) keyInput.value = '';
  if (reason === 'expired') showUnlockError('登录已失效（401），请重新输入管理密钥。');
  else hideUnlockError();
  setTimeout(() => { if (keyInput) keyInput.focus(); }, 50);
}
function handleUnauthorized() {
  if (state.locked) return;
  toast('密钥已失效，请重新解锁', 'error');
  lockApp('expired');
}
function enterApp() {
  state.locked = false;
  $('#unlockScreen').hidden = true;
  $('#app').hidden = false;
  hideUnlockError();
  enterPage(state.activePage || 'dashboard');
}
async function submitUnlock(ev) {
  ev.preventDefault();
  if (state.locked === false) return;
  const input = document.getElementById('unlockKey');
  const btn = document.getElementById('unlockSubmit');
  const key = (input.value || '').trim();
  hideUnlockError();
  if (!key) { showUnlockError('请输入管理密钥'); input.focus(); return; }
  state.key = key;
  setBusy(btn, true, '验证中…');
  try {
    const data = await cgi('list');
    state.listData = data || {};
    updateSideStatus();
    try { sessionStorage.setItem(SESSION_KEY, key); } catch (e) { /* 忽略 */ }
    enterApp();
  } catch (e) {
    if (!state.locked) return; /* handleUnauthorized 已锁定处理 */
    state.key = null;
    try { sessionStorage.removeItem(SESSION_KEY); } catch (err) { /* 忽略 */ }
    if (e.code === 401) {
      showUnlockError('密钥无效，请重新输入。在 KernelSU / Magisk 模块点「操作」查看管理密钥。');
    } else {
      showUnlockError('无法连接管理接口，请确认后端已启动后重试。' + (e.message ? '（' + e.message + '）' : ''));
    }
    input.select();
    input.focus();
  } finally {
    setBusy(btn, false);
  }
}
async function bootWithStoredKey(key) {
  const btn = document.getElementById('unlockSubmit');
  const input = document.getElementById('unlockKey');
  state.key = key;
  state.locked = true;
  setBusy(btn, true, '验证中…');
  if (input) input.value = key;
  try {
    const data = await cgi('list');
    state.listData = data || {};
    updateSideStatus();
    enterApp();
  } catch (e) {
    if (!state.locked) return;
    if (e.code === 401) {
      state.key = null;
      try { sessionStorage.removeItem(SESSION_KEY); } catch (err) { /* 忽略 */ }
      if (input) input.value = '';
      showUnlockError('已保存的密钥无效，请重新输入。');
    } else {
      /* 网络暂不可用时仍进入应用，页面内可重试恢复 */
      state.key = key;
      enterApp();
    }
  } finally {
    setBusy(btn, false);
  }
}

/* ============ 静态按钮文案与图标 ============ */
function fillStaticButtons() {
  const map = {
    'refresh-main': [null, null],
    'lock': ['logout', '退出管理'],
    'dashboard-reload': ['refresh', '重载配置'],
    'dashboard-restart': ['power', '重启内核'],
    'dashboard-edit': ['edit', '管理订阅'],
    'proxy-search': ['search', '搜索节点'],
    'proxy-locate': ['target', '定位当前节点'],
    'proxy-options': ['more', '代理选项'],
    'profiles-update': ['refresh', '更新在线订阅'],
    'profiles-options': ['sort', '配置选项'],
    'proxy-test': ['latency', '延迟测试'],
    'outbound-check': ['activity', '检查连通性'],
    'profile-add': ['plus', '添加配置'],
    'rules-refresh': ['refresh', '刷新规则'],
    'connections-refresh': ['refresh', '刷新'],
    'connections-close-all': ['x', '关闭全部']
  };
  Object.keys(map).forEach((action) => {
    const pair = map[action];
    $$('[data-action="' + action + '"]').forEach((btn) => {
      if (pair[0] === null) {
        btn.innerHTML = icon('refresh');
        return;
      }
      if (btn.classList.contains('btn-icon')) {
        btn.innerHTML = icon(pair[0]);
      } else {
        btn.innerHTML = icon(pair[0]) + '<span>' + esc(pair[1]) + '</span>';
      }
    });
  });
  const eyeBtn = document.getElementById('unlockEye');
  if (eyeBtn) eyeBtn.innerHTML = icon('eye');
}

/* ============ 事件 ============ */
function initEvents() {
  const unlockForm = document.getElementById('unlockForm');
  if (unlockForm) unlockForm.addEventListener('submit', submitUnlock);
  const eyeBtn = document.getElementById('unlockEye');
  if (eyeBtn) {
    eyeBtn.addEventListener('click', () => {
      const input = document.getElementById('unlockKey');
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      eyeBtn.innerHTML = icon(showing ? 'eye' : 'eyeOff');
      eyeBtn.setAttribute('aria-label', showing ? '显示密钥' : '隐藏密钥');
      input.focus();
    });
  }
  const keyInput = document.getElementById('unlockKey');
  if (keyInput) keyInput.addEventListener('input', hideUnlockError);

  const addForm = document.getElementById('addProfileForm');
  if (addForm) addForm.addEventListener('submit', submitAddProfile);
  const addFileInput = document.getElementById('addFileInput');
  if (addFileInput) addFileInput.addEventListener('change', () => {
    const file = addFileInput.files?.[0];
    selectedProfileFile = file || null;
    const display = document.getElementById('addFileName');
    if (display) display.textContent = file ? file.name + ' · ' + fmtBytes(file.size) : '未选择文件';
    if (file) {
      const uri = document.getElementById('addUri');
      if (uri) uri.value = '';
      const name = document.getElementById('addName');
      if (name && !name.value.trim()) name.value = file.name.replace(/\.ya?ml$/i,'').slice(0,100);
    }
  });

  const confirmOk = document.getElementById('confirmOk');
  const confirmCancel = document.getElementById('confirmCancel');
  const confirmDlg = document.getElementById('confirmDialog');
  if (confirmOk) confirmOk.addEventListener('click', () => closeConfirm(true));
  if (confirmCancel) confirmCancel.addEventListener('click', () => closeConfirm(false));
  if (confirmDlg) {
    confirmDlg.addEventListener('cancel', () => {
      const resolve = confirmResolve;
      confirmResolve = null;
      if (resolve) resolve(false);
    });
    confirmDlg.addEventListener('click', (e) => {
      const r = confirmDlg.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeConfirm(false);
    });
  }

  document.addEventListener('click', (e) => {
    const navBtn = e.target.closest('[data-navbtn]');
    if (navBtn) {
      if (navBtn.dataset.navbtn === 'settings') state.settingsPanel = 'tools';
      enterPage(navBtn.dataset.navbtn);
      return;
    }

    const testNode = e.target.closest('[data-test-node]');
    if (testNode) {
      e.preventDefault();
      testNodeDelay(testNode.dataset.testGroup || '', testNode.dataset.testNode);
      return;
    }
    const proxyTab = e.target.closest('[data-proxy-tab]');
    if (proxyTab) {
      state.proxyCurrentGroup = proxyTab.dataset.proxyTab;
      renderProxies();
      return;
    }
    const nodeCard = e.target.closest('[data-select-node]');
    if (nodeCard && !e.target.closest('[data-test-node]')) {
      selectNode(nodeCard.dataset.selectGroup, nodeCard.dataset.selectNode);
      return;
    }
    const period = e.target.closest('[data-profile-period]');
    if (period) { MfwControls.openPeriod(period.dataset.profilePeriod); return; }
    const profEdit = e.target.closest('[data-profile-edit]');
    if (profEdit) { openEditProfile(profEdit.dataset.profileEdit); return; }
    const profAct = e.target.closest('[data-profile-activate]');
    if (profAct) { activateProfile(profAct.dataset.profileActivate); return; }
    const profRef = e.target.closest('[data-profile-refresh]');
    if (profRef) { refreshProfile(profRef.dataset.profileRefresh, profRef); return; }
    const profDel = e.target.closest('[data-profile-delete]');
    if (profDel) { deleteProfile(profDel.dataset.profileDelete); return; }
    const connClose = e.target.closest('[data-conn-close]');
    if (connClose) { closeConnection(connClose.dataset.connClose); return; }
    const modeBtn = e.target.closest('[data-mode-value]');
    if (modeBtn) { setMode(modeBtn.dataset.modeValue); return; }
    const addTypeBtn = e.target.closest('[data-add-type]');
    if (addTypeBtn) { setAddType(addTypeBtn.dataset.addType); return; }

    const actEl = e.target.closest('[data-action]');
    if (!actEl) return;
    const action = actEl.dataset.action;
    switch (action) {
      case 'toggle-theme':
        applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
        break;
      case 'refresh-main':
        reloadCurrentPage();
        break;
      case 'lock':
        lockApp();
        break;
      case 'dashboard-reload': reloadCore(); break;
      case 'dashboard-restart': restartCore(); break;
      case 'traffic-device': switchTrafficScope('device'); break;
      case 'traffic-core': switchTrafficScope('core'); break;
      case 'ip-refresh': refreshPublicIp(true); break;
      case 'dashboard-retry': loadDashboard(); break;
      case 'proxies-refresh':
      case 'proxies-retry': loadProxies(); break;
      case 'proxy-search':
      case 'proxy-locate':
      case 'proxy-options':
      case 'proxy-test':
      case 'profiles-update':
      case 'profiles-options': MfwCatalog.action(action); break;
      case 'add-pick-file':
        if (addType !== 'file') setAddType('file');
        document.getElementById('addFileInput')?.click();
        break;
      case 'profile-add': openAddDialog(); break;
      case 'add-cancel': {
        const dlg = document.getElementById('addProfileDialog');
        if (dlg && dlg.open) dlg.close();
        break;
      }
      case 'goto-profiles': enterPage('profiles'); break;
      case 'goto-tools': state.settingsPanel = 'tools'; enterPage('settings'); break;
      case 'dashboard-edit': enterPage('profiles'); break;
      case 'goto-script': enterPage('script'); break;
      case 'core-check': MfwControls.checkCore(); break;
      case 'core-update': MfwControls.updateCore(); break;
      case 'save-script': saveScript(); break;
      case 'script-retry': loadScript(true); break;
      case 'rules-refresh':
      case 'rules-retry': loadRules(); break;
      case 'rules-more':
        state.rulesShown += 80;
        renderRules();
        break;
      case 'connections-refresh':
      case 'connections-retry': fetchConnections(); break;
      case 'connections-close-all': closeAllConnections(actEl); break;
      case 'tun-toggle': toggleTun(); break;
      case 'outbound-check': checkOutbound(actEl); break;
      case 'profiles-retry': loadProfiles(); break;
      default: break;
    }
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'proxySearch') {
      state.proxySearchTerm = t.value;
      renderProxies();
    } else if (t.id === 'ruleSearch') {
      state.ruleSearchTerm = t.value;
      state.rulesShown = 80;
      renderRules();
    } else if (t.id === 'connSearch') {
      state.connSearchTerm = t.value;
      renderConnections();
    } else if (t.id === 'scriptEditor') {
      state.scriptDirty = t.value !== state.scriptSaved;
      updateGutter(t);
      setScriptStatus(state.scriptDirty ? 'dirty' : '', state.scriptDirty ? '有未保存的更改' : '已加载');
    }
  });

  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && t.id === 'scriptEditor') {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = t.selectionStart;
        const end = t.selectionEnd;
        t.setRangeText('    ', start, end, 'end');
        t.dispatchEvent(new Event('input', { bubbles: true }));
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        saveScript();
      }
    }
    /* 单节点测速按钮为 span，支持键盘 Enter/Space */
    if ((e.key === 'Enter' || e.key === ' ') && t && t.classList && t.classList.contains('node-test-btn')) {
      e.preventDefault();
      testNodeDelay(t.dataset.testGroup || '', t.dataset.testNode);
    }
  });
  document.addEventListener('scroll', (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('code-area')) updateGutter(e.target);
  }, true);

  const proxySearch = document.getElementById('proxySearch');
  if (proxySearch) proxySearch.addEventListener('search', () => {
    state.proxySearchTerm = proxySearch.value || '';
    renderProxies();
  });
  const ruleSearch = document.getElementById('ruleSearch');
  if (ruleSearch) ruleSearch.addEventListener('search', () => {
    state.ruleSearchTerm = ruleSearch.value || '';
    state.rulesShown = 80;
    renderRules();
  });
  const connSearch = document.getElementById('connSearch');
  if (connSearch) connSearch.addEventListener('search', () => {
    state.connSearchTerm = connSearch.value || '';
    renderConnections();
  });
}

/* ============ 启动 ============ */
function fixConfirmTitle() {
  const h = document.getElementById('confirmTitle');
  if (!h || document.getElementById('confirmTitleText')) return;
  /* 将标题文本节点替换为独立 span，便于动态更新 */
  const textNodes = Array.from(h.childNodes).filter((n) => n.nodeType === 3 && n.textContent.trim());
  textNodes.forEach((n) => {
    const span = document.createElement('span');
    span.id = 'confirmTitleText';
    span.textContent = n.textContent.trim();
    h.replaceChild(span, n);
  });
}
function init() {
  const initialRoute = parseUiRoute();
  state.activePage = initialRoute.page;
  state.settingsPanel = initialRoute.panel;
  syncUiRoute(true);
  window.addEventListener('popstate',applyUiRoute);
  initTheme();
  fillLogos();
  fixConfirmTitle();
  buildNav();
  fillStaticButtons();
  refreshThemeButtons();
  initEvents();
  MfwControls.init();
  let storedKey = null;
  try { storedKey = sessionStorage.getItem(SESSION_KEY); } catch (e) { /* 忽略 */ }
  if (storedKey && storedKey.trim()) {
    bootWithStoredKey(storedKey.trim());
  } else {
    state.locked = true;
    setTimeout(() => {
      const input = document.getElementById('unlockKey');
      if (input && state.locked) input.focus();
    }, 80);
  }
}
document.addEventListener('DOMContentLoaded', init);
