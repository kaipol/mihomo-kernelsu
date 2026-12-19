/* 工具页的子界面只在可见时读取数据。 */
'use strict';
const MfwControls = (() => {
  const periods = [0, 1, 3, 6, 12, 24, 48, 72, 168].map(h => h * 3600);
  const periodLabel = v => !v ? '手动更新' : v % 86400 === 0 ? `每 ${v/86400} 天` : `每 ${v/3600} 小时`;
  const schedule = select => ({ auto_update: +select.value > 0, update_interval: +select.value || 86400 });
  const date = t => new Date(t*1000).toLocaleString('zh-CN', {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
  let periodSession = 0;
  const item = (tag, cls, label) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (label !== undefined) el.textContent = label;
    return el;
  };
  function fillPeriods(select, value) {
    const choices = periods.includes(value) ? periods : [...periods, value];
    select.replaceChildren(...choices.map(s => new Option(periodLabel(s), String(s))));
    select.value = String(value);
  }
  function openPeriod(id) {
    const p = state.listData?.profiles?.find(row => row.id === id);
    if (!p || state.locked || state.busyProfiles.has(id)) return;
    const form = $('#periodForm');
    form.dataset.session = String(++periodSession);
    form.dataset.id = id;
    $('#periodName').textContent = p.name + (p.next_update ? ' · 下次检查 ' + date(p.next_update) : '');
    fillPeriods($('#editPeriod'), p.auto_update ? p.update_interval : 0);
    $('#periodError').hidden = true;
    $('#periodDialog').showModal();
  }
  async function savePeriod(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const session = form.dataset.session;
    const dialog = $('#periodDialog');
    const button = form.querySelector('[type=submit]');
    setBusy(button,true,'保存中');
    try {
      await cgi('profile-settings',{id:form.dataset.id,...schedule($('#editPeriod'))});
      if (session === form.dataset.session && dialog.open) dialog.close();
      await loadProfiles();
      toast('更新周期已保存');
    } catch (err) {
      if (session === form.dataset.session && dialog.open) { $('#periodError').hidden = false; $('#periodError').textContent = err.message; }
    } finally { setBusy(button,false); }
  }
  function dashboard(body, list) {
    updateUsage(list, state.totals);
  }
  let dayCheck = 0;
  function updateUsage(list, live) {
    const device = state.trafficScope === 'device';
    const usage = device ? state.deviceUsage : list?.usage;
    if (!usage) return;
    const today = new Date();
    const stamp = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    if (!device && usage.day && usage.day !== stamp && Date.now() > dayCheck) {
      dayCheck = Date.now()+60000;
      cgi('usage').then(data => { if (!state.locked && list === state.listData) list.usage = data; }).catch(() => {});
    }
    for (const el of document.querySelectorAll('[data-usage-key]')) {
      const row = usage[el.dataset.usageKey];
      if (!row || (!live && !usage.updated_at)) continue;
      const delta = key => device || !live || !usage.baseline ? 0 : live[key] >= usage.baseline[key] ? live[key] - usage.baseline[key] : live[key];
      const up = row.up + delta('up'), down = row.down + delta('down');
      el.querySelector('strong').textContent = fmtBytes(up + down);
      el.querySelector('small').textContent = '↓ ' + fmtBytes(down) + '  ↑ ' + fmtBytes(up);
    }
  }
  function routing(data) {
    const summary = $('#routeSummary');
    if (!data?.routing || !summary) return;
    summary.textContent = (data.routing.mode === 'only' ? '仅名单接管' : '直连名单') + ' · ' + data.routing.entries.length + ' 项';
  }
  function leave() {
    if (state.settingsPanel === 'apps') MfwApps.leave();
    if (state.settingsPanel === 'diagnostics' || state.settingsPanel === 'geo') MfwDiagnostics.leave();
    stopPolling();
  }
  function toolChild(name) {
    const titles = {
      basic: '基本配置', network: '透明代理', apps: '应用访问控制', live: '连接', diagnostics: '请求', geo: 'IP 属地', resources: '资源', language: '语言', theme: '主题', backup: '备份与恢复'
    };
    const child = $('[data-tool-child-head]');
    const home = $('#toolsHome');
    const pageHead = $('.tools-page-head');
    const head = titles[name];
    if (home) home.hidden = name !== 'tools';
    if (pageHead) pageHead.hidden = name !== 'tools';
    if (child) child.hidden = name === 'tools';
    document.body.classList.toggle('settings-child-active', name !== 'tools');
    document.body.classList.toggle('basic-active', name === 'basic');
    if (child && head) {
      $('#toolChildTitle').textContent = head;
      const sub = $('#toolChildSub');
      if (sub) { sub.textContent = ''; sub.hidden = true; }
    }
    if (name === 'theme') renderThemeChoices();
  }
  function renderThemeChoices() {
    let current = null;
    try { current = localStorage.getItem('mihomo-theme'); } catch (_) { current = null; }
    $$('[data-theme-choice]').forEach(btn => {
      const choice = btn.dataset.themeChoice;
      btn.classList.toggle('active', (current || 'system') === choice);
    });
  }
  function panel(name, ip, fromRoute = false) {
    if (state.locked || state.activePage !== 'settings') return;
    if (name !== state.settingsPanel) leave();
    state.settingsPanel = name;
    $$('[data-subpage]').forEach(el => { el.hidden = el.dataset.subpage !== name; });
    toolChild(name);
    clearAlert('settings');
    if (name === 'basic') MfwBasic.open();
    else if (name === 'apps') MfwApps.open();
    else if (name === 'diagnostics') MfwDiagnostics.open();
    else if (name === 'geo') MfwDiagnostics.openGeo();
    else if (name === 'live') startPollingFor('settings');
    else if (name === 'network') loadSettingsPanels();
    else if (name === 'resources') loadCoreInfo();
    if (ip || name === 'basic' || name === 'tools') window.scrollTo({top:0,behavior:'auto'});
    if (!fromRoute && typeof window.syncUiRoute === 'function') window.syncUiRoute();
  }
  let importing = false, processing = false, generation = 0, vaultMode = 'export', webdavDirection = 'upload';
  let coreInfo = null;
  let coreBusy = false;
  async function loadCoreInfo() {
    const current = $('#coreCurrentVersion');
    const latest = $('#coreLatestVersion');
    const chip = $('#coreUpdateChip');
    if (current) current.textContent = '读取中…';
    try {
      const previousVersion = coreInfo?.version || '';
      const data = await cgi('core-info');
      coreInfo = data || null;
      if (current) current.textContent = data.current || '未知';
      if (latest) latest.textContent = data.version || '未知';
      if (chip) { chip.textContent = data.version && data.version !== data.current ? '有更新' : '已是最新'; chip.className = 'chip' + (data.version && data.version !== data.current ? ' primary' : ' accent'); }
      const digest = $('#coreSha256');
      if (digest && data.digestTrusted && data.digest && (!digest.value || previousVersion !== data.version)) digest.value = data.digest;
      else if (digest && !data.digestTrusted && previousVersion !== data.version) digest.value = '';
      const manualDigest = /^[0-9a-f]{64}$/i.test(digest?.value.trim() || '');
      const canVerify = data.digestTrusted ? /^[0-9a-f]{64}$/i.test(data.digest || '') : manualDigest;
      const button = $('[data-action="core-update"]');
      if (button) button.disabled = !data.version || data.version === data.current || !canVerify;
      const hint = $('#coreUpdateHint');
      if (hint) {
        if (data.source === 'GitHub 镜像' && !data.digestTrusted) hint.textContent = '已通过 ghfast.top 镜像读取候选版本，但镜像提供的摘要不作为信任依据。更新前请从可信官方渠道确认 SHA-256 并手动填写；资产下载仍优先 GitHub、失败再尝试镜像。';
        else if (data.cached) hint.textContent = 'GitHub API 暂时不可达，使用 30 天内缓存的官方版本与 SHA-256；只能校验缓存版本，不能发现更新。';
        else if (data.digestTrusted) hint.textContent = '版本与摘要来自 GitHub 官方 API；资产下载优先 GitHub，失败再尝试 ghfast.top，下载后必须匹配此摘要。';
        else hint.textContent = '没有可验证的 SHA-256，禁止自动更新。请从可信官方渠道核对并手动填写摘要。';
      }
    } catch (err) {
      coreInfo = null;
      if (current) current.textContent = '读取失败';
      if (latest) latest.textContent = '检查失败';
      if (chip) { chip.textContent = '不可用'; chip.className = 'chip danger'; }
      const hint = $('#coreUpdateHint');
      if (hint) hint.textContent = err.message || '无法连接 GitHub 官方 API';
      toast('内核更新检查失败：' + (err.message || '未知错误'), 'error');
    }
  }
  async function updateCore() {
    if (coreBusy || !coreInfo || state.locked) return;
    const digest = (($('#coreSha256')?.value || (coreInfo.digestTrusted ? coreInfo.digest : '')) || '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(digest)) { toast('请填写 64 位 SHA-256 摘要', 'error'); return; }
    const ok = await confirmAction({title:'更新 Mihomo 内核', msg:'将下载官方 Android arm64 版本 ' + coreInfo.version + '，校验后替换运行内核并重启。期间连接会中断，确定继续吗？', okText:'下载并更新', danger:true});
    if (!ok || state.locked) return;
    coreBusy = true;
    const button = $('[data-action="core-update"]');
    setBusy(button, true, '更新中…');
    try {
      const result = await cgi('core-update', {version:coreInfo.version, sha256:digest});
      toast(result.message || 'Mihomo 已更新');
      await loadCoreInfo();
    } catch (err) { toast('内核更新失败：' + (err.message || '未知错误'), 'error'); }
    finally { coreBusy = false; setBusy(button, false); }
  }
  function setThemeChoice(theme) {
    if (theme === 'system') {
      try { localStorage.removeItem('mihomo-theme'); } catch (_) {}
      document.documentElement.dataset.theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } else {
      document.documentElement.dataset.theme = theme;
      try { localStorage.setItem('mihomo-theme', theme); } catch (_) {}
    }
    renderThemeChoices();
    if (typeof window.refreshThemeButtons === 'function') window.refreshThemeButtons();
  }

  function vaultTab(mode) {
    if (processing) return;
    vaultMode = mode === true ? 'import' : mode === false ? 'export' : (mode || 'export');
    importing = vaultMode === 'import';
    const webdav = vaultMode === 'webdav';
    const download = webdav && webdavDirection === 'download';
    $('#exportFields').hidden = importing || webdav;
    $('#repeatField').hidden = importing || download;
    $('#importFields').hidden = !importing;
    $('#webdavFields').hidden = !webdav;
    $('#backupError').hidden = true;
    $('#vaultSubmit').textContent = importing ? '解密并预览' : download ? '下载并恢复' : webdav ? '加密并上传' : '加密并下载';
    $('#vaultNote').textContent = importing ? '只恢复自己信任的文件。确认后会替换现有配置，覆写脚本将被执行。' : webdav ? '浏览器先加密备份，再把 Base64 文件交给本机 CGI 上传；WebDAV 口令不会保存。' : '在当前浏览器使用 AES-GCM 加密。请保存口令，遗失后无法找回。';
    $$('[data-vault]').forEach(b => { const on = b.dataset.vault === vaultMode; b.classList.toggle('active',on); b.setAttribute('aria-pressed',String(on)); });
    $$('[data-webdav-direction]').forEach(b => { const on = b.dataset.webdavDirection === webdavDirection; b.classList.toggle('active',on); b.setAttribute('aria-pressed',String(on)); });
  }
  function webdavFields() {
    return {url:$('#webdavUrl').value.trim(), user:$('#webdavUser').value, password:$('#webdavPassword').value, filename:($('#webdavFilename').value || 'mihomo.mfwbackup.b64').trim()};
  }
  async function restorePayload(payload, button, cancelled) {
    const active = payload.profiles.find(p => p.id === payload.active_id);
    const keep = $('#keepRouting').checked;
    const note = `共 ${payload.profiles.length} 个订阅，当前：${active?.name || '未激活'}。将替换订阅及脚本，${keep ? '保留本机应用名单' : '恢复备份中的应用名单'}。` +
      (state.scriptDirty || MfwApps.isDirty() || MfwBasic.dirty() ? '未保存的修改会丢失。' : '') + '恢复会关闭局域网共享，建议先导出本机备份，确认继续？';
    if (!await confirmAction({title:'确认恢复备份',msg:note,okText:'替换并恢复',danger:true}) || cancelled()) return false;
    button.textContent = '校验与恢复中';
    const res = await cgi('restore',{payload,keep_routing:keep});
    if (cancelled()) return false;
    MfwApps.lock(); MfwDiagnostics.lock(); MfwBasic.clear();
    state.scriptLoaded = false; state.scriptDirty = false; state.scriptRendered = false; state.scriptSaved = '';
    state.rulesLoaded = false; state.proxiesRendered = false; state.proxiesData = null;
    $('#scriptBody').replaceChildren(); $('#rulesBody').replaceChildren(); $('#proxiesBody').replaceChildren();
    toast(res.message || '已恢复配置'); enterPage('profiles');
    return true;
  }
  async function vaultSubmit(e) {
    e.preventDefault();
    if (processing || state.locked) return;
    const pass = $('#backupPass').value, error = $('#backupError'), button = $('#vaultSubmit');
    const seq = ++generation, cancelled = () => state.locked || generation !== seq;
    const download = vaultMode === 'webdav' && webdavDirection === 'download';
    processing = true; error.hidden = true;
    setBusy(button,true, vaultMode === 'import' || download ? '解密中' : '加密中');
    try {
      if (vaultMode === 'export' || (vaultMode === 'webdav' && !download)) {
        if (pass !== $('#backupRepeat').value) throw Error('两次输入的口令不一致');
        const {payload} = await cgi('backup',{active_only:$('#onlyCurrent').checked});
        if (cancelled()) return;
        const blob = await MfwBackup.seal(payload,pass);
        if (cancelled()) return;
        if (vaultMode === 'export') {
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
          a.download = 'mihomo-' + new Date().toISOString().replace(/[:.]/g,'-') + '.mfwbackup';
          document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href),60000);
          toast('已发起加密备份下载，请在浏览器中确认文件');
        } else {
          await cgi('webdav-upload',{...webdavFields(),data:await MfwBackup.blobToBase64(blob)});
          toast('已上传加密备份到 WebDAV');
        }
      } else {
        let file;
        if (vaultMode === 'import') file = $('#restoreFile').files[0];
        else {
          const response = await cgi('webdav-download',webdavFields());
          file = MfwBackup.base64ToBlob(response.data);
        }
        const payload = await MfwBackup.unseal(file,pass);
        if (cancelled()) return;
        if (!await restorePayload(payload,button,cancelled)) return;
      }
      $('#backupDialog').close();
    } catch (err) { if (!cancelled()) { error.hidden = false; error.textContent = err.message; } }
    finally { processing = false; setBusy(button,false); }
  }
  function lock() {
    generation++; MfwApps.lock(); MfwDiagnostics.lock(); MfwBasic.clear();
    closeConfirm(false);
    $$('dialog[open]').forEach(d => d.close());
    $('#backupForm').reset();
  }
  function init() {
    MfwBasic.init();
    MfwApps.mount($('#appsBody'), {cgi, toast, icon, confirmAction});
    MfwDiagnostics.mount($('#diagnosticsBody'),{cgi, coreRequest, token:() => state.key, toast, icon, fmtBytes});
    fillPeriods($('#addPeriod'),86400);
    $('#periodForm').addEventListener('submit',savePeriod);
    $('#backupForm').addEventListener('submit',vaultSubmit);
    $('#backupDialog').addEventListener('close',() => { generation++; $('#backupForm').reset(); });
    $('#backupDialog').addEventListener('cancel', e => { if (processing) e.preventDefault(); });
    document.addEventListener('input',e => {
      if (e.target && e.target.id === 'coreSha256') {
        const button = $('[data-action="core-update"]');
        const valid = /^[0-9a-f]{64}$/i.test(e.target.value.trim());
        if (button) button.disabled = !coreInfo || !coreInfo.version || coreInfo.version === coreInfo.current || !valid;
      }
    });
    document.addEventListener('click',e => {
      const b = e.target.closest('button'); if (!b || state.locked) return;
      if (b.dataset.panel || b.dataset.panelLink) panel(b.dataset.panel || b.dataset.panelLink);
      else if (b.hasAttribute('data-backup-open')) { vaultTab('export'); $('#backupDialog').showModal(); }
      else if (b.dataset.vault) vaultTab(b.dataset.vault);
      else if (b.dataset.webdavDirection) { webdavDirection = b.dataset.webdavDirection === 'download' ? 'download' : 'upload'; vaultTab('webdav'); }
      else if (b.dataset.themeChoice) setThemeChoice(b.dataset.themeChoice);
      else if (b.hasAttribute('data-dismiss') && !processing) b.closest('dialog').close();
    });
  }
  function openBackup() { vaultTab('export'); $('#backupDialog').showModal(); }
  return {init,lock,leave,panel,openPeriod,openBackup,routing,schedule,dashboard,updateUsage,checkCore:loadCoreInfo,updateCore};
})();
