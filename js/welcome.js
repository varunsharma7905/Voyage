/* Voyage — welcome screen.
   A glass hero: a ring of the app's modules orbits a glass core. Plain JS and CSS, no images and no web fonts,
   so it works inside the site's content-security policy. The ring is built from thin vertical strips laid on a
   cylinder so each panel bends, then tilted and viewed from below. */
(function () {
  'use strict';

  const R = 339, MAXSTEP = 3.4, RAD = Math.PI / 180, TURN_SECONDS = 46;

  const MOD = {
    study:    { icon: 'book',      tint: 'g', title: 'Study',    line: 'Chapter by chapter.' },
    vocab:    { icon: 'cards',     tint: 'p', title: 'Vocab',    line: 'Spaced review.' },
    mocks:    { icon: 'trend',     tint: 'o', title: 'Mocks',    line: 'Score every mock.' },
    jobs:     { icon: 'briefcase', tint: 'b', title: 'Jobs',     line: 'Your shortlist.' },
    bucket:   { icon: 'star',      tint: 'k', title: 'Bucket',   line: 'Dreams, planned.' },
    together: { icon: 'users',     tint: 't', title: 'Together', line: 'Chat and meet.' },
  };
  const INSIDE = {
    study: 'Chapters by subject, priorities and a weekly pace.',
    mocks: 'Timed practice exams with review, insights and a scoreboard.',
    vocab: 'Flashcards on a spaced-repetition schedule.',
    jobs: 'Companies, applications, follow-ups and outreach notes.',
    bucket: 'Things you want to do, with a memory when you finish.',
    together: 'Chat, posts and Meet links with a friend.',
  };
  const MENU = [['study', 'Study'], ['vocab', 'Vocab'], ['mocks', 'Mocks'], ['together', 'Together']];

  // [angle, arc (deg), y, height, kind, module]
  const PANELS = [
    [-18.1, 33.5, -34.3, 84.2, 'mod', 'study'],
    [-4.9, 29.2, 102, 74.5, 'mod', 'vocab'],
    [47.3, 38.9, 43.6, 74.1, 'mod', 'mocks'],
    [-41.5, 29.6, 86.4, 89.7, 'rings'],
    [44.3, 29, 157.6, 75.6, 'bars'],
    [-103.8, 26, -30, 92, 'mod', 'jobs'],
    [112.6, 20.8, -22, 90, 'dark'],
    [-105.2, 21, 90.9, 73, 'streak'],
    [-127.3, 16, 72.5, 78, 'glass'],
    [115.5, 25, 120, 70, 'mod', 'bucket'],
    [150, 28, -30, 92, 'mod', 'together'],
    [178, 26, 70, 84, 'spark'],
    [-150, 22, -25, 100, 'glass'],
    [-175, 18, 150, 50, 'glass'],
  ];

  const arrow = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 6h9M7 2.5L10.5 6 7 9.5"/></svg>';
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let ctl = null;

  /* ---------- what is drawn on each bent panel ---------- */
  function content(p, W, H) {
    const k = p[4], x = p[5], box = `width:${W.toFixed(1)}px;height:${H}px`;
    const wrap = (cls, body) => `<div class="pn ${cls}" style="${box}">${body}</div>`;
    const svg = body => `<svg class="ct" width="${W.toFixed(1)}" height="${H}" viewBox="0 0 ${W.toFixed(1)} ${H}">${body}</svg>`;
    if (k === 'mod') {
      const m = MOD[x];
      return wrap('glass', `<div class="ct"><i class="t-${m.tint}">${ico(m.icon, 14)}</i><b style="top:${H / 2 - 21}px">${m.title}</b><small style="top:${H / 2 + 4}px">${m.line}</small></div>`);
    }
    if (k === 'rings') {
      const cs = [[.72, 'var(--accent)'], [.46, '#a78bfa'], [.2, '#34c3a2']], r = 17, c = 2 * Math.PI * r, gap = W / 3;
      return wrap('glass', svg(cs.map((s, i) => {
        const cx = (gap * (i + .5)).toFixed(1), cy = H / 2;
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".16" stroke-width="6"/>` +
          `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" style="stroke:${s[1]}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - s[0])).toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>`;
      }).join('')));
    }
    if (k === 'bars') {
      const rows = [['Quant', .7], ['LR', .5], ['Verbal', .34], ['AR', .12]], x0 = 46, w = W - x0 - 14;
      return wrap('glass', svg(rows.map((r, i) => {
        const y = 10 + i * 15.5;
        return `<text x="14" y="${y + 7}" font-size="9.5" style="fill:var(--muted)">${r[0]}</text>` +
          `<rect x="${x0}" y="${y + 1}" width="${w.toFixed(1)}" height="6" rx="3" style="fill:var(--line)"/>` +
          `<rect x="${x0}" y="${y + 1}" width="${(w * r[1]).toFixed(1)}" height="6" rx="3" style="fill:var(--accent)"/>`;
      }).join('')));
    }
    if (k === 'streak') {
      const lv = [1, 1, .45, 1, 1, .3, 1, .5, 1, 1, .1, .6, .4, 1, 1, .7, .1, .1], sp = 16, x0 = (W - sp * 5) / 2, y0 = (H - sp * 2) / 2;
      return wrap('glass', svg(lv.map((o, i) => `<circle cx="${(x0 + (i % 6) * sp).toFixed(1)}" cy="${(y0 + Math.floor(i / 6) * sp).toFixed(1)}" r="4.4" style="fill:var(--accent);opacity:${o}"/>`).join('')));
    }
    if (k === 'spark') {
      const v = [.8, .7, .74, .5, .55, .3, .35, .15], pts = v.map((n, i) => [16 + i * (W - 32) / 7, 14 + n * (H - 28)]);
      const line = pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('');
      const last = pts[pts.length - 1];
      return wrap('glass', svg(`<path d="${line}L${last[0].toFixed(1)} ${H}L16 ${H}Z" style="fill:var(--accent);opacity:.14"/><path d="${line}" fill="none" style="stroke:var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="4" style="fill:var(--accent)"/>`));
    }
    return wrap(k === 'dark' ? 'drk' : 'glass', '');
  }

  /* ---------- markup ---------- */
  function welcomeHTML(demo) {
    const cta = demo ? 'Open the demo' : 'Sign in';
    const chip = (t, n) => `<i class="t-${t}">${ico(n, 14)}</i>`;
    const login = demo ? '' : `
      <div class="wl-modal" id="wl-modal" data-act="wlBackdrop">
        <form class="wl-sign" id="login-form" role="dialog" aria-modal="true" aria-label="Sign in">
          ${BRAND_MARK}<h2>Welcome back</h2><p>Sign in to open your space.</p>
          <input type="email" id="email" name="email" placeholder="Email" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Email" required>
          <input type="password" id="pass" name="password" placeholder="Password" autocomplete="current-password" aria-label="Password" required>
          <div class="login-err" id="login-err" role="alert"></div>
          <button class="btn primary" type="submit">Sign in</button>
          <button class="link" type="button" data-act="wlClose">Not now</button>
        </form>
      </div>`;
    return `
    <section class="wl" id="wl">
      <div class="wl-bg" aria-hidden="true"><i class="o1"></i><i class="o2"></i><i class="o3"></i></div>
      <div class="wl-stage">
        <header class="wl-head">
          <span class="wl-logo">${BRAND_MARK}<b>Voyage</b></span>
          <button class="wl-app" data-act="wlOpen">${cta}${arrow}</button>
        </header>
        <nav class="wl-menu" aria-label="Modules">${MENU.map(m => `<button data-act="wlFocus" data-id="${m[0]}">${m[1]}</button>`).join('')}</nav>
        <div class="wl-copy">
          <h1 class="wl-h1"><span class="l1">A quieter way</span><span class="l2">to get into B&#8209;school.</span></h1>
          <p class="wl-sub">Voyage keeps your CET syllabus, mocks, vocabulary, <br>companies and goals in one calm space.</p>
          <div class="wl-btns">
            <button class="wl-btn wl-go" data-act="wlOpen">${cta}${arrow}</button>
            <button class="wl-btn wl-watch" data-act="wlInside">${ico('sparkle', 16)}What's inside</button>
          </div>
        </div>

        <svg class="wl-lines" viewBox="0 0 1440 981" aria-hidden="true">
          <path class="base" style="--len:240" d="M219 446C219 520 262 598 420 612"/>
          <path class="base" style="--len:230" d="M1216 548C1214 604 1176 646 1016 662"/>
          <path class="pulse" d="M219 446C219 520 262 598 420 612"/>
          <path class="pulse r" d="M1216 548C1214 604 1176 646 1016 662"/>
        </svg>

        <div class="wl-ringbox" aria-hidden="true"><div class="wl-ring"><div class="wl-world">
          <div class="wl-core"><svg viewBox="0 0 200 200"><defs><linearGradient id="wl-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--accent)"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs>
            <circle cx="100" cy="100" r="46.9" fill="none" stroke="currentColor" stroke-opacity=".12" stroke-width="18"/>
            <path d="M100 53.1a46.9 46.9 0 1 1-44.4 61.9" pathLength="1" fill="none" stroke="url(#wl-g)" stroke-width="18" stroke-linecap="round"/></svg></div>
          <div class="wl-ringwrap"><div class="wl-orb"><div class="wl-spin"></div></div></div>
        </div></div></div>

        <div class="wl-card-l"><div class="float">
          <span class="wave"><b></b><b></b><b></b><b></b><b></b></span>
          <h4>Every chapter,<br>one tap away.</h4><p>Watch the syllabus<br>shrink each week.</p>
        </div></div>
        <div class="wl-card-r"><div class="float">
          <span class="stack">${chip('g', 'book')}${chip('p', 'cards')}${chip('k', 'star')}<i class="plus">+</i></span>
          <h4>Words that<br>stick.</h4><p>Spaced review,<br>every day.</p>
        </div></div>

        <div class="wl-badge" aria-hidden="true">
          <svg class="spin" viewBox="0 0 90 90"><defs><path id="wl-circ" d="M45 45m-36 0a36 36 0 1 1 72 0a36 36 0 1 1 -72 0"/></defs><text><textPath href="#wl-circ" startOffset="0" textLength="222">PREPARE QUIETLY • ARRIVE READY —</textPath></text></svg>
          <svg class="star" viewBox="-15 -15 30 30"><path d="M0-15C1-4 3-1.6 13 0C3 1.6 1 4 0 15C-1 4-3 1.6-13 0C-3-1.6-1-4 0-15Z" fill="currentColor"/></svg>
        </div>

        <span class="wl-tl"></span>
        <p class="wl-trust">Made for one exam,<br>shared with one friend.</p>
        <div class="wl-avs">${chip('g', 'book')}${chip('o', 'trend')}${chip('t', 'users')}<i class="plus">+</i></div>
        <svg class="wl-bs" viewBox="-11 -12 22 24" aria-hidden="true"><path d="M0-12C.8-3.2 2.4-1.2 10 0C2.4 1.2.8 3.2 0 12C-.8 3.2-2.4 1.2-10 0C-2.4-1.2-.8-3.2 0-12Z" fill="currentColor"/></svg>
        <span class="wl-bl"></span>
        <p class="wl-calm">Less noise.<br>More progress.</p>
      </div>
      ${login}
    </section>`;
  }

  /* ---------- behaviour ---------- */
  function mount() {
    if (ctl) ctl.stop();
    const sec = document.getElementById('wl'), spin = sec.querySelector('.wl-spin'), orb = spin.parentNode;
    const motion = !reduced();

    // scale: on a wide screen the 1440x981 stage fits the window; on a phone only the ring is scaled
    const size = () => {
      const w = sec.clientWidth, h = innerHeight, wide = w >= 900;
      sec.classList.toggle('wide', wide);
      sec.style.setProperty('--s', String(wide ? Math.min(w / 1440, h / 981) : w / 760));
    };
    size();
    const ro = 'ResizeObserver' in window ? new ResizeObserver(size) : null;
    if (ro) ro.observe(sec);

    // the ring: every panel is cut into strips placed on a cylinder
    const path = document.createElement('div');
    path.className = 'wl-path';
    path.style.cssText = `width:${2 * (R + 3)}px;height:${2 * (R + 3)}px;left:${-(R + 3)}px;top:${-(R + 3)}px;transform:translateY(-52px) rotateX(90deg)`;
    orb.insertBefore(path, spin);
    const panels = PANELS.map(p => {
      const phi = p[0], arc = p[1], y = p[2], H = p[3], n = Math.ceil(arc / MAXSTEP), d = arc / n;
      const W = R * arc * RAD, slice = W / n, chord = 2 * R * Math.sin(d * RAD / 2) + .5, el = document.createElement('div');
      let html = '';
      el.className = 'wl-pnl';
      for (let i = 0; i < n; i++) {
        const a = phi - arc / 2 + d * (i + .5);
        html += `<div class="wl-st" style="width:${chord.toFixed(2)}px;height:${H}px;left:${(-chord / 2).toFixed(2)}px;top:${y - H / 2}px;transform:rotateY(${a.toFixed(3)}deg) translateZ(${(R * Math.cos(d * RAD / 2)).toFixed(2)}px)"><div style="position:absolute;top:0;left:${(-(i * slice) - (chord - slice) / 2).toFixed(2)}px">${content(p, W, H)}</div></div>`;
      }
      el.innerHTML = html; spin.appendChild(el);
      return { el, phi, id: p[4] === 'mod' ? p[5] : null, back: null };
    });
    const place = a => {
      spin.style.transform = `rotateY(${a.toFixed(2)}deg)`;
      panels.forEach(p => { const b = Math.cos((p.phi + a) * RAD) < .02; if (b !== p.back) { p.back = b; p.el.classList.toggle('bk', b); } });
    };

    let a = 0, target = null, holdUntil = 0, raf = 0, last = performance.now(), litEl = null;
    place(0);
    const speed = 360 / TURN_SECONDS;
    const frame = now => {
      if (!sec.isConnected) return;
      const dt = Math.min(.05, (now - last) / 1000); last = now;
      if (target !== null) {
        const d = (((target - a) % 360) + 540) % 360 - 180;
        a += d * Math.min(1, dt * 5);
        if (Math.abs(d) < .4 && !holdUntil) holdUntil = now + 2600;
        if (holdUntil && now > holdUntil) { target = null; holdUntil = 0; if (litEl) litEl.classList.remove('hl'); qa('.wl-menu button').forEach(b => b.classList.remove('on')); }
      } else a += speed * dt;
      place(a);
      raf = requestAnimationFrame(frame);
    };
    if (motion) raf = requestAnimationFrame(frame);

    // pointer parallax on the ring and cards
    let pr = 0, px = 0, py = 0;
    const move = e => {
      if (!motion || e.pointerType !== 'mouse') return;
      const r = sec.getBoundingClientRect();
      px = (e.clientX - r.left) / r.width * 2 - 1; py = (e.clientY - r.top) / r.height * 2 - 1;
      if (!pr) pr = requestAnimationFrame(() => { pr = 0; sec.style.setProperty('--px', px.toFixed(3)); sec.style.setProperty('--py', py.toFixed(3)); });
    };
    sec.addEventListener('pointermove', move, { passive: true });

    ctl = {
      focus(id) {
        const p = panels.find(q => q.id === id);
        if (!p) return;
        if (!motion) { a = -p.phi; place(a); return; }
        if (litEl) litEl.classList.remove('hl');
        litEl = p.el; litEl.classList.add('hl');
        target = -p.phi; holdUntil = 0;
        qa('.wl-menu button').forEach(b => b.classList.toggle('on', b.dataset.id === id));
      },
      stop() { cancelAnimationFrame(raf); if (ro) ro.disconnect(); sec.removeEventListener('pointermove', move); ctl = null; },
    };
  }
  const qa = s => Array.from(document.querySelectorAll(s));

  function showWelcome(demo) {
    document.getElementById('app').innerHTML = welcomeHTML(demo);
    mount();
  }

  function wlLogin(open) {
    const m = document.getElementById('wl-modal');
    if (!m) return;
    m.classList.toggle('open', open);
    if (open) setTimeout(() => { const e = document.getElementById('email'), p = document.getElementById('pass'); (e.value ? p : e).focus(); }, 280);
  }

  ACT.wlOpen = () => { if (typeof DEMO !== 'undefined' && DEMO) start(); else wlLogin(true); };
  ACT.wlClose = () => wlLogin(false);
  ACT.wlBackdrop = (el, e) => { if (e.target === el) wlLogin(false); };
  ACT.wlFocus = el => { if (ctl) ctl.focus(el.dataset.id); };
  ACT.wlInside = () => {
    const rows = Object.keys(MOD).map(k => `<div class="wl-mod"><i class="t-${MOD[k].tint}">${ico(MOD[k].icon, 16)}</i><div><b>${MOD[k].title === 'Jobs' ? 'Companies' : MOD[k].title}</b><p>${INSIDE[k]}</p></div></div>`).join('');
    openSheet({ title: "What's inside", html: `<div class="wl-mods">${rows}</div>` });
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') wlLogin(false); });

  window.showWelcome = showWelcome;
  window.wlLogin = wlLogin;
})();
