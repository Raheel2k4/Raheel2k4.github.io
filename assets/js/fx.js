/*!
 * fx.js — visual effects layer (CSP-safe: only CSSOM, classes and Web Animations; no inline HTML).
 * 3D particle globe, 3D tilt + pop-out cards, magnetic buttons, cursor ring,
 * split-text, FLIP filtering, modal pop-in/out, theme ripple, scroll-linked motion.
 * Everything degrades to static when prefers-reduced-motion is set.
 */
(function (g) {
  'use strict';
  var FX = {};
  var root = document.documentElement;
  var reduceMQ = g.matchMedia('(prefers-reduced-motion: reduce)');
  var fineMQ = g.matchMedia('(hover: hover) and (pointer: fine)');
  var EASE = 'cubic-bezier(.22,1,.36,1)';
  FX.reduced = function () { return reduceMQ.matches; };
  FX.fine = function () { return fineMQ.matches; };
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* ---------------------------------------------------------------- colours */
  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function accents() {
    var cs = g.getComputedStyle(root);
    return {
      a: hexToRgb(cs.getPropertyValue('--accent-a')) || [194, 0, 90],
      b: hexToRgb(cs.getPropertyValue('--accent-b')) || [130, 0, 200],
      light: root.getAttribute('data-theme') === 'light'
    };
  }

  /* ---------------------------------------------------------------- 3D globe */
  // Two canvases (back hemisphere behind the avatar, front hemisphere in front of it).
  FX.globe = function (back, front, host) {
    if (!back || !front || !back.getContext) return null;
    var cb = back.getContext('2d'), cf = front.getContext('2d');
    var N = g.innerWidth < 700 ? 340 : 620;
    var pts = [], golden = Math.PI * (3 - Math.sqrt(5));
    for (var i = 0; i < N; i++) {
      var y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
      pts.push([Math.cos(th) * r, y, Math.sin(th) * r]);
    }
    // two satellites on tilted orbits
    var sats = [{ tilt: 1.15, speed: 0.55, ph: 0, r: 1.32 }, { tilt: -0.65, speed: -0.38, ph: 2, r: 1.18 }];
    var col = accents();
    var W = 0, H = 0, dpr = 1, rot = 0, tiltX = -0.25, tY = 0, tX = -0.25, running = false, visible = true, last = 0, raf = 0;

    function size() {
      var rect = host.getBoundingClientRect();
      dpr = Math.min(2, g.devicePixelRatio || 1);
      W = Math.max(1, rect.width); H = Math.max(1, rect.height);
      [back, front].forEach(function (c) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); });
      draw();
    }
    function mix(t) {
      return [Math.round(lerp(col.a[0], col.b[0], t)), Math.round(lerp(col.a[1], col.b[1], t)), Math.round(lerp(col.a[2], col.b[2], t))];
    }
    function project(x, y, z, R, cx, cy) {
      // rotate Y then X
      var cy1 = Math.cos(rot + tY), sy1 = Math.sin(rot + tY);
      var x1 = x * cy1 + z * sy1, z1 = -x * sy1 + z * cy1;
      var cx1 = Math.cos(tiltX), sx1 = Math.sin(tiltX);
      var y2 = y * cx1 - z1 * sx1, z2 = y * sx1 + z1 * cx1;
      var f = 3.2, s = f / (f - z2);
      return [cx + x1 * R * s, cy + y2 * R * s, z2, s];
    }
    function draw() {
      var R = Math.min(W, H) * 0.42, cx = W / 2, cy = H / 2;
      [cb, cf].forEach(function (c) { c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); });
      var baseA = col.light ? 0.55 : 0.85;
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i], q = project(p[0], p[1], p[2], R, cx, cy);
        var depth = (q[2] + 1) / 2; // 0 back .. 1 front
        var c = mix((p[1] + 1) / 2);
        var ctx = q[2] > 0 ? cf : cb;
        var alpha = q[2] > 0 ? (0.25 + depth * 0.55) * baseA : (0.12 + depth * 0.35) * baseA;
        ctx.fillStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + alpha.toFixed(3) + ')';
        var rad = (0.7 + depth * 1.5) * q[3];
        ctx.beginPath(); ctx.arc(q[0], q[1], rad, 0, 6.2832); ctx.fill();
      }
      // orbits + satellites
      sats.forEach(function (s, k) {
        var c = k ? col.b : col.a, steps = 90, ct = Math.cos(s.tilt), st = Math.sin(s.tilt);
        for (var j = 0; j < steps; j++) {
          var a = (j / steps) * 6.2832;
          var x = Math.cos(a) * s.r, z = Math.sin(a) * s.r;
          var y = -z * st; z = z * ct;
          var q = project(x, y, z, R, cx, cy);
          var ctx = q[2] > 0 ? cf : cb;
          ctx.fillStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (q[2] > 0 ? 0.35 : 0.12) * baseA + ')';
          ctx.fillRect(q[0] - 0.6, q[1] - 0.6, 1.2, 1.2);
        }
        var t = last / 1000 * s.speed + s.ph;
        for (var tr = 0; tr < 14; tr++) {
          var a2 = t - tr * 0.035 * Math.sign(s.speed);
          var xs = Math.cos(a2) * s.r, zs = Math.sin(a2) * s.r, ys = -zs * st; zs = zs * ct;
          var qs = project(xs, ys, zs, R, cx, cy);
          var ctx2 = qs[2] > 0 ? cf : cb;
          var al = (1 - tr / 14) * (qs[2] > 0 ? 1 : 0.4);
          ctx2.fillStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + al.toFixed(3) + ')';
          ctx2.beginPath(); ctx2.arc(qs[0], qs[1], (tr ? 2.2 : 4.2) * qs[3] * (1 - tr / 20), 0, 6.2832); ctx2.fill();
          if (!tr) {
            var gr = ctx2.createRadialGradient(qs[0], qs[1], 0, qs[0], qs[1], 16 * qs[3]);
            gr.addColorStop(0, 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',.55)'); gr.addColorStop(1, 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',0)');
            ctx2.fillStyle = gr; ctx2.beginPath(); ctx2.arc(qs[0], qs[1], 16 * qs[3], 0, 6.2832); ctx2.fill();
          }
        }
      });
    }
    var target = { x: 0, y: 0 };
    function frame(t) {
      raf = 0;
      if (!running) return;
      if (!host.isConnected) { stop(); return; }
      var dt = last ? Math.min(64, t - last) : 16; last = t;
      rot += dt * 0.00018;
      tY = lerp(tY, target.x * 0.6, 0.05);
      tiltX = lerp(tiltX, -0.25 + target.y * 0.35, 0.05);
      draw();
      raf = g.requestAnimationFrame(frame);
    }
    function start() { if (running || FX.reduced() || !visible || document.hidden) return; running = true; last = 0; raf = g.requestAnimationFrame(frame); }
    function stop() { running = false; if (raf) g.cancelAnimationFrame(raf); raf = 0; }
    size();
    if ('ResizeObserver' in g) new ResizeObserver(size).observe(host); else g.addEventListener('resize', size);
    if ('IntersectionObserver' in g) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; if (visible) start(); else stop(); }).observe(host);
    document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else start(); });
    new MutationObserver(function () { col = accents(); draw(); }).observe(root, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    start();
    return { pointer: function (x, y) { target.x = x; target.y = y; }, refresh: function () { col = accents(); draw(); }, start: start, stop: stop };
  };

  /* ---------------------------------------------------------------- hero scene parallax */
  // Mouse parallax for the hero scene. Listener is registered once; refs are swapped on re-render.
  var sceneRef = null;
  FX.scene = function (scene, inner, globe) {
    var first = !sceneRef;
    sceneRef = { scene: scene, inner: inner, globe: globe };
    if (!first || !scene) return;
    var cur = { x: 0, y: 0 }, tgt = { x: 0, y: 0 }, raf = 0;
    function tick() {
      cur.x = lerp(cur.x, tgt.x, 0.08); cur.y = lerp(cur.y, tgt.y, 0.08);
      if (sceneRef.inner) {
        sceneRef.inner.style.setProperty('--sx', (cur.y * -12).toFixed(2) + 'deg');
        sceneRef.inner.style.setProperty('--sy', (cur.x * 16).toFixed(2) + 'deg');
      }
      raf = (Math.abs(cur.x - tgt.x) > 0.001 || Math.abs(cur.y - tgt.y) > 0.001) ? g.requestAnimationFrame(tick) : 0;
    }
    g.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || FX.reduced()) return;
      tgt.x = clamp((e.clientX / g.innerWidth) * 2 - 1, -1, 1);
      tgt.y = clamp((e.clientY / g.innerHeight) * 2 - 1, -1, 1);
      if (sceneRef.globe) sceneRef.globe.pointer(tgt.x, tgt.y);
      if (!raf) raf = g.requestAnimationFrame(tick);
    }, { passive: true });
  };

  /* ---------------------------------------------------------------- 3D tilt + pop-out (delegated) */
  FX.tilt = function () {
    var active = null, tgt = { rx: 0, ry: 0 }, cur = { rx: 0, ry: 0 }, raf = 0;
    function apply(el) {
      el.style.setProperty('--rx', cur.rx.toFixed(2) + 'deg');
      el.style.setProperty('--ry', cur.ry.toFixed(2) + 'deg');
    }
    function tick() {
      raf = 0;
      if (!active) return;
      cur.rx = lerp(cur.rx, tgt.rx, 0.18); cur.ry = lerp(cur.ry, tgt.ry, 0.18);
      apply(active);
      if (Math.abs(cur.rx - tgt.rx) > 0.01 || Math.abs(cur.ry - tgt.ry) > 0.01) raf = g.requestAnimationFrame(tick);
    }
    function leave(el) {
      el.classList.remove('is-tilting');
      el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg');
    }
    document.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var el = e.target.closest ? e.target.closest('.c3d') : null;
      if (el !== active) {
        if (active) leave(active);
        active = el; cur.rx = 0; cur.ry = 0;
        if (el) el.classList.add('is-tilting');
      }
      if (!el) return;
      var r = el.getBoundingClientRect();
      var x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
      el.style.setProperty('--my', (y * 100).toFixed(1) + '%');
      if (FX.reduced() || el.classList.contains('no-tilt')) return;
      var max = el.dataset.tilt ? Number(el.dataset.tilt) : 9;
      tgt.rx = (0.5 - y) * max; tgt.ry = (x - 0.5) * max;
      if (!raf) raf = g.requestAnimationFrame(tick);
    }, { passive: true });
    document.addEventListener('pointerleave', function () { if (active) { leave(active); active = null; } });
    g.addEventListener('blur', function () { if (active) { leave(active); active = null; } });
  };

  /* ---------------------------------------------------------------- magnetic buttons */
  FX.magnetic = function (selector) {
    if (!FX.fine()) return;
    var cur = null;
    document.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || FX.reduced()) return;
      var el = e.target.closest ? e.target.closest(selector) : null;
      if (cur && cur !== el) { cur.style.transform = ''; cur.classList.remove('is-magnet'); }
      cur = el;
      if (!el) return;
      var r = el.getBoundingClientRect();
      var dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      var k = el.classList.contains('btn') ? 0.28 : 0.35;
      el.classList.add('is-magnet');
      el.style.transform = 'translate3d(' + (dx * k).toFixed(1) + 'px,' + (dy * k).toFixed(1) + 'px,0)';
    }, { passive: true });
  };

  /* ---------------------------------------------------------------- cursor ring */
  FX.cursor = function () {
    if (!FX.fine() || FX.reduced()) return;
    var ring = document.createElement('div'), dot = document.createElement('div'), label = document.createElement('span');
    ring.className = 'cursor-ring'; dot.className = 'cursor-dot'; label.className = 'cursor-label';
    ring.setAttribute('aria-hidden', 'true'); dot.setAttribute('aria-hidden', 'true');
    ring.appendChild(label); document.body.appendChild(ring); document.body.appendChild(dot);
    var x = -100, y = -100, rx = -100, ry = -100, raf = 0, shown = false;
    function tick() {
      rx = lerp(rx, x, 0.2); ry = lerp(ry, y, 0.2);
      ring.style.transform = 'translate3d(' + rx.toFixed(1) + 'px,' + ry.toFixed(1) + 'px,0)';
      raf = (Math.abs(rx - x) > 0.1 || Math.abs(ry - y) > 0.1) ? g.requestAnimationFrame(tick) : 0;
    }
    document.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      x = e.clientX; y = e.clientY;
      dot.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
      if (!shown) { shown = true; ring.classList.add('is-on'); dot.classList.add('is-on'); rx = x; ry = y; }
      var t = e.target.closest ? e.target : null;
      var view = t && t.closest('[data-cursor]');
      var link = t && t.closest('a, button, input, textarea, select, label, [role="button"]');
      ring.classList.toggle('is-view', !!view);
      ring.classList.toggle('is-link', !view && !!link);
      label.textContent = view ? view.getAttribute('data-cursor') : '';
      if (!raf) raf = g.requestAnimationFrame(tick);
    }, { passive: true });
    document.addEventListener('pointerdown', function () { ring.classList.add('is-down'); });
    document.addEventListener('pointerup', function () { ring.classList.remove('is-down'); });
    document.documentElement.addEventListener('pointerleave', function () { shown = false; ring.classList.remove('is-on'); dot.classList.remove('is-on'); });
  };

  /* ---------------------------------------------------------------- split text */
  // Builds accessible split text: hidden-from-AT visual chars + sr-only original.
  FX.splitChars = function (el, text, cls) {
    var vis = document.createElement('span'); vis.setAttribute('aria-hidden', 'true'); vis.className = 'split';
    var sr = document.createElement('span'); sr.className = 'sr-only'; sr.textContent = text;
    var i = 0;
    String(text).split(/(\s+)/).forEach(function (part) {
      if (!part) return;
      if (/^\s+$/.test(part)) { vis.appendChild(document.createTextNode(' ')); return; }
      var w = document.createElement('span'); w.className = 'word';
      Array.from(part).forEach(function (ch) {
        var c = document.createElement('span'); c.className = cls || 'char'; c.textContent = ch;
        c.style.setProperty('--ci', String(i++));
        w.appendChild(c);
      });
      vis.appendChild(w);
    });
    el.replaceChildren(sr, vis);
    return vis;
  };
  // Continuous gradient across split characters: give each char the full-width background.
  FX.gradientChars = function (el) {
    var chars = el.querySelectorAll('.char');
    var paint = function () {
      var w = el.offsetWidth;
      chars.forEach(function (c) {
        c.style.setProperty('--bw', w + 'px');
        c.style.setProperty('--bx', (-c.offsetLeft) + 'px');
      });
    };
    paint();
    if ('ResizeObserver' in g) new ResizeObserver(paint).observe(el);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(paint);
  };
  FX.splitWords = function (el, text) {
    el.replaceChildren();
    String(text).split(/\s+/).filter(Boolean).forEach(function (word, i, arr) {
      var w = document.createElement('span'); w.className = 'w';
      var inner = document.createElement('span'); inner.className = 'wi'; inner.textContent = word;
      inner.style.setProperty('--wi', String(i));
      w.appendChild(inner); el.appendChild(w);
      if (i < arr.length - 1) el.appendChild(document.createTextNode(' '));
    });
  };

  /* ---------------------------------------------------------------- FLIP filter */
  FX.filter = function (items, show) {
    // items: elements; show(el) -> boolean
    var before = new Map();
    items.forEach(function (el) { if (!el.hidden) before.set(el, el.getBoundingClientRect()); });
    if (FX.reduced() || !Element.prototype.animate) { items.forEach(function (el) { el.hidden = !show(el); }); return Promise.resolve(); }
    var outs = items.filter(function (el) { return !el.hidden && !show(el); });
    var outAnims = outs.map(function (el) {
      return el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'perspective(900px) rotateX(-25deg) scale(.85)' }], { duration: 260, easing: 'ease-in', fill: 'forwards' }).finished.catch(function () {});
    });
    return Promise.all(outAnims).then(function () {
      items.forEach(function (el) { el.hidden = !show(el); el.getAnimations().forEach(function (a) { a.cancel(); }); });
      items.forEach(function (el, i) {
        if (el.hidden) return;
        var now = el.getBoundingClientRect(), was = before.get(el);
        if (was) {
          var dx = was.left - now.left, dy = was.top - now.top;
          if (Math.abs(dx) > 1 || Math.abs(dy) > 1) el.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 520, easing: EASE });
        } else {
          el.animate([{ opacity: 0, transform: 'perspective(900px) translateY(40px) rotateX(30deg) scale(.85)' }, { opacity: 1, transform: 'none' }], { duration: 620, delay: i * 50, easing: EASE, fill: 'backwards' });
        }
      });
    });
  };

  /* ---------------------------------------------------------------- modal pop */
  FX.popIn = function (dialog, fromRect) {
    if (FX.reduced() || !dialog.animate) return;
    var to = dialog.getBoundingClientRect(), kf;
    if (fromRect && fromRect.width && to.width) {
      var dx = (fromRect.left + fromRect.width / 2) - (to.left + to.width / 2);
      var dy = (fromRect.top + fromRect.height / 2) - (to.top + to.height / 2);
      var sx = fromRect.width / to.width, sy = fromRect.height / to.height;
      kf = [{ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ')', opacity: 0.6 },
            { transform: 'none', opacity: 1 }];
    } else {
      kf = [{ transform: 'perspective(1200px) translateY(60px) rotateX(22deg) scale(.9)', opacity: 0 }, { transform: 'none', opacity: 1 }];
    }
    dialog.animate(kf, { duration: 560, easing: EASE });
    var body = dialog.querySelector('.modal-body');
    if (body) body.animate([{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 0, offset: 0.4 }, { opacity: 1, transform: 'none' }], { duration: 700, easing: EASE });
    var img = dialog.querySelector('.modal-media img');
    if (img) img.animate([{ transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 1100, easing: EASE });
  };
  FX.popOut = function (dialog, toRect) {
    if (FX.reduced() || !dialog.animate) return Promise.resolve();
    var from = dialog.getBoundingClientRect(), end;
    if (toRect && toRect.width && toRect.bottom > 0 && toRect.top < g.innerHeight) {
      var dx = (toRect.left + toRect.width / 2) - (from.left + from.width / 2);
      var dy = (toRect.top + toRect.height / 2) - (from.top + from.height / 2);
      end = { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + (toRect.width / from.width).toFixed(3) + ',' + (toRect.height / from.height).toFixed(3) + ')', opacity: 0 };
    } else end = { transform: 'perspective(1200px) translateY(40px) rotateX(-14deg) scale(.92)', opacity: 0 };
    var body = dialog.querySelector('.modal-body');
    if (body) body.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
    return dialog.animate([{ transform: 'none', opacity: 1 }, end], { duration: 380, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' }).finished
      .then(function (a) { return a; }, function () {}).then(function () { dialog.getAnimations().forEach(function (a) { a.cancel(); }); if (body) body.getAnimations().forEach(function (a) { a.cancel(); }); });
  };

  /* ---------------------------------------------------------------- theme ripple */
  FX.themeSwitch = function (btn, apply) {
    if (FX.reduced() || !document.startViewTransition) { apply(); return; }
    var r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    var end = Math.hypot(Math.max(x, g.innerWidth - x), Math.max(y, g.innerHeight - y));
    var vt = document.startViewTransition(apply);
    vt.ready.then(function () {
      root.animate({ clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + end + 'px at ' + x + 'px ' + y + 'px)'] },
        { duration: 650, easing: 'cubic-bezier(.65,0,.35,1)', pseudoElement: '::view-transition-new(root)' });
    }).catch(function () {});
  };

  g.FX = FX;
})(window);
