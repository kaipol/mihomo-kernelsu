/* Mihomo 应用分流（原生离线模块，导出 window.MfwApps） */
(function () {
  'use strict';

  var PAGE = 80;
  var state = {
    cgi: null,
    toast: null,
    icon: null,
    confirmAction: null,
    host: null,
    root: null,
    loaded: false,
    loading: false,
    visible: false,
    apps: [],
    uidOnly: false,
    modeSaved: 'bypass',
    mode: 'bypass',
    entriesSaved: [],
    entries: [],
    search: '',
    kindFilter: 'all',
    selectedFilter: 'all',
    userFilter: 'all',
    shown: PAGE,
    saving: false,
    wasDirty: false,
    loadAbort: null,
    loadSeq: 0,
    iconAbort: null,
    iconSeq: 0,
    iconBusy: false,
    iconFailed: new Set()
  };
  var appByPkg = new Map();
  var uidCount = new Map();

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function iconEl(name, cls) {
    if (typeof state.icon === 'function') {
      try {
        var tmp = document.createElement('div');
        tmp.innerHTML = state.icon(name, cls);
        var node = tmp.firstElementChild;
        if (node) return node;
      } catch (e) { /* fall through */ }
    }
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon' + (cls ? ' ' + cls : ''));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var paths = {
      search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-3.8-3.8"/>',
      refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20.5 3.5v5h-5"/>',
      save: '<path d="M5 3.5h11L20 7.5v13H5z"/><path d="M8 3.5V9h7.5V3.5"/><path d="M8 20.5v-6h8v6"/>',
      trash: '<path d="M4.5 6.5h15M9.5 6V4h5v2M6.5 6.5l1 13.5h9l1-13.5"/><path d="M10 10.5v6M14 10.5v6"/>',
      alert: '<path d="M12 4.5 21 20H3z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r="0.6" fill="currentColor" stroke="none"/>',
      info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r="0.7" fill="currentColor" stroke="none"/>',
      check: '<path d="m4.5 12.5 5 5L19.5 7"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      x: '<path d="M6 6l12 12M18 6 6 18"/>',
      target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
      sliders: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
      shield: '<path d="M12 3l7 3v5c0 4.6-3 8.2-7 10-4-1.8-7-5.4-7-10V6z"/><path d="m9 11.8 2.2 2.2 4.3-4.3"/>'
    };
    var t = document.createElement('template');
    t.innerHTML = paths[name] || '';
    while (t.content.firstChild) svg.appendChild(t.content.firstChild);
    return svg;
  }

  function normalizeMode(v) {
    return v === 'only' ? 'only' : 'bypass';
  }
  function normalizeEntries(list) {
    var out = [];
    var seen = new Set();
    (Array.isArray(list) ? list : []).forEach(function (v) {
      var s = String(v == null ? '' : v).trim();
      if (!s || seen.has(s)) return;
      seen.add(s);
      out.push(s);
    });
    return out;
  }
  function sameList(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function isDirty() {
    return state.mode !== state.modeSaved || !sameList(state.entries, state.entriesSaved);
  }
  function entrySet() { return new Set(state.entries); }
  function appInList(app) {
    var s = entrySet();
    return s.has(app.package) || s.has(String(app.uid));
  }
  function toggleApp(app) {
    var pkg = app.package;
    var uidStr = String(app.uid);
    var set = entrySet();
    var hasPkg = set.has(pkg);
    var hasUid = set.has(uidStr);
    if (hasPkg || hasUid) {
      state.entries = state.entries.filter(function (e) { return e !== pkg && e !== uidStr; });
    } else {
      state.entries.push(state.uidOnly ? uidStr : pkg);
    }
    state.shown = Math.max(state.shown, PAGE);
  }
  function listCount() {
    return state.entries.length;
  }

  function rebuildIndex() {
    appByPkg = new Map();
    uidCount = new Map();
    state.apps.forEach(function (a) {
      if (!appByPkg.has(a.package)) appByPkg.set(a.package, a);
      uidCount.set(a.uid, (uidCount.get(a.uid) || 0) + 1);
    });
  }
  function knownUsers() {
    var s = new Set();
    state.apps.forEach(function (a) { s.add(a.user); });
    return Array.from(s).sort(function (x, y) { return x - y; });
  }
  function filteredApps() {
    var q = state.search.trim().toLowerCase();
    return state.apps.filter(function (a) {
      if (state.kindFilter === 'user' && a.system) return false;
      if (state.kindFilter === 'system' && !a.system) return false;
      if (state.userFilter !== 'all' && String(a.user) !== String(state.userFilter)) return false;
      var inList = appInList(a);
      if (state.selectedFilter === 'selected' && !inList) return false;
      if (state.selectedFilter === 'notselected' && inList) return false;
      if (!q) return true;
      if (a.package.toLowerCase().includes(q)) return true;
      if ((a.label || '').toLowerCase().includes(q)) return true;
      if (String(a.uid) === q || String(a.uid).includes(q)) return true;
      return false;
    });
  }

  function toastOk(msg) {
    if (typeof state.toast === 'function') state.toast(msg);
  }
  function toastErr(msg) {
    if (typeof state.toast === 'function') state.toast(msg, 'error');
  }

  function doConfirm(title, msg, okText, danger) {
    if (typeof state.confirmAction === 'function') {
      return state.confirmAction({ title: title, msg: msg, okText: okText, danger: !!danger });
    }
    return Promise.resolve(window.confirm(title + '\n' + msg));
  }

  function skeletonLoading(text) {
    var box = el('div', 'mfw-loading');
    var sp = el('span', 'spinner');
    sp.setAttribute('aria-hidden', 'true');
    box.appendChild(sp);
    box.appendChild(el('span', null, text || '加载中…'));
    return box;
  }
  function emptyState(iconName, title, desc, actionLabel, onAction) {
    var box = el('div', 'empty-state');
    var ico = el('span', 'empty-ico');
    ico.appendChild(iconEl(iconName, 'lg'));
    box.appendChild(ico);
    var h = el('h3', null, title);
    box.appendChild(h);
    box.appendChild(el('p', null, desc || ''));
    if (actionLabel && onAction) {
      var btn = el('button', 'btn btn-primary');
      btn.type = 'button';
      btn.appendChild(iconEl('refresh'));
      btn.appendChild(el('span', null, actionLabel));
      btn.addEventListener('click', onAction);
      box.appendChild(btn);
    }
    return box;
  }
  function alertBox(kind, titleText, descText, retryFn) {
    var box = el('div', 'alert ' + (kind === 'error' ? 'alert-danger' : kind === 'warn' ? 'alert-warn' : 'alert-info'));
    box.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    box.appendChild(iconEl(kind === 'info' ? 'info' : 'alert'));
    var body = el('div');
    body.style.flex = '1';
    body.style.minWidth = '0';
    if (titleText) {
      var b = el('b', null, titleText);
      body.appendChild(b);
    }
    if (descText) {
      var p = el('span', null, descText);
      if (titleText) body.appendChild(el('br'));
      body.appendChild(p);
    }
    box.appendChild(body);
    if (retryFn) {
      var btn = el('button', 'btn btn-outline');
      btn.type = 'button';
      btn.appendChild(iconEl('refresh', 'sm'));
      btn.appendChild(el('span', null, '重试'));
      btn.addEventListener('click', retryFn);
      box.appendChild(btn);
    }
    return box;
  }

  function buildShell() {
    if (!state.host) return null;
    var root = el('div', 'mfw-apps');
    root.setAttribute('aria-label', '访问控制');

    var head = el('div', 'page-head mfw-head');
    var titles = el('div');
    titles.appendChild(el('h2', null, '访问控制'));
    var sub = el('p', 'page-sub', '按应用名称、包名或 UID 配置是否进入 Mihomo');
    titles.appendChild(sub);
    head.appendChild(titles);
    var actions = el('div', 'page-actions');
    var reloadBtn = el('button', 'btn btn-outline');
    reloadBtn.type = 'button';
    reloadBtn.dataset.mfw = 'reload';
    reloadBtn.appendChild(iconEl('refresh'));
    reloadBtn.appendChild(el('span', null, '刷新'));
    actions.appendChild(reloadBtn);
    head.appendChild(actions);
    root.appendChild(head);

    var warnSlot = el('div');
    warnSlot.dataset.mfwSlot = 'warn';
    root.appendChild(warnSlot);

    var modeCard = el('section', 'card');
    modeCard.setAttribute('aria-label', '分流模式');
    var modeHead = el('div', 'card-head');
    var mh3 = el('h3');
    mh3.appendChild(iconEl('target'));
    mh3.appendChild(el('span', null, '分流模式'));
    modeHead.appendChild(mh3);
    var modeChip = el('span', 'chip primary');
    modeChip.dataset.mfwSlot = 'modeChip';
    modeChip.textContent = '直连名单（默认）';
    modeHead.appendChild(modeChip);
    modeCard.appendChild(modeHead);
    var seg = el('div', 'seg mfw-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', '分流模式');
    var b1 = el('button', null, '直连名单');
    b1.type = 'button';
    b1.dataset.mfwMode = 'bypass';
    var s1 = el('small', null, 'bypass');
    b1.appendChild(s1);
    var b2 = el('button', null, '仅名单接管');
    b2.type = 'button';
    b2.dataset.mfwMode = 'only';
    var s2 = el('small', null, 'only');
    b2.appendChild(s2);
    seg.appendChild(b1);
    seg.appendChild(b2);
    modeCard.appendChild(seg);
    var modeDesc = el('p', 'hint-text mfw-mode-desc');
    modeDesc.dataset.mfwSlot = 'modeDesc';
    modeDesc.textContent = '默认：名单内应用直连，其他应用流量进入 Mihomo 按规则/全局决定。';
    modeCard.appendChild(modeDesc);
    root.appendChild(modeCard);

    var listCard = el('section', 'card mfw-list-card');
    listCard.setAttribute('aria-label', '应用列表');
    var listHead = el('div', 'card-head mfw-list-head');
    var lh3 = el('h3');
    lh3.appendChild(iconEl('shield'));
    lh3.appendChild(el('span', null, '已安装应用'));
    listHead.appendChild(lh3);
    var countChip = el('span', 'chip');
    countChip.dataset.mfwSlot = 'countChip';
    listHead.appendChild(countChip);
    listCard.appendChild(listHead);

    var toolbar = el('div', 'toolbar mfw-toolbar');
    var searchWrap = el('div', 'field mfw-search-wrap');
    var wrap = el('div', 'input-wrap');
    wrap.appendChild(iconEl('search', 'sm'));
    wrap.firstElementChild.classList.add('lead');
    var input = el('input', 'input has-lead');
    input.type = 'search';
    input.placeholder = '搜索应用名、包名或 UID';
    input.setAttribute('aria-label', '搜索应用名、包名或 UID');
    input.dataset.mfw = 'search';
    wrap.appendChild(input);
    searchWrap.appendChild(wrap);
    toolbar.appendChild(searchWrap);

    function segGroup(attr, options, cur) {
      var g = el('div', 'seg mfw-filter-seg');
      g.setAttribute('role', 'group');
      options.forEach(function (opt) {
        var b = el('button', opt.value === cur ? 'active' : '');
        b.type = 'button';
        b.dataset[attr] = opt.value;
        b.textContent = opt.label;
        if (opt.value === cur) b.setAttribute('aria-pressed', 'true');
        g.appendChild(b);
      });
      return g;
    }
    toolbar.appendChild(segGroup('mfwKind', [
      { value: 'all', label: '全部' },
      { value: 'user', label: '用户' },
      { value: 'system', label: '系统' }
    ], state.kindFilter));
    toolbar.appendChild(segGroup('mfwSel', [
      { value: 'all', label: '不限' },
      { value: 'selected', label: '名单内' },
      { value: 'notselected', label: '名单外' }
    ], state.selectedFilter));
    var userSeg = el('div', 'seg mfw-filter-seg');
    userSeg.dataset.mfwSlot = 'userSeg';
    userSeg.setAttribute('role', 'group');
    toolbar.appendChild(userSeg);
    listCard.appendChild(toolbar);

    var hint = el('p', 'hint-text mfw-list-hint', '开关含义随模式变化：直连名单下「名单内」表示直连；仅名单接管时「名单内」表示进入 Mihomo（由规则/全局模式决定出口，不必然走远程节点）。');
    listCard.appendChild(hint);
    var bodySlot = el('div');
    bodySlot.dataset.mfwSlot = 'listBody';
    listCard.appendChild(bodySlot);
    root.appendChild(listCard);

    var manualCard = el('section', 'card');
    manualCard.setAttribute('aria-label', '手动添加');
    var manHead = el('div', 'card-head');
    var mh = el('h3');
    mh.appendChild(iconEl('plus'));
    mh.appendChild(el('span', null, '手动添加（高级）'));
    manHead.appendChild(mh);
    var manChip = el('span', 'chip');
    manChip.dataset.mfwSlot = 'manualChip';
    manChip.hidden = true;
    manHead.appendChild(manChip);
    manualCard.appendChild(manHead);
    var manHint = el('p', 'hint-text', '列表未覆盖或应用刚装好时可手动输入。每行一项：完整包名或数字 UID。保存时会校验未知项。');
    manualCard.appendChild(manHint);
    var ta = el('textarea', 'bypass-area mono mfw-manual-area');
    ta.dataset.mfw = 'manual';
    ta.spellcheck = false;
    ta.autocomplete = 'off';
    ta.setAttribute('aria-label', '手动名单，每行一个包名或 UID');
    ta.placeholder = '例如：\ncom.example.app\n10235';
    manualCard.appendChild(ta);
    var manRow = el('div');
    manRow.style.display = 'flex';
    manRow.style.alignItems = 'center';
    manRow.style.gap = '12px';
    manRow.style.marginTop = '12px';
    manRow.style.flexWrap = 'wrap';
    var status = el('span', 'editor-status');
    status.dataset.mfwSlot = 'status';
    var dot = el('span', 'dot');
    status.appendChild(dot);
    status.appendChild(el('span', null, '未加载'));
    manRow.appendChild(status);
    var spacer = el('span');
    spacer.style.flex = '1';
    manRow.appendChild(spacer);
    var clearBtn = el('button', 'btn btn-outline');
    clearBtn.type = 'button';
    clearBtn.dataset.mfw = 'clear';
    clearBtn.appendChild(iconEl('trash', 'sm'));
    clearBtn.appendChild(el('span', null, '清空名单'));
    manRow.appendChild(clearBtn);
    manualCard.appendChild(manRow);
    root.appendChild(manualCard);

    var foot = el('div', 'mfw-foot');
    var footStatus = el('span', 'hint-text');
    footStatus.dataset.mfwSlot = 'footStatus';
    footStatus.textContent = '尚未加载';
    foot.appendChild(footStatus);
    var saveBtn = el('button', 'btn btn-primary mfw-save');
    saveBtn.type = 'button';
    saveBtn.dataset.mfw = 'save';
    saveBtn.appendChild(iconEl('save'));
    saveBtn.appendChild(el('span', null, '保存分流'));
    foot.appendChild(saveBtn);
    root.appendChild(foot);

    state.host.innerHTML = '';
    state.host.appendChild(root);
    state.root = root;
    bindShell(root);
  }

  function q(root, sel) { return root.querySelector(sel); }
  function qa(root, sel) { return Array.from(root.querySelectorAll(sel)); }

  function setStatus(mode, text) {
    if (!state.root) return;
    var st = q(state.root, '[data-mfw-slot="status"]');
    if (!st) return;
    st.classList.toggle('dirty', mode === 'dirty');
    st.classList.toggle('error', mode === 'error');
    var spans = st.querySelectorAll('span');
    if (spans.length) spans[spans.length - 1].textContent = text;
  }
  function setFoot(text) {
    if (!state.root) return;
    var f = q(state.root, '[data-mfw-slot="footStatus"]');
    if (f) f.textContent = text;
  }

  function currentManualText() {
    if (!state.root) return state.entries.join('\n');
    var ta = q(state.root, '[data-mfw="manual"]');
    return ta ? ta.value : state.entries.join('\n');
  }
  function syncTextareaFromEntries() {
    if (!state.root) return;
    var ta = q(state.root, '[data-mfw="manual"]');
    if (ta && document.activeElement !== ta) ta.value = state.entries.join('\n');
    else if (ta) ta.value = state.entries.join('\n');
  }
  function parseManual(text) {
    var seen = new Set();
    var out = [];
    String(text || '').split('\n').forEach(function (raw) {
      var v = raw.trim();
      if (!v || seen.has(v)) return;
      seen.add(v);
      out.push(v);
    });
    return out;
  }

  function bindShell(root) {
    var reloadBtn = q(root, '[data-mfw="reload"]');
    if (reloadBtn) reloadBtn.addEventListener('click', function () { load(true); });
    var saveBtn = q(root, '[data-mfw="save"]');
    if (saveBtn) saveBtn.addEventListener('click', save);
    var clearBtn = q(root, '[data-mfw="clear"]');
    if (clearBtn) {
      clearBtn.addEventListener('click', async function () {
        if (!state.entries.length && !currentManualText().trim()) return;
        var ok = await doConfirm('清空名单', '将清空当前分流名单（模式不变）。清空后需点击「保存分流」才生效，确定继续吗？', '清空', true);
        if (!ok) return;
        state.entries = [];
        syncTextareaFromEntries();
        renderAll();
      });
    }
    var search = q(root, '[data-mfw="search"]');
    if (search) {
      search.addEventListener('input', function () {
        state.search = search.value || '';
        state.shown = PAGE;
        renderList();
      });
      search.addEventListener('search', function () {
        state.search = search.value || '';
        state.shown = PAGE;
        renderList();
      });
    }
    var ta = q(root, '[data-mfw="manual"]');
    if (ta) {
      ta.addEventListener('input', function () {
        state.entries = parseManual(ta.value);
        renderDirty();
        renderList();
      });
    }
    qa(root, '[data-mfw-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        var next = normalizeMode(b.dataset.mfwMode);
        if (next === state.mode) return;
        state.mode = next;
        renderMode();
        renderList();
        renderDirty();
      });
    });
    qa(root, '[data-mfw-kind], [data-mfw-sel], [data-mfw-user]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.mfwKind) state.kindFilter = b.dataset.mfwKind;
        if (b.dataset.mfwSel) state.selectedFilter = b.dataset.mfwSel;
        if (b.dataset.mfwUser) state.userFilter = b.dataset.mfwUser;
        state.shown = PAGE;
        renderFilters();
        renderList();
      });
    });
    qa(root, '[data-mfw-toggle]').forEach(function (b) { /* tiled rows bind in renderList */ });
  }

  function renderMode() {
    if (!state.root) return;
    var only = state.mode === 'only';
    qa(state.root, '[data-mfw-mode]').forEach(function (b) {
      var on = normalizeMode(b.dataset.mfwMode) === state.mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var chip = q(state.root, '[data-mfw-slot="modeChip"]');
    if (chip) chip.textContent = only ? '仅名单接管' : '直连名单（默认）';
    var desc = q(state.root, '[data-mfw-slot="modeDesc"]');
    if (desc) {
      desc.textContent = only
        ? '仅名单接管：只有名单内应用会进入 Mihomo 并按规则/全局决定出口；其他应用直连。名单为空时不会接管任何应用。'
        : '默认直连名单：名单内应用直连，其他应用进入 Mihomo 按规则/全局决定出口。';
    }
    var foot = q(state.root, '[data-mfw-slot="footStatus"]');
    if (foot && state.loaded) {
      foot.textContent = only
        ? '仅名单接管：名单为空时不接管任何应用；进入 Mihomo 不必然走远程，由当前规则/模式决定。'
        : '直连名单为空时，所有应用均进入 Mihomo 按规则/全局决定。';
    }
  }

  function renderFilters() {
    if (!state.root) return;
    qa(state.root, '[data-mfw-kind]').forEach(function (b) {
      var on = b.dataset.mfwKind === state.kindFilter;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    qa(state.root, '[data-mfw-sel]').forEach(function (b) {
      var on = b.dataset.mfwSel === state.selectedFilter;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var seg = q(state.root, '[data-mfw-slot="userSeg"]');
    if (seg) {
      seg.innerHTML = '';
      var users = knownUsers();
      function addOpt(val, label) {
        var b = el('button');
        b.type = 'button';
        b.dataset.mfwUser = val;
        b.textContent = label;
        var on = String(val) === String(state.userFilter);
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.addEventListener('click', function () {
          state.userFilter = val;
          state.shown = PAGE;
          renderFilters();
          renderList();
        });
        seg.appendChild(b);
      }
      addOpt('all', '全部用户');
      users.forEach(function (u) { addOpt(String(u), '用户 ' + u); });
      seg.hidden = users.length <= 1;
    }
  }

  function renderDirty() {
    if (!state.root) return;
    var dirty = isDirty();
    var busy = state.loading || state.saving;
    var reloadBtn = q(state.root, '[data-mfw="reload"]');
    if (reloadBtn) reloadBtn.disabled = busy;
    var saveBtn = q(state.root, '[data-mfw="save"]');
    if (saveBtn) saveBtn.disabled = busy || !state.loaded;
    if (dirty) setStatus('dirty', '有未保存的更改');
    else if (state.loaded) setStatus('', '已保存');
    var chip = q(state.root, '[data-mfw-slot="countChip"]');
    if (chip) chip.textContent = '名单内 ' + listCount() + ' 项 · 共 ' + state.apps.length + ' 个应用';
    var mchip = q(state.root, '[data-mfw-slot="manualChip"]');
    if (mchip) {
      mchip.hidden = !dirty;
      if (dirty) mchip.textContent = '有未保存更改';
    }
  }

  function loadIcons(apps) {
    if (!state.visible || !state.root || state.loading || state.iconBusy || typeof state.cgi !== 'function') return;
    var batch = apps.filter(function (app) { return !app.icon && !state.iconFailed.has(app.user + '\0' + app.package); }).slice(0, 24);
    if (!batch.length) return;
    var seq = ++state.iconSeq;
    var listSeq = state.loadSeq;
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timeout = controller ? setTimeout(function () { controller.abort(); }, 12000) : null;
    state.iconAbort = controller;
    state.iconBusy = true;
    state.cgi('apps-icons', {apps:batch.map(function (app) { return {package:app.package, user:app.user}; })}, controller ? {signal:controller.signal} : undefined)
      .then(function (data) {
        if (seq !== state.iconSeq || listSeq !== state.loadSeq || !state.root || !state.visible) return;
        if (!data || data.available !== true) {
          filteredApps().slice(0, state.shown).forEach(function (app) { state.iconFailed.add(app.user + '\0' + app.package); });
          return;
        }
        var byKey = new Map();
        (Array.isArray(data && data.icons) ? data.icons : []).forEach(function (item) {
          if (!item || typeof item.package !== 'string' || typeof item.icon !== 'string' || item.icon.length > 44000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(item.icon)) return;
          byKey.set(Number(item.user) + '\0' + item.package, item.icon);
        });
        batch.forEach(function (app) {
          var key = app.user + '\0' + app.package;
          var value = byKey.get(key);
          if (value) app.icon = value;
          else state.iconFailed.add(key);
        });
        renderList();
      })
      .catch(function () {
        if (seq !== state.iconSeq || listSeq !== state.loadSeq) return;
        filteredApps().slice(0, state.shown).forEach(function (app) { state.iconFailed.add(app.user + '\0' + app.package); });
      })
      .finally(function () {
        if (timeout) clearTimeout(timeout);
        if (seq !== state.iconSeq) return;
        if (state.iconAbort === controller) state.iconAbort = null;
        state.iconBusy = false;
        if (state.visible && state.root && listSeq === state.loadSeq) loadIcons(filteredApps().slice(0, state.shown));
      });
  }

  function renderList() {
    if (!state.root) return;
    var body = q(state.root, '[data-mfw-slot="listBody"]');
    if (!body) return;
    if (state.loading) {
      body.innerHTML = '';
      body.appendChild(skeletonLoading('正在加载应用列表…'));
      return;
    }
    if (!state.loaded) {
      body.innerHTML = '';
      body.appendChild(emptyState('alert', '尚未加载', '点击「刷新」加载已安装应用与当前名单。', '重新加载', function () { load(true); }));
      return;
    }
    var all = filteredApps();
    var shown = all.slice(0, state.shown);
    var only = state.mode === 'only';
    body.innerHTML = '';
    if (!state.apps.length) {
      body.appendChild(emptyState('alert', '没有可用的应用列表', '应用列表为空或权限不足。请确认后端服务已启动，或在下方手动添加包名/UID 后保存。', '重新加载', function () { load(true); }));
      return;
    }
    if (!all.length) {
      var desc = state.search.trim()
        ? '没有应用匹配「' + state.search.trim() + '」。换个关键词或筛选条件试试。'
        : '当前筛选条件下没有应用。可切换到「全部」查看。';
      body.appendChild(emptyState('search', '没有匹配的应用', desc, '清除筛选', function () {
        state.search = '';
        state.kindFilter = 'all';
        state.selectedFilter = 'all';
        state.userFilter = 'all';
        state.shown = PAGE;
        var input = q(state.root, '[data-mfw="search"]');
        if (input) input.value = '';
        renderFilters();
        renderList();
      }));
      return;
    }
    var frag = document.createDocumentFragment();
    shown.forEach(function (app) {
      var inList = appInList(app);
      var shared = (uidCount.get(app.uid) || 0) > 1;
      var row = el('div', 'mfw-row' + (inList ? ' in-list' : ''));
      var main = el('div', 'mfw-row-main');
      var appIcon = el('span', 'mfw-app-icon');
      var hash = 0;
      for (var hi = 0; hi < app.package.length; hi += 1) hash = (hash * 31 + app.package.charCodeAt(hi)) | 0;
      appIcon.style.setProperty('--app-hue', String(Math.abs(hash) % 360));
      appIcon.setAttribute('aria-hidden', 'true');
      if (app.icon) {
        var image = el('img', 'mfw-app-image');
        image.alt = '';
        image.loading = 'lazy';
        image.src = 'data:image/png;base64,' + app.icon;
        appIcon.appendChild(image);
      } else {
        appIcon.textContent = (app.label || app.package).trim().slice(0, 1).toUpperCase();
      }
      main.appendChild(appIcon);
      var info = el('div', 'mfw-row-info');
      var name = el('div', 'mfw-app-name', app.label || app.package);
      name.title = app.label || app.package;
      info.appendChild(name);
      var pkg = el('div', 'mfw-pkg mono', app.package);
      pkg.title = app.package;
      info.appendChild(pkg);
      main.appendChild(info);
      var meta = el('div', 'mfw-meta');
      meta.appendChild(el('span', null, 'UID ' + app.uid));
      meta.appendChild(el('span', 'mfw-sep', '·'));
      meta.appendChild(el('span', null, app.system ? '系统' : '用户'));
      meta.appendChild(el('span', 'mfw-sep', '·'));
      meta.appendChild(el('span', null, '用户 ' + app.user));
      if (shared) {
        meta.appendChild(el('span', 'mfw-sep', '·'));
        var sh = el('span', 'chip warn mfw-share-chip', '共享 UID（同 UID 应用会一起生效）');
        meta.appendChild(sh);
      }
      main.appendChild(meta);
      var meaning = el('div', 'mfw-meaning');
      if (only) {
        meaning.textContent = inList
          ? '在名单内：流量进入 Mihomo，由规则/全局决定（不必然走远程）'
          : '不在名单内：直连，不进入 Mihomo';
      } else {
        meaning.textContent = inList
          ? '在名单内：直连，绕过 Mihomo'
          : '不在名单内：进入 Mihomo，由规则/全局决定';
      }
      main.appendChild(meaning);
      row.appendChild(main);
      var sw = el('button', 'switch mfw-switch');
      sw.type = 'button';
      sw.dataset.mfwToggle = app.package;
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', inList ? 'true' : 'false');
      sw.setAttribute('aria-label', (inList ? '移出名单：' : '加入名单：') + app.package);
      sw.disabled = state.saving;
      var thumb = el('span', 'thumb');
      sw.appendChild(thumb);
      sw.addEventListener('click', function () {
        toggleApp(app);
        syncTextareaFromEntries();
        renderList();
        renderDirty();
      });
      row.appendChild(sw);
      frag.appendChild(row);
    });
    body.appendChild(frag);
    loadIcons(shown);
    if (state.shown < all.length) {
      var moreRow = el('div', 'mfw-more-row');
      var btn = el('button', 'btn btn-tonal');
      btn.type = 'button';
      btn.appendChild(iconEl('plus'));
      btn.appendChild(el('span', null, '加载更多（还剩 ' + (all.length - state.shown) + ' 个）'));
      btn.addEventListener('click', function () {
        state.shown += PAGE;
        renderList();
      });
      moreRow.appendChild(btn);
      body.appendChild(moreRow);
      var note = el('p', 'hint-text mfw-more-note', '已显示 ' + shown.length + ' / ' + all.length + ' 个应用');
      note.style.textAlign = 'center';
      body.appendChild(note);
    }
  }

  function renderWarn(warningText) {
    if (!state.root) return;
    var slot = q(state.root, '[data-mfw-slot="warn"]');
    if (!slot) return;
    slot.innerHTML = '';
    if (warningText && String(warningText).trim()) {
      slot.appendChild(alertBox('warn', '提示', String(warningText)));
    }
  }

  function renderAll() {
    renderMode();
    renderFilters();
    renderList();
    renderDirty();
  }

  function applyLoaded(data) {
    var d = data || {};
    var appsRaw = Array.isArray(d.apps) ? d.apps : [];
    var apps = [];
    appsRaw.forEach(function (a) {
      if (!a) return;
      var uid = isNum(a.uid) ? a.uid : Number(a.uid);
      var pkg = a.package != null ? String(a.package) : '';
      var usr = isNum(a.user) ? a.user : Number(a.user);
      if (!pkg || !Number.isFinite(uid) || !Number.isFinite(usr)) return;
      apps.push({ uid: uid, package: pkg, label: a.label != null ? String(a.label) : pkg, system: !!a.system, user: usr });
    });
    apps.sort(function (x, y) {
      if (x.user !== y.user) return x.user - y.user;
      if (x.system !== y.system) return x.system ? 1 : -1;
      if (x.package !== y.package) return x.package.localeCompare(y.package);
      return x.uid - y.uid;
    });
    if (state.loaded && !apps.length && state.apps.length) {
      renderWarn((d.warning || '未能重新读取应用') + '。已保留上次清单，请稍后刷新。');
      renderAll();
      return;
    }
    state.apps = apps;
    state.uidOnly = d.uid_only === true;
    rebuildIndex();
    const preserveDraft = state.loaded && isDirty();
    state.modeSaved = normalizeMode(d.mode);
    state.entriesSaved = normalizeEntries(d.entries);
    if (!preserveDraft) {
      state.mode = state.modeSaved;
      state.entries = state.entriesSaved.slice();
    }
    state.loaded = true;
    renderWarn(d.warning);
    renderAll();
    syncTextareaFromEntries();
    if (!isDirty()) setStatus('', '已保存');
  }

  async function load(force) {
    if (!state.root || state.loading || state.saving) return;
    if (!force && state.loaded) return;
    if (force) {
      state.iconSeq += 1;
      if (state.iconAbort) state.iconAbort.abort();
      state.iconAbort = null;
      state.iconBusy = false;
      state.iconFailed.clear();
    }
    if (typeof state.cgi !== 'function') {
      if (state.root) {
        var slot = q(state.root, '[data-mfw-slot="listBody"]');
        if (slot) {
          slot.innerHTML = '';
          slot.appendChild(emptyState('alert', '接口不可用', '管理接口尚未就绪，请稍后重试。', '重试', function () { load(true); }));
        }
      }
      return;
    }
    state.loading = true;
    var seq = ++state.loadSeq;
    renderDirty();
    renderList();
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timeout = controller ? setTimeout(function () { controller.abort(); }, 25000) : null;
    state.loadAbort = controller;
    try {
      var data = await state.cgi('apps-list', undefined, controller ? {signal:controller.signal} : undefined);
      if (seq !== state.loadSeq || !state.root) return;
      state.loading = false;
      applyLoaded(data);
    } catch (e) {
      if (seq !== state.loadSeq) return;
      state.loading = false;
      if (!state.root) return;
      var body = q(state.root, '[data-mfw-slot="listBody"]');
      var message = e && e.name === 'AbortError' ? '读取超时。页面仍可正常使用，请稍后重试。' : (e && e.message) || '请确认后端服务已启动后重试。';
      if (body && !state.loaded) {
        body.innerHTML = '';
        body.appendChild(emptyState('alert', '访问控制加载失败', message, '重新加载', function () { load(true); }));
      } else {
        toastErr('访问控制刷新失败：' + message);
        renderList();
      }
    } finally {
      if (timeout) clearTimeout(timeout);
      if (state.loadAbort === controller) state.loadAbort = null;
      renderDirty();
    }
  }

  async function save() {
    if (state.loading || state.saving || !state.loaded || typeof state.cgi !== 'function') return;
    var ta = q(state.root, '[data-mfw="manual"]');
    if (ta) state.entries = parseManual(ta.value);
    var btn = q(state.root, '[data-mfw="save"]');
    var orig = '';
    if (btn) {
      btn.disabled = true;
      orig = btn.innerHTML;
      btn.innerHTML = '';
      var sp = el('span', 'spinner');
      sp.setAttribute('aria-hidden', 'true');
      btn.appendChild(sp);
      btn.appendChild(el('span', null, '保存中…'));
    }
    const savedMode = state.mode, savedList = state.entries.slice();
    state.saving = true;
    renderDirty();
    try {
      var res = await state.cgi('apps', { mode: savedMode, entries: savedList });
      if (!state.root || !state.loaded) return;
      state.modeSaved = savedMode;
      state.entriesSaved = savedList;
      state.wasDirty = false;
      renderDirty();
      setStatus('', '已保存');
      toastOk((res && res.message) || '分流名单已保存');
      renderList();
    } catch (e) {
      if (!state.root) return;
      setStatus('error', '保存失败');
      toastErr('保存失败：' + ((e && e.message) || '未知错误'));
    } finally {
      state.saving = false;
      if (state.root && btn) {
        btn.innerHTML = orig;
        btn.disabled = false;
        renderDirty();
      }
    }
  }

  function mount(host, deps) {
    if (!host) return;
    deps = deps || {};
    state.host = host;
    state.cgi = deps.cgi || null;
    state.toast = deps.toast || null;
    state.icon = deps.icon || null;
    state.confirmAction = deps.confirmAction || null;
    buildShell();
    if (state.root) {
      var ta = q(state.root, '[data-mfw="manual"]');
      if (ta) ta.value = state.entries.join('\n');
      renderMode();
      renderFilters();
      renderList();
      renderDirty();
      setStatus(state.loaded ? (isDirty() ? 'dirty' : '') : '', state.loaded ? (isDirty() ? '有未保存的更改' : '已保存') : '未加载');
    }
  }

  function open() {
    state.visible = true;
    if (!state.visible || !state.root) return;
    if (!state.loaded && !state.loading) load(false);
    else if (state.loaded) renderAll();
  }
  function leave() {
    state.visible = false;
    state.loadSeq += 1;
    state.iconSeq += 1;
    if (state.iconAbort) state.iconAbort.abort();
    state.iconAbort = null;
    state.iconBusy = false;
    if (state.loadAbort) state.loadAbort.abort();
    state.loadAbort = null;
    state.loading = false;
    if (state.root) {
      var ta = q(state.root, '[data-mfw="manual"]');
      if (ta) state.entries = parseManual(ta.value);
      renderDirty();
    }
  }
  function lock() {
    state.loadSeq += 1;
    state.iconSeq += 1;
    if (state.iconAbort) state.iconAbort.abort();
    state.iconAbort = null;
    state.iconBusy = false;
    state.iconFailed.clear();
    if (state.loadAbort) state.loadAbort.abort();
    state.loadAbort = null;
    state.loaded = false;
    state.loading = false;
    state.saving = false;
    state.visible = false;
    state.apps = [];
    state.entries = [];
    state.entriesSaved = [];
    state.mode = 'bypass';
    state.modeSaved = 'bypass';
    state.search = '';
    state.kindFilter = 'all';
    state.selectedFilter = 'all';
    state.userFilter = 'all';
    state.shown = PAGE;
    rebuildIndex();
    if (state.root) {
      var slot = q(state.root, '[data-mfw-slot="listBody"]');
      if (slot) {
        slot.innerHTML = '';
        slot.appendChild(skeletonLoading('正在加载应用列表…'));
      }
      var input = q(state.root, '[data-mfw="search"]');
      if (input) input.value = '';
      var ta = q(state.root, '[data-mfw="manual"]');
      if (ta) ta.value = '';
      renderWarn('');
      renderMode();
      renderFilters();
      renderList();
      renderDirty();
      setStatus('', '未加载');
      setFoot('尚未加载');
    }
  }

  window.MfwApps = { mount: mount, open: open, leave: leave, lock: lock, isDirty: isDirty };
})();
