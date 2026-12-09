/*!
 * shared.js — safe helpers used by both the public site and the admin panel.
 * Rules: never use innerHTML with user content; every href/src passes a sanitizer.
 */
(function (g) {
  'use strict';
  var PF = {};

  /* ---------- URL safety ---------- */
  // Allows: http(s) absolute URLs, mailto:, and relative paths/anchors.
  // Blocks: javascript:, data:, vbscript:, //host, /\host, backslashes, control chars, credentials.
  PF.safeUrl = function (url, opts) {
    opts = opts || {};
    if (typeof url !== 'string') return '';
    var u = url.trim();
    if (!u || u.length > 2048) return '';
    if (/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/.test(u)) return '';
    if (u.indexOf('\\') !== -1) return '';
    if (/^https?:\/\//i.test(u)) {
      try {
        var p = new URL(u);
        if ((p.protocol !== 'http:' && p.protocol !== 'https:') || p.username || p.password || !p.hostname) return '';
        return p.href;
      } catch (e) { return ''; }
    }
    if (/^mailto:/i.test(u)) {
      if (opts.noMailto) return '';
      return /^mailto:[^\s<>"'`]+$/i.test(u) ? u : '';
    }
    if (/^\/\//.test(u)) return '';
    var colon = u.indexOf(':');
    var sep = u.search(/[\/?#]/);
    if (colon !== -1 && (sep === -1 || colon < sep)) return ''; // any other scheme
    return u;
  };

  // Images: only same-site relative paths (CSP img-src 'self'), plus preview blob URLs.
  PF.previewImages = null; // { path: blobUrl } set by the site in preview mode
  PF.safeImg = function (src) {
    if (typeof src !== 'string') return '';
    var s = src.trim();
    if (!s) return '';
    if (PF.previewImages && Object.prototype.hasOwnProperty.call(PF.previewImages, s)) return PF.previewImages[s];
    if (s.indexOf('blob:' + location.origin + '/') === 0) return s;
    if (!/^[A-Za-z0-9._\-\/]+$/.test(s) || /^\/\//.test(s) || s.indexOf('..') !== -1) return '';
    return s;
  };

  PF.isEmail = function (e) { return typeof e === 'string' && /^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]+$/.test(e.trim()); };
  PF.isHex = function (c) { return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c); };
  PF.isExternal = function (href) { return /^https?:\/\//i.test(href) && href.indexOf(location.origin + '/') !== 0; };

  /* ---------- DOM builder (no innerHTML) ---------- */
  PF.h = function (tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'dataset') { for (var d in v) el.dataset[d] = v[d]; }
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'href') { var href = PF.safeUrl(String(v)); if (href) el.setAttribute('href', href); }
        else if (k === 'src') { var src = PF.safeImg(String(v)); if (src) el.setAttribute('src', src); }
        else if (k === 'style') { /* forbidden by CSP: ignore */ }
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  };
  function append(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(el, x); }); return; }
    el.append(c instanceof Node ? c : String(c));
  }

  // replaceChildren that skips null/false (native replaceChildren would print "null")
  PF.fill = function (el) { el.replaceChildren(); for (var i = 1; i < arguments.length; i++) append(el, arguments[i]); return el; };

  // Adds target/rel to external links
  PF.link = function (href, attrs) {
    attrs = attrs || {};
    attrs.href = href;
    var safe = PF.safeUrl(href || '');
    if (safe && PF.isExternal(safe)) { attrs.target = '_blank'; attrs.rel = 'noopener noreferrer'; }
    var args = [ 'a', attrs ].concat(Array.prototype.slice.call(arguments, 2));
    return PF.h.apply(null, args);
  };

  /* ---------- Icons (trusted, fixed set) ---------- */
  var I = {
    mobile: ['M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M11 18h2'],
    web: ['M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z', 'M2 12h20', 'M12 2c2.8 3 4.2 6.3 4.2 10S14.8 19 12 22c-2.8-3-4.2-6.3-4.2-10S9.2 5 12 2z'],
    shield: ['M12 2l8 3v6c0 5-3.4 9.2-8 11-4.6-1.8-8-6-8-11V5l8-3z', 'M9 12l2 2 4-4'],
    code: ['M8 6l-6 6 6 6', 'M16 6l6 6-6 6'],
    terminal: ['M3 4h18v16H3z', 'M7 9l3 3-3 3', 'M12 15h5'],
    lock: ['M5 11h14v10H5z', 'M8 11V7a4 4 0 0 1 8 0v4'],
    bug: ['M9 7a3 3 0 0 1 6 0', 'M7 9h10v5a5 5 0 0 1-10 0z', 'M12 9v10', 'M3 13h4', 'M17 13h4', 'M4 7l3 2', 'M20 7l-3 2', 'M4 19l3-2', 'M20 19l-3-2'],
    cloud: ['M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8z'],
    database: ['M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z', 'M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6', 'M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'],
    cpu: ['M7 7h10v10H7z', 'M10 10h4v4h-4z', 'M9 2v3', 'M15 2v3', 'M9 19v3', 'M15 19v3', 'M2 9h3', 'M2 15h3', 'M19 9h3', 'M19 15h3'],
    layers: ['M12 2l10 5-10 5L2 7z', 'M2 12l10 5 10-5', 'M2 17l10 5 10-5'],
    zap: ['M13 2L3 14h8l-1 8 10-12h-8z'],
    flag: ['M4 22V4', 'M4 4h12l-2 4 2 4H4'],
    git: ['M6 3v12', 'M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M18 9a9 9 0 0 1-9 9'],
    briefcase: ['M3 7h18v13H3z', 'M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2', 'M3 13h18'],
    at: ['M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z', 'M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1'],
    camera: ['M3 7h4l2-3h6l2 3h4v13H3z', 'M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
    play: ['M3 5h18v14H3z', 'M10 9l5 3-5 3z'],
    chat: ['M21 12a8 8 0 0 1-12 7l-5 1 1-4.5A8 8 0 1 1 21 12z'],
    mail: ['M3 5h18v14H3z', 'M3 7l9 6 9-6'],
    link: ['M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1', 'M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1'],
    external: ['M14 3h7v7', 'M10 14L21 3', 'M21 14v7H3V3h7'],
    download: ['M12 3v12', 'M7 10l5 5 5-5', 'M5 21h14'],
    sun: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 2v2', 'M12 20v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M2 12h2', 'M20 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4'],
    moon: ['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'],
    menu: ['M3 6h18', 'M3 12h18', 'M3 18h18'],
    close: ['M6 6l12 12', 'M18 6L6 18'],
    arrowRight: ['M5 12h14', 'M13 6l6 6-6 6'],
    arrowUp: ['M12 19V5', 'M6 11l6-6 6 6'],
    award: ['M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12z', 'M8.5 14L7 22l5-3 5 3-1.5-8'],
    education: ['M2 9l10-5 10 5-10 5z', 'M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5'],
    star: ['M12 2l3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5 1.2-7-5-5 7-1z'],
    pen: ['M4 20h4L20 8l-4-4L4 16z', 'M14 6l4 4'],
    pin: ['M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z', 'M12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
    calendar: ['M3 5h18v16H3z', 'M3 10h18', 'M8 3v4', 'M16 3v4'],
    send: ['M22 2L11 13', 'M22 2l-7 20-4-9-9-4z'],
    user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21a8 8 0 0 1 16 0'],
    copy: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
    check: ['M4 12l5 5L20 6'],
    sparkle: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z', 'M19 17l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z']
  };
  PF.ICON_NAMES = Object.keys(I);
  PF.iconPaths = function (name) { return (I[name] || I.sparkle).slice(); };
  PF.icon = function (name, cls) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '24');
    svg.setAttribute('height', '24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('class', 'icon' + (cls ? ' ' + cls : ''));
    (I[name] || I.sparkle).forEach(function (d) {
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  };
  PF.guessIcon = function (url) {
    var u = String(url || '').toLowerCase();
    if (u.indexOf('mailto:') === 0) return 'mail';
    if (u.indexOf('github.com') !== -1 || u.indexOf('gitlab') !== -1) return 'git';
    if (u.indexOf('linkedin.com') !== -1) return 'briefcase';
    if (u.indexOf('x.com') !== -1 || u.indexOf('twitter.com') !== -1) return 'at';
    if (u.indexOf('instagram.com') !== -1) return 'camera';
    if (u.indexOf('youtube.com') !== -1) return 'play';
    if (u.indexOf('medium.com') !== -1 || u.indexOf('dev.to') !== -1 || u.indexOf('hashnode') !== -1) return 'pen';
    if (u.indexOf('wa.me') !== -1 || u.indexOf('t.me') !== -1) return 'chat';
    if (u.indexOf('hackthebox') !== -1 || u.indexOf('tryhackme') !== -1) return 'flag';
    return 'link';
  };

  /* ---------- Text helpers ---------- */
  PF.slugify = function (s) {
    return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';
  };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  PF.fmtDate = function (s) {
    if (!s) return '';
    var m = String(s).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
    if (!m) return String(s);
    var mo = +m[2];
    if (mo < 1 || mo > 12) return m[1];
    return (m[3] ? +m[3] + ' ' : '') + MONTHS[mo - 1] + ' ' + m[1];
  };

  /* ---------- Safe Markdown → DOM ---------- */
  // Supports: headings, paragraphs, bold, italic, strike, inline code, fenced code,
  // lists, blockquotes, hr, links (safe URLs only), images (same-site only).
  PF.md = function (src) {
    var h = PF.h;
    var frag = document.createDocumentFragment();
    var lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    var i = 0, m;
    var isBlockStart = function (l) {
      return /^```/.test(l) || /^#{1,6}\s/.test(l) || /^\s*>/.test(l) || /^\s*([-*+]|\d+[.)])\s+/.test(l) || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l);
    };
    while (i < lines.length) {
      var line = lines[i];
      if (/^\s*$/.test(line)) { i++; continue; }
      if ((m = line.match(/^```\s*([A-Za-z0-9_+-]*)\s*$/))) {
        var buf = []; i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
        i++;
        frag.append(h('pre', null, h('code', m[1] ? { class: 'lang-' + m[1] } : null, buf.join('\n'))));
        continue;
      }
      if ((m = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) {
        var hd = h('h' + Math.min(6, m[1].length + 2));
        inline(m[2], hd); frag.append(hd); i++; continue;
      }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { frag.append(h('hr')); i++; continue; }
      if (/^\s*>/.test(line)) {
        var q = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
        var bq = h('blockquote'); bq.append(PF.md(q.join('\n'))); frag.append(bq); continue;
      }
      if ((m = line.match(/^\s*([-*+]|\d+[.)])\s+/))) {
        var ordered = /\d/.test(m[1]);
        var list = h(ordered ? 'ol' : 'ul');
        var itemRe = ordered ? /^\s*\d+[.)]\s+(.*)$/ : /^\s*[-*+]\s+(.*)$/;
        while (i < lines.length) {
          var im = lines[i].match(itemRe);
          if (!im) break;
          var text = im[1]; i++;
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !itemRe.test(lines[i])) { text += ' ' + lines[i].trim(); i++; }
          var li = h('li'); inline(text, li); list.append(li);
        }
        frag.append(list); continue;
      }
      var para = [];
      while (i < lines.length && !/^\s*$/.test(lines[i]) && !(para.length && isBlockStart(lines[i]))) { para.push(lines[i]); i++; }
      var p = h('p');
      para.forEach(function (l, idx) {
        var br = / {2,}$/.test(l) || /\\$/.test(l);
        inline(l.replace(/\\$/, '').trim(), p);
        if (idx < para.length - 1) p.append(br ? h('br') : ' ');
      });
      frag.append(p);
    }
    return frag;
  };
  var INLINE = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)|\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|\*([^*\s](?:[^*]*?[^*\s])?)\*|\b_([^_\s](?:[^_]*?[^_\s])?)_\b|~~([\s\S]+?)~~|<(https?:\/\/[^>\s]+)>/g;
  function inline(text, parent) {
    var h = PF.h, re = new RegExp(INLINE.source, 'g'), last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) parent.append(text.slice(last, m.index));
      if (m[1] !== undefined) parent.append(h('code', null, m[2]));
      else if (m[4] !== undefined) {
        var src = PF.safeImg(m[4]);
        if (src) parent.append(h('img', { src: src, alt: m[3] || '', title: m[5] || null, loading: 'lazy', decoding: 'async' }));
        else parent.append(m[3] || '');
      } else if (m[7] !== undefined) {
        if (PF.safeUrl(m[7])) { var a = PF.link(m[7], { title: m[8] || null }); inline(m[6], a); parent.append(a); }
        else inline(m[6], parent);
      } else if (m[9] !== undefined || m[10] !== undefined) { var s = h('strong'); inline(m[9] !== undefined ? m[9] : m[10], s); parent.append(s); }
      else if (m[11] !== undefined || m[12] !== undefined) { var e = h('em'); inline(m[11] !== undefined ? m[11] : m[12], e); parent.append(e); }
      else if (m[13] !== undefined) { var d = h('del'); inline(m[13], d); parent.append(d); }
      else if (m[14] !== undefined) { if (PF.safeUrl(m[14])) parent.append(PF.link(m[14], null, m[14])); else parent.append(m[14]); }
      last = re.lastIndex;
    }
    if (last < text.length) parent.append(text.slice(last));
  }
  PF.mdText = function (src) { // plain-text excerpt
    return String(src || '').replace(/```[\s\S]*?```/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[#>*_`~]+/g, '').replace(/\s+/g, ' ').trim();
  };

  /* ---------- Data normalisation ---------- */
  PF.normalize = function (d) {
    d = (d && typeof d === 'object' && !Array.isArray(d)) ? d : {};
    var obj = function (x) { return (x && typeof x === 'object' && !Array.isArray(x)) ? x : {}; };
    var arr = function (x) { return Array.isArray(x) ? x.filter(function (y) { return y && typeof y === 'object'; }) : []; };
    d.profile = obj(d.profile);
    d.settings = obj(d.settings);
    d.settings.analytics = obj(d.settings.analytics);
    ['socials', 'stats', 'expertise', 'skills', 'projects', 'experience', 'certifications', 'writeups'].forEach(function (k) { d[k] = arr(d[k]); });
    if (!Array.isArray(d.profile.titles)) d.profile.titles = [];
    return d;
  };
  PF.visible = function (list) { return (list || []).filter(function (x) { return x && !x.hidden; }); };

  g.PF = PF;
})(window);
