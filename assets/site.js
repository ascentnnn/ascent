/* ASCENT — v3 interactions */
(function () {
  'use strict';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function enc(p) { return p.split('/').map(encodeURIComponent).join('/'); }

  /* ---------- Hero: one load sequence, no scroll-linked motion ---------- */
  var hero = $('.hero');
  var heroImg = $('.hero__media img');
  function heroReady() { hero.classList.add('is-loaded'); }
  if (heroImg && !heroImg.complete) {
    heroImg.addEventListener('load', heroReady, { once: true });
    heroImg.addEventListener('error', heroReady, { once: true });
    setTimeout(heroReady, 2200);
  } else { requestAnimationFrame(heroReady); }

  /* ---------- Header: glass after scroll, dark text over light sections ---------- */
  var header = $('.site-header');
  var lightSections = $$('[data-theme="light"]');
  var navLinks = $$('.nav a');
  var sections = navLinks.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });
  var ticking = false;
  var ink = $('.nav__ink');
  var activeLink = null, hoverLink = null;
  function moveInk(a) {
    if (!ink) return;
    if (!a) { ink.classList.remove('is-on'); return; }
    ink.style.width = a.offsetWidth + 'px';
    ink.style.transform = 'translate3d(' + a.offsetLeft + 'px,0,0)';
    ink.classList.add('is-on');
  }
  navLinks.forEach(function (a) {
    a.addEventListener('mouseenter', function () { hoverLink = a; moveInk(a); });
    a.addEventListener('focus', function () { hoverLink = a; moveInk(a); });
    a.addEventListener('blur', function () { hoverLink = null; moveInk(activeLink); });
  });
  var navEl = $('.nav');
  if (navEl) navEl.addEventListener('mouseleave', function () { hoverLink = null; moveInk(activeLink); });
  window.addEventListener('resize', function () { moveInk(hoverLink || activeLink); });
  function onScroll() {
    if (ticking) return; ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var y = window.scrollY;
      header.classList.toggle('is-scrolled', y > 40);
      var probe = 40;
      var overLight = lightSections.some(function (s) { var r = s.getBoundingClientRect(); return r.top <= probe && r.bottom >= probe; });
      header.classList.toggle('is-light', overLight);
      var mid = window.innerHeight * 0.45;
      activeLink = null;
      navLinks.forEach(function (a, i) {
        var s = sections[i]; if (!s) return;
        var r = s.getBoundingClientRect();
        var on = r.top <= mid && r.bottom >= mid;
        a.classList.toggle('is-active', on);
        if (on) activeLink = a;
      });
      if (!hoverLink) moveInk(activeLink);
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- Scroll reveals ---------- */
  var revealEls = $$('.reveal-line, .reveal-media, .reveal-fade, .reveal-card, .reveal-row');
  if ('IntersectionObserver' in window && !reduce) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target;
        var group = el.parentElement ? $$('.reveal-card, .reveal-row', el.parentElement) : [];
        var idx = group.indexOf(el);
        el.style.transitionDelay = idx > 0 ? (idx * 0.1) + 's' : '';
        el.classList.add('is-in');
        io.unobserve(el);
      });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.12 });
    revealEls.forEach(function (el) { io.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('is-in'); });
  }

  /* ---------- Mobile menu ---------- */
  var mmenu = $('#mobile-menu');
  var openBtn = $('#mobile-menu-open');
  var closeBtn = $('#mobile-menu-close');
  function setMenu(open) {
    mmenu.classList.toggle('is-open', open);
    mmenu.setAttribute('aria-hidden', open ? 'false' : 'true');
    openBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.style.overflow = open ? 'hidden' : '';
    (open ? closeBtn : openBtn).focus({ preventScroll: true });
  }
  openBtn.addEventListener('click', function () { setMenu(true); });
  closeBtn.addEventListener('click', function () { setMenu(false); });
  $$('#mobile-menu nav a, #mobile-menu .brand').forEach(function (a) { a.addEventListener('click', function () { setMenu(false); }); });

  /* ---------- Reach out link: scroll + highlight the contact rows ---------- */
  var reach = $('#reach-out-trigger');
  if (reach) reach.addEventListener('click', function (e) {
    e.preventDefault();
    $('#contact').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    setTimeout(function () {
      $$('.contact-row').forEach(function (row, i) {
        setTimeout(function () { row.classList.add('is-highlight'); }, i * 140);
        setTimeout(function () { row.classList.remove('is-highlight'); }, 1700 + i * 140);
      });
    }, reduce ? 0 : 650);
  });

  /* ---------- Copy email ---------- */
  var copyBtn = $('#copy-email-btn');
  if (copyBtn) copyBtn.addEventListener('click', function () {
    var email = copyBtn.getAttribute('data-email');
    function done() {
      copyBtn.textContent = 'Copied';
      clearTimeout(copyBtn._t);
      copyBtn._t = setTimeout(function () { copyBtn.textContent = 'Copy'; }, 2200);
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(email).then(done, fallback);
    } else { fallback(); }
    function fallback() {
      var t = document.createElement('textarea');
      t.value = email; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { if (document.execCommand('copy')) done(); } catch (err) {}
      document.body.removeChild(t);
    }
  });

  /* ---------- Category overlay ---------- */
  var ARTICLES = {
    'Research / Passion Projects': [
      { id: 'power-of-dressing', author: 'made by Ilia Cazmali', title: 'The Power of Dressing: How Suits Became a Symbol of Professionalism', cover: 'dressing/Обложка.png' },
      { id: 'presumption-of-guilt', author: 'made by Ilia Cazmali', title: 'The Presumption of Guilt in the Banking Sector: Why the Burden of Proof Falls on the Customer', cover: 'presumption/Обложка.png' }
    ]
  };
  /* Interesting News: filled automatically from news/news-data.js */
  if (window.ASCENT_NEWS && window.ASCENT_NEWS.length) {
    ARTICLES['Interesting News'] = window.ASCENT_NEWS.map(function (n) {
      return { href: 'news/' + n.id + '.html', author: (n.tier === 'red' ? 'Breaking · ' : '') + n.date_label + ' · ' + n.source, title: n.title, cover: n.cover || 'images/news.jpg', image: n.image || '' };
    });
  }
  var overlay = $('#category-view');
  var overlayTitle = $('#category-view-title');
  var overlayBody = $('#category-view-body');
  var overlayBack = $('#category-back-btn');
  var lastTrigger = null;
  var ARROW = '<span class="pill__icon" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M1 9L9 1M9 1H3M9 1V7" stroke="currentColor" stroke-width="1.2"/></svg></span>';

  function openCategory(name, trigger) {
    lastTrigger = trigger || document.activeElement;
    overlayTitle.innerHTML = '<span>' + esc(name) + '</span>';
    var list = ARTICLES[name];
    if (list && list.length) {
      overlayBody.innerHTML = '<div class="stories">' + list.map(function (a) {
        return '<a class="story" href="' + (a.href ? enc(a.href) : 'articles/' + a.id + '.html') + '">' +
          '<span class="story__cover"><img src="' + (a.image ? esc(a.image) + '" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=\'' + enc(a.cover) + '\'' : enc(a.cover)) + '" alt="" loading="lazy" decoding="async" /></span>' +
          '<span class="story__body">' +
            '<p class="story__author">' + esc(a.author) + '</p>' +
            '<h3 class="story__title">' + esc(a.title) + '</h3>' +
            '<span class="pill">Read' + ARROW + '</span>' +
          '</span>' +
        '</a>';
      }).join('') + '</div>';
    } else {
      overlayBody.innerHTML = '<div class="empty"><span>' + esc(name) + '</span><span>No articles published yet</span></div>';
    }
    overlay.scrollTop = 0;
    overlay.classList.add('is-open');
    overlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    overlayBack.focus({ preventScroll: true });
  }
  function closeCategory() {
    overlay.classList.remove('is-open');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (lastTrigger && lastTrigger.focus) lastTrigger.focus({ preventScroll: true });
  }
  $$('[data-article-category]').forEach(function (btn) {
    btn.addEventListener('click', function () { openCategory(btn.getAttribute('data-article-category'), btn); });
  });
  overlayBack.addEventListener('click', closeCategory);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (overlay.classList.contains('is-open')) closeCategory();
    else if (mmenu.classList.contains('is-open')) setMenu(false);
  });

  /* Coming back from an article page reopens its list */
  if (location.hash === '#research-projects') {
    var art = document.getElementById('articles');
    if (art) art.scrollIntoView({ behavior: 'auto' });
    openCategory('Research / Passion Projects', $('[data-article-category="Research / Passion Projects"]'));
    history.replaceState(null, '', location.pathname + location.search + '#articles');
  }
  if (location.hash === '#interesting-news') {
    var artN = document.getElementById('articles');
    if (artN) artN.scrollIntoView({ behavior: 'auto' });
    openCategory('Interesting News', $('[data-article-category="Interesting News"]'));
    history.replaceState(null, '', location.pathname + location.search + '#articles');
  }
  window.addEventListener('pageshow', function (e) {
    if (e.persisted && overlay.classList.contains('is-open')) document.body.style.overflow = 'hidden';
  });

})();
