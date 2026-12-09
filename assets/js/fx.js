/*!
 * fx.js — visual effects layer (CSP-safe: only CSSOM, classes and Web Animations; no inline HTML).
 * 3D particle globe, 3D tilt + pop-out project cards,
 * FLIP filtering, modal pop-in/out and the theme ripple.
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
    var light = root.getAttribute('data-theme') === 'light';
    var lift = function (c) { return light ? c : c.map(function (v) { return Math.round(v + (255 - v) * 0.22); }); };
    return {
      a: lift(hexToRgb(cs.getPropertyValue('--accent-a')) || [194, 0, 90]),
      b: lift(hexToRgb(cs.getPropertyValue('--accent-b')) || [130, 0, 200]),
      light: light
    };
  }

  /* ---------------------------------------------------------------- 3D orbit system */
  // Wireframe globe + dot surface, network arcs with travelling packets, a scanning latitude,
  // three tilted orbits carrying labelled nodes, and an outer dial. Drag to spin (mouse).
  // Drawn on two canvases: back (behind the optional portrait) and front (over it).
  FX.globe = function (back, front, host, opts) {
    if (!back || !front || !host || !back.getContext) return null;
    opts = opts || {};
    var cb = back.getContext('2d'), cf = front.getContext('2d');
    var small = g.innerWidth < 700;
    var N = small ? 320 : 560, pts = [], golden = Math.PI * (3 - Math.sqrt(5)), i;
    for (i = 0; i < N; i++) { var yy = 1 - (i / (N - 1)) * 2, rr = Math.sqrt(1 - yy * yy), th = golden * i; pts.push([Math.cos(th) * rr, yy, Math.sin(th) * rr]); }
    var LATS = [-60, -30, 0, 30, 60].map(function (d) { return d * Math.PI / 180; }), MERS = 8, SEG = 56;
    var RINGS = [{ tilt: 1.22, yaw: 0.35, r: 1.34, speed: 0.30, ph: 0.4 }, { tilt: -0.95, yaw: -0.7, r: 1.52, speed: -0.22, ph: 2.3 }, { tilt: 0.42, yaw: 1.5, r: 1.2, speed: 0.38, ph: 4.4 }];
    var nodes = (opts.nodes || []).slice(0, 3);
    var paths = nodes.map(function (n) { return (g.PF ? g.PF.iconPaths(n.icon) : []).map(function (d) { try { return new Path2D(d); } catch (e) { return null; } }).filter(Boolean); });
    var col, W = 0, H = 0, dpr = 1, yaw = 0.6, pitch = -0.32, pitchT = -0.32, spin = 0.00016, vel = 0, time = 0, last = 0;
    var running = false, visible = true, raf = 0, drag = null;
    var arcs = [];
    function readColours() {
      var c = accents(), cs = g.getComputedStyle(root);
      col = { a: c.a, b: c.b, light: c.light, text: cs.getPropertyValue('--text').trim() || '#efe9f3', raised: cs.getPropertyValue('--raised').trim() || '#201828', line: cs.getPropertyValue('--line-2').trim() || '#4a3d56' };
    }
    function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a.toFixed(3) + ')'; }
    function mix(t) { return [Math.round(lerp(col.a[0], col.b[0], t)), Math.round(lerp(col.a[1], col.b[1], t)), Math.round(lerp(col.a[2], col.b[2], t))]; }
    function randUnit() { var u = Math.random() * 2 - 1, a = Math.random() * 6.2832, r = Math.sqrt(1 - u * u); return [r * Math.cos(a), u, r * Math.sin(a)]; }
    function newArc() {
      var a = randUnit(), b = randUnit(), dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2], w = Math.acos(clamp(dot, -1, 1));
      if (w < 0.6 || w > 2.6) return newArc();
      var lift = 0.25 + 0.35 * (w / Math.PI), sw = Math.sin(w), samples = [];
      for (var k = 0; k <= 40; k++) {
        var s = k / 40, f1 = Math.sin((1 - s) * w) / sw, f2 = Math.sin(s * w) / sw, h = 1 + lift * Math.sin(Math.PI * s);
        samples.push([(a[0] * f1 + b[0] * f2) * h, (a[1] * f1 + b[1] * f2) * h, (a[2] * f1 + b[2] * f2) * h]);
      }
      return { s: samples, t: -Math.random() * 0.8, v: 0.00028 + Math.random() * 0.00022, ends: [a, b] };
    }
    for (i = 0; i < (small ? 4 : 6); i++) arcs.push(newArc());
    var R, cx, cy, F = 3.4;
    function P(x, y, z) {
      var cyw = Math.cos(yaw), syw = Math.sin(yaw), x1 = x * cyw + z * syw, z1 = -x * syw + z * cyw;
      var cp = Math.cos(pitch), sp = Math.sin(pitch), y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp, s = F / (F - z2);
      return [cx + x1 * R * s, cy + y2 * R * s, z2, s];
    }
    function ringPoint(rg, a) {
      var x0 = Math.cos(a) * rg.r, z0 = Math.sin(a) * rg.r, ct = Math.cos(rg.tilt), st = Math.sin(rg.tilt);
      var y1 = -z0 * st, z1 = z0 * ct, cyw = Math.cos(rg.yaw), syw = Math.sin(rg.yaw);
      return [x0 * cyw + z1 * syw, y1, -x0 * syw + z1 * cyw];
    }
    function size() {
      var r = host.getBoundingClientRect(); dpr = Math.min(2, g.devicePixelRatio || 1);
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      [back, front].forEach(function (c) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); });
      R = Math.min(W, H) * (W < 460 ? 0.22 : 0.26); cx = W / 2; cy = H / 2;
      draw();
    }
    // polyline split into a back and a front path by depth
    function polyline(list, alphaBack, alphaFront, colr, width) {
      var pb = new Path2D(), pf = new Path2D();
      for (var k = 0; k < list.length - 1; k++) {
        var p = list[k], q = list[k + 1], path = (p[2] + q[2]) > 0 ? pf : pb;
        path.moveTo(p[0], p[1]); path.lineTo(q[0], q[1]);
      }
      cb.strokeStyle = rgba(colr, alphaBack); cb.lineWidth = width; cb.stroke(pb);
      cf.strokeStyle = rgba(colr, alphaFront); cf.lineWidth = width; cf.stroke(pf);
    }
    function draw() {
      if (!col) readColours();
      [cb, cf].forEach(function (c) { c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); });
      var k, j, lightK = col.light ? 0.8 : 1;
      // outer dial (flat, behind everything)
      var dr = Math.min(W, H) * 0.485, rot = yaw * 0.25;
      cb.save(); cb.translate(cx, cy);
      cb.strokeStyle = rgba(col.a, 0.22 * lightK); cb.lineWidth = 1;
      cb.beginPath(); cb.arc(0, 0, dr, 0, 6.2832); cb.stroke();
      for (k = 0; k < 120; k++) {
        var ang = rot + k * Math.PI / 60, len = k % 10 === 0 ? 10 : (k % 5 === 0 ? 6 : 3);
        cb.strokeStyle = rgba(col.a, (k % 10 === 0 ? 0.5 : 0.22) * lightK);
        cb.beginPath(); cb.moveTo(Math.cos(ang) * dr, Math.sin(ang) * dr); cb.lineTo(Math.cos(ang) * (dr - len), Math.sin(ang) * (dr - len)); cb.stroke();
      }
      cb.restore();
      // wireframe
      var lineCol = mix(0.5);
      LATS.forEach(function (lat) {
        var ry = Math.sin(lat), rr2 = Math.cos(lat), list = [];
        for (j = 0; j <= SEG; j++) { var a = j / SEG * 6.2832; list.push(P(Math.cos(a) * rr2, ry, Math.sin(a) * rr2)); }
        polyline(list, 0.07 * lightK, 0.2 * lightK, lineCol, 1);
      });
      for (k = 0; k < MERS; k++) {
        var m = k / MERS * Math.PI, list2 = [];
        for (j = 0; j <= SEG; j++) { var b = j / SEG * 6.2832; list2.push(P(Math.cos(b) * Math.cos(m), Math.sin(b), Math.cos(b) * Math.sin(m))); }
        polyline(list2, 0.06 * lightK, 0.16 * lightK, lineCol, 1);
      }
      // scan latitude
      var ys = Math.sin(time * 0.00045) * 0.86, rs = Math.sqrt(1 - ys * ys), scan = [];
      for (j = 0; j <= SEG; j++) { var c2 = j / SEG * 6.2832; scan.push(P(Math.cos(c2) * rs, ys, Math.sin(c2) * rs)); }
      polyline(scan, 0.25, 0.8, col.b, 1.4);
      // dots
      for (k = 0; k < pts.length; k++) {
        var p = pts[k], q = P(p[0], p[1], p[2]), depth = (q[2] + 1) / 2, near = Math.abs(p[1] - ys) < 0.07;
        var ctx = q[2] > 0 ? cf : cb, cc = near ? col.b : mix((p[1] + 1) / 2);
        var al = (q[2] > 0 ? 0.22 + depth * 0.5 : 0.08 + depth * 0.25) * (near ? 1.8 : 1) * (col.light ? 0.85 : 0.95);
        ctx.fillStyle = rgba(cc, Math.min(1, al));
        ctx.beginPath(); ctx.arc(q[0], q[1], (near ? 1.7 : 0.6 + depth * 1.05) * q[3], 0, 6.2832); ctx.fill();
      }
      // arcs + packets
      arcs.forEach(function (arc, n) {
        var sp = arc.s.map(function (v) { return P(v[0], v[1], v[2]); });
        polyline(sp, 0.1, 0.45, col.a, 1.1);
        arc.ends.forEach(function (e) { var q2 = P(e[0], e[1], e[2]); var cx2 = q2[2] > 0 ? cf : cb; cx2.strokeStyle = rgba(col.a, q2[2] > 0 ? 0.9 : 0.3); cx2.lineWidth = 1.2; cx2.beginPath(); cx2.arc(q2[0], q2[1], 3.2 * q2[3], 0, 6.2832); cx2.stroke(); });
        if (arc.t > 0 && arc.t < 1) {
          for (var tr = 0; tr < 8; tr++) {
            var tt = arc.t - tr * 0.018; if (tt < 0) break;
            var idx = tt * (sp.length - 1), i0 = Math.floor(idx), f = idx - i0, a0 = sp[i0], a1 = sp[Math.min(sp.length - 1, i0 + 1)];
            var px = lerp(a0[0], a1[0], f), py = lerp(a0[1], a1[1], f), pz = lerp(a0[2], a1[2], f);
            var cx3 = pz > 0 ? cf : cb;
            var head = col.light ? col.b : [255, 255, 255];
            cx3.fillStyle = rgba(tr ? col.a : head, (1 - tr / 8) * (pz > 0 ? 1 : 0.4) * (tr ? 0.8 : 1));
            cx3.beginPath(); cx3.arc(px, py, (tr ? 2 : 2.8) * (1 - tr / 12), 0, 6.2832); cx3.fill();
          }
        }
      });
      // orbits + nodes
      RINGS.forEach(function (rg, n) {
        var list3 = [];
        for (j = 0; j <= 90; j++) { var v = ringPoint(rg, j / 90 * 6.2832); list3.push(P(v[0], v[1], v[2])); }
        cb.setLineDash([2, 5]); cf.setLineDash([2, 5]);
        polyline(list3, 0.25 * lightK, 0.55 * lightK, n === 1 ? col.b : col.a, 1.1);
        cb.setLineDash([]); cf.setLineDash([]);
        var node = nodes[n]; if (!node) return;
        var w = ringPoint(rg, rg.ph + time * 0.001 * rg.speed), q3 = P(w[0], w[1], w[2]), front = q3[2] > -0.15, c4 = front ? cf : cb;
        var sz = (W < 460 ? 26 : 30) * q3[3], al2 = front ? 1 : 0.45;
        c4.save(); c4.globalAlpha = al2; c4.translate(q3[0], q3[1]);
        c4.fillStyle = col.raised; c4.strokeStyle = rgba(n === 1 ? col.b : col.a, 0.9); c4.lineWidth = 1.2;
        c4.beginPath(); if (c4.roundRect) c4.roundRect(-sz / 2, -sz / 2, sz, sz, 8 * q3[3]); else c4.rect(-sz / 2, -sz / 2, sz, sz); c4.fill(); c4.stroke();
        c4.save(); var ic = sz * 0.56; c4.translate(-ic / 2, -ic / 2); c4.scale(ic / 24, ic / 24);
        c4.strokeStyle = col.text; c4.lineWidth = 1.8; c4.lineCap = 'round'; c4.lineJoin = 'round';
        (paths[n] || []).forEach(function (pp) { c4.stroke(pp); }); c4.restore();
        if (front && node.label) {
          var right = q3[0] >= cx; c4.font = '600 ' + Math.round((W < 460 ? 11.5 : 13) * q3[3]) + 'px Bricolage, system-ui, sans-serif';
          c4.textBaseline = 'middle'; c4.textAlign = right ? 'left' : 'right'; c4.fillStyle = col.text;
          c4.fillText(node.label, right ? sz / 2 + 8 : -sz / 2 - 8, 0);
        }
        c4.restore();
      });
    }
    function frame(t) {
      raf = 0;
      if (!running) return;
      if (!host.isConnected) { stop(); return; }
      var dt = last ? Math.min(50, t - last) : 16; last = t; time += dt;
      if (!drag) { vel = lerp(vel, spin, 0.02); yaw += vel * dt; pitch = lerp(pitch, pitchT, 0.05); }
      arcs.forEach(function (a, n) { a.t += a.v * dt; if (a.t > 1.35) arcs[n] = newArc(); });
      draw();
      raf = g.requestAnimationFrame(frame);
    }
    function start() { if (running || FX.reduced() || !visible || document.hidden) return; running = true; last = 0; raf = g.requestAnimationFrame(frame); }
    function stop() { running = false; if (raf) g.cancelAnimationFrame(raf); raf = 0; }
    // drag to spin (mouse and pen; touch keeps scrolling the page)
    host.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, t: performance.now() }; host.setPointerCapture(e.pointerId); host.classList.add('is-dragging');
    });
    host.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var now = performance.now(), dx = e.clientX - drag.x, dy = e.clientY - drag.y, dt = Math.max(8, now - drag.t);
      yaw += dx * 0.008; pitch = clamp(pitch + dy * 0.005, -1.1, 0.7); pitchT = pitch; vel = dx * 0.008 / dt;
      drag = { x: e.clientX, y: e.clientY, t: now };
      if (!running) draw();
    });
    var endDrag = function () { if (drag) { drag = null; host.classList.remove('is-dragging'); } };
    host.addEventListener('pointerup', endDrag); host.addEventListener('pointercancel', endDrag);
    size();
    if ('ResizeObserver' in g) new ResizeObserver(size).observe(host); else g.addEventListener('resize', size);
    if ('IntersectionObserver' in g) new IntersectionObserver(function (e) { visible = e[0].isIntersecting; if (visible) start(); else stop(); }).observe(host);
    document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else start(); });
    new MutationObserver(function () { readColours(); draw(); }).observe(root, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { draw(); });
    start();
    return {
      pointer: function (x, y) { if (!drag) pitchT = -0.32 + y * 0.18; },
      start: start, stop: stop
    };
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
  FX.tilt = function (selector) {
    selector = selector || '.tilt3d';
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
      var el = e.target.closest ? e.target.closest(selector) : null;
      if (el !== active) {
        if (active) leave(active);
        active = el; cur.rx = 0; cur.ry = 0;
        if (el) el.classList.add('is-tilting');
      }
      if (!el) return;
      var r = el.getBoundingClientRect();
      var x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      if (FX.reduced() || el.classList.contains('no-tilt')) return;
      var max = el.dataset.tilt ? Number(el.dataset.tilt) : 7;
      tgt.rx = (0.5 - y) * max; tgt.ry = (x - 0.5) * max;
      if (!raf) raf = g.requestAnimationFrame(tick);
    }, { passive: true });
    document.addEventListener('pointerleave', function () { if (active) { leave(active); active = null; } });
    g.addEventListener('blur', function () { if (active) { leave(active); active = null; } });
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
