/*!
 * site.js — renders the portfolio from data/site.json.
 * No innerHTML anywhere: all content goes through PF.h (textContent / sanitised attributes).
 */
(function () {
  'use strict';
  var PF = window.PF, FX = window.FX, ART = window.ART, h = PF.h, icon = PF.icon;
  var root = document.documentElement;
  var reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  var fineMQ = window.matchMedia('(hover: hover) and (pointer: fine)');
  var isPreview = /[?&]preview=1\b/.test(location.search) && window.parent !== window;
  var DATA = null, observers = [], globeInst = null;
  var main = document.getElementById('main');

  /* ------------------------------------------------------------ boot */
  function dataUrl() {
    var pre = document.querySelector('link[rel="preload"][as="fetch"]');
    var href = pre && pre.getAttribute('href');
    return (href && /^data\/site\.json(\?v=[\w.-]+)?$/.test(href)) ? href : 'data/site.json';
  }
  function load() {
    if (isPreview) {
      window.addEventListener('message', onPreviewMessage);
      window.parent.postMessage({ type: 'pf-preview-ready' }, location.origin);
      return;
    }
    fetch(dataUrl(), { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (json) { DATA = PF.normalize(json); render(); route(); analytics(); })
      .catch(function () {
        main.replaceChildren(h('div', { class: 'nf container' },
          h('h1', null, 'This page could not load its content'),
          h('p', null, 'Check your connection and reload the page.'),
          h('div', null, h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { location.reload(); } }, 'Reload page'))));
      });
  }
  function onPreviewMessage(e) {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    var msg = e.data;
    if (!msg || msg.type !== 'pf-preview' || !msg.data) return;
    PF.previewImages = (msg.images && typeof msg.images === 'object') ? msg.images : null;
    var y = window.scrollY;
    DATA = PF.normalize(JSON.parse(JSON.stringify(msg.data)));
    render();
    window.scrollTo(0, y);
  }

  /* ------------------------------------------------------------ helpers */
  function visible(k) { return PF.visible(DATA[k]); }
  function reduced() { return reduceMQ.matches; }
  function initialsOf(n) { return String(n || '').split(/\s+/).filter(Boolean).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase() || '•'; }
  function joinList(arr) {
    arr = arr.filter(Boolean);
    if (arr.length < 2) return arr.join('');
    return arr.slice(0, -1).join(', ') + ' and ' + arr[arr.length - 1];
  }
  function dateRange(a, b) {
    if (!a && !b) return '';
    if (!a) return PF.fmtDate(b);
    return PF.fmtDate(a) + ' – ' + (b ? PF.fmtDate(b) : 'Present');
  }
  var PLATES = { about: 'user', expertise: 'layers', skills: 'cpu', projects: 'code', journey: 'briefcase', certifications: 'award', writeups: 'pen', contact: 'send' };
  function section(id, title, content, cls) {
    return h('section', { id: id, class: 'section' + (cls ? ' ' + cls : ''), 'aria-labelledby': id + '-title' },
      h('div', { class: 'container section-grid' },
        h('div', { class: 'section-aside reveal' }, h('h2', { class: 'section-title', id: id + '-title' }, title), ART.plate(PLATES[id] || 'sparkle')),
        h('div', { class: 'section-body' }, content)));
  }
  function nodeLabel(e) {
    var i = e.icon || '';
    if (i === 'mobile') return 'Mobile';
    if (i === 'web') return 'Web';
    if (i === 'shield' || i === 'lock' || i === 'bug') return 'Security';
    return String(e.title || '').split(/\s+/)[0];
  }
  function artKind(e) {
    var i = e.icon || '', t = String(e.title || '').toLowerCase();
    if (i === 'mobile') return 'mobile';
    if (i === 'web') return 'web';
    if (i === 'shield' || i === 'lock' || i === 'bug') return 'security';
    if (/mobile|phone|android|ios|flutter/.test(t)) return 'mobile';
    if (/web|site|front/.test(t)) return 'web';
    return 'security';
  }
  function socialLinks(list) {
    if (!list.length) return null;
    return h('ul', { class: 'link-row' }, list.map(function (s) {
      var href = PF.safeUrl(s.url || '');
      return href ? h('li', null, PF.link(href, null, s.label || href)) : null;
    }));
  }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('is-on');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('is-on'); }, 2600);
  }

  /* ------------------------------------------------------------ hero */
  function heroSection(p, socials) {
    var name = p.name || 'Your name';
    var email = PF.isEmail(p.email) ? p.email.trim() : '';
    var resume = PF.safeImg(p.resume || '') ? p.resume : '';
    var photo = PF.safeImg(p.photo || '');
    var titles = (p.titles || []).filter(Boolean);
    var fd = 0, fade = function (el) { if (el) { el.classList.add('hero-fade'); el.style.setProperty('--fd', String(fd++)); } return el; };
    var nameEl = h('h1', { class: 'hero-name', id: 'hero-title' });
    name.split(/\s+/).filter(Boolean).forEach(function (word, i) {
      var inner = h('span', { class: 'line-in' }, word);
      inner.style.setProperty('--li', String(i));
      nameEl.append(h('span', { class: 'line' }, inner), ' ');
    });
    var status = [];
    if (p.openToWork) status.push(h('span', { class: 'status' }, p.availability || 'Open to work'));
    if (p.location) status.push(h('span', null, 'Based in ' + p.location));
    return h('section', { id: 'home', class: 'hero', 'aria-labelledby': 'hero-title' },
      h('div', { class: 'container hero-grid' },
        h('div', { class: 'hero-copy' },
          nameEl,
          titles.length ? fade(h('p', { class: 'hero-roles' }, joinList(titles))) : null,
          p.tagline ? fade(h('p', { class: 'hero-tagline' }, p.tagline)) : null,
          fade(h('div', { class: 'hero-cta' },
            email ? h('a', { class: 'btn btn-primary', href: 'mailto:' + email }, icon('mail'), 'Email me') : h('a', { class: 'btn btn-primary', href: '#contact' }, 'Contact me'),
            visible('projects').length ? h('a', { class: 'btn', href: '#projects' }, 'See projects') : null,
            resume ? h('a', { class: 'btn', href: resume, download: '', type: 'application/pdf' }, icon('download'), 'Download résumé') : null)),
          fade(h('div', { class: 'hero-foot' }, status, socialLinks(socials.filter(function (x) { return !/^mailto:/i.test(x.url || ''); }))))),
        h('div', { class: 'hero-visual' },
          h('div', { class: 'scene', id: 'scene', 'aria-hidden': photo ? null : 'true' },
            h('canvas', { class: 'globe globe-back', id: 'globeBack', 'aria-hidden': 'true' }),
            photo ? h('div', { class: 'portrait' }, h('img', { src: p.photo, alt: 'Portrait of ' + name, width: '400', height: '400', decoding: 'async', fetchpriority: 'high' })) : null,
            h('canvas', { class: 'globe globe-front', id: 'globeFront', 'aria-hidden': 'true' })),
          h('p', { class: 'scene-hint', 'aria-hidden': 'true' }, 'Drag the globe to rotate it'))));
  }

  /* ------------------------------------------------------------ sections */
  function aboutSection(p, stats) {
    if (!p.bio && !stats.length) return null;
    var bio = h('div', { class: 'prose' }); bio.append(PF.md(p.bio || ''));
    var facts = stats.length ? h('dl', { class: 'facts' }, stats.map(function (s) {
      return h('div', null, h('dt', null, s.label || ''), h('dd', null, String(s.value != null ? s.value : '') + (s.suffix || '')));
    })) : null;
    return section('about', 'About', [bio, facts]);
  }
  function expertiseSection(list) {
    if (!list.length) return null;
    return section('expertise', 'What I do', h('div', { class: 'panels' }, list.map(function (e, i) {
      var pts = (e.points || []).filter(Boolean);
      var panel = h('article', { class: 'panel tilt3d reveal', dataset: { tilt: '6' } },
        h('div', { class: 'panel-art pop pop-lg' }, ART.illustration(artKind(e))),
        h('h3', { class: 'pop' }, e.title || ''),
        e.description ? h('p', { class: 'pop pop-sm' }, e.description) : null,
        pts.length ? h('ul', { class: 'panel-list pop pop-sm' }, pts.map(function (t) { return h('li', null, t); })) : null);
      panel.style.setProperty('--i', String(i));
      return panel;
    })));
  }
  function skillsSection(list) {
    list = list.filter(function (g) { return (g.items || []).filter(Boolean).length; });
    if (!list.length) return null;
    return section('skills', 'Skills', h('dl', { class: 'skill-table' }, list.map(function (g) {
      return [h('dt', null, g.group || 'Skills'), h('dd', null, g.items.filter(Boolean).join(', '))];
    })));
  }
  function sortedProjects() {
    var list = visible('projects').map(function (p, i) { return { p: p, i: i }; });
    list.sort(function (a, b) { return (b.p.featured ? 1 : 0) - (a.p.featured ? 1 : 0) || a.i - b.i; });
    return list.map(function (x) { return x.p; });
  }
  function catIcon(c) {
    c = String(c || '').toLowerCase();
    if (/mobile|android|ios|flutter|app|dart/.test(c)) return 'mobile';
    if (/sec|pentest|ctf|red|hack/.test(c)) return 'shield';
    if (/web|front|back|javascript|html/.test(c)) return 'web';
    if (/data|ml|ai|python/.test(c)) return 'cpu';
    return 'code';
  }
  function projectLinks(p, cls) {
    var repo = PF.safeUrl(p.repo || ''), demo = PF.safeUrl(p.demo || '');
    if (!repo && !demo) return null;
    return h('div', { class: cls },
      demo ? PF.link(demo, cls === 'project-links' ? null : { class: 'btn btn-primary btn-sm' }, 'Live demo', h('span', { class: 'sr-only' }, ': ' + (p.title || ''))) : null,
      repo ? PF.link(repo, cls === 'project-links' ? null : { class: 'btn btn-sm' }, 'Source code', h('span', { class: 'sr-only' }, ': ' + (p.title || ''))) : null);
  }
  function projectsSection() {
    var list = sortedProjects();
    if (!list.length) return null;
    var cats = [];
    list.forEach(function (p) { var c = (p.category || '').trim(); if (c && cats.indexOf(c) === -1) cats.push(c); });
    var grid = h('div', { class: 'projects', id: 'projectGrid' }, list.map(function (p, i) {
      var img = PF.safeImg(p.image || '');
      var wide = i === 0 && p.featured && list.length > 1;
      var card = h('article', { class: 'project tilt3d reveal' + (wide ? ' is-wide' : ''), dataset: { cat: (p.category || '').trim() } },
        h('div', { class: 'project-media pop pop-lg' },
          img ? h('img', { src: p.image, alt: '', loading: 'lazy', decoding: 'async', width: '800', height: '500' })
              : h('canvas', { class: 'cover', 'aria-hidden': 'true', dataset: { seed: p.slug || p.title || String(i), icon: catIcon(p.category) } }),
          p.featured ? h('span', { class: 'badge-featured' }, 'Featured') : null),
        h('div', { class: 'project-body' },
          h('p', { class: 'project-meta pop pop-sm' }, [p.category, p.year].filter(Boolean).join(', ')),
          h('h3', { class: 'pop' }, h('button', { class: 'open', type: 'button', 'aria-haspopup': 'dialog', onclick: function (e) { openItem('project', p.slug, e.currentTarget.closest('.project')); } }, p.title || 'Untitled')),
          p.summary ? h('p', { class: 'summary pop pop-sm' }, p.summary) : null,
          (p.tags || []).filter(Boolean).length ? h('ul', { class: 'tags pop pop-sm' }, p.tags.filter(Boolean).slice(0, 5).map(function (t) { return h('li', { class: 'tag' }, t); })) : null,
          projectLinks(p, 'project-links')));
      card.style.setProperty('--i', String(i % 4));
      return card;
    }));
    var filters = cats.length > 1 ? h('div', { class: 'filters', role: 'group', 'aria-label': 'Filter projects by category' },
      ['All'].concat(cats).map(function (c, i) {
        return h('button', { class: 'filter', type: 'button', 'aria-pressed': i === 0 ? 'true' : 'false', 'aria-controls': 'projectGrid', dataset: { cat: c }, onclick: onFilter }, c === 'All' ? 'All projects' : c);
      })) : null;
    return section('projects', 'Projects', [filters, grid, h('p', { class: 'sr-only', id: 'filterStatus', role: 'status', 'aria-live': 'polite' })], 'section--band');
  }
  function onFilter(e) {
    var btn = e.currentTarget, cat = btn.dataset.cat;
    if (btn.getAttribute('aria-pressed') === 'true') return;
    btn.parentNode.querySelectorAll('.filter').forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
    var cards = Array.prototype.slice.call(document.querySelectorAll('#projectGrid .project'));
    var show = function (c) { return cat === 'All' || c.dataset.cat === cat; };
    FX.filter(cards, show).then(function () {
      var n = cards.filter(function (c) { return !c.hidden; }).length;
      document.getElementById('filterStatus').textContent = n + ' project' + (n === 1 ? '' : 's') + ' shown';
    });
  }
  function journeySection(list) {
    if (!list.length) return null;
    return section('journey', 'Experience', h('ol', { class: 'timeline' }, list.map(function (x) {
      var hl = (x.highlights || []).filter(Boolean);
      return h('li', { class: 'tl-item reveal' },
        h('div', { class: 'tl-when' }, dateRange(x.start, x.end)),
        h('div', null,
          h('h3', null, x.role || ''),
          (x.org || x.location) ? h('p', { class: 'tl-org' }, [x.org, x.location].filter(Boolean).join(', ')) : null,
          x.summary ? h('p', null, x.summary) : null,
          hl.length ? h('ul', null, hl.map(function (t) { return h('li', null, t); })) : null));
    })));
  }
  function certsSection(list) {
    if (!list.length) return null;
    return section('certifications', 'Certifications', h('ul', { class: 'list' }, list.map(function (c) {
      var url = PF.safeUrl(c.url || '');
      return h('li', null,
        h('h3', null, url ? PF.link(url, null, c.name || '') : (c.name || '')),
        c.issuer ? h('p', { class: 'sub' }, c.issuer) : null,
        c.date ? h('span', { class: 'when' }, PF.fmtDate(c.date)) : null);
    })));
  }
  function writeupsSection(list) {
    if (!list.length) return null;
    return section('writeups', 'Writing', h('ul', { class: 'list' }, list.map(function (w) {
      var ext = PF.safeUrl(w.url || ''), hasBody = !!(w.body && w.body.trim());
      var title = hasBody
        ? h('button', { type: 'button', 'aria-haspopup': 'dialog', onclick: function (e) { openItem('writeup', w.slug, e.currentTarget.closest('li')); } }, w.title || 'Untitled')
        : (ext ? PF.link(ext, null, w.title || 'Untitled') : (w.title || 'Untitled'));
      return h('li', null,
        h('h3', null, title),
        w.summary ? h('p', { class: 'sub' }, w.summary) : null,
        w.date ? h('time', { class: 'when', datetime: w.date }, PF.fmtDate(w.date)) : null);
    })));
  }
  function contactSection(p, s) {
    var email = PF.isEmail(p.email) ? p.email.trim() : '';
    var fs = formspreeUrl(s.formspree);
    if (!email && !fs) return null;
    return section('contact', 'Contact', [
      s.contactIntro ? h('p', { class: 'contact-intro' }, s.contactIntro) : null,
      email ? h('a', { class: 'contact-email', href: 'mailto:' + email }, email) : null,
      buildForm(email, fs)], 'section--contact');
  }
  function formspreeUrl(u) { return (typeof u === 'string' && /^https:\/\/formspree\.io\/f\/[A-Za-z0-9]{4,20}$/.test(u.trim())) ? u.trim() : ''; }
  function buildForm(email, fs) {
    var status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
    var submit = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Send message');
    var form = h('form', { class: 'form', novalidate: '', 'aria-labelledby': 'cf-title' },
      h('h3', { class: 'form-title', id: 'cf-title' }, 'Or send a message here'),
      h('div', { class: 'form-row' },
        h('div', { class: 'field' }, h('label', { for: 'cf-name' }, 'Your name'), h('input', { id: 'cf-name', name: 'name', type: 'text', autocomplete: 'name', required: '', maxlength: '100' })),
        h('div', { class: 'field' }, h('label', { for: 'cf-email' }, 'Your email'), h('input', { id: 'cf-email', name: 'email', type: 'email', autocomplete: 'email', required: '', maxlength: '200' }))),
      h('div', { class: 'field' }, h('label', { for: 'cf-msg' }, 'Message'), h('textarea', { id: 'cf-msg', name: 'message', required: '', maxlength: '5000', rows: '6' })),
      h('div', { class: 'hp', 'aria-hidden': 'true' }, h('label', { for: 'cf-hp' }, 'Leave this field empty'), h('input', { id: 'cf-hp', name: '_gotcha', type: 'text', tabindex: '-1', autocomplete: 'off' })),
      h('div', { class: 'form-actions' }, submit, status),
      h('p', { class: 'form-note' }, fs ? 'Your message is delivered by Formspree.' : 'Sending opens your email app with the message filled in.'));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = form.elements, name = f.name.value.trim(), from = f.email.value.trim(), msg = f.message.value.trim();
      status.className = 'form-status';
      if (f._gotcha.value) { status.textContent = 'Message sent.'; form.reset(); return; }
      if (!name || !PF.isEmail(from) || msg.length < 5) {
        status.className = 'form-status err';
        status.textContent = !name ? 'Enter your name.' : !PF.isEmail(from) ? 'Enter a valid email address.' : 'Write a message of at least a few words.';
        (!name ? f.name : !PF.isEmail(from) ? f.email : f.message).focus();
        return;
      }
      var mailto = function () {
        if (!email) { status.className = 'form-status err'; status.textContent = 'The message could not be sent. Try again later.'; return; }
        location.href = 'mailto:' + email + '?subject=' + encodeURIComponent('Message from ' + name) + '&body=' + encodeURIComponent(msg + '\n\n' + name + ' <' + from + '>');
        status.className = 'form-status ok'; status.textContent = 'Your email app is opening with the message.';
      };
      if (!fs) { mailto(); return; }
      submit.disabled = true; status.textContent = 'Sending…';
      fetch(fs, { method: 'POST', headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name, email: from, message: msg, _gotcha: '' }), referrerPolicy: 'no-referrer' })
        .then(function (r) { if (!r.ok) throw new Error(String(r.status)); status.className = 'form-status ok'; status.textContent = 'Message sent. I will reply by email.'; form.reset(); })
        .catch(function () { status.textContent = ''; mailto(); })
        .then(function () { submit.disabled = false; });
    });
    return form;
  }
  function footer(p, s, socials) {
    document.getElementById('footer').replaceChildren(
      h('div', { class: 'container' }, h('p', { class: 'wordmark', 'aria-hidden': 'true' }, p.name || '')),
      h('div', { class: 'container footer-inner' },
      h('div', null, h('p', null, '© ' + new Date().getFullYear() + ' ' + (p.name || '')), s.footerNote ? h('p', { class: 'note' }, s.footerNote) : null),
      socialLinks(socials)));
  }

  /* ------------------------------------------------------------ render */
  function render() {
    var d = DATA, p = d.profile, s = d.settings;
    observers.forEach(function (o) { o.disconnect(); }); observers = [];
    if (PF.isHex(s.accentA)) root.style.setProperty('--accent-a', s.accentA);
    if (PF.isHex(s.accentB)) root.style.setProperty('--accent-b', s.accentB);
    if (isPreview && s.siteTitle) document.title = s.siteTitle;
    var socials = visible('socials').filter(function (x) { return PF.safeUrl(x.url || ''); });
    document.getElementById('brandMark').textContent = (p.initials || initialsOf(p.name)).slice(0, 3);
    document.getElementById('brandName').textContent = p.name || '';

    var sections = [
      ['home', 'Home', heroSection(p, socials)],
      ['about', 'About', aboutSection(p, visible('stats'))],
      ['expertise', 'What I do', expertiseSection(visible('expertise'))],
      ['skills', 'Skills', skillsSection(visible('skills'))],
      ['projects', 'Projects', projectsSection()],
      ['journey', 'Experience', journeySection(visible('experience'))],
      ['certifications', 'Certifications', certsSection(visible('certifications'))],
      ['writeups', 'Writing', writeupsSection(visible('writeups'))],
      ['contact', 'Contact', contactSection(p, s)]
    ].filter(function (x) { return x[2]; });

    var frag = document.createDocumentFragment();
    sections.forEach(function (x) { frag.append(x[2]); });
    frag.append(h('button', { class: 'icon-btn to-top', id: 'toTop', type: 'button', 'aria-label': 'Back to top', onclick: function () { window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' }); } }, icon('arrowUp')));
    main.replaceChildren(frag);

    var list = document.getElementById('navList');
    list.replaceChildren.apply(list, sections.filter(function (x) { return x[0] !== 'home'; }).map(function (x) {
      return h('li', null, h('a', { href: '#' + x[0], dataset: { sec: x[0] } }, x[1]));
    }));
    footer(p, s, socials);
    enhance();
  }

  function enhance() {
    // the one orchestrated entrance: name lines rise, the rest fades in, the globe appears
    var hero = document.querySelector('.hero');
    if (hero) requestAnimationFrame(function () { requestAnimationFrame(function () { hero.classList.add('is-in'); }); });
    if (globeInst) globeInst.stop();
    globeInst = FX.globe(document.getElementById('globeBack'), document.getElementById('globeFront'), document.getElementById('scene'),
      { nodes: visible('expertise').slice(0, 3).map(function (e) { return { label: nodeLabel(e), icon: e.icon || 'sparkle' }; }) });
    FX.scene(document.getElementById('scene'), null, globeInst);
    if (hero) ART.topo(hero, 11, true);
    var contact = document.getElementById('contact');
    if (contact) ART.topo(contact, 29, false);
    document.querySelectorAll('canvas.cover').forEach(function (c) { ART.cover(c, c.dataset.seed, c.dataset.icon); });
    // reveals (also start the line-drawing of plates and illustrations)
    var rv = document.querySelectorAll('.reveal');
    if (reduced() || !('IntersectionObserver' in window)) rv.forEach(function (e) { e.classList.add('is-in'); });
    else {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { var t = en.target; t.classList.add('is-in'); io.unobserve(t); setTimeout(function () { t.style.setProperty('--i', '0'); }, 1400); } });
      }, { rootMargin: '0px 0px -10% 0px', threshold: 0.12 });
      rv.forEach(function (e) { io.observe(e); });
      observers.push(io);
    }
    // active nav link
    var links = document.querySelectorAll('#navList a');
    var secIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        links.forEach(function (a) { if (a.dataset.sec === en.target.id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    document.querySelectorAll('main > section[id]').forEach(function (s) { secIO.observe(s); });
    observers.push(secIO);
    requestAnimationFrame(function () { window.dispatchEvent(new Event('scroll')); });
  }

  /* ------------------------------------------------------------ nav, theme, scroll */
  function setupChrome() {
    var nav = document.getElementById('nav'), links = document.getElementById('navLinks'), burger = document.getElementById('navBurger');
    var themeBtn = document.getElementById('themeToggle');
    burger.append(icon('menu'));
    document.getElementById('modalClose').append(icon('close'));
    function setMenu(open) {
      links.classList.toggle('is-open', open); nav.classList.toggle('menu-open', open);
      burger.setAttribute('aria-expanded', String(open)); burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      burger.replaceChildren(icon(open ? 'close' : 'menu'));
    }
    burger.addEventListener('click', function () { setMenu(!links.classList.contains('is-open')); });
    links.addEventListener('click', function (e) { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && links.classList.contains('is-open')) { setMenu(false); burger.focus(); } });

    function paintTheme() {
      var t = root.getAttribute('data-theme');
      themeBtn.replaceChildren(icon(t === 'dark' ? 'sun' : 'moon'));
      themeBtn.setAttribute('aria-label', 'Switch to ' + (t === 'dark' ? 'light' : 'dark') + ' theme');
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', t === 'dark' ? '#17111d' : '#f4f2f6');
    }
    themeBtn.addEventListener('click', function () {
      var t = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      FX.themeSwitch(themeBtn, function () {
        root.setAttribute('data-theme', t);
        try { localStorage.setItem('pf-theme', t); } catch (e) { /* storage blocked */ }
        paintTheme();
      });
    });
    var sys = window.matchMedia('(prefers-color-scheme: light)');
    var onSys = function () {
      var saved = null; try { saved = localStorage.getItem('pf-theme'); } catch (e) { /* */ }
      var def = root.getAttribute('data-default-theme');
      if (!saved && def !== 'light' && def !== 'dark') { root.setAttribute('data-theme', sys.matches ? 'light' : 'dark'); paintTheme(); }
    };
    if (sys.addEventListener) sys.addEventListener('change', onSys);
    paintTheme();

    var lastY = window.scrollY, ticking = false;
    function onScroll() {
      var y = window.scrollY;
      nav.classList.toggle('is-scrolled', y > 10);
      if (!links.classList.contains('is-open') && !nav.contains(document.activeElement)) {
        if (y > lastY + 6 && y > 140) nav.classList.add('is-hidden');
        else if (y < lastY - 6) nav.classList.remove('is-hidden');
      }
      if (y < 140) nav.classList.remove('is-hidden');
      var tt = document.getElementById('toTop'); if (tt) tt.classList.toggle('is-on', y > 900);
      lastY = y; ticking = false;
    }
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
    nav.addEventListener('focusin', function () { nav.classList.remove('is-hidden'); });
    onScroll();

    // whole project card opens the details; the inner button stays the keyboard/AT target
    document.addEventListener('click', function (e) {
      var card = e.target.closest && e.target.closest('.project');
      if (!card || e.target.closest('a, button')) return;
      var b = card.querySelector('button.open'); if (b) b.click();
    });
    FX.tilt('.tilt3d');
  }

  /* ------------------------------------------------------------ modal + routing */
  var modal = document.getElementById('modal'), modalBody = document.getElementById('modalBody');
  var lastFocus = null, modalOrigin = null, closing = false;
  function openItem(kind, slug, origin) {
    if (!slug) return;
    modalOrigin = origin || null;
    var target = '#' + kind + '/' + encodeURIComponent(slug);
    if (location.hash !== target) history.pushState(null, '', target);
    route();
  }
  function route() {
    if (!DATA) return;
    var m = location.hash.match(/^#(project|writeup)\/([^/?#]+)$/);
    if (!m) { closeModal(); return; }
    var slug; try { slug = decodeURIComponent(m[2]); } catch (e) { return; }
    var item = (m[1] === 'project' ? visible('projects') : visible('writeups')).filter(function (x) { return x.slug === slug; })[0];
    if (!item) { closeModal(); return; }
    renderModal(m[1], item);
  }
  function renderModal(kind, it) {
    var img = PF.safeImg((kind === 'project' ? it.image : it.cover) || '');
    var body = h('div', { class: 'md' }); body.append(PF.md(kind === 'project' ? (it.description || it.summary || '') : (it.body || '')));
    var share = h('button', { class: 'btn btn-sm', type: 'button', onclick: function () {
      var url = location.href;
      if (navigator.share && !fineMQ.matches) { navigator.share({ title: it.title, url: url }).catch(function () {}); return; }
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { toast('Link copied'); }, function () { toast(url); });
      else toast(url);
    } }, icon('link'), 'Copy link');
    var ext = kind === 'writeup' ? PF.safeUrl(it.url || '') : '';
    var meta = kind === 'project' ? [it.category, it.year].filter(Boolean).join(', ') : PF.fmtDate(it.date);
    PF.fill(modalBody,
      img ? h('div', { class: 'modal-media' }, h('img', { src: img, alt: '', width: '780', height: '390', decoding: 'async' })) : null,
      h('div', { class: 'modal-content' + (img ? '' : ' no-media') },
        meta ? h('p', { class: 'modal-meta' }, meta) : null,
        h('h2', { class: 'modal-title', id: 'modalTitle' }, it.title || ''),
        (it.tags || []).filter(Boolean).length ? h('ul', { class: 'tags' }, it.tags.filter(Boolean).map(function (t) { return h('li', { class: 'tag' }, t); })) : null,
        kind === 'project' ? projectLinks(it, 'modal-actions') : (ext ? h('div', { class: 'modal-actions' }, PF.link(ext, { class: 'btn btn-sm' }, icon('external'), 'Read the original')) : null),
        body,
        h('div', { class: 'modal-actions' }, share)));
    if (!modal.open) {
      lastFocus = document.activeElement; modal.showModal();
      FX.popIn(modal, modalOrigin && document.contains(modalOrigin) ? modalOrigin.getBoundingClientRect() : null);
    }
    modal.querySelector('.modal-shell').scrollTop = 0;
    document.getElementById('modalClose').focus();
  }
  function clearHash() { if (/^#(project|writeup)\//.test(location.hash)) history.pushState(null, '', location.pathname + location.search); }
  function closeModal() {
    if (!modal.open || closing) return;
    closing = true;
    var r = modalOrigin && document.contains(modalOrigin) ? modalOrigin.getBoundingClientRect() : null;
    FX.popOut(modal, r).then(function () { closing = false; if (modal.open) modal.close(); });
  }
  document.getElementById('modalClose').addEventListener('click', closeModal);
  modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
  modal.addEventListener('cancel', function (e) { e.preventDefault(); closeModal(); });
  modal.addEventListener('close', function () {
    clearHash(); modalOrigin = null;
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  });
  window.addEventListener('popstate', route);
  window.addEventListener('hashchange', route);

  /* ------------------------------------------------------------ analytics (GoatCounter, opt-in) */
  function analytics() {
    var a = DATA.settings.analytics || {};
    if (isPreview || !a.enabled || !/^[a-z0-9][a-z0-9-]{0,49}$/.test(a.code || '')) return;
    if (/^(localhost|127\.|0\.0\.0\.0)/.test(location.hostname)) return;
    var q = 'p=' + encodeURIComponent(location.pathname) + '&t=' + encodeURIComponent(document.title) +
      '&r=' + encodeURIComponent(document.referrer || '') + '&s=' + encodeURIComponent(screen.width + ',' + screen.height + ',' + (window.devicePixelRatio || 1)) +
      '&rnd=' + Math.random().toString(36).slice(2);
    try { fetch('https://' + a.code + '.goatcounter.com/count?' + q, { mode: 'no-cors', credentials: 'omit', keepalive: true, referrerPolicy: 'origin' }).catch(function () {}); } catch (e) { /* */ }
  }

  ART.grain();
  setupChrome();
  load();
})();
