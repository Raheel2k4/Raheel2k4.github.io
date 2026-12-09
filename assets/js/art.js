/*!
 * art.js — generative visuals (CSP-safe: canvas, SVG via createElementNS, CSSOM only).
 * Topographic contours, film grain, per-project cover art, section plates and
 * line illustrations for the "What I do" panels.
 */
(function (g) {
  'use strict';
  var ART = {};
  var NS = 'http://www.w3.org/2000/svg';
  var root = document.documentElement;

  /* ---------------------------------------------------------------- seeded noise */
  function hashSeed(str) { var h = 2166136261; str = String(str); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function makeNoise(seed) {
    var r = rng(seed), p = new Uint8Array(512), gx = new Float32Array(256), gy = new Float32Array(256), i;
    for (i = 0; i < 256; i++) { p[i] = i; var a = r() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
    for (i = 255; i > 0; i--) { var j = Math.floor(r() * (i + 1)), t = p[i]; p[i] = p[j]; p[j] = t; }
    for (i = 0; i < 256; i++) p[i + 256] = p[i];
    function grad(h, x, y) { return gx[h] * x + gy[h] * y; }
    function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    return function (x, y) {
      var X = Math.floor(x) & 255, Y = Math.floor(y) & 255; x -= Math.floor(x); y -= Math.floor(y);
      var u = fade(x), v = fade(y);
      var aa = p[p[X] + Y], ab = p[p[X] + Y + 1], ba = p[p[X + 1] + Y], bb = p[p[X + 1] + Y + 1];
      var l1 = grad(aa, x, y) + u * (grad(ba, x - 1, y) - grad(aa, x, y));
      var l2 = grad(ab, x, y - 1) + u * (grad(bb, x - 1, y - 1) - grad(ab, x, y - 1));
      return l1 + v * (l2 - l1);
    };
  }
  ART.hashSeed = hashSeed;

  function cssColor(name, fallback) { var v = g.getComputedStyle(root).getPropertyValue(name).trim(); return v || fallback; }
  function hexRgb(hex) { var m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim()); if (!m) return null; var n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function isLight() { return root.getAttribute('data-theme') === 'light'; }

  /* ---------------------------------------------------------------- contours (marching squares) */
  // ctx in CSS pixels. opts: seed, scale, step (level gap), cell, color [r,g,b], alpha, t (time), major (every nth level)
  function contours(ctx, w, h, o) {
    var n = o._noise || (o._noise = makeNoise(o.seed || 1));
    var cell = o.cell || 9, cols = Math.ceil(w / cell) + 1, rows = Math.ceil(h / cell) + 1;
    var sc = o.scale || 0.004, t = o.t || 0, vals = new Float32Array(cols * rows), x, y;
    for (y = 0; y < rows; y++) for (x = 0; x < cols; x++) {
      var px = x * cell * sc, py = y * cell * sc;
      vals[y * cols + x] = n(px + t, py - t * 0.6) * 0.65 + n(px * 2.03 - t, py * 2.03 + 3.1) * 0.25 + n(px * 4.1 + 7.7, py * 4.1) * 0.1;
    }
    var step = o.step || 0.07, major = o.major || 5, c = o.color;
    var kmin = o.kmin != null ? o.kmin : -12, kmax = o.kmax != null ? o.kmax : 12;
    for (var k = kmin; k <= kmax; k++) {
      var L = k * step, isMajor = (k % major === 0);
      ctx.beginPath();
      for (y = 0; y < rows - 1; y++) for (x = 0; x < cols - 1; x++) {
        var a = vals[y * cols + x], b = vals[y * cols + x + 1], cc = vals[(y + 1) * cols + x + 1], d = vals[(y + 1) * cols + x];
        var idx = (a > L ? 8 : 0) | (b > L ? 4 : 0) | (cc > L ? 2 : 0) | (d > L ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        var x0 = x * cell, y0 = y * cell;
        var top = [x0 + cell * (L - a) / (b - a), y0], right = [x0 + cell, y0 + cell * (L - b) / (cc - b)];
        var bottom = [x0 + cell * (L - d) / (cc - d), y0 + cell], left = [x0, y0 + cell * (L - a) / (d - a)];
        var segs;
        switch (idx) {
          case 1: case 14: segs = [left, bottom]; break;
          case 2: case 13: segs = [bottom, right]; break;
          case 3: case 12: segs = [left, right]; break;
          case 4: case 11: segs = [top, right]; break;
          case 5: segs = [left, top, bottom, right]; break;
          case 6: case 9: segs = [top, bottom]; break;
          case 7: case 8: segs = [left, top]; break;
          case 10: segs = [left, bottom, top, right]; break;
        }
        for (var s = 0; s < segs.length; s += 2) { ctx.moveTo(segs[s][0], segs[s][1]); ctx.lineTo(segs[s + 1][0], segs[s + 1][1]); }
      }
      ctx.strokeStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + Math.min(1, isMajor ? o.alpha * 1.9 : o.alpha) + ')';
      ctx.lineWidth = o.width || (isMajor ? 1.2 : 0.8);
      ctx.stroke();
    }
  }

  // Full-bleed animated topographic background inside a host element.
  ART.topo = function (host, seed, animate) {
    if (!host) return null;
    var cv = document.createElement('canvas'); cv.className = 'topo'; cv.setAttribute('aria-hidden', 'true');
    host.prepend(cv);
    var ctx = cv.getContext('2d'), W = 0, H = 0, dpr = 1, opts = { seed: seed, scale: 0.0032, step: 0.06, cell: 10, major: 5 };
    var t0 = 0, raf = 0, last = 0, visible = true, alive = true;
    var reduce = g.matchMedia('(prefers-reduced-motion: reduce)');
    function colour() {
      var a = hexRgb(cssColor('--accent-a', '#c2005a')) || [194, 0, 90];
      opts.color = isLight() ? a : a.map(function (v) { return Math.round(v + (255 - v) * 0.35); });
      opts.alpha = isLight() ? 0.1 : 0.085;
    }
    function size() { var r = host.getBoundingClientRect(); dpr = Math.min(1.5, g.devicePixelRatio || 1); W = Math.max(1, r.width); H = Math.max(1, r.height); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); draw(); }
    function draw() { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); opts.t = t0; contours(ctx, W, H, opts); }
    function loop(t) {
      raf = 0; if (!alive || !host.isConnected) return;
      if (t - last > 66) { t0 += 0.0022; last = t; draw(); }  // ~15 fps is plenty for a slow drift
      if (visible && !document.hidden) raf = g.requestAnimationFrame(loop);
    }
    function start() { if (animate && !reduce.matches && !raf && visible) raf = g.requestAnimationFrame(loop); }
    colour(); size();
    if ('ResizeObserver' in g) new ResizeObserver(size).observe(host);
    if ('IntersectionObserver' in g) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; if (visible) start(); }).observe(host);
    new MutationObserver(function () { colour(); draw(); }).observe(root, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    document.addEventListener('visibilitychange', start);
    start();
    return { stop: function () { alive = false; } };
  };

  /* ---------------------------------------------------------------- film grain */
  ART.grain = function () {
    var c = document.createElement('canvas'); c.width = c.height = 160;
    var x = c.getContext('2d'), img = x.createImageData(160, 160), r = rng(7);
    for (var i = 0; i < img.data.length; i += 4) { var v = Math.floor(r() * 255); img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    x.putImageData(img, 0, 0);
    c.toBlob(function (b) { if (b) root.style.setProperty('--grain', 'url("' + URL.createObjectURL(b) + '")'); });
  };

  /* ---------------------------------------------------------------- project cover art */
  // Unique cover per project: contours seeded by slug + category glyph + crop marks.
  ART.cover = function (canvas, seedStr, iconName) {
    var host = canvas.parentNode;
    function draw() {
      var r = host.getBoundingClientRect(), dpr = Math.min(2, g.devicePixelRatio || 1);
      var W = Math.max(1, r.width), H = Math.max(1, r.height);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      var x = canvas.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
      var seed = hashSeed(seedStr), rr = rng(seed);
      var A = hexRgb(cssColor('--accent-a', '#c2005a')) || [194, 0, 90], B = hexRgb(cssColor('--accent-b', '#8200c8')) || [130, 0, 200];
      var light = isLight();
      // fine grid, then contours, then one highlighted contour as the focal line
      x.strokeStyle = light ? 'rgba(28,20,34,.06)' : 'rgba(239,233,243,.05)'; x.lineWidth = 1;
      for (var gx = 0; gx < W; gx += 24) { x.beginPath(); x.moveTo(gx + .5, 0); x.lineTo(gx + .5, H); x.stroke(); }
      for (var gy = 0; gy < H; gy += 24) { x.beginPath(); x.moveTo(0, gy + .5); x.lineTo(W, gy + .5); x.stroke(); }
      var lc = light ? A : A.map(function (v) { return Math.round(v + (255 - v) * 0.4); });
      var sc = 0.006 + rr() * 0.004;
      contours(x, W, H, { seed: seed, scale: sc, step: 0.065, cell: 7, major: 4, color: lc, alpha: light ? 0.2 : 0.17 });
      var hl = { seed: seed, scale: sc, step: 0.065 * 2, kmin: 1, kmax: 1, cell: 7, major: 99, width: 1.6, color: light ? B : B.map(function (v) { return Math.round(v + (255 - v) * 0.45); }), alpha: 0.85 };
      contours(x, W, H, hl);
      // category glyph, large and outlined
      var paths = (g.PF && g.PF.iconPaths(iconName)) || [];
      var s = Math.min(W, H) * 0.34, ox = W * 0.08, oy = H - s - H * 0.1;
      x.save(); x.translate(ox, oy); x.scale(s / 24, s / 24);
      x.lineWidth = 1.1; x.lineCap = 'round'; x.lineJoin = 'round';
      x.strokeStyle = light ? 'rgba(28,20,34,.75)' : 'rgba(239,233,243,.8)';
      paths.forEach(function (d) { try { x.stroke(new Path2D(d)); } catch (e) { /* old browsers */ } });
      x.restore();
      // crop marks
      x.strokeStyle = light ? 'rgba(28,20,34,.35)' : 'rgba(239,233,243,.3)'; x.lineWidth = 1;
      var m = 14, l = 12;
      [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]].forEach(function (p) {
        x.beginPath(); x.moveTo(p[0], p[1] + l * p[3]); x.lineTo(p[0], p[1]); x.lineTo(p[0] + l * p[2], p[1]); x.stroke();
      });
    }
    draw();
    if ('ResizeObserver' in g) new ResizeObserver(draw).observe(host);
    new MutationObserver(draw).observe(root, { attributes: true, attributeFilter: ['data-theme', 'style'] });
  };

  /* ---------------------------------------------------------------- SVG helpers */
  function svg(viewBox, cls) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', viewBox); s.setAttribute('class', cls || ''); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    return s;
  }
  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (/^(path|line|rect|circle|polyline|ellipse)$/.test(tag) && !('pathLength' in attrs)) e.setAttribute('pathLength', '1');
    if (parent) parent.appendChild(e);
    return e;
  }
  function stagger(s) { var n = 0; s.querySelectorAll('[pathLength]').forEach(function (p) { p.style.setProperty('--d', String(n++)); }); return s; }

  /* ---------------------------------------------------------------- section plates */
  // A small "technical plate" under each section title: dot field, crop marks and a line-drawn glyph.
  ART.plate = function (iconName) {
    var s = svg('0 0 120 90', 'plate draw');
    el('rect', { x: '1', y: '1', width: '118', height: '88', rx: '6', class: 'plate-frame' }, s);
    for (var i = 0; i < 6; i++) el('line', { x1: '8', y1: String(14 + i * 13), x2: '112', y2: String(14 + i * 13), class: 'plate-grid' }, s);
    var gp = el('g', { transform: 'translate(36 21) scale(2)', class: 'plate-glyph' }, s);
    ((g.PF && g.PF.iconPaths(iconName)) || []).forEach(function (d) { el('path', { d: d }, gp); });
    el('circle', { cx: '104', cy: '16', r: '3', class: 'plate-dot' }, s);
    return stagger(s);
  };

  /* ---------------------------------------------------------------- "What I do" illustrations */
  ART.illustration = function (kind) {
    var s = svg('0 0 240 160', 'illus draw');
    var k = String(kind || '');
    if (/mobile|phone/.test(k)) {
      el('rect', { x: '78', y: '8', width: '84', height: '146', rx: '14' }, s);
      el('line', { x1: '108', y1: '17', x2: '132', y2: '17' }, s);
      el('rect', { x: '88', y: '28', width: '64', height: '34', rx: '5', class: 'fill-a' }, s);
      for (var i = 0; i < 3; i++) {
        el('circle', { cx: '95', cy: String(76 + i * 18), r: '5' }, s);
        el('line', { x1: '106', y1: String(73 + i * 18), x2: '148', y2: String(73 + i * 18) }, s);
        el('line', { x1: '106', y1: String(80 + i * 18), x2: '132', y2: String(80 + i * 18), class: 'faint' }, s);
      }
      el('line', { x1: '84', y1: '134', x2: '156', y2: '134', class: 'faint' }, s);
      [96, 120, 144].forEach(function (x) { el('circle', { cx: String(x), cy: '143', r: '3' }, s); });
      el('path', { d: 'M30 52h34M30 62h22M176 110h34M188 120h22', class: 'faint' }, s);
      el('path', { d: 'M64 57l10 0M166 115l10 0', class: 'accent' }, s);
    } else if (/web|globe/.test(k)) {
      el('rect', { x: '18', y: '16', width: '204', height: '130', rx: '8' }, s);
      el('line', { x1: '18', y1: '36', x2: '222', y2: '36' }, s);
      [30, 40, 50].forEach(function (x) { el('circle', { cx: String(x), cy: '26', r: '3' }, s); });
      el('rect', { x: '66', y: '21', width: '120', height: '10', rx: '5', class: 'faint' }, s);
      el('rect', { x: '32', y: '48', width: '108', height: '44', rx: '4', class: 'fill-a' }, s);
      el('line', { x1: '40', y1: '62', x2: '110', y2: '62' }, s);
      el('line', { x1: '40', y1: '72', x2: '92', y2: '72', class: 'faint' }, s);
      el('rect', { x: '40', y: '79', width: '30', height: '8', rx: '4', class: 'accent' }, s);
      el('rect', { x: '150', y: '48', width: '58', height: '44', rx: '4' }, s);
      el('path', { d: 'M156 84l14-16 10 10 8-6 14 12', class: 'faint' }, s);
      [32, 92, 152].forEach(function (x) { el('rect', { x: String(x), y: '102', width: '56', height: '32', rx: '4' }, s); el('line', { x1: String(x + 8), y1: '114', x2: String(x + 44), y2: '114', class: 'faint' }, s); });
    } else {
      el('circle', { cx: '120', cy: '80', r: '70', class: 'faint' }, s);
      el('circle', { cx: '120', cy: '80', r: '52', class: 'faint' }, s);
      el('path', { d: 'M120 10v18M120 132v18M50 80h18M172 80h18', class: 'faint' }, s);
      el('path', { d: 'M120 34l34 12v26c0 22-14 38-34 46-20-8-34-24-34-46V46z' }, s);
      el('rect', { x: '106', y: '74', width: '28', height: '22', rx: '4', class: 'fill-a' }, s);
      el('path', { d: 'M112 74v-7a8 8 0 0 1 16 0v7' }, s);
      el('line', { x1: '120', y1: '82', x2: '120', y2: '88' }, s);
      el('path', { d: 'M120 80L170 40', class: 'accent' }, s);
      [[176, 36], [62, 112], [184, 118]].forEach(function (p) { el('circle', { cx: String(p[0]), cy: String(p[1]), r: '4', class: 'accent' }, s); });
    }
    return stagger(s);
  };

  g.ART = ART;
})(window);
