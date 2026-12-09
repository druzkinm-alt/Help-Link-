/* HelpLink — основна логіка застосунку */
(function () {
  'use strict';

  /* ================= Допоміжні функції ================= */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  /* Створення DOM-елементів без innerHTML (захист від XSS у текстах оголошень) */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style') el.style.cssText = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    kids.flat().forEach((c) => {
      if (c == null || c === false) return;
      el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
    });
    return el;
  }

  const KYIV = [50.4501, 30.5234];
  /* SHA-256 від "helplink:" + пароль. Сам пароль у коді не зберігається. */
  const ADMIN_HASH = 'ab38cfa8198d01ed5862878512aa5f99b7bafe963ad5d707e01e785883e7f401';
  const ACCENTS = { violet: '#5b4bdb', teal: '#0a8a99', blue: '#1c7ed6', green: '#2b8a3e', orange: '#e8590c', pink: '#d6336c' };
  const ROUTES = ['feed', 'map', 'create', 'mine', 'profile'];
  const TABS = [['feed', '📰', 'navFeed'], ['map', '🗺️', 'navMap'], ['create', '➕', 'navCreate'], ['mine', '📋', 'navMine'], ['profile', '👤', 'navProfile']];

  /* ================= Стан ================= */
  const S = {
    ads: Store.loadAds(),
    users: Store.loadUsers(),
    session: Store.loadSession(),
    settings: Store.loadSettings(),
    route: 'feed',
    feed: { cat: 'all', district: 'all', status: 'active', q: '' },
    mapF: { cat: 'all', district: 'all', status: 'all' },
    authNotice: null,
    draft: { lat: null, lng: null, photo: '' },
    modalAdId: null
  };

  /* ================= Переклади ================= */
  function t(key, vars) {
    const dict = I18N[S.settings.lang] || I18N.uk;
    let s = dict[key] != null ? dict[key] : (I18N.uk[key] != null ? I18N.uk[key] : key);
    if (vars) for (const v in vars) s = s.split('{' + v + '}').join(vars[v]);
    return s;
  }
  const catById = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
  const catName = (id) => { const c = catById(id); return c[S.settings.lang] || c.uk; };
  const distById = (id) => DISTRICTS.find((d) => d.id === id);
  const distName = (id) => { const d = distById(id); return d ? (d[S.settings.lang] || d.uk) : '—'; };
  const addressLine = (ad) => [ad.street, ad.house].filter(Boolean).join(', ');

  function timeAgo(ts) {
    const rtf = new Intl.RelativeTimeFormat(S.settings.lang === 'en' ? 'en' : 'uk', { numeric: 'auto' });
    const diff = (ts - Date.now()) / 1000;
    const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
    for (const [u, sec] of units) if (Math.abs(diff) >= sec) return rtf.format(Math.round(diff / sec), u);
    return t('justNow');
  }
  function fullDate(ts) {
    return new Date(ts).toLocaleString(S.settings.lang === 'en' ? 'en-GB' : 'uk-UA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  }

  /* ================= Ролі ================= */
  const currentUser = () => S.users.find((u) => u.id === S.session.userId) || null;
  const role = () => (S.session.admin ? 'admin' : currentUser() ? 'user' : 'guest');
  const myId = () => { const u = currentUser(); return u ? u.id : (S.session.admin ? 'admin' : null); };
  const myName = () => { const u = currentUser(); return u ? u.name : (S.session.admin ? t('adminName') : t('role_guest')); };
  const isAuthor = (ad) => !!myId() && ad.authorId === myId();
  const canManage = (ad) => S.session.admin || isAuthor(ad);
  function saveSession() { Store.saveSession(S.session); }

  /* ================= Повідомлення ================= */
  let toastTimer = null;
  function toast(msg, type, opts) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show' + (type ? ' ' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, 3800);
    if (S.settings.voice && !(opts && opts.silent)) TTS.speak(msg);
  }

  function save() {
    const ok = Store.saveAds(S.ads);
    if (!ok) toast(t('storageFull'), 'error');
    return ok;
  }

  /* ================= Озвучка (Web Speech API) ================= */
  const TTS = {
    supported: 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window,
    voices: [],
    key: null,
    warned: false,
    init() {
      if (!this.supported) return;
      const load = () => { this.voices = window.speechSynthesis.getVoices() || []; if (S.route === 'profile') updateVoiceInfo(); };
      load();
      if (typeof window.speechSynthesis.addEventListener === 'function') window.speechSynthesis.addEventListener('voiceschanged', load);
      else window.speechSynthesis.onvoiceschanged = load;
    },
    norm: (v) => String(v.lang || '').toLowerCase().replace('_', '-'),
    /* Пріоритет: uk-UA (якісні голоси Google/Microsoft) → будь-який uk → null (стандартний голос системи) */
    pickVoice(lang) {
      const want = lang === 'en' ? 'en-us' : 'uk-ua';
      const pre = want.slice(0, 2);
      const vs = this.voices;
      return vs.find((v) => this.norm(v) === want && /google|microsoft|natural|online/i.test(v.name))
        || vs.find((v) => this.norm(v) === want)
        || vs.find((v) => this.norm(v).startsWith(pre))
        || null;
    },
    /* Chrome обриває довгі фрази — ділимо текст на шматки по реченнях */
    chunks(text) {
      const parts = String(text).replace(/\s+/g, ' ').split(/(?<=[.!?…:;])\s+/);
      const out = [];
      let cur = '';
      parts.forEach((p) => {
        if ((cur + ' ' + p).length > 180 && cur) { out.push(cur); cur = p; } else cur = cur ? cur + ' ' + p : p;
      });
      if (cur) out.push(cur);
      return out;
    },
    speak(text, key) {
      if (!this.supported) { toast(t('ttsUnsupported'), 'error', { silent: true }); return; }
      const synth = window.speechSynthesis;
      synth.cancel();
      const lang = S.settings.lang;
      const voice = this.pickVoice(lang);
      if (!voice && lang === 'uk' && !this.warned && this.voices.length) {
        this.warned = true;
        setTimeout(() => toast(t('ttsNoUk'), 'warn', { silent: true }), 400);
      }
      const parts = this.chunks(text);
      const myKey = key || ('k' + Date.now());
      this.key = myKey;
      parts.forEach((p, i) => {
        const u = new SpeechSynthesisUtterance(p);
        if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = lang === 'en' ? 'en-US' : 'uk-UA';
        u.rate = Number(S.settings.rate) || 1;
        if (i === parts.length - 1) u.onend = u.onerror = () => { if (this.key === myKey) { this.key = null; updateSpeakButtons(); } };
        synth.speak(u);
      });
      updateSpeakButtons();
    },
    stop() {
      if (this.supported) window.speechSynthesis.cancel();
      this.key = null;
      updateSpeakButtons();
    },
    toggle(key, text) {
      if (this.key === key) this.stop(); else this.speak(text, key);
    }
  };

  function updateSpeakButtons() {
    $$('[data-speak]').forEach((b) => {
      const on = b.dataset.speak === TTS.key;
      b.classList.toggle('speaking', on);
      b.textContent = on ? '⏹' : '🔊';
      b.title = on ? t('stop') : t('listen');
      b.setAttribute('aria-label', b.title);
    });
  }

  function adSpeech(ad) {
    const parts = [
      ad.title + '.',
      t('category') + ': ' + catName(ad.cat) + '.',
      t('district') + ': ' + distName(ad.district) + '.',
      addressLine(ad) ? t('address') + ': ' + addressLine(ad) + '.' : '',
      ad.desc ? t('problem') + ': ' + ad.desc : '',
      t('taskLabel') + ': ' + ad.task,
      t('status') + ': ' + t('st_' + ad.status) + '.'
    ];
    return parts.filter(Boolean).join(' ');
  }

  function speakBtn(ad) {
    const key = 'ad:' + ad.id;
    const b = h('button', { class: 'btn btn-sm btn-icon', type: 'button', 'data-speak': key, onclick: (e) => { e.stopPropagation(); TTS.toggle(key, adSpeech(ad)); } });
    b.textContent = TTS.key === key ? '⏹' : '🔊';
    b.title = t('listen');
    b.setAttribute('aria-label', t('listen'));
    return b;
  }

  /* ================= Налаштування ================= */
  function applySettings() {
    const st = S.settings;
    const root = document.documentElement;
    root.lang = st.lang === 'en' ? 'en' : 'uk';
    root.dataset.theme = st.theme;
    root.dataset.accent = st.accent;
    root.dataset.font = st.font;
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = st.theme === 'contrast' ? '#000000' : st.theme === 'dark' ? '#14122a' : (ACCENTS[st.accent] || ACCENTS.violet);
  }
  function setSetting(key, value) {
    S.settings[key] = value;
    Store.saveSettings(S.settings);
    applySettings();
    if (key === 'lang') { TTS.stop(); renderAll(); }
    else if (key === 'theme' || key === 'accent') { renderAll(); }
    else if (key === 'font') { invalidateMaps(); renderView(S.route); }
  }

  function applyStatic() {
    $$('[data-i18n]').forEach((e) => { e.textContent = t(e.dataset.i18n); });
    $$('[data-i18n-ph]').forEach((e) => { e.placeholder = t(e.dataset.i18nPh); });
    $$('[data-i18n-title]').forEach((e) => { e.title = t(e.dataset.i18nTitle); e.setAttribute('aria-label', e.title); });
    document.title = 'HelpLink — ' + t('tagline');
  }

  /* ================= Шапка й навігація ================= */
  function renderHeader() {
    const r = role();
    const rb = $('#roleBadge');
    rb.textContent = (r === 'admin' ? '🛡️ ' : r === 'user' ? '👤 ' : '👀 ') + (r === 'user' ? myName() : t('role_' + r));
    rb.className = 'pill role-pill role-' + r;
    rb.title = t('yourRole') + ': ' + t('role_' + r);
    rb.onclick = () => go('profile');

    const vb = $('#voiceToggle');
    vb.textContent = '';
    vb.append(h('span', { 'aria-hidden': 'true', text: S.settings.voice ? '🔊' : '🔇' }), h('span', { class: 'pill-tx', text: ' ' + (S.settings.voice ? t('voiceOn') : t('voiceOff')) }));
    vb.title = t('voiceMode');
    vb.setAttribute('aria-label', t('voiceMode'));
    vb.setAttribute('aria-pressed', String(!!S.settings.voice));
    vb.classList.toggle('on', !!S.settings.voice);
    vb.onclick = toggleVoiceMode;

    const ib = $('#installTop');
    ib.textContent = '📲 ' + t('install');
    ib.hidden = !(deferredPrompt && !isStandalone());
    ib.onclick = doInstall;
  }

  function renderNav() {
    $$('.nav').forEach((nav) => {
      nav.textContent = '';
      TABS.forEach(([id, icon, key]) => {
        nav.appendChild(h('button', {
          class: 'nav-btn' + (S.route === id ? ' active' : ''),
          type: 'button',
          'aria-current': S.route === id ? 'page' : null,
          onclick: () => go(id)
        }, h('span', { class: 'nav-ic', text: icon, 'aria-hidden': 'true' }), h('span', { class: 'nav-tx', text: t(key) })));
      });
    });
  }

  function toggleVoiceMode() {
    if (!TTS.supported) { toast(t('ttsUnsupported'), 'error'); return; }
    S.settings.voice = !S.settings.voice;
    Store.saveSettings(S.settings);
    if (S.settings.voice) TTS.speak(t('voiceModeOn')); else { TTS.stop(); toast(t('voiceModeOff'), null, { silent: true }); }
    renderHeader();
    if (S.route === 'profile') renderProfile();
  }

  /* ================= Маршрутизація ================= */
  function go(r) {
    if (location.hash.slice(1) === r) show(r); else location.hash = r;
  }

  function requireLogin(reason) {
    S.authNotice = reason;
    toast(t('needLoginToast'), 'warn');
    if (location.hash !== '#profile') location.hash = 'profile'; else show('profile');
  }

  function show(r) {
    if (ROUTES.indexOf(r) < 0) r = 'feed';
    /* Гість не може створювати оголошення — перекидаємо в Профіль з поясненням */
    if ((r === 'create' || r === 'mine') && role() === 'guest') {
      S.authNotice = r;
      history.replaceState(null, '', '#profile');
      toast(t('needLoginToast'), 'warn');
      r = 'profile';
    } else if (r !== 'profile') {
      S.authNotice = null;
    }
    const changed = S.route !== r;
    S.route = r;
    $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + r; });
    renderNav();
    renderView(r);
    if (changed) window.scrollTo(0, 0);
    if (changed && S.settings.voice && !S.authNotice) {
      const k = TABS.find((x) => x[0] === r);
      TTS.speak(t(k[2]));
    }
  }

  function renderView(r) {
    if (r === 'feed') renderFeed();
    else if (r === 'map') renderMap();
    else if (r === 'create') renderCreate();
    else if (r === 'mine') renderMine();
    else if (r === 'profile') renderProfile();
  }

  function renderAll() {
    applyStatic();
    renderHeader();
    renderNav();
    renderView(S.route);
    if (S.modalAdId) openAd(S.modalAdId);
  }

  function refreshAfterChange() {
    renderHeader();
    renderView(S.route);
    if (S.modalAdId) {
      if (S.ads.some((a) => a.id === S.modalAdId)) openAd(S.modalAdId); else closeModal();
    }
  }

  /* ================= Дії з оголошеннями ================= */
  function findAd(id) { return S.ads.find((a) => a.id === id); }

  function helpWith(id) {
    if (role() === 'guest') { closeModal(); requireLogin('help'); return; }
    const ad = findAd(id);
    if (!ad) return;
    ad.status = 'progress';
    ad.helperId = myId();
    ad.helperName = myName();
    save();
    toast(t('helpThanks'), 'ok');
    refreshAfterChange();
  }

  function setStatus(id, status) {
    const ad = findAd(id);
    if (!ad || !canManage(ad)) return;
    ad.status = status;
    if (status === 'open') { ad.helperId = null; ad.helperName = null; }
    save();
    toast(status === 'done' ? t('markedDone') : t('statusChanged'), 'ok');
    refreshAfterChange();
  }

  function deleteAd(id) {
    const ad = findAd(id);
    if (!ad || !canManage(ad)) return;
    if (!confirm(t('confirmDelete'))) return;
    S.ads = S.ads.filter((a) => a.id !== id);
    save();
    toast(t('deleted'));
    refreshAfterChange();
  }

  function statusBadge(ad) {
    return h('span', { class: 'badge st st-' + ad.status, text: (ad.status === 'done' ? '✓ ' : ad.status === 'progress' ? '⏳ ' : '🆘 ') + t('st_' + ad.status) });
  }

  function placeholder(cat) {
    return h('div', { class: 'ph-inner', 'aria-hidden': 'true' },
      h('span', { class: 'ph-icon', text: cat.icon }),
      h('span', { class: 'ph-text', text: catName(cat.id) }));
  }

  function photoBox(ad, cls) {
    const c = catById(ad.cat);
    const box = h('div', { class: 'ph ' + (cls || ''), style: '--cat:' + c.color });
    if (Util.isSafeImg(ad.photo)) {
      const img = h('img', { src: ad.photo, alt: ad.title, loading: 'lazy', referrerpolicy: 'no-referrer' });
      img.onerror = () => { img.remove(); box.classList.add('ph-empty'); box.appendChild(placeholder(c)); };
      box.appendChild(img);
    } else {
      box.classList.add('ph-empty');
      box.appendChild(placeholder(c));
    }
    return box;
  }

  function adActions(ad, ctx) {
    const row = h('div', { class: 'ad-actions' });
    row.appendChild(speakBtn(ad));
    if (ctx !== 'modal') row.appendChild(h('button', { class: 'btn btn-sm btn-soft', type: 'button', onclick: () => openAd(ad.id), text: '👁 ' + t('details') }));
    if (ctx !== 'popup') row.appendChild(h('button', { class: 'btn btn-sm btn-soft', type: 'button', onclick: () => { closeModal(); showOnMap(ad.id); }, text: '🗺️ ' + t('onMap') }));
    if (ad.status === 'open' && !isAuthor(ad)) {
      row.appendChild(h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => helpWith(ad.id), text: '🤝 ' + t('iWillHelp') }));
    }
    if (ctx === 'popup') return row;
    if (S.session.admin) {
      const sel = h('select', { class: 'select select-sm', 'aria-label': t('changeStatus'), title: t('changeStatus'), onchange: (e) => setStatus(ad.id, e.target.value) },
        ['open', 'progress', 'done'].map((st) => h('option', { value: st, text: t('st_' + st) })));
      sel.value = ad.status;
      row.appendChild(sel);
    } else if (isAuthor(ad)) {
      if (ad.status !== 'done') row.appendChild(h('button', { class: 'btn btn-sm btn-ok', type: 'button', onclick: () => setStatus(ad.id, 'done'), text: '✓ ' + t('markDone') }));
      else row.appendChild(h('button', { class: 'btn btn-sm btn-soft', type: 'button', onclick: () => setStatus(ad.id, 'open'), text: '↺ ' + t('reopen') }));
    }
    if (canManage(ad)) row.appendChild(h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: () => deleteAd(ad.id), text: '🗑 ' + t('delete') }));
    return row;
  }

  function adCard(ad) {
    const c = catById(ad.cat);
    return h('article', { class: 'ad-card status-' + ad.status, style: '--cat:' + c.color },
      photoBox(ad, 'ad-photo'),
      h('div', { class: 'ad-body' },
        h('div', { class: 'badges' }, h('span', { class: 'badge cat', text: c.icon + ' ' + catName(ad.cat) }), statusBadge(ad)),
        h('h3', { class: 'ad-title' }, ad.title),
        h('p', { class: 'ad-loc' }, '📍 ' + distName(ad.district) + (addressLine(ad) ? ' · ' + addressLine(ad) : '')),
        ad.desc ? h('p', { class: 'ad-desc' }, ad.desc) : null,
        h('div', { class: 'ad-task' }, h('strong', { text: t('taskLabel') + ': ' }), ad.task),
        h('p', { class: 'ad-meta' },
          '👤 ' + ad.authorName + ' · ' + timeAgo(ad.createdAt),
          ad.helperName && ad.status !== 'open' ? h('span', { class: 'helper' }, ' · 🤝 ' + ad.helperName) : null),
        adActions(ad, 'card')));
  }

  function emptyState(text, btn) {
    return h('div', { class: 'empty' }, h('div', { class: 'empty-ic', text: '🔍', 'aria-hidden': 'true' }), h('p', { text: text }), btn || null);
  }

  /* ================= Фільтри ================= */
  function filteredAds(st) {
    const q = (st.q || '').trim().toLowerCase();
    return S.ads.filter((a) =>
      (st.cat === 'all' || a.cat === st.cat) &&
      (st.district === 'all' || a.district === st.district) &&
      (!st.status || st.status === 'all' || (st.status === 'active' ? a.status !== 'done' : a.status === 'done')) &&
      (!q || [a.title, a.desc, a.task, a.street, a.authorName].join(' ').toLowerCase().indexOf(q) >= 0)
    ).sort((x, y) => y.createdAt - x.createdAt);
  }

  function districtSelect(value, onChange, withAll) {
    const sel = h('select', { class: 'select', 'aria-label': t('district'), onchange: (e) => onChange(e.target.value) },
      withAll ? h('option', { value: 'all', text: '📍 ' + t('allDistricts') }) : null,
      DISTRICTS.map((d) => h('option', { value: d.id, text: distName(d.id) })));
    sel.value = value;
    return sel;
  }

  function filterBar(st, onChange, withSearch) {
    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': t('category') });
    [{ id: 'all', icon: '🌐' }].concat(CATEGORIES).forEach((c) => {
      const active = st.cat === c.id;
      chips.appendChild(h('button', {
        class: 'chip' + (active ? ' active' : ''), type: 'button', 'aria-pressed': String(active),
        style: c.color ? '--chip:' + c.color : null,
        onclick: () => { st.cat = c.id; onChange(true); }
      }, c.icon + ' ' + (c.id === 'all' ? t('all') : catName(c.id))));
    });
    const row = h('div', { class: 'filter-row' }, districtSelect(st.district, (v) => { st.district = v; onChange(true); }, true));
    if (withSearch) {
      const ss = h('select', { class: 'select', 'aria-label': t('statusFilter'), onchange: (e) => { st.status = e.target.value; onChange(true); } },
        ['active', 'all', 'done'].map((v) => h('option', { value: v, text: t('sf_' + v) })));
      ss.value = st.status;
      row.appendChild(ss);
      const inp = h('input', { class: 'input search', type: 'search', placeholder: '🔎 ' + t('search'), value: st.q, 'aria-label': t('search') });
      inp.addEventListener('input', () => { st.q = inp.value; onChange(false); });
      row.appendChild(inp);
    }
    return h('div', { class: 'filters card' }, chips, row);
  }

  /* ================= Стрічка ================= */
  function stat(n, label) { return h('div', { class: 'stat' }, h('strong', { text: String(n) }), h('span', { text: label })); }

  function renderFeed() {
    const top = $('#feedTop');
    top.textContent = '';
    const active = S.ads.filter((a) => a.status !== 'done').length;
    const done = S.ads.filter((a) => a.status === 'done').length;
    top.appendChild(h('section', { class: 'hero' },
      h('div', { class: 'hero-text' },
        h('h1', { text: t('heroTitle') }),
        h('p', { text: t('heroSub') }),
        h('div', { class: 'hero-actions' },
          h('button', { class: 'btn btn-light', type: 'button', onclick: () => go('create'), text: '➕ ' + t('navCreate') }),
          h('button', { class: 'btn btn-glass', type: 'button', onclick: () => go('map'), text: '🗺️ ' + t('openMap') }))),
      h('div', { class: 'hero-stats' }, stat(active, t('statActive')), stat(done, t('statDone')), stat(DISTRICTS.length, t('statDistricts')))));
    if (!isStandalone() && !S.settings.installDismissed) top.appendChild(installCard(true));
    top.appendChild(filterBar(S.feed, (full) => (full ? renderFeed() : renderFeedList()), true));
    renderFeedList();
  }

  function renderFeedList() {
    const box = $('#feedList');
    box.textContent = '';
    const list = filteredAds(S.feed);
    box.appendChild(h('div', { class: 'list-head' },
      h('h2', { text: t('feedTitle') }),
      h('span', { class: 'muted', text: t('found', { n: list.length }) }),
      list.length ? h('button', {
        class: 'btn btn-sm btn-soft', type: 'button',
        onclick: () => TTS.speak(list.slice(0, 5).map((a, i) => (i + 1) + '. ' + a.title + '. ' + distName(a.district) + '. ' + t('taskLabel') + ': ' + a.task).join(' '))
      }, '🔊 ' + t('readAll')) : null));
    const grid = h('div', { class: 'grid' });
    list.forEach((a) => grid.appendChild(adCard(a)));
    box.appendChild(list.length ? grid : emptyState(t('emptyFeed')));
  }

  /* ================= Мапа ================= */
  let map = null, districtLayer = null, markerLayer = null, markers = {}, lastFlyDistrict = 'all', tileErrors = 0, tileOk = 0;

  function hash(s) { let x = 0; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) >>> 0; return x; }
  /* Якщо в оголошення немає точних координат — ставимо біля центру району */
  function adPos(ad) {
    if (typeof ad.lat === 'number' && typeof ad.lng === 'number') return [ad.lat, ad.lng];
    const d = distById(ad.district);
    const c = d ? d.center : KYIV;
    const k = hash(ad.id + ad.title);
    return [c[0] + ((k % 1000) / 1000 - 0.5) * 0.02, c[1] + (((k >> 10) % 1000) / 1000 - 0.5) * 0.03];
  }

  function pinIcon(ad) {
    const c = catById(ad.cat);
    return L.divIcon({
      className: 'pin-wrap',
      html: '<div class="pin pin-' + ad.status + '" style="--c:' + c.color + '"><span>' + c.icon + '</span></div>',
      iconSize: [38, 46], iconAnchor: [19, 44], popupAnchor: [0, -40]
    });
  }

  function addTiles(m, onFail) {
    const layer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    });
    if (onFail) {
      layer.on('tileload', () => { tileOk++; });
      layer.on('tileerror', () => { tileErrors++; if (tileErrors >= 4 && !tileOk) onFail(); });
    }
    layer.addTo(m);
    return layer;
  }

  function accentColor() {
    return S.settings.theme === 'contrast' ? '#ffd400' : (ACCENTS[S.settings.accent] || ACCENTS.violet);
  }

  function initMainMap() {
    map = L.map('mainMap', { zoomControl: true }).setView(KYIV, 11);
    addTiles(map, () => { const e = $('#mapError'); e.textContent = t('mapOffline'); e.hidden = false; });
    districtLayer = L.layerGroup().addTo(map);
    markerLayer = L.layerGroup().addTo(map);
    const Locate = L.Control.extend({
      options: { position: 'topright' },
      onAdd: function () {
        const b = L.DomUtil.create('button', 'leaflet-bar map-btn');
        b.type = 'button';
        b.textContent = '📍';
        b.title = t('myLocation');
        L.DomEvent.disableClickPropagation(b);
        b.onclick = () => {
          if (!navigator.geolocation) { toast(t('geoFail'), 'error'); return; }
          navigator.geolocation.getCurrentPosition((p) => {
            const ll = [p.coords.latitude, p.coords.longitude];
            map.setView(ll, 15);
            L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1c7ed6', fillOpacity: 1 }).addTo(markerLayer).bindTooltip(t('myLocation')).openTooltip();
          }, () => toast(t('geoFail'), 'error'), { enableHighAccuracy: true, timeout: 10000 });
        };
        return b;
      }
    });
    new Locate().addTo(map);
  }

  function renderLegend() {
    const lg = $('#mapLegend');
    lg.textContent = '';
    if (!lg.dataset.init) { lg.open = window.innerWidth > 640; lg.dataset.init = '1'; }
    lg.appendChild(h('summary', { text: '🧭 ' + t('legend') }));
    const list = h('ul');
    CATEGORIES.forEach((c) => list.appendChild(h('li', null, h('span', { class: 'lg-dot', style: '--c:' + c.color, text: c.icon }), catName(c.id))));
    list.appendChild(h('li', null, h('span', { class: 'lg-dot lg-done', text: '✓' }), t('legendDone')));
    list.appendChild(h('li', null, h('span', { class: 'lg-circle' }), t('legendDistrict')));
    lg.appendChild(list);
  }

  function popupContent(ad) {
    const c = catById(ad.cat);
    return h('div', { class: 'popup', style: '--cat:' + c.color },
      photoBox(ad, 'popup-photo'),
      h('div', { class: 'badges' }, h('span', { class: 'badge cat', text: c.icon + ' ' + catName(ad.cat) }), statusBadge(ad)),
      h('strong', { class: 'popup-title', text: ad.title }),
      h('div', { class: 'popup-loc', text: '📍 ' + distName(ad.district) + (addressLine(ad) ? ', ' + addressLine(ad) : '') }),
      h('div', { class: 'popup-task', text: ad.task.length > 110 ? ad.task.slice(0, 107) + '…' : ad.task }),
      adActions(ad, 'popup'));
  }

  function drawDistricts() {
    districtLayer.clearLayers();
    const color = accentColor();
    const counts = {};
    S.ads.forEach((a) => { if (a.status !== 'done') counts[a.district] = (counts[a.district] || 0) + 1; });
    DISTRICTS.forEach((d) => {
      const sel = S.mapF.district === d.id;
      if (S.mapF.district !== 'all' && !sel) return;
      const circle = L.circle(d.center, {
        radius: d.r, color: color, weight: sel ? 3 : 1.5, dashArray: sel ? null : '5 7',
        fillColor: color, fillOpacity: sel ? 0.1 : 0.04
      });
      circle.bindTooltip(distName(d.id) + ' · ' + (counts[d.id] || 0) + ' ' + t('districtAds'), { direction: 'center', className: 'district-tip', permanent: sel, sticky: !sel });
      circle.on('click', () => { S.mapF.district = sel ? 'all' : d.id; renderMap(); });
      districtLayer.addLayer(circle);
    });
  }

  function drawMarkers() {
    markerLayer.clearLayers();
    markers = {};
    const list = filteredAds(S.mapF);
    list.forEach((ad) => {
      const m = L.marker(adPos(ad), { icon: pinIcon(ad), title: ad.title, riseOnHover: true, keyboard: true });
      m.bindPopup(() => popupContent(ad), { maxWidth: 290, minWidth: 230, className: 'hl-popup' });
      m.addTo(markerLayer);
      markers[ad.id] = m;
    });
    $('#mapCount').textContent = t('onMapCount', { n: list.length });
    return list;
  }

  function renderMap() {
    const filters = $('#mapFilters');
    filters.textContent = '';
    filters.appendChild(filterBar(S.mapF, () => renderMap(), false));
    renderLegend();
    let list;
    if (!window.L) {
      const e = $('#mapError');
      e.textContent = t('mapNoLib');
      e.hidden = false;
      list = filteredAds(S.mapF);
      $('#mapCount').textContent = t('onMapCount', { n: list.length });
    } else {
      if (!map) initMainMap();
      drawDistricts();
      list = drawMarkers();
      setTimeout(() => {
        map.invalidateSize();
        if (S.mapF.district !== lastFlyDistrict) {
          const d = distById(S.mapF.district);
          if (d) map.flyTo(d.center, 13, { duration: 0.8 }); else map.flyTo(KYIV, 11, { duration: 0.8 });
          lastFlyDistrict = S.mapF.district;
        }
      }, 60);
    }
    const box = $('#mapList');
    box.textContent = '';
    box.appendChild(h('div', { class: 'list-head' }, h('h2', { text: S.mapF.district === 'all' ? t('feedTitle') : '📍 ' + distName(S.mapF.district) }), h('span', { class: 'muted', text: t('found', { n: list.length }) })));
    const grid = h('div', { class: 'grid' });
    list.forEach((a) => grid.appendChild(adCard(a)));
    box.appendChild(list.length ? grid : emptyState(t('emptyFeed')));
  }

  function showOnMap(id) {
    const ad = findAd(id);
    if (!ad) return;
    const visible = filteredAds(S.mapF).some((a) => a.id === id);
    if (!visible) S.mapF = { cat: 'all', district: 'all', status: 'all' };
    lastFlyDistrict = S.mapF.district; /* не перелітати до району — летимо до маркера */
    go('map');
    setTimeout(() => {
      if (!map) return;
      map.invalidateSize();
      map.setView(adPos(ad), 16);
      if (markers[id]) markers[id].openPopup();
      $('#mainMap').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 160);
  }

  function invalidateMaps() {
    setTimeout(() => { if (map) map.invalidateSize(); if (pickMap) pickMap.invalidateSize(); }, 80);
  }

  /* ================= Створення оголошення ================= */
  let pickMap = null, pickMarker = null, geoSeq = 0, createInited = false;

  function fillSelect(sel, items, keep) {
    const val = sel.value;
    sel.textContent = '';
    items.forEach(([v, label]) => sel.appendChild(h('option', { value: v, text: label })));
    if (keep && val) sel.value = val;
  }

  function nearestDistrict(lat, lng) {
    let best = DISTRICTS[0], bd = Infinity;
    const k = Math.cos(lat * Math.PI / 180);
    DISTRICTS.forEach((d) => {
      const dy = d.center[0] - lat, dx = (d.center[1] - lng) * k;
      const dist = Math.sqrt(dx * dx + dy * dy) / (d.r / 111000);
      if (dist < bd) { bd = dist; best = d; }
    });
    return best.id;
  }

  function matchDistrict(text) {
    if (!text) return null;
    const norm = (s) => s.toLowerCase().replace(/['’ʼ`]/g, '');
    const n = norm(text);
    const d = DISTRICTS.find((x) => n.indexOf(norm(x.uk).slice(0, 6)) >= 0 || n.indexOf(x.en.toLowerCase().slice(0, 6)) >= 0);
    return d ? d.id : null;
  }

  function setPickStatus(text) { $('#pickStatus').textContent = text; }

  function setPick(lat, lng, opts) {
    opts = opts || {};
    S.draft.lat = lat;
    S.draft.lng = lng;
    if (!pickMap) return;
    if (!pickMarker) {
      pickMarker = L.marker([lat, lng], { draggable: true, icon: L.divIcon({ className: 'pin-wrap', html: '<div class="pin pin-pick"><span>🏠</span></div>', iconSize: [38, 46], iconAnchor: [19, 44] }) }).addTo(pickMap);
      pickMarker.on('dragend', (e) => { const p = e.target.getLatLng(); setPick(p.lat, p.lng); });
    } else pickMarker.setLatLng([lat, lng]);
    if (opts.pan) pickMap.setView([lat, lng], 17);
    $('#fDistrict').value = nearestDistrict(lat, lng);
    setPickStatus(t('pointChosen') + ' ' + lat.toFixed(5) + ', ' + lng.toFixed(5));
    if (opts.reverse !== false) reverseGeocode(lat, lng);
  }

  /* Визначення адреси за точкою (Nominatim OpenStreetMap) */
  function reverseGeocode(lat, lng) {
    const seq = ++geoSeq;
    setPickStatus(t('addrSearching'));
    const url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=uk&lat=' + lat + '&lon=' + lng;
    fetch(url, { headers: { Accept: 'application/json' } })
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((j) => {
        if (seq !== geoSeq) return;
        const a = (j && j.address) || {};
        const form = $('#createForm');
        const street = a.road || a.pedestrian || a.footway || a.square || a.neighbourhood || '';
        if (street) form.elements.street.value = street;
        form.elements.house.value = a.house_number || '';
        const d = matchDistrict([a.city_district, a.borough, a.suburb, a.district].filter(Boolean).join(' '));
        if (d) $('#fDistrict').value = d;
        setPickStatus((street ? t('addrFound') + ' ' + [street, a.house_number].filter(Boolean).join(', ') : t('addrNotFound')) + ' · ' + lat.toFixed(5) + ', ' + lng.toFixed(5));
      })
      .catch(() => { if (seq === geoSeq) setPickStatus(t('addrNotFound') + ' · ' + lat.toFixed(5) + ', ' + lng.toFixed(5)); });
  }

  function geocodeAddress() {
    const form = $('#createForm');
    const street = form.elements.street.value.trim();
    if (!street) { toast(t('addrNeedStreet'), 'warn'); form.elements.street.focus(); return; }
    const q = street + ' ' + form.elements.house.value.trim() + ', Київ, Україна';
    const seq = ++geoSeq;
    setPickStatus(t('addrSearching'));
    fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=ua&accept-language=uk&q=' + encodeURIComponent(q), { headers: { Accept: 'application/json' } })
      .then((r) => r.json())
      .then((j) => {
        if (seq !== geoSeq) return;
        if (!j || !j.length) { setPickStatus(t('addrNotFound')); toast(t('addrNotFound'), 'warn'); return; }
        setPick(parseFloat(j[0].lat), parseFloat(j[0].lon), { reverse: false, pan: true });
        setPickStatus(t('addrFound') + ' · ' + parseFloat(j[0].lat).toFixed(5) + ', ' + parseFloat(j[0].lon).toFixed(5));
      })
      .catch(() => { setPickStatus(t('addrNotFound')); });
  }

  function setPhoto(src) {
    S.draft.photo = src || '';
    const box = $('#photoPreview');
    if (!src) { box.hidden = true; $('#photoPreviewImg').removeAttribute('src'); return; }
    $('#photoPreviewImg').src = src;
    box.hidden = false;
  }

  function initCreate() {
    createInited = true;
    const form = $('#createForm');

    $('#fPhotoFile').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      Util.shrinkImage(f).then((url) => { setPhoto(url); toast(t('photoAdded'), 'ok'); })
        .catch(() => toast(t('photoBad'), 'error'))
        .finally(() => { e.target.value = ''; });
    });
    $('#fPhotoUrlBtn').addEventListener('click', () => {
      const v = $('#fPhotoUrl').value.trim();
      if (!/^https?:\/\/\S+$/i.test(v)) { toast(t('urlBad'), 'warn'); return; }
      const test = new Image();
      test.onload = () => { setPhoto(v); toast(t('photoAdded'), 'ok'); };
      test.onerror = () => toast(t('photoBad'), 'error');
      test.referrerPolicy = 'no-referrer';
      test.src = v;
    });
    $('#photoRemove').addEventListener('click', () => { setPhoto(''); $('#fPhotoUrl').value = ''; });
    $('#btnGeocode').addEventListener('click', geocodeAddress);
    $('#btnLocate').addEventListener('click', () => {
      if (!navigator.geolocation) { toast(t('geoFail'), 'error'); return; }
      navigator.geolocation.getCurrentPosition((p) => setPick(p.coords.latitude, p.coords.longitude, { pan: true }),
        () => toast(t('geoFail'), 'error'), { enableHighAccuracy: true, timeout: 10000 });
    });
    form.addEventListener('input', (e) => { if (e.target.classList) e.target.classList.remove('invalid'); });
    form.addEventListener('reset', () => {
      setTimeout(() => {
        setPhoto('');
        S.draft.lat = S.draft.lng = null;
        if (pickMarker) { pickMarker.remove(); pickMarker = null; }
        setPickStatus(t('noPoint'));
        const u = currentUser();
        if (u && u.district) $('#fDistrict').value = u.district;
        if (u && u.contact) form.elements.contact.value = u.contact;
      }, 0);
    });
    form.addEventListener('submit', submitCreate);
  }

  function renderCreate() {
    if (!createInited) initCreate();
    const form = $('#createForm');
    fillSelect($('#fCat'), CATEGORIES.map((c) => [c.id, c.icon + ' ' + catName(c.id)]), true);
    const firstTime = !$('#fDistrict').options.length;
    fillSelect($('#fDistrict'), DISTRICTS.map((d) => [d.id, distName(d.id)]), true);
    const u = currentUser();
    if (firstTime) {
      if (u && u.district) $('#fDistrict').value = u.district;
      if (u && u.contact && !form.elements.contact.value) form.elements.contact.value = u.contact;
    }
    $('#postingAs').textContent = t('postingAs', { name: myName() }) + (S.session.admin ? ' 🛡️' : '');
    if (S.draft.lat == null) setPickStatus(t('noPoint'));
    if (window.L && !pickMap) {
      pickMap = L.map('pickMap').setView(KYIV, 12);
      addTiles(pickMap);
      pickMap.on('click', (e) => setPick(e.latlng.lat, e.latlng.lng));
    }
    invalidateMaps();
  }

  function submitCreate(e) {
    e.preventDefault();
    if (role() === 'guest') { requireLogin('create'); return; }
    const form = e.target;
    const v = (k) => String(form.elements[k].value || '').trim();
    const checks = [['title', 'errTitle'], ['task', 'errTask'], ['street', 'errStreet'], ['district', 'errDistrict']];
    let firstErr = null;
    checks.forEach(([k, msg]) => {
      if (!v(k)) { form.elements[k].classList.add('invalid'); if (!firstErr) firstErr = [k, msg]; }
    });
    if (firstErr) { toast(t(firstErr[1]), 'error'); form.elements[firstErr[0]].focus(); return; }

    let lat = S.draft.lat, lng = S.draft.lng, noPoint = false;
    const ad = Util.normalizeAd({
      title: v('title'), cat: v('cat'), desc: v('desc'), task: v('task'),
      district: v('district'), street: v('street'), house: v('house'), contact: v('contact'),
      photo: S.draft.photo, lat: lat, lng: lng,
      authorId: myId(), authorName: myName(), status: 'open', createdAt: Date.now()
    });
    if (lat == null) { const p = adPos(ad); ad.lat = p[0]; ad.lng = p[1]; noPoint = true; }
    S.ads.unshift(ad);
    if (!save()) { S.ads.shift(); return; }
    form.reset();
    toast(t('published') + (noPoint ? ' ' + t('noPointUsed') : ''), 'ok');
    go('mine');
  }

  /* ================= Мої оголошення ================= */
  function renderMine() {
    const box = $('#mineContent');
    box.textContent = '';
    const me = myId();
    const mine = S.ads.filter((a) => a.authorId === me).sort((x, y) => y.createdAt - x.createdAt);
    const helping = S.ads.filter((a) => a.helperId === me && a.authorId !== me);
    box.appendChild(h('div', { class: 'section-head' },
      h('h1', { text: t('mineTitle') }),
      h('p', { class: 'muted', text: t('mineSub') })));
    box.appendChild(h('div', { class: 'mini-stats' },
      stat(mine.length, t('mineTotal')),
      stat(mine.filter((a) => a.status !== 'done').length, t('statActive')),
      stat(mine.filter((a) => a.status === 'done').length, t('statDone'))));
    if (!mine.length) {
      box.appendChild(emptyState(t('mineEmpty'), h('button', { class: 'btn btn-primary', type: 'button', onclick: () => go('create'), text: '➕ ' + t('createFirst') })));
    } else {
      const grid = h('div', { class: 'grid' });
      mine.forEach((a) => grid.appendChild(adCard(a)));
      box.appendChild(grid);
    }
    if (helping.length) {
      box.appendChild(h('div', { class: 'list-head' }, h('h2', { text: '🤝 ' + t('iHelpTitle') })));
      const g2 = h('div', { class: 'grid' });
      helping.forEach((a) => g2.appendChild(adCard(a)));
      box.appendChild(g2);
    }
  }

  /* ================= Профіль ================= */
  function segmented(options, value, onPick, label) {
    const g = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
    options.forEach(([v, text]) => {
      g.appendChild(h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(v === value),
        class: 'seg-btn' + (v === value ? ' active' : ''), onclick: () => onPick(v)
      }, text));
    });
    return g;
  }

  function field(labelText, input) {
    return h('label', { class: 'field' }, h('span', { text: labelText }), input);
  }

  function initials(name) { return String(name || '?').trim().split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase(); }

  function login(userId) {
    S.session.userId = userId;
    saveSession();
    const u = currentUser();
    const target = S.authNotice === 'create' ? 'create' : S.authNotice === 'mine' ? 'mine' : null;
    S.authNotice = null;
    toast(t('welcome', { name: u ? u.name : '' }), 'ok');
    renderHeader();
    if (target) go(target); else renderProfile();
  }

  function createUser(name, contact, district) {
    const u = { id: 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name.slice(0, 40), contact: (contact || '').slice(0, 60), district: district || '', createdAt: Date.now() };
    S.users.push(u);
    Store.saveUsers(S.users);
    login(u.id);
  }

  function logout() {
    S.session = { userId: null, admin: false };
    saveSession();
    toast(t('loggedOut'));
    renderHeader();
    renderProfile();
  }

  function adminLogin(pw) {
    if (Util.sha256('helplink:' + pw) === ADMIN_HASH) {
      S.session.admin = true;
      saveSession();
      const target = S.authNotice === 'create' ? 'create' : S.authNotice === 'mine' ? 'mine' : null;
      S.authNotice = null;
      toast(t('adminWelcome'), 'ok');
      renderHeader();
      if (target) go(target); else renderProfile();
    } else {
      toast(t('wrongPassword'), 'error');
    }
  }

  function renderProfile() {
    const box = $('#profileContent');
    box.textContent = '';
    const r = role();
    const u = currentUser();

    box.appendChild(h('div', { class: 'section-head' }, h('h1', { text: t('profileTitle') })));
    if (S.authNotice) box.appendChild(h('div', { class: 'alert alert-warn', role: 'alert', text: t('authNotice_' + S.authNotice) }));

    const grid = h('div', { class: 'profile-grid' });
    box.appendChild(grid);

    /* --- Картка акаунта та роль --- */
    const acc = h('div', { class: 'card profile-card' });
    acc.appendChild(h('div', { class: 'acc-head' },
      h('div', { class: 'avatar role-' + r, text: r === 'guest' ? '👀' : initials(myName()) }),
      h('div', null,
        h('h2', { text: r === 'guest' ? t('role_guest') : myName() }),
        h('span', { class: 'badge role-badge role-' + r, text: (r === 'admin' ? '🛡️ ' : r === 'user' ? '👤 ' : '👀 ') + t('role_' + r) }),
        u && u.contact ? h('div', { class: 'muted small', text: '☎ ' + u.contact }) : null)));
    acc.appendChild(h('p', { class: 'muted', text: t(r + 'Desc') }));
    acc.appendChild(h('div', { class: 'field-label', text: t('yourRole') }));
    acc.appendChild(segmented([['guest', '👀 ' + t('role_guest')], ['user', '👤 ' + t('role_user')], ['admin', '🛡️ ' + t('role_admin')]], r, (v) => {
      if (v === r) return;
      if (v === 'guest') logout();
      else if (v === 'user') {
        if (u) { S.session.admin = false; saveSession(); renderHeader(); renderProfile(); toast(t('welcome', { name: u.name })); }
        else { toast(t('roleUserNeedsProfile'), 'warn'); const n = $('#pName'); if (n) n.focus(); }
      } else if (v === 'admin') { const p = $('#adminPw'); if (p) { p.scrollIntoView({ behavior: 'smooth', block: 'center' }); p.focus(); } }
    }, t('yourRole')));
    if (r !== 'guest') acc.appendChild(h('button', { class: 'btn btn-soft', type: 'button', onclick: logout, text: '🚪 ' + t('logout') }));
    grid.appendChild(acc);

    /* --- Вхід / створення / редагування профілю --- */
    const pc = h('div', { class: 'card' });
    const nameIn = h('input', { class: 'input', id: 'pName', maxlength: '40', placeholder: t('phName'), value: u ? u.name : '' });
    const contactIn = h('input', { class: 'input', maxlength: '60', placeholder: t('phContact'), value: u ? u.contact || '' : '' });
    const distIn = districtSelect(u && u.district ? u.district : DISTRICTS[0].id, () => {}, false);
    pc.appendChild(h('h2', { text: u ? '✏️ ' + t('editProfile') : '✨ ' + t('createProfile') }));
    pc.appendChild(field(t('yourName'), nameIn));
    pc.appendChild(field(t('fContact'), contactIn));
    pc.appendChild(field(t('homeDistrict'), distIn));
    pc.appendChild(h('button', {
      class: 'btn btn-primary', type: 'button', onclick: () => {
        const nm = nameIn.value.trim();
        if (nm.length < 2) { toast(t('errName'), 'error'); nameIn.classList.add('invalid'); nameIn.focus(); return; }
        if (u) {
          u.name = nm.slice(0, 40); u.contact = contactIn.value.trim().slice(0, 60); u.district = distIn.value;
          S.ads.forEach((a) => { if (a.authorId === u.id) a.authorName = u.name; if (a.helperId === u.id) a.helperName = u.name; });
          Store.saveUsers(S.users); save();
          toast(t('profileSaved'), 'ok'); renderHeader(); renderProfile();
        } else createUser(nm, contactIn.value.trim(), distIn.value);
      }, text: u ? '💾 ' + t('saveProfile') : '✨ ' + t('createProfile')
    }));
    if (!u) {
      const others = S.users;
      pc.appendChild(h('div', { class: 'divider' }));
      if (others.length) {
        pc.appendChild(h('p', { class: 'muted', text: t('orLogin') }));
        pc.appendChild(h('div', { class: 'user-list' }, others.map((x) => h('button', { class: 'user-chip', type: 'button', onclick: () => login(x.id) },
          h('span', { class: 'avatar avatar-sm', text: initials(x.name) }), x.name))));
      }
      pc.appendChild(h('div', { class: 'row-btns' },
        h('button', { class: 'btn btn-soft', type: 'button', onclick: () => createUser(t('demoName'), '+380 00 000 00 00', 'shevchenkivskyi'), text: '⚡ ' + t('quickDemo') }),
        r === 'guest' && S.authNotice ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => go('feed'), text: t('continueGuest') }) : null));
    }
    grid.appendChild(pc);

    /* --- Адміністратор --- */
    const ac = h('div', { class: 'card' });
    if (!S.session.admin) {
      const pw = h('input', { class: 'input', id: 'adminPw', type: 'password', autocomplete: 'off', placeholder: '••••••••', 'aria-label': t('adminPassword') });
      pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') adminLogin(pw.value); });
      ac.appendChild(h('h2', { text: '🛡️ ' + t('adminLogin') }));
      ac.appendChild(h('p', { class: 'muted small', text: t('adminOnlyHint') }));
      ac.appendChild(field(t('adminPassword'), pw));
      ac.appendChild(h('button', { class: 'btn btn-primary', type: 'button', onclick: () => adminLogin(pw.value), text: '🔑 ' + t('loginAdmin') }));
      grid.appendChild(ac);
    } else {
      ac.classList.add('admin-card');
      const counts = { open: 0, progress: 0, done: 0 };
      S.ads.forEach((a) => { counts[a.status]++; });
      ac.appendChild(h('h2', { text: '🛡️ ' + t('adminPanel') }));
      ac.appendChild(h('div', { class: 'mini-stats' },
        stat(S.ads.length, t('mineTotal')), stat(counts.open, t('st_open')), stat(counts.progress, t('st_progress')), stat(counts.done, t('st_done')), stat(S.users.length, t('users'))));
      ac.appendChild(h('h3', { text: t('adminAll') }));
      const tbl = h('div', { class: 'admin-list' });
      S.ads.slice().sort((x, y) => y.createdAt - x.createdAt).forEach((a) => {
        const sel = h('select', { class: 'select select-sm', 'aria-label': t('changeStatus'), onchange: (e) => setStatus(a.id, e.target.value) },
          ['open', 'progress', 'done'].map((st) => h('option', { value: st, text: t('st_' + st) })));
        sel.value = a.status;
        tbl.appendChild(h('div', { class: 'admin-row st-row-' + a.status },
          h('button', { class: 'linklike', type: 'button', onclick: () => openAd(a.id) }, catById(a.cat).icon + ' ' + a.title),
          h('span', { class: 'muted small', text: distName(a.district) + ' · ' + a.authorName }),
          h('div', { class: 'admin-row-actions' }, sel, h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: () => deleteAd(a.id), title: t('delete'), 'aria-label': t('delete'), text: '🗑' }))));
      });
      ac.appendChild(tbl);
      ac.appendChild(h('div', { class: 'row-btns' },
        h('button', { class: 'btn btn-soft', type: 'button', onclick: () => { if (confirm(t('confirmReset'))) { S.ads = Store.demoAds(); save(); toast(t('resetDone'), 'ok'); refreshAfterChange(); } }, text: '♻️ ' + t('resetDemo') }),
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { S.session.admin = false; saveSession(); renderHeader(); renderProfile(); }, text: t('exitAdmin') })));
      grid.appendChild(ac);
    }

    /* --- Налаштування --- */
    const st = S.settings;
    const sc = h('div', { class: 'card', id: 'settings' });
    sc.appendChild(h('h2', { text: '⚙️ ' + t('settings') }));
    sc.appendChild(h('div', { class: 'field-label', text: '🌐 ' + t('language') }));
    sc.appendChild(segmented([['uk', '🇺🇦 Українська'], ['en', '🇬🇧 English']], st.lang, (v) => setSetting('lang', v), t('language')));
    sc.appendChild(h('div', { class: 'field-label', text: '🎨 ' + t('theme') }));
    sc.appendChild(segmented([['light', '☀️ ' + t('th_light')], ['dark', '🌙 ' + t('th_dark')], ['contrast', '◐ ' + t('th_contrast')]], st.theme, (v) => setSetting('theme', v), t('theme')));
    sc.appendChild(h('div', { class: 'field-label', text: '🖌️ ' + t('accent') }));
    const sw = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': t('accent') });
    Object.keys(ACCENTS).forEach((k) => sw.appendChild(h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(st.accent === k), 'aria-label': k, title: k,
      class: 'swatch' + (st.accent === k ? ' active' : ''), style: '--sw:' + ACCENTS[k], onclick: () => setSetting('accent', k)
    })));
    sc.appendChild(sw);
    sc.appendChild(h('div', { class: 'field-label', text: '🔠 ' + t('fontSize') }));
    sc.appendChild(segmented([['small', 'A− ' + t('fs_small')], ['medium', 'A ' + t('fs_medium')], ['large', 'A+ ' + t('fs_large')]], st.font, (v) => { setSetting('font', v); }, t('fontSize')));

    sc.appendChild(h('div', { class: 'field-label', text: '🔊 ' + t('voiceMode') }));
    sc.appendChild(h('label', { class: 'switch-row' },
      h('input', { type: 'checkbox', class: 'switch', checked: st.voice ? true : null, onchange: toggleVoiceMode }),
      h('span', { text: t('voiceModeDesc') })));
    const rate = h('input', { type: 'range', min: '0.6', max: '1.6', step: '0.1', value: String(st.rate || 1), 'aria-label': t('voiceRate') });
    const rateVal = h('span', { class: 'muted small', text: '×' + Number(st.rate || 1).toFixed(1) });
    rate.addEventListener('input', () => { S.settings.rate = Number(rate.value); rateVal.textContent = '×' + S.settings.rate.toFixed(1); Store.saveSettings(S.settings); });
    sc.appendChild(h('div', { class: 'rate-row' }, h('span', { text: t('voiceRate') }), rate, rateVal));
    sc.appendChild(h('div', { class: 'row-btns' }, h('button', { class: 'btn btn-soft', type: 'button', onclick: () => TTS.speak(t('testPhrase')), text: '▶️ ' + t('testVoice') })));
    sc.appendChild(h('p', { class: 'muted small', id: 'voiceInfo' }));
    grid.appendChild(sc);

    /* --- Встановлення --- */
    grid.appendChild(installCard(false));

    /* --- Дані --- */
    const dc = h('div', { class: 'card' });
    dc.appendChild(h('h2', { text: '💾 ' + t('dataTitle') }));
    dc.appendChild(h('p', { class: 'muted', text: t('dataText') }));
    const imp = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    imp.addEventListener('change', () => { if (imp.files[0]) importData(imp.files[0]); imp.value = ''; });
    dc.appendChild(h('div', { class: 'row-btns' },
      h('button', { class: 'btn btn-soft', type: 'button', onclick: exportData, text: '⬇️ ' + t('exportData') }),
      h('button', { class: 'btn btn-soft', type: 'button', onclick: () => imp.click(), text: '⬆️ ' + t('importData') }),
      h('a', { class: 'btn btn-soft', href: 'HelpLink-project.zip', download: 'HelpLink-project.zip', text: '📦 ' + t('downloadZip') }), imp));
    grid.appendChild(dc);

    /* --- Про проєкт --- */
    grid.appendChild(h('div', { class: 'card about' }, h('h2', { text: '💜 ' + t('aboutTitle') }), h('p', { text: t('aboutText') }), h('p', { class: 'muted small', text: t('mapCredit') })));

    updateVoiceInfo();
  }

  function updateVoiceInfo() {
    const el = $('#voiceInfo');
    if (!el) return;
    if (!TTS.supported) { el.textContent = t('ttsUnsupported'); return; }
    const v = TTS.pickVoice(S.settings.lang);
    el.textContent = v ? t('voiceFound', { name: v.name + ' (' + v.lang + ')' }) : t('voiceMissing');
  }

  function exportData() {
    const data = { app: 'HelpLink', version: 2, exportedAt: new Date().toISOString(), ads: S.ads, users: S.users };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'helplink-backup.json' });
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function importData(file) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const d = JSON.parse(r.result);
        if (!d || !Array.isArray(d.ads)) throw new Error('bad');
        if (!confirm(t('confirmImport'))) return;
        S.ads = d.ads.map(Util.normalizeAd);
        if (Array.isArray(d.users)) {
          d.users.forEach((x) => {
            if (x && x.id && x.name && !S.users.some((y) => y.id === x.id)) S.users.push({ id: String(x.id).slice(0, 60), name: String(x.name).slice(0, 40), contact: String(x.contact || '').slice(0, 60), district: String(x.district || ''), createdAt: Number(x.createdAt) || Date.now() });
          });
          Store.saveUsers(S.users);
        }
        save();
        toast(t('imported', { n: S.ads.length }), 'ok');
        refreshAfterChange();
      } catch (e) { toast(t('importBad'), 'error'); }
    };
    r.readAsText(file);
  }

  /* ================= Модальне вікно з деталями ================= */
  let modalMap = null, lastFocus = null;

  function openModal(content) {
    const m = $('#modal');
    if (m.hidden) lastFocus = document.activeElement;
    if (modalMap) { modalMap.remove(); modalMap = null; }
    const body = $('#modalBody');
    body.textContent = '';
    body.appendChild(content);
    m.hidden = false;
    document.body.classList.add('no-scroll');
    $('.modal-close', m).focus();
  }

  function closeModal() {
    const m = $('#modal');
    if (m.hidden) return;
    m.hidden = true;
    S.modalAdId = null;
    if (modalMap) { modalMap.remove(); modalMap = null; }
    document.body.classList.remove('no-scroll');
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
  }

  function infoRow(label, value) {
    return h('div', { class: 'info-row' }, h('dt', { text: label }), h('dd', null, value));
  }

  function openAd(id) {
    const ad = findAd(id);
    if (!ad) return;
    const reopen = S.modalAdId === id;
    S.modalAdId = id;
    if (map) map.closePopup();
    const c = catById(ad.cat);
    const loggedIn = role() !== 'guest';
    const content = h('article', { class: 'ad-detail', style: '--cat:' + c.color },
      photoBox(ad, 'detail-photo'),
      h('div', { class: 'badges' }, h('span', { class: 'badge cat', text: c.icon + ' ' + catName(ad.cat) }), statusBadge(ad)),
      h('h2', { id: 'modalTitle', text: ad.title }),
      h('dl', { class: 'info' },
        infoRow('📍 ' + t('district'), distName(ad.district)),
        infoRow('🏠 ' + t('address'), addressLine(ad) || '—'),
        infoRow('👤 ' + t('author'), ad.authorName),
        infoRow('🕒 ' + t('date'), fullDate(ad.createdAt)),
        ad.contact ? infoRow('☎ ' + t('contact'), loggedIn ? ad.contact : h('em', { class: 'muted', text: t('contactHidden') })) : null,
        ad.helperName && ad.status !== 'open' ? infoRow('🤝 ' + t('helper'), ad.helperName) : null),
      ad.desc ? h('section', { class: 'detail-block' }, h('h3', { text: t('problem') }), h('p', { text: ad.desc })) : null,
      h('section', { class: 'detail-block task' }, h('h3', { text: t('taskLabel') }), h('p', { text: ad.task })),
      h('div', { id: 'modalMap', class: 'map map-xs' }),
      adActions(ad, 'modal'));
    openModal(content);
    if (window.L) {
      setTimeout(() => {
        if (!document.getElementById('modalMap')) return;
        modalMap = L.map('modalMap', { scrollWheelZoom: false, attributionControl: true }).setView(adPos(ad), 16);
        addTiles(modalMap);
        L.marker(adPos(ad), { icon: pinIcon(ad) }).addTo(modalMap);
      }, 30);
    }
    if (S.settings.voice && !reopen) TTS.speak(adSpeech(ad), 'ad:' + ad.id);
  }

  /* ================= Встановлення (PWA) ================= */
  let deferredPrompt = null;
  const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    renderHeader();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    toast(t('installed'), 'ok');
    renderHeader();
    if (S.route === 'feed' || S.route === 'profile') renderView(S.route);
  });

  function doInstall() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then((choice) => {
        deferredPrompt = null;
        renderHeader();
        if (choice && choice.outcome === 'accepted') toast(t('installed'), 'ok');
      });
    } else {
      openInstallHelp();
    }
  }

  function openInstallHelp() {
    S.modalAdId = null;
    openModal(h('div', { class: 'install-help' },
      h('h2', { id: 'modalTitle', text: '📲 ' + t('installHelpTitle') }),
      location.protocol === 'file:' ? h('div', { class: 'alert alert-warn', text: t('installFileWarn') }) : null,
      h('ol', null,
        h('li', { text: t('installAndroid') }),
        h('li', { text: t('installIos') }),
        h('li', { text: t('installPc') }))));
  }

  function installCard(compact) {
    const card = h('div', { class: 'card install-card' + (compact ? ' compact' : '') });
    if (isStandalone()) {
      card.appendChild(h('p', { class: 'ok-text', text: t('installedOk') }));
      return card;
    }
    card.appendChild(h('div', { class: 'install-ic', 'aria-hidden': 'true' }, h('img', { src: 'icons/icon-192.png', alt: '', width: '56', height: '56' })));
    card.appendChild(h('div', { class: 'install-text' },
      h('h2', { text: t('installTitle') }),
      h('p', { class: 'muted', text: t('installText') }),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn btn-primary', type: 'button', onclick: doInstall, text: '📲 ' + t('installNow') }),
        h('button', { class: 'btn btn-soft', type: 'button', onclick: openInstallHelp, text: '❓ ' + t('installHow') }))));
    if (compact) {
      card.appendChild(h('button', {
        class: 'install-close', type: 'button', 'aria-label': t('dismiss'), title: t('dismiss'),
        onclick: () => { S.settings.installDismissed = true; Store.saveSettings(S.settings); card.remove(); }, text: '✕'
      }));
    }
    return card;
  }

  /* ================= Запуск ================= */
  $('#modal').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  window.addEventListener('resize', invalidateMaps);
  window.addEventListener('storage', (e) => {
    /* синхронізація між вкладками браузера */
    if (e.key && e.key.indexOf('helplink_') === 0) {
      S.ads = Store.loadAds(); S.users = Store.loadUsers(); S.session = Store.loadSession();
      refreshAfterChange();
    }
  });

  applySettings();
  TTS.init();
  applyStatic();
  renderHeader();
  show(location.hash.slice(1) || 'feed');

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('service-worker.js').catch(() => {}); });
  }

  /* Для тестів і демонстрації в консолі */
  window.HelpLink = { state: S, go: go, sha256: Util.sha256 };
})();
