/*!
 * admin.js — content manager for the portfolio. Commits to GitHub via the REST API.
 * Security: token kept in memory (optionally sessionStorage for the tab), owner check,
 * login lockout, idle auto-logout, no innerHTML, strict URL/upload validation.
 */
(function () {
  'use strict';
  var PF = window.PF, h = PF.h;

  /* ===================================================================== CONFIG */
  var CONFIG = {
    owner: 'raheel2k4',
    repo: 'raheel2k4.github.io',
    branch: '',                         // empty = repository default branch
    dataPath: 'data/site.json',
    uploadsDir: 'assets/uploads/',
    imgDir: 'assets/img/',
    idleMinutes: 15,
    maxImageBytes: 10 * 1024 * 1024,
    maxPdfBytes: 5 * 1024 * 1024,
    maxImageWidth: 1600,
    maxImagePixels: 40e6,
    webpQuality: 0.82
  };
  var API = 'https://api.github.com';
  // Site root = parent of this admin folder, whatever the folder is called.
  var SITE_ROOT = new URL('../', location.href).href;
  var TOKEN_KEY = 'pf-admin-t', LOCK_KEY = 'pf-admin-lock';

  /* ===================================================================== STATE */
  var S = {
    token: null, user: null, branch: '', data: null, sha: null, savedJSON: '',
    pending: {},        // path -> { blob, url, kind }
    deletions: {},      // path -> true
    view: 'profile', expanded: {}, busy: false, lastActivity: Date.now(), idleWarned: false,
    tokenExpiry: null, previewReady: false
  };

  var $ = function (id) { return document.getElementById(id); };
  function uid() { return Math.random().toString(36).slice(2, 10); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function get(obj, path) { return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj); }
  function set(obj, path, v) {
    var ks = path.split('.'), last = ks.pop();
    var o = ks.reduce(function (a, k) { if (!a[k] || typeof a[k] !== 'object') a[k] = {}; return a[k]; }, obj);
    o[last] = v;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function stamp() { var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); }; return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()); }

  /* ===================================================================== UI helpers */
  function toast(msg, kind, ms) {
    var t = h('div', { class: 'toast ' + (kind || ''), role: kind === 'err' ? 'alert' : 'status' }, msg);
    $('toasts').append(t);
    setTimeout(function () { t.remove(); }, ms || (kind === 'err' ? 7000 : 3500));
  }
  var dlg = $('dlg');
  function dialog(title, body, buttons) {
    return new Promise(function (resolve) {
      $('dlgTitle').textContent = title;
      $('dlgBody').replaceChildren(body instanceof Node ? body : h('p', null, body));
      var foot = $('dlgFoot'); foot.replaceChildren();
      (buttons || [{ label: 'OK', value: true, cls: 'primary' }]).forEach(function (b) {
        foot.append(h('button', { class: 'btn ' + (b.cls || ''), type: 'button', onclick: function () { done(b.value); } }, b.label));
      });
      var done = function (v) { dlg.removeEventListener('close', onClose); if (dlg.open) dlg.close(); resolve(v); };
      var onClose = function () { done(undefined); };
      dlg.addEventListener('close', onClose);
      dlg.showModal();
      var primary = foot.querySelector('.primary') || foot.querySelector('button');
      if (primary) primary.focus();
    });
  }
  $('dlgClose').addEventListener('click', function () { dlg.close(); });
  function confirmBox(title, text, okLabel, danger) {
    return dialog(title, text, [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: okLabel || 'OK', value: true, cls: danger ? 'danger' : 'primary' }]);
  }
  function download(name, blob) {
    var a = h('a', { download: name }); a.setAttribute('href', URL.createObjectURL(blob));
    document.body.append(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  function pickFile(accept) {
    return new Promise(function (resolve) {
      var inp = $('fileInput'); inp.value = ''; inp.accept = accept;
      inp.onchange = function () { resolve(inp.files && inp.files[0] || null); };
      inp.click();
    });
  }

  /* ===================================================================== encoding */
  function utf8ToB64(str) { return bytesToB64(new TextEncoder().encode(str)); }
  function b64ToUtf8(b64) { var bin = atob(b64.replace(/\s/g, '')); var u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new TextDecoder().decode(u); }
  function bytesToB64(bytes) { var s = ''; for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
  function gitBlobSha(text) {
    var body = new TextEncoder().encode(text);
    var head = new TextEncoder().encode('blob ' + body.length + '\0');
    var all = new Uint8Array(head.length + body.length); all.set(head); all.set(body, head.length);
    return crypto.subtle.digest('SHA-1', all).then(function (buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, '0'); }).join(''); });
  }
  function shortHash(text) {
    var hsh = 2166136261; for (var i = 0; i < text.length; i++) { hsh ^= text.charCodeAt(i); hsh = Math.imul(hsh, 16777619); }
    return (hsh >>> 0).toString(36);
  }

  /* ===================================================================== GitHub API */
  function GhError(kind, message, status) { this.kind = kind; this.message = message; this.status = status; }
  function gh(path, opts) {
    opts = opts || {};
    var headers = { 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (S.token) headers.Authorization = 'Bearer ' + S.token;
    if (opts.body) headers['Content-Type'] = 'application/json';
    return fetch(API + path, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
      .catch(function () { throw new GhError('network', 'Network error — check your connection and try again.'); })
      .then(function (res) {
        var exp = res.headers.get('github-authentication-token-expiration');
        if (exp) S.tokenExpiry = exp;
        if (res.ok) return res.status === 204 ? null : res.json();
        return res.json().catch(function () { return {}; }).then(function (j) { throw toError(res, j, opts); });
      });
  }
  function toError(res, j, opts) {
    var m = (j && j.message) || '';
    var remaining = res.headers.get('x-ratelimit-remaining');
    var reset = res.headers.get('x-ratelimit-reset');
    if (res.status === 401) return new GhError('auth', 'Your token is invalid, expired or revoked. Please sign in with a valid token.', 401);
    if ((res.status === 403 || res.status === 429) && (remaining === '0' || /rate limit/i.test(m))) {
      var when = reset ? new Date(Number(reset) * 1000).toLocaleTimeString() : 'a few minutes';
      return new GhError('rate', 'GitHub rate limit reached. Try again after ' + when + '.', res.status);
    }
    if (res.status === 403 || (res.status === 404 && opts.method && opts.method !== 'GET')) {
      return new GhError('perm', 'Permission denied. The token needs "Contents: Read and write" access to ' + CONFIG.owner + '/' + CONFIG.repo + '.' + (m ? ' (' + m + ')' : ''), res.status);
    }
    if (res.status === 409 || (res.status === 422 && /fast forward|sha|reference/i.test(m))) {
      return new GhError('conflict', 'The repository changed since you loaded it (edit conflict).', res.status);
    }
    if (res.status === 404) return new GhError('notfound', 'Not found' + (m ? ': ' + m : '') + '. Check the token has access to this repository.', 404);
    return new GhError('other', 'GitHub error ' + res.status + (m ? ': ' + m : ''), res.status);
  }
  function repoPath(p) { return '/repos/' + encodeURIComponent(CONFIG.owner) + '/' + encodeURIComponent(CONFIG.repo) + p; }
  function contentsPath(file) { return repoPath('/contents/' + file.split('/').map(encodeURIComponent).join('/')); }
  function getFile(file, ref) {
    return gh(contentsPath(file) + '?ref=' + encodeURIComponent(ref || S.branch)).then(function (j) {
      if (Array.isArray(j) || j.type !== 'file') throw new GhError('other', file + ' is not a file.');
      if (j.encoding !== 'base64' || !j.content) {
        // files > 1 MB: fall back to the blob API
        return gh(repoPath('/git/blobs/' + j.sha)).then(function (b) { return { sha: j.sha, text: b64ToUtf8(b.content) }; });
      }
      return { sha: j.sha, text: b64ToUtf8(j.content) };
    });
  }
  function handleError(e, context) {
    var msg = (e && e.message) || String(e);
    if (e && e.kind === 'auth') { toast(msg, 'err'); logout('expired'); return; }
    toast((context ? context + ': ' : '') + msg, 'err', 9000);
    if (window.console) console.warn('[admin]', context || '', e && e.kind, e && e.status);
  }

  /* ===================================================================== lockout */
  function lockState() { try { return JSON.parse(localStorage.getItem(LOCK_KEY)) || { fails: 0, until: 0 }; } catch (e) { return { fails: 0, until: 0 }; } }
  function saveLock(s) { try { localStorage.setItem(LOCK_KEY, JSON.stringify(s)); } catch (e) { /* */ } }
  function registerFail() {
    var s = lockState(); s.fails++;
    if (s.fails >= 3) s.until = Date.now() + Math.min(15 * 60e3, 30e3 * Math.pow(2, s.fails - 3));
    saveLock(s); return s;
  }
  function lockedFor() { var s = lockState(); return Math.max(0, s.until - Date.now()); }

  /* ===================================================================== login */
  var loginForm = $('loginForm');
  function showLogin(msg) {
    $('app').hidden = true; $('login').hidden = false;
    $('loginMsg').textContent = msg || '';
    $('token').value = '';
    setTimeout(function () { $('token').focus(); }, 30);
    tickLock();
  }
  var lockTimer = null;
  function tickLock() {
    clearInterval(lockTimer);
    var btn = $('loginBtn');
    var upd = function () {
      var ms = lockedFor();
      btn.disabled = ms > 0;
      if (ms > 0) $('loginMsg').textContent = 'Too many failed attempts. Try again in ' + Math.ceil(ms / 1000) + 's.';
      else { clearInterval(lockTimer); if (/Too many/.test($('loginMsg').textContent)) $('loginMsg').textContent = ''; }
    };
    upd(); lockTimer = setInterval(upd, 1000);
  }
  loginForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (lockedFor() > 0) return;
    var t = $('token').value.trim();
    $('token').value = '';
    if (!/^github_pat_[A-Za-z0-9_]{30,255}$/.test(t)) {
      registerFail(); tickLock();
      if (!lockedFor()) $('loginMsg').textContent = /^gh[pousr]_/.test(t) ? 'Please use a fine-grained token (starts with github_pat_), not a classic token.' : 'That does not look like a fine-grained GitHub token.';
      return;
    }
    signIn(t, $('remember').checked);
  });
  function signIn(token, remember) {
    $('loginBtn').disabled = true; $('loginMsg').textContent = 'Checking token…';
    S.token = token;
    gh('/user').then(function (u) {
      if (!u || String(u.login).toLowerCase() !== CONFIG.owner.toLowerCase()) throw new GhError('owner', 'This token does not belong to ' + CONFIG.owner + '.');
      S.user = u.login;
      return gh(repoPath(''));
    }).then(function (repo) {
      S.branch = CONFIG.branch || repo.default_branch || 'main';
      return loadData();
    }).then(function () {
      saveLock({ fails: 0, until: 0 });
      try { if (remember) sessionStorage.setItem(TOKEN_KEY, token); else sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* */ }
      $('login').hidden = true; $('app').hidden = false;
      startApp();
    }).catch(function (e) {
      S.token = null; S.user = null;
      try { sessionStorage.removeItem(TOKEN_KEY); } catch (x) { /* */ }
      if (e && (e.kind === 'auth' || e.kind === 'owner' || e.kind === 'notfound' || e.kind === 'perm')) registerFail();
      $('loginBtn').disabled = false;
      $('loginMsg').textContent = (e && e.message) || 'Sign-in failed.';
      tickLock();
    });
  }
  function loadData() {
    return getFile(CONFIG.dataPath).then(function (f) {
      var parsed;
      try { parsed = JSON.parse(f.text); } catch (e) { throw new GhError('other', CONFIG.dataPath + ' is not valid JSON.'); }
      revokePending();
      S.data = PF.normalize(parsed); ensureIds(S.data);
      S.sha = f.sha; S.savedJSON = JSON.stringify(S.data); S.deletions = {};
      markDirty();
    });
  }
  function ensureIds(d) {
    Object.keys(SCHEMAS).forEach(function (k) { (d[k] || []).forEach(function (it) { if (!it.id) it.id = uid(); }); });
    if (!d.meta || typeof d.meta !== 'object') d.meta = {};
  }
  function logout(reason) {
    var go = function () {
      S.token = null; S.data = null; S.user = null; revokePending();
      try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* */ }
      allowLeave = true;
      if (dlg.open) dlg.close();
      closePreview();
      showLogin(reason === 'idle' ? 'Signed out after inactivity.' : reason === 'expired' ? 'Session ended — your token is invalid or expired.' : 'Signed out.');
    };
    if (isDirty() && reason !== 'manual-confirmed') { exportBackup('autosave'); toast('Unsaved changes were downloaded as a backup file.', 'warn', 8000); }
    go();
  }

  /* ===================================================================== dirty state */
  var allowLeave = false;
  function isDirty() {
    if (!S.data) return false;
    var refs = referencedPaths();
    return JSON.stringify(S.data) !== S.savedJSON || Object.keys(S.pending).some(function (p) { return refs[p]; }) || Object.keys(S.deletions).length > 0;
  }
  function markDirty() {
    var d = isDirty();
    [$('status'), document.getElementById('mStatus')].forEach(function (st) {
      if (!st) return;
      st.textContent = S.busy ? 'Working…' : d ? 'Unsaved changes' : 'All changes published';
      st.className = 'status' + (S.busy ? ' busy' : d ? ' dirty' : '');
    });
    document.title = (d ? '• ' : '') + 'Admin';
    $('discardBtn').disabled = !d || S.busy;
    $('publishBtn').disabled = S.busy;
    schedulePreview();
    updateCounts();
  }
  function changed() { markDirty(); }
  window.addEventListener('beforeunload', function (e) {
    if (!allowLeave && isDirty()) { e.preventDefault(); e.returnValue = ''; return ''; }
  });

  /* ===================================================================== schemas */
  var EXP_TYPES = [['work', 'Work'], ['education', 'Education'], ['achievement', 'Achievement'], ['volunteer', 'Volunteer'], ['other', 'Other']];
  var SCHEMAS = {
    socials: { title: 'Social links', sub: 'Shown in the hero, contact section and footer.', label: function (x) { return x.label || x.url || 'New link'; },
      blank: function () { return { label: '', url: '', icon: 'link' }; },
      fields: [{ k: 'label', l: 'Label', t: 'text', req: 1 }, { k: 'url', l: 'URL', t: 'url', req: 1, hint: 'https://… or mailto:you@example.com', autoIcon: 1 }, { k: 'icon', l: 'Icon', t: 'icon', wide: 1 }] },
    stats: { title: 'Stats', sub: 'Animated counters in the About section.', label: function (x) { return (x.value != null ? x.value : '') + (x.suffix || '') + '  ' + (x.label || 'New stat'); },
      blank: function () { return { label: '', value: 0, suffix: '' }; },
      fields: [{ k: 'value', l: 'Number', t: 'number' }, { k: 'suffix', l: 'Suffix', t: 'text', hint: 'Optional, e.g. + or %' }, { k: 'label', l: 'Label', t: 'text', wide: 1 }] },
    expertise: { title: 'Expertise', sub: 'Your main areas, shown as cards.', label: function (x) { return x.title || 'New area'; },
      blank: function () { return { title: '', icon: 'sparkle', description: '', points: [] }; },
      fields: [{ k: 'title', l: 'Title', t: 'text', req: 1 }, { k: 'description', l: 'Description', t: 'textarea', wide: 1 }, { k: 'points', l: 'Bullet points (one per line)', t: 'lines', wide: 1 }, { k: 'icon', l: 'Icon', t: 'icon', wide: 1 }] },
    skills: { title: 'Skills', sub: 'Groups of skills shown as chips.', label: function (x) { return x.group || 'New group'; },
      blank: function () { return { group: '', items: [] }; },
      fields: [{ k: 'group', l: 'Group name', t: 'text', req: 1 }, { k: 'items', l: 'Skills (comma-separated)', t: 'tags', wide: 1 }] },
    projects: { title: 'Projects', sub: 'Featured projects are shown first. Each project gets a shareable link (#project/slug).', label: function (x) { return x.title || 'New project'; },
      blank: function () { return { title: '', slug: '', category: '', summary: '', description: '', image: '', tags: [], repo: '', demo: '', year: String(new Date().getFullYear()), featured: false }; },
      fields: [{ k: 'title', l: 'Title', t: 'text', req: 1, slugFrom: 1 }, { k: 'slug', l: 'Link slug', t: 'slug', hint: 'Used in #project/slug' }, { k: 'category', l: 'Category', t: 'text', hint: 'Used for the filter buttons', list: 'categories' }, { k: 'year', l: 'Year', t: 'text' },
        { k: 'featured', l: 'Featured (shown first)', t: 'checkbox' }, { k: 'image', l: 'Cover image', t: 'image', wide: 1 },
        { k: 'summary', l: 'Short summary', t: 'textarea', wide: 1 }, { k: 'description', l: 'Full details (Markdown)', t: 'markdown', wide: 1 },
        { k: 'tags', l: 'Tags (comma-separated)', t: 'tags', wide: 1 }, { k: 'repo', l: 'Source code URL', t: 'url' }, { k: 'demo', l: 'Live demo URL', t: 'url' }] },
    experience: { title: 'Journey', sub: 'Experience and education timeline (top = first).', label: function (x) { return (x.role || 'New entry') + (x.org ? ' · ' + x.org : ''); },
      blank: function () { return { type: 'work', role: '', org: '', location: '', start: '', end: '', summary: '', highlights: [] }; },
      fields: [{ k: 'type', l: 'Type', t: 'select', options: EXP_TYPES }, { k: 'role', l: 'Role / degree', t: 'text', req: 1 }, { k: 'org', l: 'Organisation', t: 'text' }, { k: 'location', l: 'Location', t: 'text' },
        { k: 'start', l: 'Start (YYYY-MM)', t: 'month' }, { k: 'end', l: 'End (YYYY-MM, empty = Present)', t: 'month' }, { k: 'summary', l: 'Summary', t: 'textarea', wide: 1 }, { k: 'highlights', l: 'Highlights (one per line)', t: 'lines', wide: 1 }] },
    certifications: { title: 'Certifications', sub: 'Certificates and credentials.', label: function (x) { return x.name || 'New certification'; },
      blank: function () { return { name: '', issuer: '', date: '', url: '' }; },
      fields: [{ k: 'name', l: 'Name', t: 'text', req: 1, wide: 1 }, { k: 'issuer', l: 'Issuer', t: 'text' }, { k: 'date', l: 'Date (YYYY-MM)', t: 'month' }, { k: 'url', l: 'Verification URL', t: 'url', wide: 1 }] },
    writeups: { title: 'Writeups', sub: 'Blog posts / CTF writeups in Markdown. Shareable as #writeup/slug.', label: function (x) { return x.title || 'New writeup'; },
      blank: function () { return { title: '', slug: '', date: new Date().toISOString().slice(0, 10), summary: '', tags: [], body: '', url: '', cover: '' }; },
      fields: [{ k: 'title', l: 'Title', t: 'text', req: 1, slugFrom: 1 }, { k: 'slug', l: 'Link slug', t: 'slug' }, { k: 'date', l: 'Date', t: 'date' }, { k: 'url', l: 'External URL (optional)', t: 'url' },
        { k: 'summary', l: 'Summary', t: 'textarea', wide: 1 }, { k: 'tags', l: 'Tags (comma-separated)', t: 'tags', wide: 1 }, { k: 'cover', l: 'Cover image', t: 'image', wide: 1 }, { k: 'body', l: 'Body (Markdown)', t: 'markdown', wide: 1, rows: 16 }] }
  };
  var PROFILE_FIELDS = [
    { k: 'name', l: 'Full name', t: 'text', req: 1 }, { k: 'initials', l: 'Initials', t: 'text', hint: 'Used for the logo, favicon and avatar' },
    { k: 'titles', l: 'Rotating job titles (one per line)', t: 'lines', wide: 1 }, { k: 'tagline', l: 'Tagline', t: 'textarea', wide: 1 },
    { k: 'bio', l: 'About text (Markdown)', t: 'markdown', wide: 1 }, { k: 'photo', l: 'Profile photo (leave empty to show initials)', t: 'image', wide: 1, round: 1 },
    { k: 'openToWork', l: 'Show availability in the hero', t: 'checkbox' }, { k: 'availability', l: 'Availability text', t: 'text', hint: 'e.g. Open to new work' },
    { k: 'location', l: 'Location', t: 'text' }, { k: 'email', l: 'Public email', t: 'email', hint: 'Used for the contact section and mailto fallback' },
    { k: 'resume', l: 'Résumé (PDF)', t: 'pdf', wide: 1 }
  ];
  var SETTINGS_FIELDS = [
    { k: 'siteTitle', l: 'Browser tab title', t: 'text', wide: 1 }, { k: 'description', l: 'Site description (search & link previews)', t: 'textarea', wide: 1 },
    { k: 'siteUrl', l: 'Site URL', t: 'url', hint: 'e.g. https://raheel2k4.github.io/' }, { k: 'defaultTheme', l: 'Default theme', t: 'select', options: [['system', 'Follow system'], ['dark', 'Dark'], ['light', 'Light']] },
    { k: 'accentA', l: 'Accent colour 1', t: 'color' }, { k: 'accentB', l: 'Accent colour 2', t: 'color' },
    { k: 'formspree', l: 'Formspree endpoint', t: 'url', wide: 1, hint: 'https://formspree.io/f/xxxxxxx — leave empty to use the mailto fallback' },
    { k: 'contactIntro', l: 'Contact section intro', t: 'textarea', wide: 1 }, { k: 'footerNote', l: 'Footer note', t: 'text', wide: 1 },
    { k: 'analytics.enabled', l: 'Enable GoatCounter analytics', t: 'checkbox' }, { k: 'analytics.code', l: 'GoatCounter site code', t: 'text', hint: 'The "code" in code.goatcounter.com' }
  ];

  /* ===================================================================== fields */
  var FLAGS = new WeakMap(); // transient per-item UI flags (never saved)
  function flag(o, k, v) { var m = FLAGS.get(o) || {}; if (arguments.length > 2) { m[k] = v; FLAGS.set(o, m); } return m[k]; }
  function fieldId() { return 'f-' + uid(); }
  function renderFields(obj, fields, onTitle) {
    var wrap = h('div', { class: 'fields' });
    fields.forEach(function (f) { wrap.append(renderField(obj, f, onTitle)); });
    return wrap;
  }
  function renderField(obj, f, onTitle) {
    var id = fieldId(), val = get(obj, f.k);
    var box = h('div', { class: 'field' + (f.wide ? ' wide' : '') });
    var label = h('label', { for: id }, f.l + (f.req ? ' *' : ''));
    var errEl = h('p', { class: 'err', hidden: true });
    var commit = function (v) { set(obj, f.k, v); changed(); if (onTitle && (f.req || f.k === 'value' || f.k === 'suffix' || f.k === 'org')) onTitle(); };
    var input;
    switch (f.t) {
      case 'text': case 'url': case 'email': case 'slug': case 'month':
        input = h('input', { id: id, type: f.t === 'url' ? 'url' : f.t === 'email' ? 'email' : 'text', value: val == null ? '' : String(val), autocomplete: 'off', spellcheck: f.t === 'text' ? 'true' : 'false', placeholder: f.t === 'month' ? 'YYYY-MM' : null, list: f.list ? 'dl-' + f.list : null });
        input.addEventListener('input', function () {
          var v = input.value;
          if (f.t === 'slug') v = v.toLowerCase().replace(/[^a-z0-9-]/g, '-');
          commit(v); validateInput(f, input, errEl);
          if (f.slugFrom && flag(obj, 'autoSlug') !== false) { var sl = box.parentNode && box.parentNode.querySelector('[data-slug]'); obj.slug = PF.slugify(v); if (sl) sl.value = obj.slug; }
          if (f.autoIcon && (!obj.icon || obj.icon === 'link' || flag(obj, 'autoIcon'))) { obj.icon = PF.guessIcon(v); flag(obj, 'autoIcon', true); var ic = box.parentNode && box.parentNode.querySelector('.icons'); if (ic) paintIcons(ic, obj.icon); }
        });
        input.addEventListener('blur', function () {
          if (f.t === 'slug') { var s = PF.slugify(input.value); input.value = s; flag(obj, 'autoSlug', false); commit(s); }
          else if (typeof get(obj, f.k) === 'string' && get(obj, f.k) !== get(obj, f.k).trim()) { input.value = input.value.trim(); commit(input.value); }
        });
        if (f.t === 'slug') { input.dataset.slug = '1'; if (val) flag(obj, 'autoSlug', false); }
        validateInput(f, input, errEl);
        break;
      case 'number':
        input = h('input', { id: id, type: 'number', value: val == null ? '' : String(val), step: 'any', inputmode: 'decimal' });
        input.addEventListener('input', function () { commit(input.value === '' ? 0 : Number(input.value)); });
        break;
      case 'date':
        input = h('input', { id: id, type: 'date', value: val || '' });
        input.addEventListener('input', function () { commit(input.value); });
        break;
      case 'textarea':
        input = h('textarea', { id: id, rows: '3' }, val || '');
        input.addEventListener('input', function () { commit(input.value); });
        break;
      case 'lines': case 'tags':
        var list = Array.isArray(val) ? val : [];
        input = f.t === 'lines' ? h('textarea', { id: id, rows: '4' }, list.join('\n')) : h('input', { id: id, type: 'text', value: list.join(', ') });
        input.addEventListener('input', function () {
          commit(input.value.split(f.t === 'lines' ? /\n/ : /,/).map(function (s) { return s.trim(); }).filter(Boolean));
        });
        break;
      case 'checkbox':
        box.replaceChildren(h('label', { class: 'checkrow', for: id }, input = h('input', { id: id, type: 'checkbox', checked: !!val }), f.l));
        input.addEventListener('change', function () { commit(input.checked); if (onTitle) onTitle(); });
        return box;
      case 'select':
        input = h('select', { id: id }, f.options.map(function (o) { return h('option', { value: o[0], selected: o[0] === val }, o[1]); }));
        input.addEventListener('change', function () { commit(input.value); });
        break;
      case 'color':
        var txt = h('input', { type: 'text', value: val || '', 'aria-label': f.l + ' hex value', maxlength: '7', spellcheck: 'false' });
        input = h('input', { id: id, type: 'color', value: PF.isHex(val) ? val : '#c2005a' });
        input.addEventListener('input', function () { txt.value = input.value; commit(input.value); });
        txt.addEventListener('input', function () { if (PF.isHex(txt.value)) { input.value = txt.value; commit(txt.value); txt.classList.remove('invalid'); } else txt.classList.add('invalid'); });
        box.append(label, h('div', { class: 'inline' }, input, txt));
        return box;
      case 'icon':
        var ic = h('div', { class: 'icons', role: 'radiogroup', 'aria-label': f.l });
        PF.ICON_NAMES.forEach(function (n) {
          ic.append(h('button', { type: 'button', title: n, 'aria-label': n, dataset: { icon: n }, onclick: function () { flag(obj, 'autoIcon', false); commit(n); paintIcons(ic, n); } }, PF.icon(n)));
        });
        paintIcons(ic, val);
        box.append(h('span', { class: 'label' }, f.l), ic);
        return box;
      case 'markdown':
        input = h('textarea', { id: id, rows: String(f.rows || 8), class: 'code' }, val || '');
        var prev = h('div', { class: 'md-preview', hidden: true });
        var bEdit = h('button', { type: 'button', class: 'btn sm', 'aria-pressed': 'true' }, 'Write');
        var bPrev = h('button', { type: 'button', class: 'btn sm', 'aria-pressed': 'false' }, 'Preview');
        bEdit.addEventListener('click', function () { input.hidden = false; prev.hidden = true; bEdit.setAttribute('aria-pressed', 'true'); bPrev.setAttribute('aria-pressed', 'false'); });
        bPrev.addEventListener('click', function () { prev.replaceChildren(PF.md(input.value)); input.hidden = true; prev.hidden = false; bEdit.setAttribute('aria-pressed', 'false'); bPrev.setAttribute('aria-pressed', 'true'); });
        input.addEventListener('input', function () { commit(input.value); });
        box.append(label, h('div', { class: 'md-tabs' }, bEdit, bPrev), input, prev,
          h('p', { class: 'hint' }, 'Markdown: **bold**, *italic*, `code`, [link](https://…), ## heading, - list, > quote, ``` code blocks. Images: ![alt](assets/uploads/file.webp)'));
        return box;
      case 'image':
        box.append(h('span', { class: 'label' }, f.l), imageField(obj, f));
        return box;
      case 'pdf':
        box.append(h('span', { class: 'label' }, f.l), pdfField(obj, f));
        return box;
    }
    box.append(label, input, errEl);
    if (f.hint) box.append(h('p', { class: 'hint' }, f.hint));
    return box;
  }
  function paintIcons(ic, name) { ic.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.icon === name ? 'true' : 'false'); }); }
  function validateInput(f, input, errEl) {
    var v = input.value.trim(), msg = '';
    if (f.t === 'url' && v && !PF.safeUrl(v)) msg = 'Only https://, http://, mailto: or relative links are allowed.';
    if (f.t === 'email' && v && !PF.isEmail(v)) msg = 'Enter a valid email address.';
    if (f.t === 'month' && v && !/^\d{4}(-\d{2})?$/.test(v)) msg = 'Use YYYY-MM (or YYYY).';
    if (f.req && !v) msg = 'Required.';
    errEl.textContent = msg; errEl.hidden = !msg; input.classList.toggle('invalid', !!msg);
  }

  /* ---------- images ---------- */
  function imgSrc(path) {
    if (!path) return '';
    if (S.pending[path]) return S.pending[path].url;
    return PF.safeImg(path) ? new URL(path, SITE_ROOT).href : '';
  }
  function thumb(path, round) {
    var t = h('div', { class: 'thumb' + (round ? ' round' : '') });
    var src = imgSrc(path);
    if (src) { var im = document.createElement('img'); im.alt = ''; im.setAttribute('src', src); im.addEventListener('error', function () { t.replaceChildren('missing'); }); t.append(im); }
    else t.append('none');
    return t;
  }
  function imageField(obj, f) {
    var wrap = h('div', { class: 'imgfield' });
    var paint = function () {
      var p = obj[f.k] || '';
      wrap.replaceChildren(thumb(p, f.round),
        h('div', { class: 'grow' },
          h('div', { class: 'inline' },
            h('button', { class: 'btn sm', type: 'button', onclick: function () { uploadImage(f.k === 'photo' ? 'photo' : (obj.slug || obj.title || f.k)).then(function (path) { if (path) { obj[f.k] = path; changed(); paint(); } }); } }, p ? 'Replace' : 'Upload image'),
            p ? h('button', { class: 'btn sm ghost', type: 'button', onclick: function () { obj[f.k] = ''; changed(); paint(); } }, 'Remove') : null),
          p ? h('p', { class: 'path' }, p, S.pending[p] ? h('span', { class: 'pending-tag' }, '  • not yet published') : null) : h('p', { class: 'hint' }, 'PNG, JPEG, GIF or WebP up to 10 MB. Converted to WebP, max ' + CONFIG.maxImageWidth + 'px wide. SVG is not allowed.')));
    };
    paint();
    return wrap;
  }
  function sniffImage(b) {
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47 && b[4] === 0x0D && b[5] === 0x0A && b[6] === 0x1A && b[7] === 0x0A) return 'png';
    if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'jpeg';
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
    return null;
  }
  function uploadImage(baseName) {
    return pickFile('image/png,image/jpeg,image/gif,image/webp').then(function (file) {
      if (!file) return null;
      return processImage(file).then(function (res) {
        var path = CONFIG.uploadsDir + PF.slugify(baseName).slice(0, 40) + '-' + uid().slice(0, 6) + '.' + res.ext;
        S.pending[path] = { blob: res.blob, url: URL.createObjectURL(res.blob), kind: 'image' };
        toast('Image ready (' + res.width + '×' + res.height + ', ' + Math.round(res.blob.size / 1024) + ' KB). It will be uploaded when you publish.', 'ok');
        return path;
      }).catch(function (e) { toast(e.message || String(e), 'err'); return null; });
    });
  }
  function processImage(file) {
    if (file.size > CONFIG.maxImageBytes) return Promise.reject(new Error('Image is too large (max ' + (CONFIG.maxImageBytes / 1048576) + ' MB).'));
    if (file.size < 16) return Promise.reject(new Error('File is empty or corrupt.'));
    return file.slice(0, 16).arrayBuffer().then(function (buf) {
      var type = sniffImage(new Uint8Array(buf));
      if (!type) throw new Error('Unsupported file. Only real PNG, JPEG, GIF or WebP images are allowed (SVG is blocked).');
      return createImageBitmap(file);
    }).then(function (bmp) {
      if (bmp.width * bmp.height > CONFIG.maxImagePixels) { bmp.close && bmp.close(); throw new Error('Image dimensions are too large.'); }
      var scale = Math.min(1, CONFIG.maxImageWidth / bmp.width);
      var w = Math.max(1, Math.round(bmp.width * scale)), hh = Math.max(1, Math.round(bmp.height * scale));
      var c = document.createElement('canvas'); c.width = w; c.height = hh;
      var ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bmp, 0, 0, w, hh);
      bmp.close && bmp.close();
      var toBlob = function (type, q) { return new Promise(function (r) { c.toBlob(r, type, q); }); };
      return toBlob('image/webp', CONFIG.webpQuality).then(function (blob) {
        if (blob && blob.type === 'image/webp') return { blob: blob, ext: 'webp', width: w, height: hh };
        return toBlob('image/jpeg', 0.85).then(function (jb) { if (!jb) throw new Error('Could not encode image.'); return { blob: jb, ext: 'jpg', width: w, height: hh }; });
      });
    }).then(function (res) {
      return res.blob.slice(0, 16).arrayBuffer().then(function (b) {
        var t = sniffImage(new Uint8Array(b));
        if (t !== (res.ext === 'jpg' ? 'jpeg' : 'webp')) throw new Error('Image conversion failed.');
        return res;
      });
    });
  }
  function pdfField(obj, f) {
    var wrap = h('div', { class: 'imgfield' });
    var paint = function () {
      var p = obj[f.k] || '';
      wrap.replaceChildren(h('div', { class: 'grow' },
        h('div', { class: 'inline' },
          h('button', { class: 'btn sm', type: 'button', onclick: function () {
            pickFile('application/pdf').then(function (file) {
              if (!file) return;
              if (file.size > CONFIG.maxPdfBytes) { toast('PDF is too large (max 5 MB).', 'err'); return; }
              file.slice(0, 5).arrayBuffer().then(function (b) {
                var u = new Uint8Array(b);
                if (!(u[0] === 0x25 && u[1] === 0x50 && u[2] === 0x44 && u[3] === 0x46 && u[4] === 0x2D)) { toast('That file is not a real PDF.', 'err'); return; }
                var path = CONFIG.uploadsDir + 'resume-' + uid().slice(0, 6) + '.pdf';
                var blob = file.slice(0, file.size, 'application/pdf');
                S.pending[path] = { blob: blob, url: URL.createObjectURL(blob), kind: 'pdf' };
                obj[f.k] = path; changed(); paint();
                toast('Résumé attached. It will be uploaded when you publish.', 'ok');
              });
            });
          } }, p ? 'Replace PDF' : 'Upload PDF'),
          p ? h('button', { class: 'btn sm ghost', type: 'button', onclick: function () { obj[f.k] = ''; changed(); paint(); } }, 'Remove') : null),
        p ? h('p', { class: 'path' }, p, S.pending[p] ? h('span', { class: 'pending-tag' }, '  • not yet published') : null) : h('p', { class: 'hint' }, 'PDF up to 5 MB. A "Résumé" button appears on the site automatically.')));
    };
    paint();
    return wrap;
  }
  function revokePending() { Object.keys(S.pending).forEach(function (p) { try { URL.revokeObjectURL(S.pending[p].url); } catch (e) { /* */ } }); S.pending = {}; }

  /* ===================================================================== collection editor */
  function collectionView(key) {
    var sc = SCHEMAS[key], arr = S.data[key];
    var list = h('ul', { class: 'items', id: 'items' });
    var paint = function () {
      list.replaceChildren();
      if (!arr.length) { list.append(h('li', { class: 'empty' }, 'Nothing here yet. Click "Add" to create the first item.')); return; }
      arr.forEach(function (it, idx) { list.append(itemRow(key, it, idx, paint)); });
    };
    paint();
    var actions = [h('button', { class: 'btn primary', type: 'button', onclick: function () {
      var it = sc.blank(); it.id = uid(); arr.unshift(it); S.expanded[it.id] = true; changed(); paint();
      var first = list.querySelector('input, textarea'); if (first) first.focus();
    } }, '+ Add')];
    if (key === 'projects') actions.unshift(h('button', { class: 'btn', type: 'button', onclick: importRepos }, 'Import from GitHub'));
    var cats = h('datalist', { id: 'dl-categories' });
    if (key === 'projects') { var seen = {}; arr.forEach(function (p) { if (p.category && !seen[p.category]) { seen[p.category] = 1; cats.append(h('option', { value: p.category })); } }); }
    return [viewHead(sc.title, sc.sub, actions), cats, list];
  }
  function itemRow(key, it, idx, repaint) {
    var sc = SCHEMAS[key], arr = S.data[key];
    var li = h('li', { class: 'item' + (it.hidden ? ' is-hidden' : ''), dataset: { id: it.id } });
    var bodyId = 'b-' + it.id;
    var open = !!S.expanded[it.id];
    var titleEl = h('span', { class: 'item-title' }, sc.label(it));
    var badges = h('span', { class: 'inline' });
    var paintBadges = function () {
      PF.fill(badges, it.hidden ? h('span', { class: 'badge draft' }, 'Draft') : null, it.featured ? h('span', { class: 'badge feat' }, 'Featured') : null);
    };
    paintBadges();
    var onTitle = function () { titleEl.textContent = sc.label(it); paintBadges(); };
    var toggle = h('button', { class: 'item-toggle', type: 'button', 'aria-expanded': String(open), 'aria-controls': bodyId },
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'), titleEl, badges);
    var body = h('div', { class: 'item-body', id: bodyId, hidden: !open });
    if (open) body.append(renderFields(it, sc.fields, onTitle));
    toggle.addEventListener('click', function () {
      var o = toggle.getAttribute('aria-expanded') !== 'true';
      S.expanded[it.id] = o; toggle.setAttribute('aria-expanded', String(o)); body.hidden = !o;
      if (o && !body.childNodes.length) body.append(renderFields(it, sc.fields, onTitle));
    });
    var handle = h('button', { class: 'handle', type: 'button', 'aria-label': 'Reorder "' + sc.label(it) + '" (drag, or use arrow keys)', title: 'Drag to reorder' }, '⋮⋮');
    handle.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(e.key === 'ArrowUp' ? -1 : 1, true); }
    });
    setupDrag(handle, li, key, repaint);
    var move = function (d, keepFocus) {
      var i = arr.indexOf(it), j = i + d;
      if (j < 0 || j >= arr.length) return;
      arr.splice(i, 1); arr.splice(j, 0, it); changed(); repaint();
      if (keepFocus) { var nh = document.querySelector('.item[data-id="' + it.id + '"] .handle'); if (nh) nh.focus(); }
    };
    var actions = h('div', { class: 'item-actions' },
      h('button', { class: 'ibtn opt', type: 'button', title: 'Move up', 'aria-label': 'Move up', onclick: function () { move(-1); } }, '↑'),
      h('button', { class: 'ibtn opt', type: 'button', title: 'Move down', 'aria-label': 'Move down', onclick: function () { move(1); } }, '↓'),
      h('button', { class: 'ibtn', type: 'button', title: it.hidden ? 'Draft (hidden) — click to show' : 'Visible — click to hide as draft', 'aria-label': 'Toggle draft', 'aria-pressed': String(!!it.hidden), onclick: function () { it.hidden = !it.hidden; changed(); repaint(); } }, it.hidden ? '◌' : '◉'),
      h('button', { class: 'ibtn', type: 'button', title: 'Duplicate', 'aria-label': 'Duplicate', onclick: function () {
        var c = clone(it); c.id = uid(); if (c.slug) c.slug = uniqueSlug(key, c.slug + '-copy'); if (c.title) c.title += ' (copy)'; c.hidden = true;
        arr.splice(arr.indexOf(it) + 1, 0, c); S.expanded[c.id] = true; changed(); repaint(); toast('Duplicated as a draft.');
      } }, '⧉'),
      h('button', { class: 'ibtn danger', type: 'button', title: 'Delete', 'aria-label': 'Delete', onclick: function () {
        confirmBox('Delete item?', 'Delete "' + sc.label(it) + '"? You can still Discard before publishing.', 'Delete', true).then(function (ok) {
          if (!ok) return; arr.splice(arr.indexOf(it), 1); changed(); repaint();
        });
      } }, '🗑'));
    li.append(h('div', { class: 'item-head' }, handle, toggle, actions), body);
    return li;
  }
  function uniqueSlug(key, base) {
    var s = PF.slugify(base), n = 2, taken = {};
    (S.data[key] || []).forEach(function (x) { if (x.slug) taken[x.slug] = 1; });
    var c = s; while (taken[c]) c = s + '-' + (n++);
    return c;
  }
  function setupDrag(handle, li, key, repaint) {
    handle.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      e.preventDefault();
      var list = li.parentNode; handle.setPointerCapture(e.pointerId);
      li.classList.add('dragging');
      var startY = e.clientY, moved = false;
      var onMove = function (ev) {
        if (Math.abs(ev.clientY - startY) > 4) moved = true;
        var sibs = Array.prototype.filter.call(list.children, function (c) { return c !== li && c.classList.contains('item'); });
        var before = null;
        for (var i = 0; i < sibs.length; i++) { var r = sibs[i].getBoundingClientRect(); if (ev.clientY < r.top + r.height / 2) { before = sibs[i]; break; } }
        if (before) { if (li.nextSibling !== before) list.insertBefore(li, before); } else if (list.lastElementChild !== li) list.append(li);
        var cr = $('content').getBoundingClientRect();
        if (ev.clientY < cr.top + 40) $('content').scrollBy(0, -12); else if (ev.clientY > cr.bottom - 40) $('content').scrollBy(0, 12);
      };
      var onUp = function () {
        handle.removeEventListener('pointermove', onMove); handle.removeEventListener('pointerup', onUp); handle.removeEventListener('pointercancel', onUp);
        li.classList.remove('dragging');
        if (!moved) return;
        var ids = Array.prototype.map.call(list.querySelectorAll('.item'), function (x) { return x.dataset.id; });
        var arr = S.data[key], byId = {};
        arr.forEach(function (x) { byId[x.id] = x; });
        var next = ids.map(function (id) { return byId[id]; }).filter(Boolean);
        if (next.length === arr.length) { arr.length = 0; Array.prototype.push.apply(arr, next); changed(); }
        repaint();
      };
      handle.addEventListener('pointermove', onMove); handle.addEventListener('pointerup', onUp); handle.addEventListener('pointercancel', onUp);
    });
  }

  /* ===================================================================== views */
  var VIEWS = [
    { id: 'profile', label: 'Profile & hero', group: 'Content' },
    { id: 'socials', label: 'Social links', col: 1 }, { id: 'stats', label: 'Stats', col: 1 },
    { id: 'expertise', label: 'Expertise', col: 1 }, { id: 'skills', label: 'Skills', col: 1 },
    { id: 'projects', label: 'Projects', col: 1 }, { id: 'experience', label: 'Journey', col: 1 },
    { id: 'certifications', label: 'Certifications', col: 1 }, { id: 'writeups', label: 'Writeups', col: 1 },
    { id: 'settings', label: 'Appearance & settings', group: 'Site' },
    { id: 'media', label: 'Media & résumé' }, { id: 'history', label: 'Version history' }, { id: 'backup', label: 'Backup' }
  ];
  function viewHead(title, sub, actions) {
    return h('div', { class: 'view-head' }, h('div', null, h('h1', null, title), sub ? h('p', null, sub) : null), actions && actions.length ? h('div', { class: 'view-actions' }, actions) : null);
  }
  function buildSide() {
    var ul = $('sideList'); ul.replaceChildren();
    VIEWS.forEach(function (v) {
      if (v.group) ul.append(h('li', { class: 'group', 'aria-hidden': 'true' }, v.group));
      ul.append(h('li', null, h('button', { type: 'button', dataset: { view: v.id }, onclick: function () { go(v.id); } }, v.label, v.col ? h('span', { class: 'count', dataset: { count: v.id } }) : null)));
    });
    $('who').textContent = 'Signed in as ' + S.user + ' · ' + CONFIG.owner + '/' + CONFIG.repo + ' (' + S.branch + ')' + (S.tokenExpiry ? ' · token expires ' + S.tokenExpiry.slice(0, 10) : '');
  }
  function updateCounts() {
    if (!S.data) return;
    document.querySelectorAll('[data-count]').forEach(function (el) {
      var a = S.data[el.dataset.count] || [], vis = a.filter(function (x) { return !x.hidden; }).length;
      el.textContent = vis === a.length ? String(a.length) : vis + '/' + a.length;
    });
  }
  function go(id) {
    S.view = id;
    document.querySelectorAll('#sideList button').forEach(function (b) { if (b.dataset.view === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    var v = VIEWS.filter(function (x) { return x.id === id; })[0];
    $('viewTitle').textContent = v ? v.label : 'Admin';
    setMenu(false);
    renderView();
    $('content').scrollTop = 0;
    $('content').focus({ preventScroll: true });
  }
  function renderView() {
    var c = $('content'), id = S.view, nodes;
    if (SCHEMAS[id]) nodes = collectionView(id);
    else if (id === 'profile') nodes = [viewHead('Profile & hero', 'Your name, titles, photo and about text.'), h('div', { class: 'card' }, renderFields(S.data.profile, PROFILE_FIELDS))];
    else if (id === 'settings') nodes = settingsView();
    else if (id === 'media') nodes = mediaView();
    else if (id === 'history') nodes = historyView();
    else if (id === 'backup') nodes = backupView();
    c.replaceChildren.apply(c, nodes);
  }
  function settingsView() {
    var a = S.data.settings.analytics;
    var notes = h('div', { class: 'card' }, h('h2', null, 'Notes'),
      h('p', { class: 'muted' }, 'Publishing also regenerates sitemap.xml, robots.txt, the social preview image, favicon and the meta tags in index.html from these settings.'),
      a && a.enabled && !/^[a-z0-9][a-z0-9-]{0,49}$/.test(a.code || '') ? h('p', { class: 'notice' }, 'Analytics is enabled but the GoatCounter code is missing or invalid, so nothing will be counted.') : null);
    return [viewHead('Appearance & settings', 'Colours, theme, SEO, contact form and analytics.'), h('div', { class: 'card' }, renderFields(S.data.settings, SETTINGS_FIELDS)), notes];
  }

  /* ---------- media ---------- */
  function referencedPaths() {
    var refs = {}, s = JSON.stringify(S.data);
    var re = /"(assets\/uploads\/[^"\\]+)"/g, m;
    while ((m = re.exec(s))) refs[m[1]] = 1;
    // also images referenced inside Markdown
    var re2 = /\((assets\/uploads\/[^)\s"\\]+)/g;
    while ((m = re2.exec(s))) refs[m[1]] = 1;
    return refs;
  }
  function mediaView() {
    var out = h('div');
    var pend = Object.keys(S.pending);
    var pendCard = h('div', { class: 'card' }, h('h2', null, 'Waiting to be published (' + pend.length + ')'),
      pend.length ? h('ul', { class: 'list' }, pend.map(function (p) {
        return h('li', { class: 'row' }, S.pending[p].kind === 'image' ? thumb(p) : h('div', { class: 'thumb' }, 'PDF'), h('div', { class: 'grow' }, h('div', { class: 'title' }, p.split('/').pop()), h('div', { class: 'sub' }, Math.round(S.pending[p].blob.size / 1024) + ' KB')));
      })) : h('p', { class: 'muted' }, 'No new uploads.'));
    var listBox = h('div');
    var cleanCard = h('div', { class: 'card' }, h('h2', null, 'Unused uploads'),
      h('p', { class: 'muted' }, 'Find files in ' + CONFIG.uploadsDir + ' that are no longer used anywhere in your content, and delete them on the next publish. Note: restoring an old version may need images deleted here.'),
      h('button', { class: 'btn', type: 'button', onclick: function () { scanUnused(listBox); } }, 'Scan for unused files'), listBox);
    out.append(pendCard, cleanCard);
    return [viewHead('Media & résumé', 'Images are uploaded when you publish. The résumé is managed in Profile.'), out];
  }
  function scanUnused(box) {
    box.replaceChildren(h('p', { class: 'muted' }, 'Scanning…'));
    gh(contentsPath(CONFIG.uploadsDir.replace(/\/$/, '')) + '?ref=' + encodeURIComponent(S.branch)).then(function (files) {
      var refs = referencedPaths();
      var unused = (Array.isArray(files) ? files : []).filter(function (f) { return f.type === 'file' && f.name !== '.gitkeep' && !refs[f.path]; });
      if (!unused.length) { box.replaceChildren(h('p', { class: 'notice ok' }, 'No unused files found.')); return; }
      var checks = [];
      box.replaceChildren(h('ul', { class: 'list' }, unused.map(function (f) {
        var cb = h('input', { type: 'checkbox', checked: !!S.deletions[f.path], 'aria-label': 'Select ' + f.name }); checks.push([cb, f.path]);
        return h('li', { class: 'row' }, cb, /\.(webp|png|jpe?g|gif)$/i.test(f.name) ? thumb(f.path) : h('div', { class: 'thumb' }, 'file'), h('div', { class: 'grow' }, h('div', { class: 'title' }, f.name), h('div', { class: 'sub' }, Math.round(f.size / 1024) + ' KB')));
      })), h('div', { class: 'inline' },
        h('button', { class: 'btn danger', type: 'button', onclick: function () {
          var n = 0; checks.forEach(function (c) { if (c[0].checked) { S.deletions[c[1]] = true; n++; } else delete S.deletions[c[1]]; });
          changed(); toast(n + ' file(s) will be deleted when you publish.', 'warn');
        } }, 'Mark selected for deletion')));
    }).catch(function (e) { if (e.kind === 'notfound') box.replaceChildren(h('p', { class: 'muted' }, 'The uploads folder does not exist yet.')); else { box.replaceChildren(); handleError(e, 'Scan failed'); } });
  }

  /* ---------- history ---------- */
  function historyView() {
    var box = h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Loading…'));
    gh(repoPath('/commits?path=' + encodeURIComponent(CONFIG.dataPath) + '&sha=' + encodeURIComponent(S.branch) + '&per_page=30')).then(function (commits) {
      box.replaceChildren(h('ul', { class: 'list' }, commits.map(function (c, i) {
        var when = new Date(c.commit.author.date);
        return h('li', { class: 'row' }, h('div', { class: 'grow' },
          h('div', { class: 'title' }, c.commit.message.split('\n')[0]),
          h('div', { class: 'sub' }, when.toLocaleString() + ' · ' + c.sha.slice(0, 7) + (i === 0 ? ' · current' : ''))),
          i === 0 ? null : h('button', { class: 'btn sm', type: 'button', onclick: function () { restore(c); } }, 'Restore'));
      })));
    }).catch(function (e) { box.replaceChildren(h('p', { class: 'notice err' }, e.message || 'Could not load history.')); });
    return [viewHead('Version history', 'Every publish is a commit. Restoring loads that version into the editor; publish to make it live.'), box];
  }
  function restore(c) {
    var go2 = function () {
      getFile(CONFIG.dataPath, c.sha).then(function (f) {
        var d = PF.normalize(JSON.parse(f.text)); ensureIds(d);
        S.data = d; changed(); renderView();
        toast('Loaded version ' + c.sha.slice(0, 7) + '. Review it, then Publish to restore it.', 'ok', 6000);
      }).catch(function (e) { handleError(e, 'Restore failed'); });
    };
    if (isDirty()) confirmBox('Replace unsaved changes?', 'Loading an old version replaces your current unsaved edits.', 'Load version', true).then(function (ok) { if (ok) go2(); });
    else go2();
  }

  /* ---------- backup ---------- */
  function exportBackup(tag) {
    var blob = new Blob([JSON.stringify(S.data, null, 2)], { type: 'application/json' });
    download('portfolio-' + (tag || 'backup') + '-' + stamp() + '.json', blob);
  }
  function backupView() {
    return [viewHead('Backup', 'Download your content as JSON, or import a backup.'),
      h('div', { class: 'card' }, h('h2', null, 'Export'), h('p', { class: 'muted' }, 'Downloads the current editor content (including unpublished edits). Uploaded images are not included — they live in the repository.'),
        h('button', { class: 'btn primary', type: 'button', onclick: function () { exportBackup('backup'); } }, 'Download backup')),
      h('div', { class: 'card' }, h('h2', null, 'Import'), h('p', { class: 'muted' }, 'Loads a backup file into the editor. Nothing goes live until you publish.'),
        h('button', { class: 'btn', type: 'button', onclick: importBackup }, 'Import backup file…'))];
  }
  function importBackup() {
    pickFile('application/json,.json').then(function (file) {
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) { toast('Backup file is too large.', 'err'); return; }
      file.text().then(function (t) {
        var d; try { d = JSON.parse(t); } catch (e) { toast('That file is not valid JSON.', 'err'); return; }
        if (!d || typeof d !== 'object' || !d.profile) { toast('That does not look like a portfolio backup.', 'err'); return; }
        confirmBox('Import backup?', 'This replaces the content in the editor. You can Discard before publishing.', 'Import').then(function (ok) {
          if (!ok) return;
          d = PF.normalize(d); ensureIds(d); S.data = d; changed(); renderView(); toast('Backup imported. Publish to make it live.', 'ok');
        });
      });
    });
  }

  /* ---------- GitHub import ---------- */
  function importRepos() {
    var body = h('div', null, h('p', { class: 'muted' }, 'Loading public repositories…'));
    var asDraft = h('input', { type: 'checkbox', checked: true, id: 'imp-draft' });
    var chosen = [];
    var p = dialog('Import GitHub repositories', body, [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: 'Import selected', value: true, cls: 'primary' }]);
    gh('/users/' + encodeURIComponent(CONFIG.owner) + '/repos?per_page=100&sort=updated&type=owner').then(function (repos) {
      var existing = {}; S.data.projects.forEach(function (x) { if (x.repo) existing[x.repo.toLowerCase().replace(/\/$/, '')] = 1; });
      repos = repos.filter(function (r) { return !r.private && r.name.toLowerCase() !== CONFIG.repo.toLowerCase(); });
      if (!repos.length) { body.replaceChildren(h('p', null, 'No public repositories found.')); return; }
      body.replaceChildren(h('label', { class: 'checkrow', for: 'imp-draft' }, asDraft, 'Import as drafts (hidden until you review them)'),
        h('ul', { class: 'list' }, repos.map(function (r) {
          var done = existing[String(r.html_url).toLowerCase()];
          var cb = h('input', { type: 'checkbox', disabled: !!done, 'aria-label': 'Import ' + r.name });
          chosen.push([cb, r]);
          return h('li', { class: 'row' }, cb, h('div', { class: 'grow' }, h('div', { class: 'title' }, r.name + (r.fork ? ' (fork)' : '')), h('div', { class: 'sub' }, (done ? 'Already imported · ' : '') + (r.language || '—') + ' · ★ ' + r.stargazers_count + (r.description ? ' · ' + r.description : ''))));
        })));
    }).catch(function (e) { body.replaceChildren(h('p', { class: 'notice err' }, e.message)); });
    p.then(function (ok) {
      if (!ok) return;
      var n = 0;
      chosen.forEach(function (c) {
        if (!c[0].checked) return;
        var r = c[1];
        var title = r.name.replace(/[-_]+/g, ' ').replace(/\b\w/g, function (m) { return m.toUpperCase(); });
        S.data.projects.push({ id: uid(), slug: uniqueSlug('projects', r.name), title: title, category: r.language || 'Other', year: String(new Date(r.created_at).getFullYear()),
          summary: r.description || '', description: r.description || '', image: '', tags: [r.language].concat(r.topics || []).filter(Boolean).slice(0, 6),
          repo: PF.safeUrl(r.html_url) || '', demo: PF.safeUrl(r.homepage || '') && /^https?:/.test(r.homepage) ? r.homepage : '', featured: false, hidden: asDraft.checked });
        n++;
      });
      if (n) { changed(); renderView(); toast(n + ' project(s) imported' + (asDraft.checked ? ' as drafts' : '') + '.', 'ok'); }
    });
  }

  /* ===================================================================== validation */
  function validate() {
    var errs = [], d = S.data, p = d.profile, s = d.settings;
    if (!p.name || !p.name.trim()) errs.push(['profile', 'Name is required.']);
    if (p.email && !PF.isEmail(p.email)) errs.push(['profile', 'Public email is not valid.']);
    if (!PF.isHex(s.accentA) || !PF.isHex(s.accentB)) errs.push(['settings', 'Accent colours must be hex values like #c2005a.']);
    if (s.siteUrl && !/^https:\/\/[^\s]+\/$/.test(s.siteUrl)) errs.push(['settings', 'Site URL must start with https:// and end with /.']);
    if (s.formspree && !/^https:\/\/formspree\.io\/f\/[A-Za-z0-9]{4,20}$/.test(s.formspree)) errs.push(['settings', 'Formspree endpoint must look like https://formspree.io/f/abcd1234.']);
    if (s.analytics && s.analytics.enabled && !/^[a-z0-9][a-z0-9-]{0,49}$/.test(s.analytics.code || '')) errs.push(['settings', 'GoatCounter code is required when analytics is enabled (lowercase letters, numbers, dashes).']);
    Object.keys(SCHEMAS).forEach(function (k) {
      var sc = SCHEMAS[k], slugs = {};
      d[k].forEach(function (it) {
        sc.fields.forEach(function (f) {
          var v = it[f.k];
          if (f.req && !it.hidden && !(v && String(v).trim())) errs.push([k, sc.title + ': "' + f.l + '" is required (' + sc.label(it) + ').']);
          if (f.t === 'url' && v && !PF.safeUrl(v)) errs.push([k, sc.title + ': unsafe or invalid link in ' + sc.label(it) + '.']);
        });
        if ('slug' in it || sc.fields.some(function (f) { return f.k === 'slug'; })) {
          if (!it.slug) it.slug = uniqueSlug(k, it.title || 'item');
          it.slug = PF.slugify(it.slug);
          if (slugs[it.slug]) errs.push([k, sc.title + ': duplicate link slug "' + it.slug + '".']);
          slugs[it.slug] = 1;
        }
      });
    });
    return errs;
  }
  function cleanData(d) {
    var c = clone(d);
    Object.keys(SCHEMAS).forEach(function (k) { c[k].forEach(function (it) { if (!it.hidden) delete it.hidden; }); });
    return c;
  }

  /* ===================================================================== generated files */
  function siteUrl() { var u = S.data.settings.siteUrl; return (u && /^https:\/\/[^\s]+\/$/.test(u)) ? u : 'https://' + CONFIG.owner.toLowerCase() + '.github.io/'; }
  function brandKey() { var p = S.data.profile, s = S.data.settings; return JSON.stringify([p.name, p.initials, (p.titles || []).slice(0, 3), s.accentA, s.accentB, siteUrl()]); }
  function initials() { var p = S.data.profile; return (p.initials || String(p.name || '').split(/\s+/).filter(Boolean).map(function (w) { return w[0]; }).join('').slice(0, 2)).toUpperCase().slice(0, 3) || '•'; }
  function metaBlock(version) {
    var p = S.data.profile, s = S.data.settings, url = siteUrl();
    var title = s.siteTitle || p.name || 'Portfolio', desc = s.description || p.tagline || '';
    var L = [
      '<title>' + esc(title) + '</title>',
      '<meta name="description" content="' + esc(desc) + '">',
      '<meta name="author" content="' + esc(p.name || '') + '">',
      '<link rel="canonical" href="' + esc(url) + '">',
      '<meta property="og:type" content="website">',
      '<meta property="og:site_name" content="' + esc(p.name || title) + '">',
      '<meta property="og:title" content="' + esc(title) + '">',
      '<meta property="og:description" content="' + esc(desc) + '">',
      '<meta property="og:url" content="' + esc(url) + '">',
      '<meta property="og:image" content="' + esc(url + 'assets/img/og.png') + '">',
      '<meta property="og:image:width" content="1200">',
      '<meta property="og:image:height" content="630">',
      '<meta property="og:image:alt" content="' + esc((p.name || title) + ' — portfolio') + '">',
      '<meta name="twitter:card" content="summary_large_image">',
      '<meta name="twitter:title" content="' + esc(title) + '">',
      '<meta name="twitter:description" content="' + esc(desc) + '">',
      '<meta name="twitter:image" content="' + esc(url + 'assets/img/og.png') + '">',
      '<link rel="preload" href="data/site.json?v=' + version + '" as="fetch" crossorigin="anonymous">'
    ];
    return '<!-- META:START -->\n' + L.join('\n') + '\n<!-- META:END -->';
  }
  function htmlTag(extra) {
    var s = S.data.settings;
    var th = ['system', 'dark', 'light'].indexOf(s.defaultTheme) !== -1 ? s.defaultTheme : 'system';
    return '<html lang="en"' + (extra || '') + ' data-default-theme="' + th + '" data-accent-a="' + (PF.isHex(s.accentA) ? s.accentA : '#c2005a') + '" data-accent-b="' + (PF.isHex(s.accentB) ? s.accentB : '#8200c8') + '">';
  }
  function patchIndex(html, version) {
    if (html.indexOf('<!-- META:START -->') === -1 || html.indexOf('<!-- META:END -->') === -1) return null;
    return html.replace(/<!-- META:START -->[\s\S]*?<!-- META:END -->/, function () { return metaBlock(version); })
      .replace(/<html\b[^>]*>/, function () { return htmlTag(); });
  }
  function patch404(html) { return /<html\b[^>]*>/.test(html) ? html.replace(/<html\b[^>]*>/, function () { return htmlTag(); }) : null; }
  function sitemap() {
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>' + esc(siteUrl()) + '</loc><lastmod>' + new Date().toISOString().slice(0, 10) + '</lastmod><changefreq>monthly</changefreq><priority>1.0</priority></url>\n</urlset>\n';
  }
  function robots() { return 'User-agent: *\nAllow: /\n\nSitemap: ' + siteUrl() + 'sitemap.xml\n'; }
  function manifest() {
    var p = S.data.profile;
    return JSON.stringify({ name: p.name || 'Portfolio', short_name: initials(), start_url: '/', display: 'standalone', background_color: '#08070f', theme_color: '#08070f',
      icons: [{ src: 'assets/img/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }, { src: 'assets/img/icon-512.png', sizes: '512x512', type: 'image/png' }] }, null, 2) + '\n';
  }
  function faviconSvg() {
    var s = S.data.settings;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="' + s.accentA + '"/><text x="32" y="33" text-anchor="middle" dominant-baseline="central" font-family="system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif" font-size="' + (initials().length > 2 ? 20 : 26) + '" font-weight="800" fill="#fff">' + esc(initials()) + '</text></svg>\n';
  }
  var FONT = 'Bricolage, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  function fontsReady() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all([document.fonts.load('780 100px Bricolage'), document.fonts.load('450 30px Bricolage')]).catch(function () {});
  }
  function setFont(ctx, weight, size, stretch) {
    ctx.font = weight + ' ' + size + 'px ' + FONT;
    if ('fontStretch' in ctx) ctx.fontStretch = stretch || 'normal';
  }
  function canvasBlob(c) { return new Promise(function (r) { c.toBlob(r, 'image/png'); }); }
  function hexRgb(hx) { var n = parseInt(String(hx).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function drawIcon(ctx, x, y, size, radius) {
    ctx.fillStyle = S.data.settings.accentA; ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, size, size, radius); else ctx.rect(x, y, size, size);
    ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    setFont(ctx, 780, Math.round(size * (initials().length > 2 ? 0.36 : 0.46)), 'semi-condensed');
    ctx.fillText(initials(), x + size / 2, y + size / 2 + size * 0.03);
  }
  function iconPng(size, radius) { var c = document.createElement('canvas'); c.width = c.height = size; drawIcon(c.getContext('2d'), 0, 0, size, radius); return canvasBlob(c); }
  function ogPng() {
    var p = S.data.profile, s = S.data.settings, W = 1200, H = 630, BG = [23, 17, 29];
    var c = document.createElement('canvas'); c.width = W; c.height = H; var x = c.getContext('2d');
    x.fillStyle = 'rgb(' + BG.join(',') + ')'; x.fillRect(0, 0, W, H);
    // dotted globe
    var A = hexRgb(s.accentA), B = hexRgb(s.accentB), cx = 930, cy = 315, R = 250, N = 520, gold = Math.PI * (3 - Math.sqrt(5)), t = -0.3;
    for (var i = 0; i < N; i++) {
      var y = 1 - i / (N - 1) * 2, r = Math.sqrt(1 - y * y), th = gold * i, px = Math.cos(th) * r, z = Math.sin(th) * r;
      var y2 = y * Math.cos(t) - z * Math.sin(t), z2 = y * Math.sin(t) + z * Math.cos(t), dep = (z2 + 1) / 2, k = (y + 1) / 2, a = 0.25 + dep * 0.7;
      var col = [0, 1, 2].map(function (j) { return Math.round(BG[j] * (1 - a) + (A[j] * (1 - k) + B[j] * k) * a); });
      x.fillStyle = 'rgb(' + col.join(',') + ')'; x.beginPath(); x.arc(cx + px * R, cy + y2 * R, 1.2 + dep * 2.6, 0, 6.2832); x.fill();
    }
    x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    var words = String(p.name || 'Portfolio').split(/\s+/).filter(Boolean).slice(0, 4);
    var size = words.length > 3 ? 92 : 118, fy;
    setFont(x, 780, size, 'condensed');
    while (size > 48 && words.some(function (w) { return x.measureText(w).width > 560; })) { size -= 4; setFont(x, 780, size, 'condensed'); }
    var lineH = size * 0.9; fy = 95 + size * 0.85;
    x.fillStyle = '#efe9f3';
    words.forEach(function (w) { x.fillText(w, 80, fy); fy += lineH; });
    var sub = (p.titles || []).filter(Boolean).slice(0, 3).join(', ') || p.tagline || '';
    var ss = 32; setFont(x, 450, ss);
    while (ss > 18 && x.measureText(sub).width > 600) { ss -= 1; setFont(x, 450, ss); }
    x.fillStyle = '#b0a6bb'; x.fillText(sub, 80, fy + 20);
    setFont(x, 500, 26); x.fillStyle = '#f07aae'; x.fillText(siteUrl().replace(/^https:\/\//, '').replace(/\/$/, ''), 80, 560);
    return canvasBlob(c);
  }
  function blobB64(blob) { return blob.arrayBuffer().then(function (b) { return bytesToB64(new Uint8Array(b)); }); }

  /* ===================================================================== publish */
  var publishing = false;
  function publish() {
    if (publishing || !S.data) return;
    var errs = validate();
    if (errs.length) {
      dialog('Please fix these first', h('ul', null, errs.map(function (e) { return h('li', null, e[1]); })), [{ label: 'Go to first issue', value: errs[0][0], cls: 'primary' }]).then(function (v) { if (v) go(v); });
      return;
    }
    if (!isDirty()) { toast('Nothing to publish — everything is up to date.'); return; }
    publishing = true; S.busy = true; markDirty();
    var data = cleanData(S.data);
    var brand = brandKey(), brandChanged = (data.meta && data.meta.brandHash) !== shortHash(brand);
    data.meta = data.meta || {}; data.meta.brandHash = shortHash(brand);
    var json = JSON.stringify(data, null, 2) + '\n';
    var version = shortHash(json);
    var head, baseTree, tree = [];
    getFile(CONFIG.dataPath).then(function (cur) {
      if (cur.sha !== S.sha) throw new GhError('conflict', 'The content was changed elsewhere (another tab, device or commit) since you loaded it.');
      return gh(repoPath('/git/ref/heads/' + encodeURIComponent(S.branch)));
    }).then(function (ref) {
      head = ref.object.sha;
      return gh(repoPath('/git/commits/' + head));
    }).then(function (commit) {
      baseTree = commit.tree.sha;
      tree.push({ path: CONFIG.dataPath, mode: '100644', type: 'blob', content: json });
      tree.push({ path: 'sitemap.xml', mode: '100644', type: 'blob', content: sitemap() });
      tree.push({ path: 'robots.txt', mode: '100644', type: 'blob', content: robots() });
      tree.push({ path: 'site.webmanifest', mode: '100644', type: 'blob', content: manifest() });
      return Promise.all([getFile('index.html', head).catch(function () { return null; }), getFile('404.html', head).catch(function () { return null; })]);
    }).then(function (files) {
      var idx = files[0] && patchIndex(files[0].text, version);
      if (idx) tree.push({ path: 'index.html', mode: '100644', type: 'blob', content: idx });
      else toast('index.html meta markers not found — meta tags were not updated.', 'warn', 8000);
      var nf = files[1] && patch404(files[1].text);
      if (nf) tree.push({ path: '404.html', mode: '100644', type: 'blob', content: nf });
      var binaries = [];
      if (brandChanged) {
        tree.push({ path: CONFIG.imgDir + 'favicon.svg', mode: '100644', type: 'blob', content: faviconSvg() });
        var ready = fontsReady();
        binaries.push([CONFIG.imgDir + 'og.png', ready.then(ogPng)], [CONFIG.imgDir + 'apple-touch-icon.png', ready.then(function () { return iconPng(180, 0); })], [CONFIG.imgDir + 'icon-512.png', ready.then(function () { return iconPng(512, 112); })], [CONFIG.imgDir + 'favicon-32.png', ready.then(function () { return iconPng(32, 7); })]);
      }
      var refs = referencedPaths();
      Object.keys(S.pending).forEach(function (p) { if (refs[p]) binaries.push([p, Promise.resolve(S.pending[p].blob)]); });
      // upload binary blobs sequentially (gentler on rate limits)
      return binaries.reduce(function (chain, b) {
        return chain.then(function () { return b[1]; }).then(function (blob) { return blobB64(blob); })
          .then(function (b64) { return gh(repoPath('/git/blobs'), { method: 'POST', body: { content: b64, encoding: 'base64' } }); })
          .then(function (res) { tree.push({ path: b[0], mode: '100644', type: 'blob', sha: res.sha }); });
      }, Promise.resolve());
    }).then(function () {
      var refs = referencedPaths();
      Object.keys(S.deletions).forEach(function (p) { if (!refs[p] && p.indexOf(CONFIG.uploadsDir) === 0) tree.push({ path: p, mode: '100644', type: 'blob', sha: null }); });
      return gh(repoPath('/git/trees'), { method: 'POST', body: { base_tree: baseTree, tree: tree } });
    }).then(function (t) {
      var summary = [];
      if (Object.keys(S.pending).length) summary.push(Object.keys(S.pending).length + ' upload(s)');
      if (Object.keys(S.deletions).length) summary.push(Object.keys(S.deletions).length + ' deletion(s)');
      return gh(repoPath('/git/commits'), { method: 'POST', body: { message: 'Update portfolio content via admin' + (summary.length ? ' (' + summary.join(', ') + ')' : ''), tree: t.sha, parents: [head] } });
    }).then(function (c) {
      return gh(repoPath('/git/refs/heads/' + encodeURIComponent(S.branch)), { method: 'PATCH', body: { sha: c.sha, force: false } });
    }).then(function () { return gitBlobSha(json); }).then(function (sha) {
      S.sha = sha;
      S.data.meta = data.meta;
      S.savedJSON = JSON.stringify(S.data);
      revokePending(); S.deletions = {};
      toast('Published! GitHub Pages usually updates within a minute.', 'ok', 6000);
      if (S.view === 'media') renderView();
    }).catch(function (e) {
      if (e && e.kind === 'conflict') {
        dialog('Edit conflict', 'Someone (or another tab) changed the site after you loaded it. Download a backup of your edits, then reload the latest version and re-apply them.',
          [{ label: 'Download backup', value: 'backup', cls: 'ghost' }, { label: 'Reload latest (discard mine)', value: 'reload', cls: 'danger' }, { label: 'Close', value: false, cls: 'primary' }]).then(function (v) {
          if (v === 'backup') exportBackup('conflict');
          if (v === 'reload') loadData().then(function () { renderView(); toast('Reloaded the latest version.'); }).catch(function (er) { handleError(er, 'Reload failed'); });
        });
      } else handleError(e, 'Publish failed');
    }).then(function () { publishing = false; S.busy = false; markDirty(); });
  }

  function discard() {
    if (!isDirty()) return;
    confirmBox('Discard changes?', 'This reloads the published content from GitHub and throws away all unpublished edits and uploads.', 'Discard', true).then(function (ok) {
      if (!ok) return;
      S.busy = true; markDirty();
      loadData().then(function () { renderView(); toast('Changes discarded.'); }).catch(function (e) { handleError(e, 'Reload failed'); }).then(function () { S.busy = false; markDirty(); });
    });
  }

  /* ===================================================================== preview */
  var frame = $('previewFrame'), previewTimer = null;
  function openPreview() {
    $('preview').hidden = false; $('app').classList.add('with-preview'); $('previewBtn').setAttribute('aria-pressed', 'true');
    if (!frame.getAttribute('src')) { S.previewReady = false; frame.setAttribute('src', new URL('index.html?preview=1', SITE_ROOT).href); }
    else sendPreview();
  }
  function closePreview() { $('preview').hidden = true; $('app').classList.remove('with-preview'); $('previewBtn').setAttribute('aria-pressed', 'false'); }
  function schedulePreview() { if ($('preview').hidden || !S.previewReady) return; clearTimeout(previewTimer); previewTimer = setTimeout(sendPreview, 250); }
  function sendPreview() {
    if (!S.previewReady || !frame.contentWindow || !S.data) return;
    var images = {}; Object.keys(S.pending).forEach(function (p) { images[p] = S.pending[p].url; });
    frame.contentWindow.postMessage({ type: 'pf-preview', data: cleanData(S.data), images: images }, location.origin);
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin || e.source !== frame.contentWindow) return;
    if (e.data && e.data.type === 'pf-preview-ready') { S.previewReady = true; sendPreview(); }
  });
  $('previewBtn').addEventListener('click', function () { if ($('preview').hidden) openPreview(); else closePreview(); });
  $('previewClose').addEventListener('click', closePreview);
  document.querySelectorAll('.seg button').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.seg button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      $('preview').classList.toggle('mobile', b.dataset.w === 'mobile');
    });
  });

  /* ===================================================================== chrome, idle, keys */
  function setMenu(open) {
    $('side').classList.toggle('open', open); $('scrim').hidden = !open;
    $('menuBtn').setAttribute('aria-expanded', String(open));
  }
  $('menuBtn').addEventListener('click', function () { setMenu(!$('side').classList.contains('open')); });
  $('scrim').addEventListener('click', function () { setMenu(false); });
  $('publishBtn').addEventListener('click', publish);
  $('discardBtn').addEventListener('click', discard);
  $('logoutBtn').addEventListener('click', function () {
    if (isDirty()) confirmBox('Sign out?', 'You have unpublished changes. A backup file will be downloaded before signing out.', 'Sign out', true).then(function (ok) { if (ok) logout('manual'); });
    else logout('manual');
  });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); if (S.data) publish(); }
    if (e.key === 'Escape' && $('side').classList.contains('open')) setMenu(false);
  });
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'input'].forEach(function (ev) {
    document.addEventListener(ev, function () { S.lastActivity = Date.now(); S.idleWarned = false; }, { passive: true, capture: true });
  });
  setInterval(function () {
    if (!S.token) return;
    var idle = Date.now() - S.lastActivity, limit = CONFIG.idleMinutes * 60e3;
    if (idle > limit) logout('idle');
    else if (idle > limit - 60e3 && !S.idleWarned) { S.idleWarned = true; toast('You will be signed out in 1 minute due to inactivity.', 'warn', 10000); }
  }, 15000);

  function startApp() {
    S.lastActivity = Date.now(); allowLeave = false;
    if (!document.getElementById('mobileBar')) {
      document.getElementById('app').append(h('div', { class: 'mobile-bar', id: 'mobileBar' }, h('span', { class: 'status', id: 'mStatus' }, ''), h('span', { class: 'inline' }, h('button', { class: 'btn sm ghost', type: 'button', onclick: discard }, 'Discard'), h('button', { class: 'btn sm ghost', type: 'button', onclick: function () { $('logoutBtn').click(); } }, 'Sign out'))));
    }
    buildSide(); markDirty(); go(S.view || 'profile');
    if (S.tokenExpiry) {
      var days = (new Date(S.tokenExpiry.replace(' UTC', 'Z').replace(' ', 'T')) - Date.now()) / 864e5;
      if (isFinite(days) && days < 7) toast('Your token expires in ' + Math.max(0, Math.ceil(days)) + ' day(s). Create a new one soon.', 'warn', 9000);
    }
  }

  /* ===================================================================== boot */
  var saved = null;
  try { saved = sessionStorage.getItem(TOKEN_KEY); } catch (e) { saved = null; }
  if (saved && /^github_pat_[A-Za-z0-9_]{30,255}$/.test(saved)) { $('login').hidden = false; $('remember').checked = true; signIn(saved, true); }
  else showLogin();
})();
