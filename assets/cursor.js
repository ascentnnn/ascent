/* ASCENT — muted cursor light (fine pointers only) */
(function () {
  'use strict';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* ---------- Cursor light (fine pointers only) ---------- */
  var fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (fine && !reduce) {
    var light = document.createElement('div'); light.className = 'cursor-light'; light.setAttribute('aria-hidden', 'true');
    var dot = document.createElement('div'); dot.className = 'cursor-dot'; dot.setAttribute('aria-hidden', 'true');
    document.body.appendChild(light); document.body.appendChild(dot);
    var tx = innerWidth / 2, ty = innerHeight / 2, lx = tx, ly = ty, dx = tx, dy = ty, running = false, idle = 0;
    var loop = function () {
      lx += (tx - lx) * 0.08; ly += (ty - ly) * 0.08;
      dx += (tx - dx) * 0.32; dy += (ty - dy) * 0.32;
      light.style.transform = 'translate3d(' + lx.toFixed(1) + 'px,' + ly.toFixed(1) + 'px,0)';
      dot.style.transform = 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0)';
      idle = (Math.abs(tx - lx) + Math.abs(ty - ly) < 0.3) ? idle + 1 : 0;
      if (idle > 30) { running = false; return; }
      requestAnimationFrame(loop);
    };
    document.addEventListener('mousemove', function (e) {
      tx = e.clientX; ty = e.clientY;
      light.classList.add('is-on'); dot.classList.add('is-on');
      if (!running) { running = true; idle = 0; requestAnimationFrame(loop); }
    }, { passive: true });
    document.documentElement.addEventListener('mouseleave', function () { light.classList.remove('is-on'); dot.classList.remove('is-on'); });
    var HOVER = 'a, button, [role="button"]';
    document.addEventListener('mouseover', function (e) {
      var t = e.target;
      dot.classList.toggle('is-hover', !!(t.closest && t.closest(HOVER)));
      document.body.classList.toggle('on-light-cursor', !!(t.closest && t.closest('[data-theme="light"]')));
    });
  }
})();
