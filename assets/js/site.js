/*!
 * site.js — renders the portfolio from data/site.json.
 * No innerHTML anywhere: all content goes through PF.h (textContent / sanitised attributes).
 */
(function () {
  'use strict';
  var PF = window.PF, h = PF.h, icon = PF.icon;
  var root = document.documentElement;
  var reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  var fineMQ = window.matchMedia('(hover: hover) and (pointer: fine)');
  var isPreview = /[?&]preview=1\b/.test(location.search) && window.parent !== window;
  var DATA = null;
  var observers = [];
  var globeInst = null;
  var timers = [];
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
        main.replaceChildren(h('div', { class: 'nf' }, h('div', null,
          h('h1', null, 'Content could not be loaded'),
          h('p', null, 'Please refresh the page in a moment.'),
          h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { location.reload(); } }, 'Reload'))));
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
  function sectionHead(eyebrow, title, sub, id) {
    var t = h('h2', { class: 'section-title', id: id + '-title' });
    if (window.FX) FX.splitWords(t, title); else t.textContent = title;
    return h('div', { class: 'section-head reveal' },
      h('p', { class: 'eyebrow' }, eyebrow), t,
      sub ? h('p', { class: 'section-sub' }, sub) : null);
  }
  function wave(pos) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'wave wave--' + pos);
    svg.setAttribute('viewBox', '0 0 1440 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    [['M0,64 C240,100 480,100 720,70 C960,40 1200,10 1440,40 L1440,100 L0,100 Z', 'wave-soft'],
     ['M0,80 C320,40 560,110 860,78 C1120,50 1300,64 1440,72 L1440,100 L0,100 Z', '']].forEach(function (p) {
      var path = document.createElementNS(NS, 'path');
      path.setAttribute('d', p[0]);
      if (p[1]) path.setAttribute('class', p[1]);
      svg.appendChild(path);
    });
    return svg;
  }
  function socialLinks(list, cls) {
    if (!list.length) return null;
    return h('ul', { class: 'socials ' + (cls || '') },
      list.map(function (s) {
        var href = PF.safeUrl(s.url || '');
        if (!href) return null;
        return h('li', null, PF.link(href, { class: 'social', 'aria-label': s.label || href },
          icon(s.icon || PF.guessIcon(href)), h('span', { class: 'label' }, s.label || 'Link')));
      }));
  }
  function stagger(nodes) { nodes.forEach(function (n, i) { if (n) { n.classList.add('reveal'); n.style.setProperty('--i', String(i % 6)); } }); return nodes; }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('is-on');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('is-on'); }, 2600);
  }

  /* ------------------------------------------------------------ sections */
  function heroSection(p, socials) {
    var titles = (p.titles || []).filter(Boolean);
    var name = p.name || 'Your Name';
    var resume = PF.safeImg(p.resume || '') ? p.resume : '';
    var photo = PF.safeImg(p.photo || '');
    var initials = (p.initials || initialsOf(name)).slice(0, 3);
    var chips = [['code', 'Clean code'], ['shield', 'Secure by design'], ['zap', 'Fast & responsive']];
    return h('section', { id: 'home', class: 'hero', 'aria-labelledby': 'hero-title' },
      h('div', { class: 'container hero-grid' },
        h('div', { class: 'hero-copy' },
          p.openToWork ? h('p', { class: 'badge-open reveal' }, h('span', { class: 'pulse', 'aria-hidden': 'true' }), p.availability || 'Open to work') : null,
          h('p', { class: 'hero-hello reveal' }, "Hi, I'm"),
          heroName(name),
          titles.length ? h('p', { class: 'hero-role reveal' },
            h('span', { class: 'sr-only' }, titles.join(', ')),
            h('span', { class: 'typed', id: 'typed', 'aria-hidden': 'true' }, titles[0]),
            h('span', { class: 'caret', 'aria-hidden': 'true' })) : null,
          p.tagline ? h('p', { class: 'hero-tagline reveal' }, p.tagline) : null,
          h('div', { class: 'hero-cta reveal' },
            visible('projects').length ? h('a', { class: 'btn btn-primary', href: '#projects' }, 'View my work', icon('arrowRight')) : null,
            h('a', { class: 'btn', href: '#contact' }, icon('send'), 'Get in touch'),
            resume ? h('a', { class: 'btn', href: resume, download: '', type: 'application/pdf' }, icon('download'), 'Résumé') : null),
          socials.length ? h('div', { class: 'reveal' }, socialLinks(socials)) : null),
        h('div', { class: 'hero-visual reveal' },
          h('div', { class: 'scene', id: 'scene' },
            h('canvas', { class: 'globe globe-back', id: 'globeBack', 'aria-hidden': 'true' }),
            h('div', { class: 'scene-inner', id: 'sceneInner' },
              h('div', { class: 'avatar' },
                h('span', { class: 'avatar-ring', 'aria-hidden': 'true' }),
                photo ? h('img', { src: p.photo, alt: 'Portrait of ' + name, width: '400', height: '400', decoding: 'async', fetchpriority: 'high' }) : h('span', { class: 'avatar-initials', 'aria-hidden': 'true' }, initials)),
              chips.map(function (c, i) { return h('span', { class: 'float-chip fc-' + (i + 1), 'aria-hidden': 'true' }, h('span', { class: 'fc-icon' }, icon(c[0])), c[1]); })),
            h('canvas', { class: 'globe globe-front', id: 'globeFront', 'aria-hidden': 'true' })))),
      h('span', { class: 'scroll-cue', 'aria-hidden': 'true' }, h('span')));
  }
  function heroName(name) {
    var el = h('h1', { class: 'hero-name reveal', id: 'hero-title' });
    if (window.FX) FX.splitChars(el, name); else el.append(h('span', { class: 'grad-text' }, name));
    return el;
  }
  function initialsOf(n) { return String(n || '').split(/\s+/).filter(Boolean).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase() || '•'; }

  function aboutSection(p, stats) {
    if (!p.bio && !stats.length) return null;
    var bio = h('div', { class: 'prose reveal' }); bio.append(PF.md(p.bio || ''));
    var meta = h('div', { class: 'about-meta reveal' },
      p.location ? h('span', { class: 'meta-item chip' }, icon('pin'), p.location) : null,
      PF.isEmail(p.email) ? PF.link('mailto:' + p.email.trim(), { class: 'meta-item chip' }, icon('mail'), p.email.trim()) : null);
    return h('section', { id: 'about', class: 'section', 'aria-labelledby': 'about-title' },
      h('div', { class: 'container' },
        sectionHead('About me', 'A bit about who I am', null, 'about'),
        h('div', { class: 'about-grid' },
          h('div', null, bio, meta.childNodes.length ? meta : null),
          stats.length ? h('div', { class: 'stats' }, stagger(stats.map(function (s) {
            var n = Number(s.value);
            return h('div', { class: 'stat c3d', dataset: { tilt: '14' } },
              h('div', { class: 'stat-value grad-text pop pop-lg' },
                h('span', { class: 'count', dataset: { to: isFinite(n) ? String(n) : '0' } }, isFinite(n) ? '0' : String(s.value || '')),
                s.suffix || ''),
              h('div', { class: 'stat-label pop pop-sm' }, s.label || ''));
          }))) : null)));
  }

  function expertiseSection(list) {
    if (!list.length) return null;
    return h('section', { id: 'expertise', class: 'section', 'aria-labelledby': 'expertise-title' },
      h('div', { class: 'container' },
        sectionHead('What I do', 'Expertise', 'The areas I focus on and deliver in.', 'expertise'),
        h('div', { class: 'grid grid-3' }, stagger(list.map(function (e) {
          var pts = (e.points || []).filter(Boolean);
          return h('article', { class: 'exp-card c3d' },
            h('div', { class: 'exp-icon pop pop-xl' }, icon(e.icon || 'sparkle')),
            h('h3', { class: 'card-title pop' }, e.title || ''),
            e.description ? h('p', { class: 'card-text pop pop-sm' }, e.description) : null,
            pts.length ? h('ul', { class: 'ticks pop pop-sm' }, pts.map(function (t) { return h('li', null, icon('check'), t); })) : null);
        })))));
  }

  function skillsSection(list) {
    list = list.filter(function (g) { return (g.items || []).filter(Boolean).length; });
    if (!list.length) return null;
    var all = [];
    list.forEach(function (g) { g.items.forEach(function (s) { if (s && all.indexOf(s) === -1) all.push(s); }); });
    var marquee = all.length >= 4 ? h('div', { class: 'marquee', 'aria-hidden': 'true' }, [0, 1].map(function (r) {
      var row = r ? all.slice().reverse() : all;
      return h('div', { class: 'mq-row' + (r ? ' rev' : '') }, h('div', { class: 'mq-track' },
        [0, 1, 2, 3].map(function () { return row.map(function (s) { return h('span', { class: 'mq-item' }, h('span', { class: 'mq-dot' }), s); }); })));
    })) : null;
    return h('section', { id: 'skills', class: 'section', 'aria-labelledby': 'skills-title' },
      h('div', { class: 'container' },
        sectionHead('Toolbox', 'Skills', 'Languages, frameworks and tools I use regularly.', 'skills')),
      marquee,
      h('div', { class: 'container' },
        h('div', { class: 'grid grid-3' }, stagger(list.map(function (g) {
          return h('div', { class: 'skill-group c3d' },
            h('h3', { class: 'pop' }, g.group || 'Skills'),
            h('ul', { class: 'chips pop pop-sm' }, g.items.filter(Boolean).map(function (s) { return h('li', { class: 'chip' }, s); })));
        })))));
  }

  function sortedProjects() {
    var list = visible('projects').map(function (p, i) { return { p: p, i: i }; });
    list.sort(function (a, b) { return (b.p.featured ? 1 : 0) - (a.p.featured ? 1 : 0) || a.i - b.i; });
    return list.map(function (x) { return x.p; });
  }
  function projectsSection() {
    var list = sortedProjects();
    if (!list.length) return null;
    var cats = [];
    list.forEach(function (p) { var c = (p.category || '').trim(); if (c && cats.indexOf(c) === -1) cats.push(c); });
    var grid = h('div', { class: 'grid grid-3', id: 'projectGrid' });
    var cards = list.map(function (p) {
      var img = PF.safeImg(p.image || '');
      var card = h('article', { class: 'project c3d', dataset: { cat: (p.category || '').trim(), cursor: 'View' } },
        h('div', { class: 'project-media pop pop-xl' },
          img ? h('img', { src: p.image, alt: '', loading: 'lazy', decoding: 'async', width: '640', height: '360' }) : h('span', { class: 'ph' }, icon(catIcon(p.category))),
          p.featured ? h('span', { class: 'badge-featured' }, icon('star'), 'Featured') : null),
        h('div', { class: 'project-body' },
          h('div', { class: 'project-meta pop pop-sm' }, h('span', null, p.category || 'Project'), h('span', null, p.year || '')),
          h('h3', { class: 'card-title pop' }, h('button', { class: 'stretched', type: 'button', 'aria-haspopup': 'dialog', onclick: function (e) { openItem('project', p.slug, e.currentTarget.closest('.c3d')); } }, p.title || 'Untitled')),
          p.summary ? h('p', { class: 'card-text pop pop-sm' }, p.summary) : null,
          (p.tags || []).length ? h('ul', { class: 'chips' }, p.tags.filter(Boolean).slice(0, 5).map(function (t) { return h('li', { class: 'chip' }, t); })) : null,
          linkButtons(p, true)));
      return card;
    });
    stagger(cards).forEach(function (c) { grid.append(c); });
    var filters = cats.length > 1 ? h('div', { class: 'filters reveal', role: 'group', 'aria-label': 'Filter projects by category' },
      ['All'].concat(cats).map(function (c, i) {
        return h('button', { class: 'filter', type: 'button', 'aria-pressed': i === 0 ? 'true' : 'false', 'aria-controls': 'projectGrid', dataset: { cat: c }, onclick: onFilter }, c);
      })) : null;
    return h('section', { id: 'projects', class: 'section', 'aria-labelledby': 'projects-title' },
      h('div', { class: 'container' },
        sectionHead('Selected work', 'Projects', 'A few things I have designed, built or broken.', 'projects'),
        filters, grid,
        h('p', { class: 'sr-only', id: 'filterStatus', role: 'status', 'aria-live': 'polite' })));
  }
  function catIcon(c) {
    c = String(c || '').toLowerCase();
    if (/mobile|android|ios|flutter|app/.test(c)) return 'mobile';
    if (/sec|pentest|ctf|red|hack/.test(c)) return 'shield';
    if (/web|front|back/.test(c)) return 'web';
    if (/data|ml|ai/.test(c)) return 'cpu';
    return 'code';
  }
  function linkButtons(p, small) {
    var repo = PF.safeUrl(p.repo || ''), demo = PF.safeUrl(p.demo || '');
    if (!repo && !demo) return null;
    var cls = 'btn' + (small ? ' btn-sm' : '');
    return h('div', { class: small ? 'project-links' : 'modal-actions' },
      demo ? PF.link(demo, { class: cls + (small ? '' : ' btn-primary') }, icon('external'), 'Live demo', small ? h('span', { class: 'sr-only' }, ' for ' + (p.title || '')) : null) : null,
      repo ? PF.link(repo, { class: cls }, icon('git'), 'Source', small ? h('span', { class: 'sr-only' }, ' for ' + (p.title || '')) : null) : null);
  }
  function onFilter(e) {
    var btn = e.currentTarget, cat = btn.dataset.cat;
    if (btn.getAttribute('aria-pressed') === 'true') return;
    btn.parentNode.querySelectorAll('.filter').forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
    var cards = Array.prototype.slice.call(document.querySelectorAll('#projectGrid .project'));
    var show = function (c) { return cat === 'All' || c.dataset.cat === cat; };
    FX.filter(cards, show).then(function () {
      var shown = cards.filter(function (c) { return !c.hidden; }).length;
      var st = document.getElementById('filterStatus');
      if (st) st.textContent = shown + ' project' + (shown === 1 ? '' : 's') + ' shown';
    });
  }

  function journeySection(list) {
    if (!list.length) return null;
    var icons = { work: 'briefcase', education: 'education', achievement: 'award', volunteer: 'user', other: 'sparkle' };
    return h('section', { id: 'journey', class: 'section', 'aria-labelledby': 'journey-title' },
      h('div', { class: 'container' },
        sectionHead('Journey', 'Experience & education', null, 'journey'),
        h('ol', { class: 'timeline' }, stagger(list.map(function (x) {
          var when = [PF.fmtDate(x.start), x.start ? (x.end ? PF.fmtDate(x.end) : 'Present') : PF.fmtDate(x.end)].filter(Boolean).join(' — ');
          var hl = (x.highlights || []).filter(Boolean);
          return h('li', { class: 'tl-item c3d', dataset: { tilt: '4' } },
            h('span', { class: 'tl-node', 'aria-hidden': 'true' }, icon(icons[x.type] || 'sparkle')),
            when ? h('span', { class: 'tl-when' }, when) : null,
            h('h3', { class: 'card-title' }, x.role || ''),
            (x.org || x.location) ? h('p', { class: 'tl-org' }, [x.org, x.location].filter(Boolean).join(' · ')) : null,
            x.summary ? h('p', { class: 'card-text' }, x.summary) : null,
            hl.length ? h('ul', null, hl.map(function (t) { return h('li', null, t); })) : null);
        })))));
  }

  function certsSection(list) {
    if (!list.length) return null;
    return h('section', { id: 'certifications', class: 'section', 'aria-labelledby': 'certifications-title' },
      h('div', { class: 'container' },
        sectionHead('Credentials', 'Certifications', null, 'certifications'),
        h('div', { class: 'grid grid-2' }, stagger(list.map(function (c) {
          var url = PF.safeUrl(c.url || '');
          return h('article', { class: 'cert c3d', dataset: { tilt: '10' } },
            h('span', { class: 'cert-icon pop pop-xl' }, icon('award')),
            h('div', { class: 'pop' },
              h('h3', null, c.name || ''),
              h('p', null, [c.issuer, PF.fmtDate(c.date)].filter(Boolean).join(' · ')),
              url ? PF.link(url, { class: 'verify' }, 'Verify credential', h('span', { class: 'sr-only' }, ' for ' + (c.name || '')), icon('external')) : null));
        })))));
  }

  function writeupsSection(list) {
    if (!list.length) return null;
    return h('section', { id: 'writeups', class: 'section', 'aria-labelledby': 'writeups-title' },
      h('div', { class: 'container' },
        sectionHead('Writeups', 'Notes & writeups', 'Things I have learned, solved or researched.', 'writeups'),
        h('div', { class: 'grid grid-3' }, stagger(list.map(function (w) {
          var cover = PF.safeImg(w.cover || '');
          var ext = PF.safeUrl(w.url || '');
          var hasBody = !!(w.body && w.body.trim());
          var action = hasBody
            ? h('button', { class: 'stretched', type: 'button', 'aria-haspopup': 'dialog', onclick: function (e) { openItem('writeup', w.slug, e.currentTarget.closest('.c3d')); } }, w.title || 'Untitled')
            : (ext ? PF.link(ext, { class: 'stretched' }, w.title || 'Untitled') : h('span', null, w.title || 'Untitled'));
          return h('article', { class: 'post c3d', dataset: (hasBody || ext) ? { cursor: 'Read' } : null },
            cover ? h('div', { class: 'post-cover pop pop-xl' }, h('img', { src: w.cover, alt: '', loading: 'lazy', decoding: 'async', width: '640', height: '320' })) : null,
            h('div', { class: 'post-body' },
              w.date ? h('time', { class: 'post-date', datetime: w.date }, PF.fmtDate(w.date)) : null,
              h('h3', { class: 'card-title pop' }, action),
              w.summary ? h('p', { class: 'card-text' }, w.summary) : null,
              (w.tags || []).length ? h('ul', { class: 'chips' }, w.tags.filter(Boolean).map(function (t) { return h('li', { class: 'chip' }, t); })) : null,
              (hasBody || ext) ? h('span', { class: 'read-more', 'aria-hidden': 'true' }, 'Read', icon('arrowRight')) : null));
        })))));
  }

  function contactSection(p, s, socials) {
    var email = PF.isEmail(p.email) ? p.email.trim() : '';
    var fs = formspreeUrl(s.formspree);
    if (!email && !fs && !socials.length) return null;
    var lines = [];
    if (email) lines.push(PF.link('mailto:' + email, { class: 'contact-line c3d', dataset: { tilt: '8' } }, h('span', { class: 'cert-icon pop pop-lg' }, icon('mail')), h('div', null, h('small', null, 'Email'), h('span', null, email))));
    socials.filter(function (x) { return !/^mailto:/i.test(x.url || ''); }).slice(0, 3).forEach(function (x) {
      var u = PF.safeUrl(x.url || ''); if (!u) return;
      lines.push(PF.link(u, { class: 'contact-line c3d', dataset: { tilt: '8' } }, h('span', { class: 'cert-icon pop pop-lg' }, icon(x.icon || PF.guessIcon(u))), h('div', null, h('small', null, x.label || 'Link'), h('span', null, u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')))));
    });
    var form = (email || fs) ? buildForm(email, fs) : null;
    return h('section', { id: 'contact', class: 'section', 'aria-labelledby': 'contact-title' },
      h('div', { class: 'container contact-grid' },
        h('div', null,
          sectionHead('Contact', "Let's work together", s.contactIntro || null, 'contact'),
          h('div', { class: 'contact-lines' }, stagger(lines))),
        form));
  }
  function formspreeUrl(u) { return (typeof u === 'string' && /^https:\/\/formspree\.io\/f\/[A-Za-z0-9]{4,20}$/.test(u.trim())) ? u.trim() : ''; }
  function buildForm(email, fs) {
    var status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
    var submit = h('button', { class: 'btn btn-primary', type: 'submit' }, icon('send'), 'Send message');
    var form = h('form', { class: 'form glass reveal', novalidate: '', 'aria-label': 'Contact form' },
      h('div', { class: 'form-row' },
        h('div', { class: 'field' }, h('label', { for: 'cf-name' }, 'Name'), h('input', { id: 'cf-name', name: 'name', type: 'text', autocomplete: 'name', required: '', maxlength: '100' })),
        h('div', { class: 'field' }, h('label', { for: 'cf-email' }, 'Email'), h('input', { id: 'cf-email', name: 'email', type: 'email', autocomplete: 'email', required: '', maxlength: '200' }))),
      h('div', { class: 'field' }, h('label', { for: 'cf-msg' }, 'Message'), h('textarea', { id: 'cf-msg', name: 'message', required: '', maxlength: '5000', rows: '6' })),
      h('div', { class: 'hp', 'aria-hidden': 'true' }, h('label', { for: 'cf-hp' }, 'Leave this field empty'), h('input', { id: 'cf-hp', name: '_gotcha', type: 'text', tabindex: '-1', autocomplete: 'off' })),
      submit, status,
      h('p', { class: 'form-note' }, fs ? 'Messages are delivered via Formspree.' : 'This opens your email app with the message ready to send.'));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = form.elements;
      var name = f.name.value.trim(), from = f.email.value.trim(), msg = f.message.value.trim();
      status.className = 'form-status';
      if (f._gotcha.value) { status.textContent = 'Thanks!'; form.reset(); return; } // honeypot: silently drop
      if (!name || !PF.isEmail(from) || msg.length < 5) {
        status.className = 'form-status err';
        status.textContent = !name ? 'Please enter your name.' : !PF.isEmail(from) ? 'Please enter a valid email address.' : 'Please write a short message.';
        (!name ? f.name : !PF.isEmail(from) ? f.email : f.message).focus();
        return;
      }
      var mailto = function () {
        if (!email) { status.className = 'form-status err'; status.textContent = 'Sorry, the message could not be sent. Please try again later.'; return; }
        var body = msg + '\n\n— ' + name + ' <' + from + '>';
        location.href = 'mailto:' + email + '?subject=' + encodeURIComponent('Portfolio contact from ' + name) + '&body=' + encodeURIComponent(body);
        status.className = 'form-status ok'; status.textContent = 'Your email app should open now.';
      };
      if (!fs) { mailto(); return; }
      submit.disabled = true; status.textContent = 'Sending…';
      fetch(fs, { method: 'POST', headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name, email: from, message: msg, _gotcha: '' }), referrerPolicy: 'no-referrer' })
        .then(function (r) { if (!r.ok) throw new Error(String(r.status)); status.className = 'form-status ok'; status.textContent = 'Thanks! Your message has been sent.'; form.reset(); })
        .catch(function () { status.textContent = ''; mailto(); })
        .then(function () { submit.disabled = false; });
    });
    return form;
  }

  function footer(p, s, socials) {
    var f = document.getElementById('footer');
    f.replaceChildren(h('div', { class: 'container footer-inner' },
      h('div', null,
        h('p', null, '© ' + new Date().getFullYear() + ' ' + (p.name || '')),
        s.footerNote ? h('p', { class: 'note' }, s.footerNote) : null),
      socialLinks(socials)));
  }

  /* ------------------------------------------------------------ render */
  function render() {
    var d = DATA, p = d.profile, s = d.settings;
    observers.forEach(function (o) { o.disconnect(); }); observers = [];
    timers.forEach(clearTimeout); timers = [];
    if (PF.isHex(s.accentA)) root.style.setProperty('--accent-a', s.accentA);
    if (PF.isHex(s.accentB)) root.style.setProperty('--accent-b', s.accentB);
    if (isPreview && s.siteTitle) document.title = s.siteTitle;

    var socials = visible('socials').filter(function (x) { return PF.safeUrl(x.url || ''); });
    document.getElementById('brandMark').textContent = (p.initials || initialsOf(p.name)).slice(0, 3);
    document.getElementById('brandName').textContent = p.name || '';

    var sections = [
      ['home', 'Home', heroSection(p, socials)],
      ['about', 'About', aboutSection(p, visible('stats'))],
      ['expertise', 'Expertise', expertiseSection(visible('expertise'))],
      ['skills', 'Skills', skillsSection(visible('skills'))],
      ['projects', 'Projects', projectsSection()],
      ['journey', 'Journey', journeySection(visible('experience'))],
      ['certifications', 'Certifications', certsSection(visible('certifications'))],
      ['writeups', 'Writeups', writeupsSection(visible('writeups'))],
      ['contact', 'Contact', contactSection(p, s, socials)]
    ].filter(function (x) { return x[2]; });

    var frag = document.createDocumentFragment();
    var alt = false;
    sections.forEach(function (x, i) {
      var el = x[2];
      if (i > 0) {
        alt = !alt;
        if (alt) { el.classList.add('section--alt'); el.prepend(wave('top')); el.append(wave('bottom')); }
      }
      frag.append(el);
    });
    frag.append(h('button', { class: 'icon-btn to-top', id: 'toTop', type: 'button', 'aria-label': 'Back to top', onclick: function () { window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' }); } }, icon('arrowUp')));
    main.replaceChildren(frag);

    var list = document.getElementById('navList');
    list.replaceChildren.apply(list, sections.filter(function (x) { return x[0] !== 'home'; }).map(function (x) {
      return h('li', null, h('a', { href: '#' + x[0], dataset: { sec: x[0] } }, x[1]));
    }));
    footer(p, s, socials);
    enhance();
  }

  /* ------------------------------------------------------------ effects */
  function enhance() {
    // reveal on scroll
    var els = document.querySelectorAll('.reveal');
    if (reduced() || !('IntersectionObserver' in window)) els.forEach(function (e) { e.classList.add('is-in'); });
    else {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          var t = en.target, i = Number(t.style.getPropertyValue('--i')) || 0;
          t.classList.add('is-in'); io.unobserve(t);
          // after the entrance, drop the stagger delay so hover/tilt feels instant
          setTimeout(function () { t.style.setProperty('--i', '0'); t.classList.add('is-done'); }, 1100 + i * 90);
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
      els.forEach(function (e) { io.observe(e); });
      observers.push(io);
    }
    // count-up
    var counters = document.querySelectorAll('.count');
    var countIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { countUp(en.target); countIO.unobserve(en.target); } });
    }, { threshold: 0.5 });
    counters.forEach(function (c) { countIO.observe(c); });
    observers.push(countIO);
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
    // hero: continuous gradient across split letters + 3D globe scene
    var hn = document.querySelector('.hero-name');
    if (hn && window.FX && hn.querySelector('.char')) {
      FX.gradientChars(hn);
      setTimeout(function () { hn.classList.add('chars-done'); }, 2200);
    }
    if (globeInst) globeInst.stop();
    globeInst = window.FX ? FX.globe(document.getElementById('globeBack'), document.getElementById('globeFront'), document.getElementById('scene')) : null;
    if (window.FX) FX.scene(document.getElementById('scene'), document.getElementById('sceneInner'), globeInst);
    typing();
    requestAnimationFrame(function () { window.dispatchEvent(new Event('scroll')); });
  }
  function countUp(el) {
    var to = Number(el.dataset.to) || 0;
    var dec = (String(el.dataset.to).split('.')[1] || '').length;
    if (reduced() || to === 0) { el.textContent = to.toFixed(dec); return; }
    var t0 = performance.now(), dur = 1400;
    (function step(t) {
      var k = Math.min(1, (t - t0) / dur), v = to * (1 - Math.pow(1 - k, 3));
      el.textContent = v.toFixed(dec);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }
  function typing() {
    var el = document.getElementById('typed');
    var titles = (DATA.profile.titles || []).filter(Boolean);
    if (!el || titles.length < 1) return;
    if (reduced()) {
      if (titles.length > 1) { var k = 0; (function rot() { el.textContent = titles[k++ % titles.length]; timers.push(setTimeout(rot, 3000)); })(); }
      return;
    }
    timers.push(setTimeout(function () { typingLoop(el, titles); }, 1800));
  }
  function typingLoop(el, titles) {
    if (titles.length < 2) return;
    var i = 0, j = titles[0].length, deleting = true;
    (function tick() {
      var word = titles[i % titles.length];
      j += deleting ? -1 : 1;
      el.textContent = word.slice(0, Math.max(0, j));
      var delay = deleting ? 40 : 80;
      if (!deleting && j >= word.length) { deleting = true; delay = 1800; }
      else if (deleting && j <= 0) { deleting = false; i++; delay = 350; }
      timers.push(setTimeout(tick, delay));
    })();
  }

  /* ------------------------------------------------------------ nav, theme, scroll */
  function setupChrome() {
    var nav = document.getElementById('nav'), links = document.getElementById('navLinks'), burger = document.getElementById('navBurger');
    var progress = document.getElementById('progress'), themeBtn = document.getElementById('themeToggle');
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
      if (meta) meta.setAttribute('content', t === 'dark' ? '#08070f' : '#f7f5fc');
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
      var y = window.scrollY, max = document.documentElement.scrollHeight - window.innerHeight;
      progress.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, y / max) : 0) + ')';
      nav.classList.toggle('is-scrolled', y > 10);
      var menuOpen = links.classList.contains('is-open');
      if (!menuOpen && !nav.contains(document.activeElement)) {
        if (y > lastY + 6 && y > 140) nav.classList.add('is-hidden');
        else if (y < lastY - 6) nav.classList.remove('is-hidden');
      }
      if (y < 140) nav.classList.remove('is-hidden');
      var tt = document.getElementById('toTop'); if (tt) tt.classList.toggle('is-on', y > 700);
      var vh = window.innerHeight;
      document.querySelectorAll('.timeline').forEach(function (tl) {
        var r = tl.getBoundingClientRect();
        tl.style.setProperty('--tp', Math.min(1, Math.max(0, (vh * 0.65 - r.top) / r.height)).toFixed(3));
      });
      var sc = document.getElementById('scene');
      if (sc && !reduced()) sc.style.setProperty('--hs', Math.min(1, Math.max(0, y / (vh * 0.9))).toFixed(3));
      lastY = y; ticking = false;
    }
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
    nav.addEventListener('focusin', function () { nav.classList.remove('is-hidden'); });
    onScroll();

    // cursor glow (desktop only)
    var glow = document.getElementById('cursorGlow');
    if (fineMQ.matches && !reduced()) {
      var gx = 0, gy = 0, pending = false;
      window.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse') return;
        gx = e.clientX; gy = e.clientY; glow.classList.add('is-on');
        if (!pending) { pending = true; requestAnimationFrame(function () { glow.style.transform = 'translate3d(' + gx + 'px,' + gy + 'px,0)'; pending = false; }); }
      }, { passive: true });
      document.addEventListener('pointerleave', function () { glow.classList.remove('is-on'); });
    }
    // whole card is clickable (the inner button stays the keyboard/AT target)
    document.addEventListener('click', function (e) {
      var card = e.target.closest && e.target.closest('.project, .post');
      if (!card || e.target.closest('a, button')) return;
      var b = card.querySelector('.stretched'); if (b && b.click) b.click();
    });
    FX.tilt();
    FX.magnetic('.btn, .social, .icon-btn:not(.modal-close), .filter');
    FX.cursor();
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
    } }, icon('link'), 'Share link');
    var ext = kind === 'writeup' ? PF.safeUrl(it.url || '') : '';
    PF.fill(modalBody,
      img ? h('div', { class: 'modal-media' }, h('img', { src: img, alt: '', width: '820', height: '410', decoding: 'async' })) : null,
      h('div', { class: 'modal-content' + (img ? '' : ' no-media') },
        h('p', { class: 'eyebrow' }, kind === 'project' ? [it.category || 'Project', it.year].filter(Boolean).join(' · ') : (PF.fmtDate(it.date) || 'Writeup')),
        h('h2', { class: 'modal-title', id: 'modalTitle' }, it.title || ''),
        (it.tags || []).length ? h('ul', { class: 'chips' }, it.tags.filter(Boolean).map(function (t) { return h('li', { class: 'chip' }, t); })) : null,
        kind === 'project' ? linkButtons(it, false) : h('div', { class: 'modal-actions' }, ext ? PF.link(ext, { class: 'btn btn-sm' }, icon('external'), 'Original post') : null),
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
    clearHash();
    modalOrigin = null;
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

  setupChrome();
  load();
})();
