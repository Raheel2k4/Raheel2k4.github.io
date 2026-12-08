/* theme-init.js — loaded synchronously in <head>.
 * 1) Frame-busting (clickjacking protection; meta CSP cannot set frame-ancestors).
 *    Public pages may be framed only by same-origin pages (the admin live preview).
 *    Pages with <html data-frame="deny"> may never be framed.
 * 2) Applies the saved/default/system theme and accent colours before first paint.
 */
(function () {
  var d = document.documentElement;
  try {
    if (window.top !== window.self) {
      var same = false;
      try { same = window.top.location.origin === window.location.origin; } catch (e) { same = false; }
      if (!same || d.getAttribute('data-frame') === 'deny') {
        d.className += ' is-framed';
        try { window.top.location = window.self.location.href; } catch (e) { /* blocked: content stays hidden */ }
      }
    }
  } catch (e) { d.className += ' is-framed'; }

  var t = null;
  try { t = localStorage.getItem('pf-theme'); } catch (e) { t = null; }
  if (t !== 'light' && t !== 'dark') {
    var def = d.getAttribute('data-default-theme');
    if (def === 'light' || def === 'dark') t = def;
    else t = (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
  }
  d.setAttribute('data-theme', t);

  var re = /^#[0-9a-fA-F]{6}$/;
  var a = d.getAttribute('data-accent-a'), b = d.getAttribute('data-accent-b');
  if (a && re.test(a)) d.style.setProperty('--accent-a', a);
  if (b && re.test(b)) d.style.setProperty('--accent-b', b);
  d.className += ' js';
})();
