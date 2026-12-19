/* Compact proxy and profile pages. State and authenticated requests belong to app.js. */
'use strict';
const MfwCatalog = (() => {
  const groupTypes = new Set(['Selector','URLTest','Fallback','Relay','LoadBalance','Smart']);
  const manualTypes = new Set(['Selector','URLTest','Fallback']);
  const autoTypes = new Set(['URLTest','Fallback']);
  let generation = 0, revision = 0, menuAction = null, updating = false, activeProfileMenuClose = null;
  const validSession = (seq, key) => seq === generation && key === state.key && !state.locked;
  const proxies = () => state.proxiesData?.proxies || {};
  function readDelayCache() {
    try {
      const value = JSON.parse(localStorage.getItem('mihomo-delay-cache-v1') || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch (_) { return {}; }
  }
  let delayCache = readDelayCache();
  function delayCacheId(name,url) {
    return JSON.stringify([String(state.listData?.active_id || ''),String(name),String(url)]);
  }
  function cachedDelayValue(name) {
    const item = delayCache[delayCacheId(name,state.delayUrl)];
    return item && isNum(item.delay) ? item.delay : null;
  }
  function rememberDelay(name,value,url) {
    delayCache[delayCacheId(name,url)] = {delay:value,at:Date.now()};
    const recent = Object.entries(delayCache).sort((a,b) => (b[1]?.at || 0) - (a[1]?.at || 0)).slice(0,512);
    delayCache = Object.fromEntries(recent);
    try { localStorage.setItem('mihomo-delay-cache-v1',JSON.stringify(delayCache)); } catch (_) { /* 浏览器存储不可用时仅本页生效 */ }
  }
  const isGroup = row => !!row && Array.isArray(row.all) && groupTypes.has(row.type);
  function el(tag, cls, text) {
    const row = document.createElement(tag);
    if (cls) row.className = cls;
    if (text !== undefined) row.textContent = text;
    return row;
  }
  function leaf(name, rows = proxies()) {
    const seen = new Set();
    while (name && isGroup(rows[name]) && rows[name].now && !seen.has(name)) {
      seen.add(name); name = rows[name].now;
    }
    return name || '未选择';
  }
  function delay(name) {
    const rows = proxies(), selectedLeaf = leaf(name,rows);
    return nodeDelayValue(rows[name]) ?? cachedDelayValue(name) ??
      nodeDelayValue(rows[selectedLeaf]) ?? cachedDelayValue(selectedLeaf);
  }
  function terminalMembers(names, rows = proxies(), seen = new Set()) {
    const result = new Set();
    for (const name of names) {
      if (seen.has(name)) continue;
      seen.add(name);
      const item = rows[name];
      if (isGroup(item)) for (const member of terminalMembers(item.all,rows,seen)) result.add(member);
      else if (item && item.type !== 'Direct' && item.type !== 'Reject') result.add(name);
    }
    return [...result];
  }
  function rememberScroll(render) {
    const y = window.scrollY;
    render();
    window.scrollTo({top:y,behavior:'instant'});
  }
  function sortedGroups(rows) {
    const groups = Object.keys(rows).filter(name => isGroup(rows[name]) && !rows[name].hidden && (name !== 'GLOBAL' || state.configData?.mode === 'global'));
    const root = groups.find(name => name === '🚀 节点选择') || groups.find(name => rows[name].type === 'Selector' && rows[name].all.length > 1);
    if (root && state.configData?.mode !== 'global') groups.splice(0,0,...groups.splice(groups.indexOf(root),1));
    return groups;
  }
  function renderProxies() {
    if (state.locked) return;
    const body = $('#proxiesBody'), rows = proxies(), term = state.proxySearchTerm.trim().toLowerCase();
    let groups = sortedGroups(rows);
    if (term) groups = groups.filter(name => name.toLowerCase().includes(term) || rows[name].all.some(node => node.toLowerCase().includes(term)));
    body.replaceChildren();
    state.proxiesRendered = true;
    if (!groups.length) {
      body.innerHTML = emptyStateHTML('proxies',term ? '没有匹配的节点' : '暂无策略组',term ? '请更换关键词。' : '请先激活一份有效配置。',term ? null : 'goto-profiles','前往配置','folder');
      $('#proxyDelayFab').disabled = true;
      return;
    }
    if (!groups.includes(state.proxyCurrentGroup)) state.proxyCurrentGroup = groups[0];
    const groupName = state.proxyCurrentGroup, group = rows[groupName];
    const busy = state.busyGroups.has(groupName), selecting = state.selectingGroup?.group === groupName;
    const tabs = el('div','proxy-tabs');
    tabs.setAttribute('role','tablist'); tabs.setAttribute('aria-label','策略组');
    for (const name of groups) {
      const button = el('button','proxy-tab',name); button.type = 'button';
      button.dataset.proxyTab = name; button.setAttribute('role','tab');
      button.setAttribute('aria-selected',String(name === groupName));
      button.tabIndex = name === groupName ? 0 : -1;
      tabs.appendChild(button);
    }
    body.appendChild(tabs);
    const context = el('p','proxy-context'); context.setAttribute('role','status');
    const mode = state.configData?.mode;
    const modeNote = mode === 'direct' ? '直连模式下节点选择不改变出口。' : mode === 'global' ? '全局模式使用 GLOBAL 组。' : '';
    const fixed = group.fixed && group.fixed !== group.now ? '指定 ' + group.fixed + '；当前 ' : '当前 ';
    context.textContent = modeNote + (selecting ? '正在确认内核选择…' : fixed + leaf(groupName) + (busy ? ' · 测速中' : ''));
    context.title = groupName + ' → ' + (group.now || '未选择') + ' → ' + leaf(groupName);
    body.appendChild(context);
    let names = group.all.filter(name => !term || groupName.toLowerCase().includes(term) || name.toLowerCase().includes(term));
    if (state.proxySort === 'name') names.sort((a,b) => a.localeCompare(b,'zh-CN'));
    else if (state.proxySort === 'delay') names.sort((a,b) => (delay(a) > 0 ? delay(a) : Infinity) - (delay(b) > 0 ? delay(b) : Infinity));
    const grid = el('div','node-grid');
    for (const name of names) {
      const node = rows[name] || {}, selected = name === group.now;
      const card = el('article','node-card' + (selected ? ' selected' : ''));
      const pick = el('button','node-pick'); pick.type = 'button';
      pick.setAttribute('aria-label','选择节点 ' + name); pick.setAttribute('aria-pressed',String(selected));
      pick.disabled = selecting || busy || !manualTypes.has(group.type);
      if (manualTypes.has(group.type)) { pick.dataset.selectNode = name; pick.dataset.selectGroup = groupName; }
      else pick.title = '该组由 ' + (group.type || '内核策略') + ' 分配节点';
      pick.appendChild(el('span','node-name',name));
      pick.appendChild(el('span','node-protocol',isGroup(node) ? node.type + '(' + leaf(name) + ')' : node.type || '节点'));
      const value = delay(name), info = delayInfo(value);
      const testing = state.busyNodes.has(name), queued = busy && !testing;
      const test = el('button','node-delay ' + info.cls); test.type = 'button';
      test.dataset.testNode = name; test.dataset.testGroup = groupName; test.disabled = testing || queued;
      test.setAttribute('aria-label',testing ? '正在测试节点 ' + name : queued ? '等待测试节点 ' + name : '测试节点 ' + name);
      test.title = '点击测试该节点延迟';
      if (testing) { test.classList.add('spinning'); test.appendChild(iconEl('refresh')); test.appendChild(el('span','delay-label','测速中')); }
      else if (queued) { test.appendChild(iconEl('clock')); test.appendChild(el('span','delay-label','排队')); }
      else if (value === null) { test.appendChild(iconEl('zap')); test.appendChild(el('span','delay-label','测速')); }
      else test.textContent = info.text;
      card.append(pick,test); grid.appendChild(card);
    }
    body.appendChild(grid);
    $('#proxyDelayFab').disabled = busy || selecting;
  }
  async function loadProxies() {
    if (state.locked) return;
    const seq = generation, key = state.key, ticket = ++revision;
    if (!state.proxiesRendered) $('#proxiesBody').innerHTML = loadingHTML('正在读取代理…');
    clearAlert('proxies');
    try {
      const [data, cfg] = await Promise.all([api.proxies(),api.configs().catch(() => null)]);
      if (!validSession(seq,key) || ticket !== revision) return;
      if (!data?.proxies || typeof data.proxies !== 'object') throw Error('内核没有返回节点清单');
      state.proxiesData = data; if (cfg) state.configData = cfg;
      if (state.activePage === 'proxies') renderProxies();
    } catch (err) {
      if (!validSession(seq,key) || ticket !== revision) return;
      showAlert('proxies','error','代理读取失败',err.message,'proxies-retry');
    }
  }
  async function readSelection(seq,key) {
    const data = await api.proxies();
    if (!validSession(seq,key)) return null;
    ++revision;
    state.proxiesData = data;
    return data.proxies;
  }
  async function selectNode(groupName,name) {
    const group = proxies()[groupName];
    if (state.locked || state.selectingGroup || state.busyGroups.has(groupName) || !manualTypes.has(group?.type) || !group.all.includes(name)) return;
    if (group.now === name && (!autoTypes.has(group.type) || group.fixed === name)) return;
    const request = {group:groupName, name}, seq = generation, key = state.key;
    state.selectingGroup = request; ++revision;
    rememberScroll(renderProxies);
    try {
      await api.selectProxy(groupName,name);
      if (!validSession(seq,key)) return;
      const rows = await readSelection(seq,key); if (!rows) return;
      window.invalidateCurrentEgressIp?.();
      const updated = rows[groupName];
      if (updated?.now === name) toast('已切换到 ' + name + '，新连接生效');
      else if (updated?.fixed === name) toast('已指定 ' + name + '，但当前出口仍为 ' + (updated.now || '未知') + '；请检查节点健康状态','error');
      else throw Error('内核当前使用 ' + (updated?.now || '未知节点') + '，未确认此次选择');
    } catch (err) {
      if (!validSession(seq,key)) return;
      toast('切换失败：' + err.message,'error');
      await readSelection(seq,key).catch(() => null);
    } finally {
      if (state.selectingGroup === request) state.selectingGroup = null;
      if (validSession(seq,key) && state.activePage === 'proxies') rememberScroll(renderProxies);
    }
  }
  function recordDelay(name,value,url) {
    const node = proxies()[name]; if (!node) return;
    if (!Array.isArray(node.history)) node.history = [];
    node.history.push({time:new Date().toISOString(),url,delay:value});
    node.history = node.history.slice(-12);
    rememberDelay(name,value,url);
  }
  async function testNodeDelay(groupName,name,silent = false,target = state.delayUrl) {
    if (isGroup(proxies()[name])) return testGroupDelay(name,target);
    if (state.locked || state.busyNodes.has(name) || (!silent && state.busyGroups.has(groupName))) return;
    const seq = generation, key = state.key, url = normalizeDelayUrl(target) || DEFAULT_DELAY_URL;
    state.busyNodes.add(name);
    if (state.activePage === 'proxies') rememberScroll(renderProxies);
    try {
      const response = await api.nodeDelay(name,url);
      if (!validSession(seq,key)) return;
      const value = isNum(response?.delay) && response.delay > 0 ? response.delay : 0;
      recordDelay(name,value,url);
      if (!silent) toast(value ? name + '：' + value + ' ms' : name + ' 测速不可达',value ? undefined : 'error');
    } catch (err) {
      if (!validSession(seq,key)) return;
      recordDelay(name,0,url);
      if (!silent) toast(name + '：' + err.message,'error');
    } finally {
      state.busyNodes.delete(name);
      if (validSession(seq,key) && state.activePage === 'proxies') rememberScroll(renderProxies);
    }
  }
  async function testGroupDelay(groupName = state.proxyCurrentGroup,target = state.delayUrl) {
    const group = proxies()[groupName];
    if (!group || state.locked || state.busyGroups.size || state.selectingGroup || state.busyNodes.size) return;
    const seq = generation, key = state.key, url = normalizeDelayUrl(target) || DEFAULT_DELAY_URL;
    const queue = terminalMembers(group.all);
    const button = $('[data-action="proxy-test"]');
    if (button) setBusy(button,true,'测速中…');
    state.busyGroups.add(groupName); rememberScroll(renderProxies);
    try {
      // /group/{name}/delay clears automatic groups' fixed choice. Test members instead.
      await Promise.all(Array.from({length:Math.min(4,queue.length)},async () => {
        while (queue.length && validSession(seq,key)) await testNodeDelay(groupName,queue.shift(),true,url);
      }));
      if (validSession(seq,key)) toast('当前组延迟测试完成');
    } finally {
      state.busyGroups.delete(groupName);
      if (button) setBusy(button,false);
      if (validSession(seq,key) && state.activePage === 'proxies') rememberScroll(renderProxies);
    }
  }
  async function automatic() {
    const name = state.proxyCurrentGroup, group = proxies()[name];
    if (!autoTypes.has(group?.type) || state.selectingGroup || state.busyGroups.size) return;
    const seq = generation, key = state.key, request = {group:name};
    state.selectingGroup = request; ++revision; renderProxies();
    try {
      await api.unfixProxy(name); const rows = await readSelection(seq,key);
      if (rows) toast(rows[name]?.fixed ? '内核仍保留固定成员，请刷新检查' : '已恢复自动选择');
    } catch (err) { if (validSession(seq,key)) toast(err.message,'error'); }
    finally {
      if (state.selectingGroup === request) state.selectingGroup = null;
      if (validSession(seq,key) && state.activePage === 'proxies') renderProxies();
    }
  }
  function relativeTime(stamp) {
    if (!stamp) return '尚未更新';
    const seconds = Math.max(0,Date.now()/1000-stamp);
    if (seconds < 60) return '刚刚更新';
    for (const [unit,size] of [['天',86400],['小时',3600],['分钟',60]]) if (seconds >= size) return Math.floor(seconds/size) + ' ' + unit + '前';
    return '刚刚更新';
  }
  function profileMenu(p,active,busy) {
    const details = el('details','profile-menu'), summary = el('summary');
    summary.setAttribute('aria-label','订阅操作：' + p.name); summary.innerHTML = icon('more'); details.appendChild(summary);
    const list = el('div','profile-menu-list');
    const menuActions = [
      ['profile-edit','编辑订阅',false],['profile-refresh','立即更新',false],
      ['profile-period','自动更新周期',false],['profile-delete','删除订阅',active]
    ];
    for (const [action,label,disabled] of menuActions) {
      const button = el('button','',label); button.type = 'button'; button.disabled = disabled || busy;
      button.setAttribute('data-' + action,p.id); button.addEventListener('click',closeMenu);
      list.appendChild(button);
    }
    let portal = false;
    let closeExternal = null;
    function restoreMenu() {
      if (closeExternal) {
        window.removeEventListener('scroll',closeExternal,true);
        window.removeEventListener('resize',closeExternal);
        closeExternal = null;
      }
      if (activeProfileMenuClose === closeMenu) activeProfileMenuClose = null;
      if (!portal) return;
      portal = false;
      list.classList.remove('profile-menu-portal','opens-up');
      list.removeAttribute('style');
      details.appendChild(list);
    }
    function closeMenu() {
      details.open = false;
      restoreMenu();
    }
    details.addEventListener('toggle',() => {
      if (!details.open) { restoreMenu(); return; }
      if (activeProfileMenuClose && activeProfileMenuClose !== closeMenu) activeProfileMenuClose();
      for (const other of $$('#profilesBody details[open]')) if (other !== details) other.open = false;
      document.body.appendChild(list);
      portal = true;
      list.classList.add('profile-menu-portal');
      const rect = summary.getBoundingClientRect();
      const navRect = document.querySelector('.bottom-nav')?.getBoundingClientRect();
      const fabRect = $('#profileAddFab')?.getBoundingClientRect();
      const margin = 12, gap = 6;
      const width = Math.min(Math.max(list.scrollWidth,184),window.innerWidth - margin * 2);
      list.style.width = width + 'px';
      const left = Math.max(margin,Math.min(rect.right - width,window.innerWidth - width - margin));
      const overlapsFab = fabRect && rect.right - width < fabRect.right && rect.right > fabRect.left;
      let bottomLimit = navRect && navRect.height > 0 ? navRect.top - margin : window.innerHeight - margin;
      if (overlapsFab && fabRect.height > 0) bottomLimit = Math.min(bottomLimit,fabRect.top - margin);
      const topLimit = Math.max(margin,parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')) || 0);
      const menuHeight = Math.min(list.scrollHeight || 220,window.innerHeight - topLimit - margin);
      const below = bottomLimit - rect.bottom - gap, above = rect.top - topLimit - gap;
      const opensUp = below < menuHeight && above > below;
      list.classList.toggle('opens-up',opensUp);
      list.style.left = left + 'px';
      list.style.maxHeight = Math.max(120,Math.min(360,opensUp ? above : below)) + 'px';
      if (opensUp) {
        list.style.top = 'auto';
        list.style.bottom = (window.innerHeight - rect.top + gap) + 'px';
      } else {
        list.style.top = (rect.bottom + gap) + 'px';
        list.style.bottom = 'auto';
      }
      closeExternal = closeMenu;
      activeProfileMenuClose = closeMenu;
      window.addEventListener('scroll',closeExternal,true);
      window.addEventListener('resize',closeExternal);
    });
    details.appendChild(list); return details;
  }
  function renderProfiles() {
    if (state.locked) return;
    if (activeProfileMenuClose) activeProfileMenuClose();
    const body = $('#profilesBody'), list = state.listData || {};
    let profiles = [...(list.profiles || [])];
    if (state.profileSort === 'name') profiles.sort((a,b) => a.name.localeCompare(b.name,'zh-CN'));
    else if (state.profileSort === 'updated') profiles.sort((a,b) => (b.updated_at||0)-(a.updated_at||0));
    body.replaceChildren(); state.profilesRendered = true;
    if (!profiles.length) { body.innerHTML = emptyStateHTML('folder','还没有配置','添加时先下载并校验，失败不会保存。','profile-add','添加配置','plus'); return; }
    const grid = el('div','profile-grid');
    for (const p of profiles) {
      const active = p.id === list.active_id, busy = state.busyProfiles.has(p.id);
      const card = el('article','profile-card' + (active ? ' active' : '') + (busy ? ' busy' : ''));
      const pick = el('button','profile-select'); pick.type = 'button'; pick.disabled = active || busy;
      pick.dataset.profileActivate = p.id;
      pick.setAttribute('aria-label',(active ? '当前配置：' : '激活：') + p.name);
      const title = el('span','profile-title'); title.appendChild(el('span','profile-name',p.name));
      const summary = el('span','profile-kind',typeLabel(p.type) + ' · ' + (isNum(p.node_count) ? p.node_count : 0) + ' 个节点');
      title.appendChild(summary);
      if (active) { title.appendChild(iconEl('check')); title.title = '使用中'; }
      pick.appendChild(title);
      const q = p.quota;
      if (q && isNum(q.total) && q.total > 0 && [q.upload,q.download].every(n => isNum(n) && n >= 0)) {
        const used = q.upload + q.download, meter = el('progress','profile-meter'); meter.max = q.total; meter.value = Math.min(used,q.total);
        meter.setAttribute('aria-label','订阅已用流量');
        pick.appendChild(meter);
        const expire = q.expire > 0 && q.expire < 8640000000000 ? new Date(q.expire*1000).toLocaleDateString('sv-SE') : '长期有效';
        pick.appendChild(el('span','profile-quota',fmtBytes(used) + ' / ' + fmtBytes(q.total) + ' · ' + expire));
      }
      pick.appendChild(el('span','profile-updated',busy ? '处理中…' : relativeTime(p.updated_at || p.added_at)));
      if (p.update_error) pick.appendChild(el('span','profile-error','最近更新失败 · 保留原配置'));
      card.append(pick,profileMenu(p,active,busy)); grid.appendChild(card);
    }
    body.appendChild(grid);
  }
  function options(title, actions) {
    const dialog = $('#catalogOptions'), list = $('#catalogOptionsList');
    $('#catalogOptionsTitle').textContent = title; list.replaceChildren();
    actions.forEach(([label,glyph,action,active = false]) => {
      const button = el('button','menu-action' + (active ? ' active' : '')); button.type = 'button';
      button.append(iconEl(glyph),el('span','',label));
      button.addEventListener('click',() => { dialog.close(); menuAction = null; action(); }); list.appendChild(button);
    });
    if (!dialog.open) dialog.showModal();
  }
  function setDelayTarget(value) {
    if (state.busyGroups.size || state.busyNodes.size) { toast('测速完成后再更换目标','error'); return; }
    const url = normalizeDelayUrl(value);
    if (!url) { toast('请输入有效的 HTTPS 测速地址','error'); return; }
    state.delayUrl = url;
    try { localStorage.setItem(DELAY_TARGET_KEY,url); } catch (_) { /* 浏览器存储不可用时仅本页生效 */ }
    rememberScroll(renderProxies);
    toast('测速目标已切换：' + delayTargetName(url));
  }
  function customDelayTarget() {
    const value = window.prompt('输入 HTTPS 测速地址',state.delayUrl);
    if (value !== null) setDelayTarget(value);
  }
  function delayTargetOptions() {
    const actions = DELAY_TARGETS.map(target => [target.label,'globe',() => setDelayTarget(target.url),state.delayUrl === target.url]);
    actions.push(['自定义 HTTPS 地址…','edit',customDelayTarget,!DELAY_TARGETS.some(target => target.url === state.delayUrl)]);
    options('测速目标',actions);
  }
  function proxyOptions() {
    const group = proxies()[state.proxyCurrentGroup];
    const actions = [
      ['刷新节点清单','refresh',loadProxies],
      ['测速目标 · ' + delayTargetName(state.delayUrl),'globe',delayTargetOptions],
      ['原始顺序','sort',() => {state.proxySort='default'; renderProxies();},state.proxySort==='default'],
      ['按名称排序','sort',() => {state.proxySort='name'; renderProxies();},state.proxySort==='name'],
      ['按延迟排序','latency',() => {state.proxySort='delay'; renderProxies();},state.proxySort==='delay']
    ];
    if (autoTypes.has(group?.type)) actions.unshift(['恢复自动选择','repeat',automatic]);
    if (state.configData?.mode !== 'rule') actions.push(['切换为规则模式','shuffle',async () => {try {await api.patchConfigs({mode:'rule'}); await loadProxies();}catch(e){toast(e.message,'error');}}]);
    if (isGroup(proxies()[group?.now])) actions.push(['查看当前子策略组','arrowRight',() => {state.proxyCurrentGroup=group.now; renderProxies();}]);
    options('代理选项',actions);
  }
  function profileOptions() {
    options('配置选项',[
      ['添加顺序','sort',() => {state.profileSort='default'; renderProfiles();},state.profileSort==='default'],
      ['按名称排序','sort',() => {state.profileSort='name'; renderProfiles();},state.profileSort==='name'],
      ['最近更新优先','clock',() => {state.profileSort='updated'; renderProfiles();},state.profileSort==='updated'],
      ['重新读取','refresh',loadProfiles],
      ['备份与恢复','save',() => MfwControls.openBackup()]
    ]);
  }
  async function updateProfiles() {
    if (updating || state.locked || state.busyProfiles.size) return;
    const profiles = (state.listData?.profiles || []).filter(p => p.type === 'http');
    if (!profiles.length) { toast('没有在线订阅'); return; }
    if (!await confirmAction({title:'更新在线订阅',msg:'依次下载并校验 ' + profiles.length + ' 份订阅。失败保留原配置。',okText:'开始更新'})) return;
    const seq = generation, key = state.key; updating = true;
    try { for (const p of profiles) { if (!validSession(seq,key)) break; await refreshProfile(p.id); } }
    finally { updating = false; }
  }
  function action(name) {
    if (name === 'proxy-search') {
      const box = $('#proxySearchBox'), button = $('[data-action="proxy-search"]');
      box.hidden = !box.hidden; button.setAttribute('aria-expanded',String(!box.hidden));
      if (!box.hidden) $('#proxySearch').focus();
      else if (state.proxySearchTerm) { state.proxySearchTerm=''; $('#proxySearch').value=''; renderProxies(); }
    } else if (name === 'proxy-options') proxyOptions();
    else if (name === 'profiles-options') profileOptions();
    else if (name === 'profiles-update') updateProfiles();
    else if (name === 'proxy-test') testGroupDelay();
    if (name === 'proxy-locate') {
      const leaf = proxies()[state.proxyCurrentGroup]?.now;
      const query = typeof leaf === 'string' ? leaf : '';
      if (query) {
        state.proxySearchTerm = query; const input = $('#proxySearch'); input.value = query;
        if ($('#proxySearchBox').hidden) { $('#proxySearchBox').hidden = false; $('[data-action="proxy-search"]').setAttribute('aria-expanded','true'); }
      }
      renderProxies(); $('#proxiesBody .node-pick[aria-pressed="true"]')?.scrollIntoView({block:'center',behavior:'smooth'});
    }
  }
  function lock() {
    generation++; revision++; updating = false; state.selectingGroup = null;
    state.busyGroups.clear(); state.busyNodes.clear(); state.proxiesData = null; state.proxiesRendered = false;
    state.profilesRendered = false; state.proxySearchTerm = ''; $('#proxySearch').value = '';
    $('#proxiesBody').replaceChildren(); $('#profilesBody').replaceChildren();
  }
  return {renderProxies,loadProxies,selectNode,testNodeDelay,testGroupDelay,renderProfiles,action,lock};
})();
