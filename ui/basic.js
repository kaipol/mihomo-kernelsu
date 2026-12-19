/* Basic preferences are staged locally and committed together by the authenticated CGI. */
'use strict';
const MfwBasic = (() => {
  const options = {
    mode: [['rule','规则'],['global','全局'],['direct','直连']],
    logLevel: [['silent','静默'],['error','错误'],['warning','警告'],['info','信息'],['debug','调试']],
    delayTimeout: [2,3,5,8,10,15].map(n => [n * 1000, n + ' 秒']),
    keepAlive: [[0,'内核默认'], ...[15,30,60,120].map(n => [n, n + ' 秒'])]
  };
  const rows = [
    ['mixedPort','端口','target','本机 HTTP / SOCKS 混合端口，可用范围为 1024–49151。'],
    ['hosts','Hosts','file','每行一个域名和 IP，用空格分隔。支持 IPv4 和 IPv6，最多 128 条。同名映射优先于覆写脚本。'],
    ['ipv6','IPv6','globe','允许内核解析和使用 IPv6 地址'],
    ['lan','局域网代理','devices','仅向指定的 Wi-Fi 设备共享 TCP 代理'],
    ['unifiedDelay','统一延迟','gauge','测速时扣除握手等额外延迟'],
    ['systemDns','追加系统 DNS','link','把系统解析器加入 DNS 列表'],
    ['findProcess','查找进程','search','开启后始终查找，关闭时按规则需要查找'],
    ['tcpConcurrent','TCP 并发','zap','并发连接同一域名的多个地址'],
    ['geoLowMemory','Geo 低内存模式','cpu','按需加载 Geo 数据，减少内存占用'],
    ['controller','外部控制器','sliders','仅限本机 9090，面板与内核重载需要此接口'],
    ['sniff','域名嗅探','target','识别 HTTP、TLS 与 QUIC 的目标域名'],
    ['overrideDestination','按域名路由','globe','嗅探到域名后将域名交给所选节点解析；关闭时只用于规则匹配'],
    ['useSystemHosts','使用系统 Hosts','file','允许内核 DNS 读取系统 Hosts'],
    ['storeSelected','记住节点选择','check','重启后恢复手动选择的策略组节点'],
    ['respectRules','DNS 遵循分流规则','shuffle','让 DNS 加密上游连接跟随代理规则；开启后自动关闭 HTTP/3，避免与当前内核配置不兼容'],
    ['mode','默认出站模式','shuffle','启动或重载时使用此模式。仪表盘的临时切换不改变此项。'],
    ['logLevel','内核日志级别','activity','默认“信息”级别才能记录常规选路/域名请求；日志可能包含节点和域名，需时可调低。'],
    ['delayTimeout','测速超时','clock','适用于单节点和整组延迟测试。'],
    ['keepAlive','TCP 保活间隔','repeat','设置内核 TCP 保活探测的间隔。']
  ];
  let original, draft, defaults, editing, wifi = [], busy = false, repair = false, generation = 0;
  const dirty = () => !!draft && (repair || JSON.stringify(draft) !== JSON.stringify(original));
  const hostCount = text => text.split(/\r?\n/).filter(line => line.split('#')[0].trim()).length;
  function summary(key, hint) {
    if (key === 'mixedPort') return String(draft.mixedPort);
    if (key === 'hosts') return hostCount(draft.hosts) ? '已追加 ' + hostCount(draft.hosts) + ' 条映射' : '追加 Hosts';
    if (key === 'lan' && draft.lan) return `${draft.lanAddress}:7892 · 仅 ${draft.lanClient}`;
    if (options[key]) return options[key].find(([v]) => v === draft[key])?.[1] || '默认';
    return hint;
  }
  function message(text) {
    const error = $('#basicError');
    error.textContent = text || '';
    error.hidden = !text;
  }
  function render() {
    const list = $('#basicList');
    const scroll = window.scrollY;
    list.replaceChildren();
    for (const row of rows) {
      const [key, title, glyph, hint] = row;
      const toggle = typeof draft[key] === 'boolean';
      const fixed = key === 'controller';
      const el = document.createElement(fixed ? 'div' : 'button');
      el.className = 'basic-row';
      if (!fixed) {
        el.type = 'button';
        el.disabled = busy;
        el.setAttribute('aria-label', title);
        el.setAttribute('aria-describedby','basicHint-' + key);
        el.dataset.pref = key;
      }
      if (toggle) {
        el.setAttribute('role','switch');
        el.setAttribute('aria-checked', String(draft[key]));
      }
      el.innerHTML = icon(glyph) + '<span class="basic-copy"><strong></strong><small></small></span>' +
        (fixed ? '<span class="basic-fixed">本机</span>' : toggle ? '<span class="basic-switch" aria-hidden="true"></span>' : icon('chevron','basic-chevron'));
      $('strong',el).textContent = title;
      $('small',el).id = 'basicHint-' + key;
      $('small',el).textContent = summary(key, hint);
      if (draft[key] !== original[key]) el.classList.add('modified');
      list.appendChild(el);
    }
    $('.basic-actions').hidden = false;
    $('.basic-actions').classList.toggle('pending',dirty());
    $('#basicSave').disabled = busy || !dirty();
    $('#basicSave').textContent = busy ? '应用中…' : '保存并应用';
    $('#basicUndo').disabled = busy || !dirty();
    $('#basicReset').disabled = busy;
    if (state.activePage === 'settings' && state.settingsPanel === 'basic') window.scrollTo(0,scroll);
  }
  function clear() {
    generation++; busy = false;
    original = draft = defaults = editing = null; wifi = [];
    $('#basicFields').replaceChildren(); $('#basicList').replaceChildren();
    $('.basic-actions').hidden = true; message('');
  }
  async function open() {
    if (busy || dirty()) return;
    const seq = ++generation;
    message('');
    $('#basicList').innerHTML = loadingHTML('正在读取基本配置…');
    $('.basic-actions').hidden = true;
    try {
      const data = await cgi('basic');
      if (seq !== generation || state.locked) return;
      if (!data.settings || !data.defaults) throw Error('未收到基本配置，请确认模块已更新并重启');
      original = data.settings; defaults = data.defaults; draft = {...original};
      wifi = data.wifi || [];
      repair = !!data.warning;
      if (repair) message(data.warning);
      render();
    } catch (err) {
      if (seq !== generation || state.locked) return;
      $('#basicList').innerHTML = '<button class="btn btn-tonal" type="button" data-basic-retry>重新读取</button>';
      message(err.message);
    }
  }
  function field(label, control) {
    const wrap = document.createElement('label'); wrap.className = 'field';
    control.className = 'input';
    wrap.append(label,control); $('#basicFields').appendChild(wrap);
    return control;
  }
  function editor(row) {
    const [key,title,,hint] = row;
    editing = key;
    $('#basicTitle').textContent = title;
    $('#basicHelp').textContent = hint;
    $('#basicFields').replaceChildren();
    $('#basicFieldError').hidden = true;
    if (key === 'lan') {
      if (!wifi.length) { toast('请连接 Wi-Fi 后重新进入基本配置', 'error'); return; }
      $('#basicHelp').textContent = '共享端口为 7892。只允许指定客户端连接，地址变化后请重新配置。';
      const select = field('本机 Wi-Fi 地址',document.createElement('select'));
      for (const addr of wifi) select.add(new Option(addr,addr));
      if (wifi.includes(draft.lanAddress)) select.value = draft.lanAddress;
      const input = field('允许连接的设备 IPv4',document.createElement('input'));
      input.required = true; input.maxLength = 15; input.placeholder = '192.168.1.20'; input.value = draft.lanClient;
    } else if (key === 'hosts') {
      const text = field('自定义映射',document.createElement('textarea'));
      text.rows = 7; text.maxLength = 16384; text.spellcheck = false; text.classList.add('mono');
      text.placeholder = 'router.lan 192.168.1.1\nnas.lan fd00::10'; text.value = draft.hosts;
    } else if (key === 'mixedPort') {
      const input = field('混合端口',document.createElement('input'));
      input.type = 'number'; input.inputMode = 'numeric'; input.min = 1024; input.max = 49151; input.required = true; input.value = draft[key];
    } else {
      const select = field(title,document.createElement('select'));
      for (const [value, label] of options[key]) select.add(new Option(label,String(value)));
      select.value = String(draft[key]);
    }
    $('#basicDialog').showModal();
  }
  function change(key) {
    if (!draft || busy) return;
    const row = rows.find(r => r[0] === key);
    if (!row || key === 'controller') return;
    message('');
    if (typeof draft[key] !== 'boolean' || (key === 'lan' && !draft.lan)) return editor(row);
    draft[key] = !draft[key];
    if (key === 'lan') draft.lanAddress = draft.lanClient = '';
    render();
    $('[data-pref="' + key + '"]')?.focus({preventScroll:true});
  }
  function accept(e) {
    e.preventDefault();
    if (!draft || busy || !editing) return;
    const fields = $$('#basicFields .input');
    const value = fields[0].value.trim();
    let issue = '';
    if (editing === 'mixedPort' && (!/^\d+$/.test(value) || !Number.isInteger(+value) || +value < 1024 || +value > 49151 || [1053,7892,7893,9090,9091].includes(+value))) issue = '请选择 1024–49151 中未被模块占用的端口';
    if (editing === 'hosts' && hostCount(value) > 128) issue = '最多添加 128 条映射';
    if (editing === 'lan' && (value === fields[1].value.trim() || !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(fields[1].value.trim()))) issue = '请填写另一台设备的 IPv4 地址';
    if (issue) { $('#basicFieldError').textContent = issue; $('#basicFieldError').hidden = false; return; }
    if (editing === 'lan') Object.assign(draft, {lan:true, lanAddress:value, lanClient:fields[1].value.trim()});
    else draft[editing] = typeof draft[editing] === 'number' ? Number(value) : value;
    $('#basicDialog').close(); render();
  }
  async function save() {
    if (busy || !dirty() || state.locked) return;
    const seq = generation;
    if (draft.lan && !await confirmAction({title:'确认局域网共享',msg:`允许 ${draft.lanClient} 使用 ${draft.lanAddress}:7892。按地址限制访问，请仅在可信 Wi-Fi 下使用。`,okText:'确认并应用'})) return;
    if (seq !== generation || state.locked) return;
    busy = true; message(''); render();
    try {
      const data = await cgi('basic',{settings:draft, expected:original, confirmLan:draft.lan, repair});
      if (seq !== generation || state.locked) return;
      repair = false;
      original = data.settings; draft = {...original};
      if (state.listData) state.listData.delay_timeout = draft.delayTimeout;
      state.configData = null; state.proxiesData = null; state.proxiesRendered = false;
      toast(data.message || '基本配置已应用');
    } catch (err) {
      if (seq !== generation || state.locked) return;
      message(err.message); toast(err.message,'error');
      if (err.code === 409) $('#basicError').textContent += '。撤销更改并重新进入页面可读取最新值。';
    } finally {
      if (seq === generation) { busy = false; render(); }
    }
  }
  function init() {
    $('#basicList').addEventListener('click', e => {
      if (e.target.closest('[data-basic-retry]')) return open();
      const b = e.target.closest('[data-pref]'); if (b) change(b.dataset.pref);
    });
    $('#basicForm').addEventListener('submit',accept);
    $('#basicSave').addEventListener('click',save);
    $('#basicUndo').addEventListener('click',() => { draft = {...original}; message(''); render(); });
    $('#basicReset').addEventListener('click',() => { draft = {...defaults}; message(''); render(); toast('已加载默认值，保存后生效'); });
  }
  return {open, init, clear, dirty};
})();
