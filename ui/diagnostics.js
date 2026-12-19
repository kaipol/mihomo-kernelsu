/* 请求日志与独立离线属地页；页面切换由 app.js 负责。
 * mount(host, {cgi, coreRequest, token, toast, icon, fmtBytes})；仅使用本机 /logs 与 cgi('geo')。
 * open / openGeo / leave / lock；日志与查询结果只保存在当前页面内存。
 */
(function () {
  'use strict';

  var LOG_URL = 'http://127.0.0.1:9090/logs?level=info';
  var MAX_LOGS = 200, MAX_VISIBLE = 80, MAX_TEXT = 300, MAX_LINE = 8192, MAX_IP = 64;
  var KIND_LABELS = { route: '选路', dial: '拨号错误', general: '一般' };
  var deps = {}, hostEl = null, els = {}, mode = '', locked = false;
  var logs = [], paused = false, generation = 0;
  var logCtrl = null, geoCtrl = null, logReader = null, logConnected = false;
  var retryTimer = null, renderTimer = null, retryDelay = 1500;
  var geoBusy = false, geoPendingIp = '';

  function text(value) { return value == null ? '' : String(value); }
  function el(tag, cls, value) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value != null) node.textContent = value;
    return node;
  }
  function button(label, cls) {
    var node = el('button', 'btn ' + (cls || 'btn-outline') + ' mfw-btn-sm', label);
    node.type = 'button';
    return node;
  }
  function clock(time) {
    var date = new Date(time);
    return [date.getHours(), date.getMinutes(), date.getSeconds()].map(function (n) {
      return String(n).padStart(2, '0');
    }).join(':');
  }
  function active(wanted) {
    return !!hostEl && !locked && mode === wanted && !document.hidden;
  }
  function current(ctrl, wanted, stamp) {
    return active(wanted) && generation === stamp && !ctrl.signal.aborted &&
      ctrl === (wanted === 'logs' ? logCtrl : geoCtrl);
  }

  /* 先脱敏再截断，避免截断留下凭据前缀；短认证令牌同样隐藏。 */
  function maskSensitive(value) {
    var result = text(value).replace(/\b(?:bearer|basic)\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;]+)/gi, '[hidden]');
    result = result.replace(/(?:\b[a-z][a-z0-9+.-]*:)?\/\/[^\s<>"'`]+/gi, function (url) {
      return url.replace(/^((?:[a-z][a-z0-9+.-]*:)?\/\/)[^/?#]*@/i, '$1***@')
        .replace(/\?[^#]*/, '?…').replace(/#.*/, '#…');
    });
    result = result.replace(/(\b(?:password|passwd|pwd|secret|token|key|api[_-]?key|access[_-]?(?:key|token)|refresh[_-]?token|id[_-]?token|client[_-]?secret|authorization)\b["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;]+)/gi, '$1***');
    return result.replace(/[A-Za-z0-9_-]{32,}/g, function (token) {
      return token.slice(0, 6) + '…' + token.slice(-4);
    });
  }
  function logKind(level, value) {
    var dialing = /\b(?:dial(?:ing)?|connect(?:ion|ing)?)\b/i.test(value);
    var failure = /\b(?:error|fail(?:ed|ure)?|refused|timeout|timed out|unreachable|reset)\b/i.test(value);
    if ((dialing && (failure || /^(?:error|fatal|panic|warning)$/.test(level))) || /拨号.*(?:错误|失败|超时)/.test(value)) return 'dial';
    return /\bmatch(?:ed)?\b.*\busing\b|\b(?:route|routing)\b|选路/i.test(value) ? 'route' : 'general';
  }
  function isError(row) { return row.kind === 'dial' || /^(?:error|fatal|panic)$/.test(row.level); }

  function buildLogs() {
    var root = el('div', 'mfw-diag');
    var card = el('section', 'mfw-card');
    card.setAttribute('aria-label', '请求日志');
    var head = el('div', 'mfw-card-head');
    head.appendChild(el('h3', '', '请求日志'));
    var tools = el('div', 'mfw-tools');
    els.pause = button('暂停');
    els.clear = button('清空', 'btn-outline mfw-danger-ghost');
    tools.appendChild(els.pause);
    tools.appendChild(els.clear);
    head.appendChild(tools);
    card.appendChild(head);
    card.appendChild(el('p', 'mfw-hint', '日志记录内核选路与拨号信息。选路不等于网站可达，不能作为连通性测试。'));
    els.levelNotice = el('p', 'mfw-hint');
    els.levelNotice.setAttribute('role', 'status');
    els.levelNotice.hidden = true;
    card.appendChild(els.levelNotice);
    els.status = el('p', 'mfw-hint', '进入请求页后开始接收日志。');
    els.status.setAttribute('role', 'status');
    card.appendChild(els.status);
    var search = el('div', 'mfw-log-search');
    els.search = el('input', 'mfw-input');
    els.search.type = 'search';
    els.search.maxLength = 200;
    els.search.placeholder = '搜索域名、规则、策略或日志内容';
    els.search.autocomplete = 'off';
    els.search.spellcheck = false;
    els.search.setAttribute('aria-label', '搜索请求日志');
    els.filter = el('select', 'mfw-input mfw-log-filter');
    els.filter.setAttribute('aria-label', '日志类型筛选');
    [['all', '全部'], ['errors', '错误'], ['route', '选路']].forEach(function (entry) {
      var option = el('option', '', entry[1]);
      option.value = entry[0];
      els.filter.appendChild(option);
    });
    search.appendChild(els.search);
    search.appendChild(els.filter);
    card.appendChild(search);
    els.list = el('div', 'mfw-log-list');
    els.list.setAttribute('role', 'log');
    els.list.setAttribute('aria-label', '请求日志列表，最新在前');
    card.appendChild(els.list);
    root.appendChild(card);
    root.appendChild(el('p', 'mfw-hint', '仅从本机内核读取；内存最多 200 条，显示最新匹配的 80 条，不落盘、不外发，退出管理后清空。'));
    root.hidden = true;
    hostEl.appendChild(root);
    els.root = root;
    els.search.addEventListener('input', renderLogs);
    els.filter.addEventListener('change', renderLogs);
    els.clear.addEventListener('click', function () { logs = []; renderLogs(); });
    els.pause.addEventListener('click', function () {
      if (!active('logs')) return;
      paused = !paused;
      stopActivity();
      updatePause();
      resume();
    });
  }
  function ensureGeo() {
    var host = document.getElementById('geoBody');
    if (!host || host === hostEl || (els.geoRoot && els.geoRoot.parentNode === host)) return;
    if (els.geoRoot) els.geoRoot.remove();
    host.textContent = '';
    var root = el('div', 'mfw-geo');
    var card = el('section', 'mfw-card');
    card.setAttribute('aria-label', '离线 IP 属地查询');
    var head = el('div', 'mfw-card-head');
    head.appendChild(el('h3', '', 'IP 属地查询'));
    head.appendChild(el('span', 'mfw-chip', '离线查询'));
    card.appendChild(head);
    var form = el('form', 'mfw-ip-form');
    form.noValidate = true;
    els.ip = el('input', 'mfw-input mono');
    els.ip.type = 'text';
    els.ip.maxLength = MAX_IP;
    els.ip.placeholder = '输入 IPv4 或 IPv6 地址';
    els.ip.autocomplete = 'off';
    els.ip.spellcheck = false;
    els.ip.setAttribute('aria-label', 'IP 地址');
    els.query = button('查询', 'btn-primary mfw-query-btn');
    els.query.type = 'submit';
    form.appendChild(els.ip);
    form.appendChild(els.query);
    card.appendChild(form);
    card.appendChild(el('p', 'mfw-hint', '仅查询本机离线数据库，不探测目标地址。国家库提供国家/地区信息，不能推断城市。'));
    els.ipError = el('p', 'mfw-error');
    els.ipError.setAttribute('role', 'alert');
    els.ipError.hidden = true;
    card.appendChild(els.ipError);
    els.result = el('div', 'mfw-ip-result');
    els.result.setAttribute('aria-live', 'polite');
    card.appendChild(els.result);
    root.appendChild(card);
    root.hidden = mode !== 'geo';
    host.appendChild(root);
    els.geoRoot = root;
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      lookupIp(els.ip.value);
    });
    renderGeo(null);
  }
  function updatePause() {
    if (!els.pause) return;
    els.pause.textContent = paused ? '继续' : '暂停';
    els.pause.setAttribute('aria-pressed', String(paused));
    els.pause.setAttribute('aria-label', (paused ? '继续' : '暂停') + '接收日志');
  }
  function renderLogs() {
    if (!els.list) return;
    var term = els.search.value.trim().toLowerCase(), filter = els.filter.value;
    var matches = logs.filter(function (row) {
      return (filter !== 'errors' || isError(row)) && (filter !== 'route' || row.kind === 'route') &&
        (!term || (clock(row.time) + ' ' + row.level + ' ' + KIND_LABELS[row.kind] + ' ' + row.text).toLowerCase().indexOf(term) !== -1);
    });
    var fragment = document.createDocumentFragment();
    matches.slice(0, MAX_VISIBLE).forEach(function (item) {
      var row = el('div', 'mfw-log-row' + (isError(item) ? ' err' : item.level === 'warning' ? ' warn' : ''));
      row.appendChild(el('span', 'mfw-log-time mono', clock(item.time)));
      row.appendChild(el('span', 'mfw-log-level lv-' + item.level, item.level.toUpperCase()));
      row.appendChild(el('span', 'mfw-log-kind kind-' + item.kind, KIND_LABELS[item.kind]));
      row.appendChild(el('span', 'mfw-log-text mono', item.text));
      fragment.appendChild(row);
    });
    if (!matches.length) fragment.appendChild(el('p', 'mfw-empty', logs.length ? '暂无匹配日志。' : '暂无日志；进入请求页后接收新的内核日志。'));
    if (matches.length > MAX_VISIBLE) fragment.appendChild(el('p', 'mfw-hint mfw-more', '显示最新 ' + MAX_VISIBLE + ' 条，共匹配 ' + matches.length + ' 条。'));
    els.list.textContent = '';
    els.list.appendChild(fragment);
  }
  function handleLogLine(line) {
    if (!line.trim()) return;
    var obj;
    try { obj = JSON.parse(line); } catch (e) { obj = null; }
    var level = 'info', payload = line, time = Date.now();
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      level = text(obj.level || obj.type || 'info').toLowerCase();
      if (level === 'warn') level = 'warning';
      if (!/^(?:info|warning|error|fatal|panic|debug|trace)$/.test(level)) level = 'info';
      payload = obj.payload != null ? obj.payload : obj.message != null ? obj.message : obj.fields != null ? obj.fields : line;
      if (typeof payload === 'object') payload = JSON.stringify(payload);
      var parsedTime = Date.parse(obj.time || obj.timestamp || '');
      if (Number.isFinite(parsedTime)) time = parsedTime;
    }
    var safe = maskSensitive(payload);
    if (!safe.trim()) return;
    logs.unshift({ time: time, level: level, kind: logKind(level, safe), text: safe.slice(0, MAX_TEXT) + (safe.length > MAX_TEXT ? '…' : '') });
    if (logs.length > MAX_LOGS) logs.length = MAX_LOGS;
    if (renderTimer !== null) return;
    var stamp = generation, ctrl = logCtrl;
    var timer = setTimeout(function () {
      if (renderTimer !== timer) return;
      renderTimer = null;
      if (current(ctrl, 'logs', stamp)) renderLogs();
    }, 200);
    renderTimer = timer;
  }

  /* 每次离页、隐藏或换模式先作废身份，再中止，旧回调不能覆盖新会话。 */
  function stopActivity() {
    generation += 1;
    clearTimeout(retryTimer);
    clearTimeout(renderTimer);
    retryTimer = renderTimer = null;
    var log = logCtrl, geo = geoCtrl, reader = logReader;
    logCtrl = geoCtrl = logReader = null;
    logConnected = false;
    setGeoBusy(false);
    if (log) log.abort();
    if (geo) geo.abort();
    if (reader) { try { Promise.resolve(reader.cancel()).catch(function () {}); } catch (e) { /* 已关闭 */ } }
  }
  async function connectLogs() {
    if (!active('logs') || paused || logCtrl || retryTimer !== null) return;
    if (typeof fetch !== 'function' || typeof AbortController === 'undefined' || typeof TextDecoder === 'undefined') {
      els.status.textContent = '当前浏览器不支持可取消的日志流。';
      return;
    }
    var token;
    try { token = typeof deps.token === 'function' ? text(deps.token()) : ''; } catch (e) { token = ''; }
    if (!token) { els.status.textContent = '管理密钥不可用，请重新解锁。'; return; }
    var ctrl = new AbortController(), stamp = generation, reader = null;
    var buffer = '', discard = false, reason = '日志流已中断', retryable = true;
    logCtrl = ctrl;
    els.status.textContent = '正在连接日志流…';
    try {
      var response = await fetch(LOG_URL, {
        method: 'GET', headers: { Authorization: 'Bearer ' + token }, signal: ctrl.signal, cache: 'no-store'
      });
      token = '';
      if (!current(ctrl, 'logs', stamp)) return;
      if (!response.ok) {
        retryable = response.status !== 401 && response.status !== 403;
        reason = '日志接口返回 HTTP ' + response.status + (retryable ? '' : '，请重新解锁');
        return;
      }
      if (!response.body || typeof response.body.getReader !== 'function') {
        retryable = false;
        reason = '日志响应不支持流式读取';
        return;
      }
      reader = response.body.getReader();
      logReader = reader;
      logConnected = true;
      retryDelay = 1500;
      els.status.textContent = '日志流已连接，仅在请求页前台接收。';
      var decoder = new TextDecoder();
      while (current(ctrl, 'logs', stamp)) {
        var chunk = await reader.read();
        if (!current(ctrl, 'logs', stamp)) break;
        var part = chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
        var start = 0, end;
        while ((end = part.indexOf('\n', start)) !== -1) {
          if (!discard && buffer.length + end - start <= MAX_LINE) handleLogLine(buffer + part.slice(start, end));
          buffer = '';
          discard = false;
          start = end + 1;
        }
        if (!discard) {
          if (buffer.length + part.length - start > MAX_LINE) { buffer = ''; discard = true; }
          else buffer += part.slice(start);
        }
        if (chunk.done) {
          if (!discard && buffer.trim()) handleLogLine(buffer);
          reason = '日志流已结束';
          break;
        }
      }
    } catch (e) {
      reason = '日志流读取失败';
    } finally {
      token = '';
      buffer = '';
      var owned = generation === stamp && logCtrl === ctrl;
      if (owned) {
        logCtrl = logReader = null;
        logConnected = false;
        clearTimeout(renderTimer);
        renderTimer = null;
        if (active('logs')) renderLogs();
      }
      ctrl.abort();
      if (reader) { try { Promise.resolve(reader.cancel()).catch(function () {}); } catch (e) { /* 已关闭 */ } }
      if (owned && active('logs') && !paused) {
        els.status.textContent = reason + (retryable ? '，稍后重连。' : '。');
        if (retryable) {
          var timer = setTimeout(function () {
            if (generation !== stamp || retryTimer !== timer || logCtrl || !active('logs') || paused) return;
            retryTimer = null;
            connectLogs();
          }, retryDelay);
          retryTimer = timer;
          retryDelay = Math.min(15000, Math.round(retryDelay * 1.8));
        }
      }
    }
  }

  function looksLikeIp(ip) {
    if (!ip || ip.length > MAX_IP) return false;
    if (/^[0-9.]+$/.test(ip)) {
      var parts = ip.split('.');
      return parts.length === 4 && parts.every(function (p) { return /^\d{1,3}$/.test(p) && Number(p) <= 255; });
    }
    return ip.indexOf(':') !== -1 && /^[0-9a-f:.]+$/i.test(ip);
  }
  function setGeoBusy(value) {
    geoBusy = value;
    if (!els.query) return;
    els.query.disabled = value;
    els.query.textContent = value ? '查询中…' : '查询';
    els.result.setAttribute('aria-busy', String(value));
  }
  function showIpError(message) {
    if (!els.ipError) return;
    els.ipError.textContent = message;
    els.ipError.hidden = !message;
  }
  function renderGeo(data, ip) {
    if (!els.result) return;
    var box = els.result;
    box.textContent = '';
    if (!data) { box.appendChild(el('p', 'mfw-hint', '输入 IP 地址后查询，结果显示在这里。')); return; }
    var kind = text(data.kind).toLowerCase();
    if (!/^(?:public|private|reserved|unknown)$/.test(kind)) kind = 'unknown';
    var labels = { public: '公网', private: '私有', reserved: '保留', unknown: '未知' };
    var head = el('div', 'mfw-geo-head');
    head.appendChild(el('span', 'mfw-geo-ip mono', text(data.ip || ip).slice(0, MAX_IP)));
    head.appendChild(el('span', 'mfw-chip' + (kind === 'public' ? ' primary' : ''), labels[kind]));
    box.appendChild(head);
    function field(value) { return text(value).trim().slice(0, 256); }
    var source = data.source === 'mmdb' ? '本机国家库' : data.source === 'builtin' ? '本机保留地址表' : data.source === 'none' ? '无匹配记录' : '未知';
    var rows = [['来源', source]];
    if (kind === 'public') {
      rows.unshift(['国家/地区', field(data.country) || '未知']);
      [['国家代码', data.code], ['AS', data.asn], ['组织', data.organization]].forEach(function (pair) {
        if (field(pair[1])) rows.push([pair[0], field(pair[1])]);
      });
    }
    var grid = el('div', 'mfw-geo-grid');
    rows.forEach(function (pair) {
      var cell = el('div', 'mfw-kv');
      cell.appendChild(el('div', 'mfw-k', pair[0]));
      cell.appendChild(el('div', 'mfw-v', pair[1]));
      grid.appendChild(cell);
    });
    box.appendChild(grid);
    var note = kind === 'private' ? '该地址为私有地址，无公网属地信息。' : kind === 'reserved' ? '该地址为保留地址，无公网属地信息。' : kind === 'unknown' ? '离线库无法确定地址类别或属地。' : '公网地址；属地以离线国家库记录为准，不提供城市定位。';
    box.appendChild(el('p', 'mfw-hint', note));
  }
  async function lookupIp(value) {
    if (!active('geo') || !els.ip) return;
    var ip = text(value).trim();
    stopActivity();
    geoPendingIp = '';
    showIpError('');
    if (!looksLikeIp(ip)) {
      renderGeo(null);
      showIpError(ip ? 'IP 格式不正确，请检查后重试。' : '请先输入 IP 地址。');
      return;
    }
    if (typeof deps.cgi !== 'function' || typeof AbortController === 'undefined') {
      renderGeo(null);
      showIpError('可取消的管理接口不可用，请重新解锁或更新浏览器。');
      return;
    }
    var ctrl = new AbortController(), stamp = generation;
    geoCtrl = ctrl;
    geoPendingIp = ip;
    els.ip.value = ip;
    setGeoBusy(true);
    els.result.textContent = '正在查询 ' + ip + ' …';
    try {
      var response = await deps.cgi('geo', { ip: ip }, { signal: ctrl.signal });
      if (!current(ctrl, 'geo', stamp)) return;
      if (!response || response.ok !== true) throw new Error('geo');
      renderGeo(response, ip);
    } catch (e) {
      if (!current(ctrl, 'geo', stamp)) return;
      renderGeo(null);
      showIpError('查询失败，请检查本机离线库与管理接口。');
    } finally {
      if (generation === stamp && geoCtrl === ctrl) {
        geoCtrl = null;
        geoPendingIp = '';
        setGeoBusy(false);
      }
    }
  }

  async function checkLogLevel() {
    var stamp = generation;
    if (!deps.coreRequest || !els.levelNotice) return;
    try {
      var config = await deps.coreRequest('GET','/configs');
      if (!active('logs') || generation !== stamp) return;
      var level = String(config && config['log-level'] || 'warning').toLowerCase();
      var quiet = ['silent','error','warning'].includes(level);
      els.levelNotice.hidden = !quiet;
      els.levelNotice.textContent = quiet ? '当前内核日志级别为“' + level + '”，不会输出常规选路/域名请求。请到工具 → 基本配置将日志级别设为“信息”并保存应用。' : '';
    } catch (_) {
      if (els.levelNotice) els.levelNotice.hidden = true;
    }
  }
  function resume() {
    if (active('logs')) {
      if (paused) els.status.textContent = '已暂停接收；继续后仅接收新的日志。';
      else if (!logConnected) connectLogs();
    } else if (active('geo') && geoPendingIp && !geoCtrl) lookupIp(geoPendingIp);
  }
  function enter(next) {
    if (!hostEl) return;
    ensureGeo();
    if (mode !== next || locked) {
      leave();
      mode = next;
      locked = false;
      retryDelay = 1500;
    }
    els.root.hidden = next !== 'logs';
    if (els.geoRoot) els.geoRoot.hidden = next !== 'geo';
    renderLogs();
    if (next === 'logs') checkLogLevel();
    else if (els.levelNotice) els.levelNotice.hidden = true;
    resume();
  }
  function onVisibility() {
    if (!mode || locked) return;
    if (document.hidden) {
      var pending = geoBusy ? geoPendingIp : '';
      stopActivity();
      geoPendingIp = pending;
      if (pending && els.result) els.result.textContent = '页面已隐藏，返回前台后继续查询。';
      if (mode === 'logs') els.status.textContent = '页面已隐藏，日志流已断开。';
    } else resume();
  }
  function mount(host, dependencies) {
    if (!host) return;
    leave();
    deps = dependencies || deps;
    if (hostEl !== host) {
      if (els.root) els.root.remove();
      if (els.geoRoot) els.geoRoot.remove();
      els = {};
      hostEl = host;
      host.textContent = '';
      buildLogs();
    }
    ensureGeo();
    locked = false;
    updatePause();
    renderLogs();
    document.removeEventListener('visibilitychange', onVisibility);
    document.addEventListener('visibilitychange', onVisibility);
  }
  function open() { enter('logs'); }
  function openGeo() { enter('geo'); }
  function leave() {
    var interrupted = geoBusy || geoPendingIp;
    stopActivity();
    mode = '';
    geoPendingIp = '';
    if (interrupted && els.result) els.result.textContent = '查询已取消，请重新提交。';
    if (els.status) els.status.textContent = '离开请求页后停止接收日志。';
    if (els.root) els.root.hidden = true;
    if (els.geoRoot) els.geoRoot.hidden = true;
  }
  function lock() {
    leave();
    locked = true;
    logs = [];
    paused = false;
    retryDelay = 1500;
    if (els.ip) els.ip.value = '';
    if (els.search) els.search.value = '';
    if (els.filter) els.filter.value = 'all';
    showIpError('');
    renderGeo(null);
    renderLogs();
    updatePause();
    if (els.status) els.status.textContent = '已退出管理，日志与查询数据已清空。';
  }

  window.MfwDiagnostics = { mount: mount, open: open, openGeo: openGeo, leave: leave, lock: lock };
})();
