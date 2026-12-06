/* ASCENT — article page logic (pages, contents, progress, zoom viewer) */
(function () {
  'use strict';

  var A = window.ASCENT_ARTICLE;
  if (!A) return;

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var HOME = '../index.html#research-projects';

  function src(path) {
    return '../' + path.split('/').map(encodeURIComponent).join('/');
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- Back navigation: return to the article list ---------- */
  function goBack(e) {
    var ref = document.referrer || '';
    var sameSite = ref && ref.indexOf(location.origin) === 0 && /index\.html|\/$/.test(ref.split('#')[0]) && location.origin !== 'null';
    if (sameSite && history.length > 1) {
      if (e) e.preventDefault();
      history.back();
    }
  }
  document.querySelectorAll('[data-back]').forEach(function (el) {
    el.setAttribute('href', HOME);
    el.addEventListener('click', goBack);
  });

  /* ---------- Build pages ---------- */
  var pagesEl = document.getElementById('pages');
  var total = A.pages.length;

  pagesEl.innerHTML = A.pages.map(function (p, i) {
    var n = i + 1;
    return (
      '<figure class="page" id="page-' + n + '" data-index="' + i + '">' +
        '<button type="button" class="page__frame" data-open="' + i + '" aria-label="Open page ' + n + ' full screen">' +
          '<img src="' + src(p.file) + '" alt="' + esc(p.label) + ' — page ' + n + ' of ' + total + '" width="595" height="842" ' +
            (i < 2 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"') + ' decoding="async" draggable="false" />' +
        '</button>' +
        '<figcaption class="page__caption label"><span>' + esc(p.label) + '</span><span>' + pad(n) + ' / ' + pad(total) + '</span></figcaption>' +
      '</figure>'
    );
  }).join('');

  var pageEls = Array.prototype.slice.call(pagesEl.querySelectorAll('.page'));

  /* Reveal on scroll (same silky rise as the main site) */
  if ('IntersectionObserver' in window && !reduceMotion) {
    var revealIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('is-visible'); revealIO.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 });
    pageEls.forEach(function (el) { revealIO.observe(el); });
  } else {
    pageEls.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* ---------- Contents ---------- */
  var tocBtn = document.getElementById('toc-btn');
  var tocEl = document.getElementById('toc');
  var tocList = document.getElementById('toc-list');
  tocList.innerHTML = A.contents.map(function (c) {
    return '<li><a class="toc__link" href="#page-' + c.page + '" data-jump="' + c.page + '"><span>' + esc(c.title) + '</span><span>' + esc(c.num || pad(c.page)) + '</span></a></li>';
  }).join('');

  function setToc(open) {
    tocEl.classList.toggle('is-open', open);
    tocBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  tocBtn.addEventListener('click', function () { setToc(!tocEl.classList.contains('is-open')); });
  tocList.addEventListener('click', function (e) {
    var a = e.target.closest('[data-jump]');
    if (!a) return;
    e.preventDefault();
    setToc(false);
    var target = document.getElementById('page-' + a.getAttribute('data-jump'));
    if (target) {
      target.classList.add('is-visible');
      target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      history.replaceState(null, '', '#page-' + a.getAttribute('data-jump'));
    }
  });
  document.addEventListener('click', function (e) {
    if (tocEl.classList.contains('is-open') && !e.target.closest('#toc') && !e.target.closest('#toc-btn')) setToc(false);
  });

  /* ---------- Reading progress + page counter ---------- */
  var progress = document.getElementById('progress');
  var counter = document.getElementById('page-counter');
  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var start = pagesEl.offsetTop;
      var end = pagesEl.offsetTop + pagesEl.offsetHeight - window.innerHeight;
      var p = end > start ? (window.scrollY - start) / (end - start) : 0;
      p = Math.max(0, Math.min(1, p));
      progress.style.transform = 'scaleX(' + p + ')';

      var mid = window.scrollY + window.innerHeight * 0.4;
      var current = 0;
      for (var i = 0; i < pageEls.length; i++) {
        if (pageEls[i].offsetTop <= mid) current = i + 1; else break;
      }
      counter.textContent = current ? pad(current) + ' / ' + pad(total) : pad(total) + ' pages';
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();

  /* ---------- Width toggle (desktop), remembered per visitor ---------- */
  var wideBtn = document.getElementById('wide-btn');
  function applyWide(on) {
    document.documentElement.classList.toggle('is-wide', on);
    wideBtn.textContent = on ? 'Fit' : '100%';
    wideBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  var wide = false;
  try { wide = localStorage.getItem('ascent-reader-wide') === '1'; } catch (e) {}
  applyWide(wide);
  wideBtn.addEventListener('click', function () {
    wide = !wide;
    applyWide(wide);
    try { localStorage.setItem('ascent-reader-wide', wide ? '1' : '0'); } catch (e) {}
    onScroll();
  });

  /* ---------- Full-screen viewer with zoom & swipe ---------- */
  var viewer = document.getElementById('viewer');
  var vImg = document.getElementById('viewer-img');
  var vCount = document.getElementById('viewer-count');
  var vStage = document.getElementById('viewer-stage');
  var vIndex = 0;
  var lastFocus = null;

  function show(i) {
    vIndex = (i + total) % total;
    viewer.classList.remove('is-zoomed');
    vImg.src = src(A.pages[vIndex].file);
    vImg.alt = A.pages[vIndex].label + ' — page ' + (vIndex + 1);
    vCount.textContent = pad(vIndex + 1) + ' / ' + pad(total);
    vStage.scrollTop = 0; vStage.scrollLeft = 0;
    /* preload neighbours */
    [vIndex + 1, vIndex - 1].forEach(function (k) {
      if (k >= 0 && k < total) { var im = new Image(); im.src = src(A.pages[k].file); }
    });
  }
  function openViewer(i) {
    lastFocus = document.activeElement;
    show(i);
    viewer.classList.add('is-open');
    viewer.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    document.getElementById('viewer-close').focus();
  }
  function closeViewer() {
    viewer.classList.remove('is-open', 'is-zoomed');
    viewer.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    var el = document.getElementById('page-' + (vIndex + 1));
    if (el) el.scrollIntoView({ block: 'center' });
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  function toggleZoom(e) {
    var zoomed = !viewer.classList.contains('is-zoomed');
    var rect = vImg.getBoundingClientRect();
    var rx = e && e.clientX ? (e.clientX - rect.left) / rect.width : 0.5;
    var ry = e && e.clientY ? (e.clientY - rect.top) / rect.height : 0.3;
    viewer.classList.toggle('is-zoomed', zoomed);
    if (zoomed) {
      requestAnimationFrame(function () {
        vStage.scrollLeft = vImg.offsetWidth * rx - vStage.clientWidth / 2;
        vStage.scrollTop = vImg.offsetHeight * ry - vStage.clientHeight / 2;
      });
    }
  }

  pagesEl.addEventListener('click', function (e) {
    var b = e.target.closest('[data-open]');
    if (b) openViewer(parseInt(b.getAttribute('data-open'), 10));
  });
  vImg.addEventListener('click', toggleZoom);
  document.getElementById('viewer-zoom').addEventListener('click', function () { toggleZoom(); });
  document.getElementById('viewer-close').addEventListener('click', closeViewer);
  document.getElementById('viewer-prev').addEventListener('click', function () { show(vIndex - 1); });
  document.getElementById('viewer-next').addEventListener('click', function () { show(vIndex + 1); });

  /* Swipe left/right on touch (only when not zoomed and single finger) */
  var tx = 0, ty = 0, tracking = false;
  vStage.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1 || viewer.classList.contains('is-zoomed')) { tracking = false; return; }
    tracking = true; tx = e.touches[0].clientX; ty = e.touches[0].clientY;
  }, { passive: true });
  vStage.addEventListener('touchend', function (e) {
    if (!tracking) return;
    tracking = false;
    if (window.visualViewport && window.visualViewport.scale > 1.05) return;
    var dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) show(vIndex + (dx < 0 ? 1 : -1));
  }, { passive: true });

  document.addEventListener('keydown', function (e) {
    if (viewer.classList.contains('is-open')) {
      if (e.key === 'Escape') closeViewer();
      else if (e.key === 'ArrowRight') show(vIndex + 1);
      else if (e.key === 'ArrowLeft') show(vIndex - 1);
      return;
    }
    if (e.key === 'Escape' && tocEl.classList.contains('is-open')) setToc(false);
  });

  /* Back to top */
  var topBtn = document.getElementById('to-top');
  if (topBtn) topBtn.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); });

  /* Open on a specific page if the link has #page-N */
  if (/^#page-\d+$/.test(location.hash)) {
    var t = document.getElementById(location.hash.slice(1));
    if (t) { t.classList.add('is-visible'); setTimeout(function () { t.scrollIntoView({ block: 'start' }); }, 60); }
  }
})();
