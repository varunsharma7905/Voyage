/* Voyage — motion layer.
   Nothing in here is needed for the app to work. Each piece checks what the browser supports and skips itself if it can't run,
   and all of it stands down when the person has asked their device for reduced motion. */
(function () {
  'use strict';

  const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');
  const mqHover = matchMedia('(hover: hover) and (pointer: fine)');
  const mqPhone = matchMedia('(max-width: 760px)');
  const reduced = () => mqReduce.matches;
  const q = (s, r = document) => r.querySelector(s);
  const qa = (s, r = document) => Array.from(r.querySelectorAll(s));

  /* ---------- route change: a hairline of progress across the top ---------- */
  function routeStart() {
    if (reduced()) return;
    let bar = q('#fx-bar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'fx-bar'; bar.setAttribute('aria-hidden', 'true'); document.body.appendChild(bar); }
    bar.classList.remove('run'); void bar.offsetWidth; bar.classList.add('run');
  }

  /* ---------- navigation: one highlight that glides between items ---------- */
  function placePill(host, instant) {
    if (!host) return;
    const btn = q('[data-nav].active', host);
    let pill = q(':scope > .nav-pill', host);
    if (!btn || !btn.offsetWidth) { if (pill) pill.classList.remove('on'); return; }
    if (!pill) {
      pill = document.createElement('i'); pill.className = 'nav-pill'; pill.setAttribute('aria-hidden', 'true');
      host.prepend(pill); host.classList.add('has-pill'); instant = true;
    }
    const inset = host.classList.contains('tabbar') ? 6 : 0;
    const set = () => {
      pill.style.width = (btn.offsetWidth - inset * 2) + 'px';
      pill.style.height = btn.offsetHeight + 'px';
      pill.style.transform = `translate(${btn.offsetLeft + inset}px, ${btn.offsetTop}px)`;
    };
    if (instant || !pill.classList.contains('on')) {
      pill.style.transition = 'none'; set(); void pill.offsetWidth; pill.style.transition = ''; pill.classList.add('on');
    } else set();
  }
  function placePills(instant) { placePill(q('.nav'), instant); placePill(q('.tabbar'), instant); }

  let ro;
  function shell() {
    if (!('ResizeObserver' in window)) return;
    if (ro) ro.disconnect();
    ro = new ResizeObserver(() => placePills(true));
    ['.nav', '.tabbar'].forEach(s => { const el = q(s); if (el) ro.observe(el); });
  }

  /* ---------- segmented controls: the selected thumb slides from where it was ---------- */
  const segMem = new Map();
  function segs() {
    qa('#view .seg').forEach((seg, i) => {
      const btn = q('.seg-btn.active', seg);
      if (!btn || !seg.offsetWidth) return;
      const key = seg.id || (ui.route + ':' + i);
      const to = { x: btn.offsetLeft, y: btn.offsetTop, w: btn.offsetWidth, h: btn.offsetHeight };
      let th = q(':scope > .seg-thumb', seg);
      const apply = p => { th.style.width = p.w + 'px'; th.style.height = p.h + 'px'; th.style.transform = `translate(${p.x}px, ${p.y}px)`; };
      if (!th) {
        th = document.createElement('i'); th.className = 'seg-thumb'; th.setAttribute('aria-hidden', 'true');
        seg.prepend(th); seg.classList.add('has-thumb');
        const prev = segMem.get(key);
        th.style.transition = 'none'; apply(prev || to); void th.offsetWidth; th.style.transition = '';
        if (prev) apply(to);
      } else apply(to);
      segMem.set(key, to);
    });
  }

  /* ---------- page headings: words rise out of a mask ---------- */
  function splitHeadings() {
    if (reduced()) return;
    qa('#view .display').forEach(h => {
      if (h.dataset.split || h.children.length) return;
      const text = h.textContent;
      h.dataset.split = '1'; h.setAttribute('aria-label', text); h.textContent = '';
      let i = 0;
      text.split(/(\s+)/).forEach(part => {
        if (!part) return;
        if (/^\s+$/.test(part)) { h.appendChild(document.createTextNode(' ')); return; }
        const w = document.createElement('span'), inner = document.createElement('span');
        w.className = 'w'; w.setAttribute('aria-hidden', 'true');
        inner.textContent = part; inner.style.setProperty('--wi', i++);
        w.appendChild(inner); h.appendChild(w);
      });
    });
  }

  /* ---------- below-the-fold blocks wait until they scroll into view ---------- */
  let io;
  function reveal() {
    if (io) io.disconnect();
    if (reduced() || !('IntersectionObserver' in window)) return;
    const vh = innerHeight;
    const late = qa('#view .page > *:not(#study-list), #view .page .group').filter(el => el.getBoundingClientRect().top > vh * .9);
    if (!late.length) return;
    io = new IntersectionObserver(entries => entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -6% 0px', threshold: .04 });
    late.forEach(el => { el.setAttribute('data-reveal', ''); io.observe(el); });
  }

  /* ---------- list rows in the first screenful cascade in ---------- */
  function cascade() {
    if (reduced()) return;
    const vh = innerHeight, per = new Map();
    let total = 0;
    qa('#view .list > .row, #view .list > details.word, #view .up-list > .row').forEach(r => {
      if (total > 18) return;
      const top = r.getBoundingClientRect().top;
      if (top > vh || top < -40) return;
      const host = r.closest('.page > *'), base = host ? (Number(host.style.getPropertyValue('--i')) || 0) * 55 + 240 : 240;
      const n = per.get(host) || 0;
      if (n > 9) return;
      per.set(host, n + 1); total++;
      r.style.setProperty('--d', (base + n * 34) + 'ms'); r.classList.add('cascade');
    });
    setTimeout(() => qa('.cascade').forEach(r => r.classList.remove('cascade')), 1800);
  }

  /* ---------- score chart ---------- */
  // the polyline and dots carry their own classes; nothing to do in JS, the CSS draws them in.

  /* ---------- cards catch the light under the cursor ---------- */
  let raf = 0, hit = null;
  document.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || !mqHover.matches) return;
    const card = e.target.closest && e.target.closest('.card.click');
    if (!card) return;
    hit = [card, e.clientX, e.clientY];
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0;
      const [el, x, y] = hit, r = el.getBoundingClientRect();
      el.style.setProperty('--mx', (x - r.left) + 'px'); el.style.setProperty('--my', (y - r.top) + 'px');
    });
  }, { passive: true });

  /* ---------- completing something: a ring ping and a tap of haptics ---------- */
  document.addEventListener('click', e => {
    const t = e.target.closest && e.target.closest('[data-act="toggleChapter"],[data-act="toggleBucket"]');
    if (!t) return;
    setTimeout(() => {                       // after the app's own handler has flipped the state
      const row = t.closest('.row') || t, chk = q('.check', row) || t;
      if (!(row.classList.contains('done') || chk.classList.contains('on'))) return;
      chk.classList.remove('ping'); void chk.offsetWidth; chk.classList.add('ping');
      setTimeout(() => chk.classList.remove('ping'), 750);
      if (navigator.vibrate) { try { navigator.vibrate(8); } catch (err) { /* not allowed */ } }
    }, 0);
  });

  /* ---------- flashcards: the card leaves in the direction of the grade ---------- */
  function cardExit(el, grade) {
    if (reduced() || !el.animate) return Promise.resolve();
    const d = { again: { x: -110, y: 10, r: -8 }, good: { x: 0, y: -56, r: 0 }, easy: { x: 110, y: 10, r: 8 } }[grade] || { x: 0, y: -40, r: 0 };
    const a = el.animate(
      [{ transform: 'none', opacity: 1 }, { transform: `translate(${d.x}px, ${d.y}px) rotate(${d.r}deg) scale(.93)`, opacity: 0 }],
      { duration: 240, easing: 'cubic-bezier(.4, 0, .9, .5)', fill: 'forwards' }
    );
    return a.finished ? a.finished.catch(() => {}) : new Promise(r => { a.onfinish = r; });
  }

  /* ---------- bottom sheets on a phone: grab the handle and pull down to dismiss ---------- */
  function bindSheet(ov) {
    const sheet = q('.sheet', ov);
    if (!sheet || sheet.dataset.fx) return;
    sheet.dataset.fx = '1';
    const grab = document.createElement('span');
    grab.className = 'sheet-grab'; grab.setAttribute('aria-hidden', 'true');
    sheet.prepend(grab);
    let y0 = 0, dy = 0, t0 = 0, drag = false;
    const down = e => {
      if (!mqPhone.matches || (e.target.closest('button'))) return;
      drag = true; y0 = e.clientY; dy = 0; t0 = performance.now();
      sheet.style.animation = 'none'; sheet.style.transition = 'none';
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    };
    const move = e => {
      if (!drag) return;
      dy = Math.max(0, e.clientY - y0);
      sheet.style.transform = `translateY(${dy}px)`;
      ov.style.setProperty('--dim', String(Math.max(0, 1 - dy / (sheet.offsetHeight * .9))));
    };
    const up = () => {
      if (!drag) return;
      drag = false;
      const v = dy / Math.max(1, performance.now() - t0);
      if (dy > 110 || (v > .55 && dy > 30)) {
        sheet.style.transition = 'transform .24s cubic-bezier(.4, 0, 1, 1)'; sheet.style.transform = 'translateY(100%)';
        const x = q('[data-close]', ov); if (x) x.click();
      } else {
        sheet.style.transition = 'transform .5s var(--spring)'; sheet.style.transform = '';
        ov.style.setProperty('--dim', '1');
        setTimeout(() => { sheet.style.transition = ''; }, 520);
      }
    };
    [grab, q('.sheet-head', sheet)].forEach(h => {
      if (!h) return;
      h.addEventListener('pointerdown', down); h.addEventListener('pointermove', move);
      h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    });
  }

  /* ---------- keep controls that get redrawn in sync ---------- */
  let queued = false;
  new MutationObserver(muts => {
    muts.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.classList && n.classList.contains('overlay')) bindSheet(n); }));
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; segs(); });
  }).observe(document.body, { childList: true, subtree: true });

  addEventListener('resize', () => { placePills(true); segs(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { placePills(true); segs(); });

  /* ---------- called by the app after each draw ---------- */
  function after(fresh) {
    placePills(false);
    segs();
    if (!fresh) return;
    splitHeadings();
    reveal();
    cascade();
  }

  window.fx = { routeStart, shell, after, cardExit };
})();
