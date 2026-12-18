/* ==========================================================================
   Renders the editable data files in /data (publications, news, members)
   and keeps the research-page contents bar in step with scrolling.
   ========================================================================== */
(function () {
  'use strict';

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function isExternal(href) { return /^https?:\/\//.test(href); }
  function linkAttrs(href) {
    return 'href="' + esc(href) + '"' + (isExternal(href) ? ' target="_blank" rel="noopener"' : '');
  }

  /* ---------- Publications ---------- */

  // Manuscripts in preparation (status: "in-prep") are listed first on the publications page
  // and left out of the home page and research-page summaries.
  var ALL_PUBS = (window.LAB_PUBLICATIONS || []).slice().sort(function (a, b) { return (b.year || 9999) - (a.year || 9999); });
  var PUBS = ALL_PUBS.filter(function (p) { return p.status !== 'in-prep'; });
  var HIGHLIGHT = window.LAB_HIGHLIGHT_AUTHORS || [];

  function groupOf(p) { return p.status === 'in-prep' ? 'In preparation' : String(p.year); }

  function authorsHTML(authors) {
    var html = esc(authors);
    HIGHLIGHT.forEach(function (name) {
      html = html.split(esc(name)).join('<strong>' + esc(name) + '</strong>');
    });
    return html;
  }

  function pubHref(p) {
    if (p.url) return p.url;
    if (p.doi) return 'https://doi.org/' + p.doi;
    return '';
  }

  // Typeset chemical formulae in titles, e.g. "CO2" -> "CO₂".
  function titleHTML(t) {
    return esc(t).replace(/\bCO2\b/g, 'CO₂');
  }

  function venueHTML(p) {
    var parts = [];
    if (p.journal) {
      var v = '<i>' + esc(p.journal) + '</i>';
      if (p.volume) v += ', ' + esc(p.volume) + (p.issue ? '(' + esc(p.issue) + ')' : '');
      if (p.article) v += ', ' + esc(p.article);
      parts.push(v + '.');
    }
    if (p.note) parts.push(esc(p.note) + '.');
    var s = parts.join(' ');
    if (p.doi) s += '<a class="pub-doi" ' + linkAttrs('https://doi.org/' + p.doi) + '>doi:' + esc(p.doi) + '</a>';
    else if (p.url) s += '<a class="pub-doi" ' + linkAttrs(p.url) + '>Link</a>';
    if (p.pdf) s += '<a class="pub-doi" ' + linkAttrs(p.pdf) + '>PDF</a>';
    return s;
  }

  function pubHTML(p, showYear) {
    var href = pubHref(p);
    var title = href ? '<a ' + linkAttrs(href) + '>' + titleHTML(p.title) + '</a>' : titleHTML(p.title);
    return '<article class="pub">' +
      (showYear ? '<div class="pub-year">' + esc(p.year) + '</div>' : '') +
      '<div><h3 class="pub-title">' + title + '</h3>' +
      '<p class="pub-authors">' + authorsHTML(p.authors) + '</p>' +
      '<p class="pub-venue">' + venueHTML(p) + '</p></div>' +
      '</article>';
  }

  $$('[data-pubs="latest"]').forEach(function (el) {
    var n = parseInt(el.getAttribute('data-limit') || '3', 10);
    el.innerHTML = PUBS.slice(0, n).map(function (p) { return pubHTML(p, true); }).join('');
  });

  $$('[data-pubs-related]').forEach(function (el) {
    var theme = el.getAttribute('data-pubs-related');
    var items = PUBS.filter(function (p) { return (p.themes || []).indexOf(theme) !== -1; }).slice(0, 4);
    if (!items.length) {
      el.innerHTML = '<li>Publications on this theme will appear here.</li>';
      return;
    }
    el.innerHTML = items.map(function (p) {
      var href = pubHref(p);
      var t = href ? '<a ' + linkAttrs(href) + '>' + titleHTML(p.title) + '</a>' : titleHTML(p.title);
      return '<li><span class="yr">' + esc(p.year) + '</span><span>' + t + '. <i>' + esc(p.journal) + '</i></span></li>';
    }).join('');
  });

  var pubRoot = $('[data-pubs="all"]');
  if (pubRoot) {
    var search = $('#pub-search');
    var filterWrap = $('[data-pub-filters]');
    var countEl = $('[data-pub-count]');
    var state = { q: '', year: 'all' };
    var years = ALL_PUBS.map(groupOf).filter(function (y, i, a) { return a.indexOf(y) === i; });

    if (filterWrap) {
      filterWrap.innerHTML = ['all'].concat(years).map(function (y) {
        return '<button type="button" class="filter" data-year="' + esc(y) + '" aria-pressed="' + (y === 'all') + '">' +
          (y === 'all' ? 'All' : esc(y)) + '</button>';
      }).join('');
      filterWrap.addEventListener('click', function (e) {
        var btn = e.target.closest('.filter');
        if (!btn) return;
        state.year = btn.getAttribute('data-year');
        $$('.filter', filterWrap).forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
        renderAll();
      });
    }
    if (search) {
      search.addEventListener('input', function () { state.q = search.value.trim().toLowerCase(); renderAll(); });
    }

    var renderAll = function () {
      var list = ALL_PUBS.filter(function (p) {
        if (state.year !== 'all' && groupOf(p) !== state.year) return false;
        if (!state.q) return true;
        return (p.title + ' ' + p.authors + ' ' + (p.journal || '') + ' ' + groupOf(p)).toLowerCase().indexOf(state.q) !== -1;
      });
      if (countEl) countEl.textContent = list.length + ' of ' + ALL_PUBS.length + ' entries';
      if (!list.length) {
        pubRoot.innerHTML = '<div class="empty"><b>No matching publications</b>Try a different word or year.</div>';
        return;
      }
      var html = '';
      years.forEach(function (y) {
        var group = list.filter(function (p) { return groupOf(p) === y; });
        if (!group.length) return;
        var heading = y === 'In preparation' ? 'In prep.' : esc(y);
        var noun = y === 'In preparation' ? ' manuscript' : ' paper';
        html += '<section class="year-group"><h2>' + heading + '<span>' + group.length + noun + (group.length > 1 ? 's' : '') + '</span></h2><div>' +
          group.map(function (p) { return pubHTML(p, false); }).join('') + '</div></section>';
      });
      pubRoot.innerHTML = html;
    };
    renderAll();
  }

  /* ---------- Conference presentations and theses ---------- */

  var presRoot = $('[data-presentations]');
  if (presRoot) {
    var PRES = (window.LAB_PRESENTATIONS || []).slice().sort(function (a, b) { return b.year - a.year; });
    // Shown with the paper layout: a meeting reads like a journal, a thesis like a note.
    var asPub = function (p) {
      var thesis = p.type === 'thesis';
      return { year: p.year, authors: p.authors, title: p.title, journal: thesis ? '' : p.meeting,
        note: thesis ? p.meeting : '', article: p.number, doi: p.doi, url: p.url };
    };
    var presGroups = [
      { label: 'Conference presentations', one: 'abstract', many: 'abstracts', items: PRES.filter(function (p) { return p.type !== 'thesis'; }) },
      { label: 'Theses', one: 'thesis', many: 'theses', items: PRES.filter(function (p) { return p.type === 'thesis'; }) }
    ].filter(function (g) { return g.items.length; });
    if (!presGroups.length) {
      presRoot.closest('section').hidden = true;
    } else {
      presRoot.innerHTML = presGroups.map(function (g) {
        return '<section class="pub-group"><h3>' + g.label + '<span>' + g.items.length + ' ' + (g.items.length > 1 ? g.many : g.one) + '</span></h3><div>' +
          g.items.map(function (p) { return pubHTML(asPub(p), true); }).join('') + '</div></section>';
      }).join('');
    }
  }

  /* ---------- News ---------- */

  function formatDate(d) {
    var parts = String(d).split('-');
    if (parts.length > 1) return MONTHS[parseInt(parts[1], 10) - 1] + ' ' + parts[0];
    return parts[0];
  }

  $$('[data-news]').forEach(function (el) {
    var n = parseInt(el.getAttribute('data-limit') || '99', 10);
    var items = (window.LAB_NEWS || []).slice(0, n);
    el.innerHTML = items.map(function (item) {
      var title = item.link ? '<a ' + linkAttrs(item.link) + '>' + esc(item.title) + '</a>' : esc(item.title);
      return '<article class="news-item"><time datetime="' + esc(item.date) + '">' + esc(formatDate(item.date)) + '</time>' +
        '<div><h3>' + title + '</h3>' + (item.text ? '<p>' + esc(item.text) + '</p>' : '') + '</div></article>';
    }).join('');
  });

  /* ---------- Members ---------- */

  var GROUPS = [
    { id: 'postdoc', label: 'Postdoctoral researchers' },
    { id: 'grad', label: 'Graduate students' },
    { id: 'undergrad', label: 'Undergraduate researchers' },
    { id: 'staff', label: 'Staff' }
  ];

  function initials(name) {
    return String(name).split(/\s+/).filter(Boolean).map(function (w) { return w[0]; }).slice(0, 2).join('').toUpperCase();
  }

  // A member profile, laid out like the PI's: photo on the left, details on the right.
  function personHTML(m) {
    var photo = m.photo
      ? '<img src="' + esc(m.photo) + '" alt="' + esc(m.name) + '" loading="lazy">'
      : '<span class="initials" aria-hidden="true">' + esc(initials(m.name)) + '</span>';
    var name = m.url ? '<a ' + linkAttrs(m.url) + '>' + esc(m.name) + '</a>' : esc(m.name);
    var role = esc(m.role) + (m.position ? ' · ' + esc(m.position) : '');

    var links = '';
    if (m.email) links += '<a class="px-btn px-btn-primary" href="mailto:' + esc(m.email) + '">Email</a>';
     if (m.url) links += '<a class="px-btn" ' + linkAttrs(m.url) + '>' + esc(m.urlLabel || 'Website') + '</a>';

    var education = '';
    if (Array.isArray(m.education) && m.education.length) {
      education = '<section><h4>Education</h4><ul class="cv">' + m.education.map(function (e) {
        return '<li><span class="cv-years">' + esc(e[0]) + '</span><div><b>' + esc(e[1]) + '</b><span>' + esc(e[2] || '') + '</span></div></li>';
      }).join('') + '</ul></section>';
    } else if (m.education) {
      education = '<section><h4>Education</h4><p>' + esc(m.education) + '</p></section>';
    }
    var research = '';
    if (m.research || m.researchInterests || m.skills) {
      research = '<section>' +
        (m.research ? '<h4>Current research</h4><p>' + titleHTML(m.research) + '</p>' : '') +
        (m.researchInterests ? '<h4>Research interests</h4><p>' + esc(m.researchInterests) + '</p>' : '') +
        (m.skills ? '<h4>Skills</h4><p>' + esc(m.skills) + '</p>' : '') +
        '</section>';
    }
    var projects = m.projects && m.projects.length
      ? '<section><h4>Selected projects</h4><ul class="plain-list">' +
        m.projects.map(function (p) { return '<li>' + titleHTML(p) + '</li>'; }).join('') + '</ul></section>'
      : '';
    var interests = m.interests ? '<section><h4>Outside the lab</h4><p>' + esc(m.interests) + '</p></section>' : '';

    return '<article class="member' + (m.placeholder ? ' is-placeholder' : '') + '">' +
      '<div class="member-photo">' + photo + '</div>' +
      '<div class="member-body">' +
      '<p class="member-role">' + role + '</p>' +
      '<h3>' + name + '</h3>' +
      (m.bio ? m.bio.split(/\n\s*\n/).map(p =>
        '<p class="member-bio">' + esc(p) + '</p>'
      ).join('') : '') +
      (links ? '<p class="member-links">' + links + '</p>' : '') +
      (education || research ? '<div class="facts">' + education + research + '</div>' : '') +
      (projects || interests ? '<div class="facts">' + projects + interests + '</div>' : '') +
      '</div></article>';
  }

  var membersRoot = $('[data-members]');
  if (membersRoot) {
    // Entries still marked `placeholder: true` stay in the data file but are not shown.
    var members = (window.LAB_MEMBERS || []).filter(function (m) { return !m.placeholder; });
    const profile = {
      name: "Muhtasim Haque Nahian",
      role: "M.S. Student",
      position: "Graduate Research Assistant",
      group: "grad",
      photo: "assets/img/people/muhtasim_h_nahian.png",
      email: "mnahia1@lsu.edu",
      url: "https://sites.google.com/view/nahianmh",
      urlLabel: "Personal Website",
      bio: [
        "Muhtasim is an M.S. student in Oceanography and Coastal Sciences at Louisiana State University (LSU). He joined the lab as a Graduate Research Assistant under the supervision of Dr. Wengui Liang. His current research focuses on seasonal weather forecasting across the contiguous United States.",
        "From his undergraduate studies through his professional career, Muhtasim has gained diverse research and practical experience in water resources and atmospheric science. Before joining LSU, he worked as a Research Assistant at his alma mater in Bangladesh. His professional experience includes integrated urban drainage modeling, coastal climate resilience planning, hydrologic analysis for an integrated growth network development study, and hydro-biological modeling to assess fish spawning habitat suitability in the Halda River."
      ].join("\n\n"),
      education: [
        ["2026–", "M.S., Oceanography and Coastal Sciences", "Louisiana State University (in progress)"],
        ["2019–2024", "B.Sc. (Engg.) in Water Resources Engineering", "Bangladesh University of Engineering and Technology (BUET)"]
      ],
      researchInterests: "Climate data analysis, hydrologic and hydrodynamic analysis, and geospatial analysis."
    };

    if (!members.some(m => m.email === profile.email || m.name === profile.name)) {
      members.push(profile);
    }
    var html = '';
    var used = GROUPS.filter(function (g) { return members.some(function (m) { return m.group === g.id; }); });
    var byGroup = function (g) { return members.filter(function (m) { return m.group === g.id; }); };
    if (!members.length) {
      html = '<div class="empty"><b>Group members</b>will be listed here.</div>';
    } else if (members.length <= 8) {
      // Small group: one list in group order; each profile already shows its role.
      var ordered = [];
      used.forEach(function (g) { ordered = ordered.concat(byGroup(g)); });
      html = '<div class="members">' + ordered.map(personHTML).join('') + '</div>';
    } else {
      used.forEach(function (g) {
        var list = byGroup(g);
        html += '<div class="group-label"><h3>' + g.label + '</h3><span>' + list.length + '</span></div>' +
          '<div class="members">' + list.map(personHTML).join('') + '</div>';
      });
    }
    var alumni = window.LAB_ALUMNI || [];
    if (alumni.length) {
      html += '<div class="group-label"><h3>Former members</h3><span>' + alumni.length + '</span></div>' +
        '<ul class="related">' + alumni.map(function (a) {
          return '<li><span class="yr">' + esc(a.years || '') + '</span><span><b>' + esc(a.name) + '</b>, ' + esc(a.role || '') +
            (a.now ? '; now ' + esc(a.now) : '') + '</span></li>';
        }).join('') + '</ul>';
    }
    membersRoot.innerHTML = html;
  }

  /* ---------- Research contents bar ---------- */

  var tocLinks = $$('.toc a');
  if (tocLinks.length && 'IntersectionObserver' in window) {
    var tocObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        tocLinks.forEach(function (a) {
          a.classList.toggle('is-active', a.getAttribute('href') === '#' + entry.target.id);
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    $$('.r-block[id]').forEach(function (s) { tocObserver.observe(s); });
  }

  /* ---------- Footer year ---------- */

  $$('[data-current-year]').forEach(function (el) { el.textContent = new Date().getFullYear(); });

  /* ---------- Weather in Baton Rouge now ---------- */

  // The latest observation at Baton Rouge Metropolitan Airport (KBTR), from the National Weather
  // Service. Kept for ten minutes per visit; the element stays hidden if anything goes wrong.
  var liveEl = $('[data-live-weather]');
  if (liveEl && window.fetch) {
    var KEY = 'lab-kbtr', show = function (o) {
      var f = Math.round(o.c * 9 / 5 + 32);
      liveEl.querySelector('[data-live-text]').textContent = f + '°F, ' + o.text.toLowerCase();
      liveEl.title = 'Observed ' + new Date(o.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ' at Baton Rouge Metro Airport (NWS)';
      liveEl.hidden = false;
    };
    var cached = null;
    try { cached = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { /* storage blocked */ }
    if (cached && Date.now() - cached.at < 600000) {
      show(cached);
    } else {
      fetch('https://api.weather.gov/stations/KBTR/observations/latest')
        .then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
        .then(function (j) {
          var p = j.properties || {}, c = p.temperature && p.temperature.value;
          if (c == null || !p.textDescription) return;
          var o = { c: c, text: p.textDescription, time: p.timestamp, at: Date.now() };
          try { sessionStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* storage blocked */ }
          show(o);
        })
        .catch(function () { /* leave it hidden */ });
    }
  }

  /* ---------- The top bar gets a backing once the page scrolls past the opening ---------- */

  var topbar = $('.topbar');
  if (topbar) {
    var opening = $('[data-flood]');
    var onBar = function () {
      var limit = opening ? opening.getBoundingClientRect().bottom - 80 : 10 - window.scrollY;
      topbar.classList.toggle('is-solid', opening ? limit < 0 : window.scrollY > 10);
    };
    window.addEventListener('scroll', onBar, { passive: true });
    onBar();
  }

  /* ---------- Pixel icons ---------- */

  // Small bitmaps, one character a pixel, drawn as crisp SVG in the current text colour.
  var ICONS = {
    gauge: [
      '.....#......', '....###.....', '....###.....', '.....#......', '............', '...######...',
      '...#....#...', '...#....#...', '...######...', '...######...', '...######...', '..########..'
    ],
    grid: [
      '#############', '#...#...#...#', '#...#...#...#', '#...#...#...#', '#############', '#...#####...#',
      '#...#####...#', '#...#####...#', '#############', '#...#...#...#', '#...#...#...#', '#...#...#...#', '#############'
    ],
    budget: [
      '......#......', '.....###.....', '....#####....', '....#####....', '.....###.....', '.............',
      '#...........#', '##....#....##', '######.######', '##....#....##', '#...........#', '.............'
    ],
    fan: [
      '...........##', '.........##..', '.......##....', '.....##....##', '...##....##..', '.##....##....',
      '#####........', '.##....##....', '...##....##..', '.....##....##', '.......##....', '.........##..', '...........##'
    ]
  };
  $$('[data-icon]').forEach(function (el) {
    var rows = ICONS[el.getAttribute('data-icon')];
    if (!rows) return;
    var w = rows[0].length, h = rows.length, d = '';
    rows.forEach(function (row, y) {
      // One rectangle per horizontal run of pixels.
      row.replace(/#+/g, function (run, x) { d += 'M' + x + ' ' + y + 'h' + run.length + 'v1h-' + run.length + 'z'; return run; });
    });
    el.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><path d="' + d + '" fill="currentColor"/></svg>';
  });

  /* ---------- How we work: a packet travels the pipeline as you scroll ---------- */

  var pipeline = $('[data-pipeline]');
  if (pipeline) {
    var pipeSteps = $$('.steps li', pipeline);
    var onPipe = function () {
      var r = pipeline.getBoundingClientRect(), vh = window.innerHeight;
      var p = Math.max(0, Math.min(1, (vh * 0.75 - r.top) / (r.height * 0.75)));
      pipeline.style.setProperty('--pipe', p.toFixed(3));
      pipeSteps.forEach(function (li, i) { li.classList.toggle('is-lit', p * pipeSteps.length > i + 0.15); });
    };
    window.addEventListener('scroll', onPipe, { passive: true });
    onPipe();
  }
})();
