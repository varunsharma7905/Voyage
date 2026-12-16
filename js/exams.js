/* Voyage — practice exams: a question bank shared with your friend, a mock importer, and a CET-style exam screen.
   Depends on examlogic.js (patterns, checking, scoring) and together.js (names). */

Object.assign(ICONS, {
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  file: '<path d="M7 3.5h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z"/><path d="M14 3.5V8h4"/>'
});

ui.exams = {};
const XL = { loaded: false, loading: false, exams: [], attempts: [], reports: [], error: '', at: 0 };
let X = null, xGen = 0;

/* ================================================================
   Backend 1: Supabase
   ================================================================ */
const XBS = {
  me: () => SB.session.user.id,
  async library() {
    const [exams, atts] = await Promise.all([
      sbRest('GET', 'exams?select=id,title,source,pattern,duration_min,sections,q_count,created_by,created_at&order=id.desc&limit=200'),
      sbRest('GET', `exam_attempts?select=id,exam_id,status,started_at,ends_at,submitted_at,score_raw,score_conf,q_total&user_id=eq.${XBS.me()}&order=id.desc&limit=500`)
    ]);
    const reps = await sbRest('GET', 'exam_reports?select=exam_id&status=eq.open&limit=2000').catch(() => []);
    return { exams: exams || [], attempts: atts || [], reports: reps || [] };
  },
  async reports(examId) {
    const n = Number(examId);
    const [reps, fixes] = await Promise.all([
      sbRest('GET', `exam_reports?select=id,question_id,user_id,reason,note,suggested,created_at&exam_id=eq.${n}&status=eq.open&order=id.asc&limit=300`),
      sbRest('GET', `exam_fixes?select=id,question_id,user_id,action,old_answer,new_answer,old_status,new_status,created_at&exam_id=eq.${n}&order=id.desc&limit=8`)
    ]);
    const ids = [...new Set((reps || []).concat(fixes || []).map(r => r.question_id))];
    const qs = ids.length ? await sbRest('GET', `exam_questions?select=id,n,sec,stem,image_id,options,answer,solution,status&id=in.(${ids.join(',')})&order=n.asc`) : [];
    const im = {};
    const want = new Set(); (qs || []).forEach(q => { if (q.image_id) want.add(q.image_id); q.options.forEach(o => { const m = /^img:(\d+)$/.exec(o); if (m) want.add(Number(m[1])); }); });
    if (want.size) (await sbRest('GET', `exam_images?select=id,data&id=in.(${[...want].join(',')})`) || []).forEach(i => { im[i.id] = i.data; });
    return { reports: reps || [], fixes: fixes || [], qs: qs || [], im };
  },
  async scores() { return (await sbRest('POST', 'rpc/exam_scores', {})) || []; },
  async insightData() {
    const atts = (await sbRest('GET', `exam_attempts?select=id,exam_id,resp,started_at,submitted_at,q_total,score_raw,score_conf&user_id=eq.${XBS.me()}&status=eq.submitted&order=id.asc&limit=200`)) || [];
    const ids = [...new Set(atts.map(a => a.exam_id))];
    const qs = {};
    await Promise.all(ids.map(async id => { qs[id] = (await sbRest('GET', `exam_questions?select=id,n,sec,topic,answer,status&exam_id=eq.${id}&order=n.asc&limit=500`)) || []; }));
    return { atts, qs };
  },
  async fix(questionId, action, answer) {
    await sbRest('POST', 'rpc/exam_fix_question', { p_question: Number(questionId), p_action: action, p_answer: answer == null ? null : Number(answer) }, { Prefer: 'return=minimal' });
  },
  async load(id) {
    const n = Number(id);
    const [ex, qs, ps, im] = await Promise.all([
      sbRest('GET', `exams?select=*&id=eq.${n}`),
      sbRest('GET', `exam_questions?select=id,n,sec,topic,passage_id,stem,image_id,options,answer,solution,status&exam_id=eq.${n}&order=n.asc&limit=500`),
      sbRest('GET', `exam_passages?select=id,key,sec,body,image_id&exam_id=eq.${n}`),
      sbRest('GET', `exam_images?select=id,data&exam_id=eq.${n}`)
    ]);
    if (!ex || !ex[0]) throw new Error('This exam was not found. It may have been deleted.');
    return { exam: ex[0], qs: qs || [], ps: ps || [], im: im || [] };
  },
  async openAttempt(examId) {
    const r = await sbRest('GET', `exam_attempts?select=*&exam_id=eq.${Number(examId)}&user_id=eq.${XBS.me()}&status=eq.in_progress`);
    return r && r[0] ? r[0] : null;
  },
  async attempt(id) { const r = await sbRest('GET', `exam_attempts?select=*&id=eq.${Number(id)}&user_id=eq.${XBS.me()}`); return r && r[0] ? r[0] : null; },
  async start(examId, endsAt) {
    const r = await sbRest('POST', 'exam_attempts?select=*', { exam_id: Number(examId), ends_at: endsAt }, { Prefer: 'return=representation' });
    return r[0];
  },
  async save(id, patch) { await sbRest('PATCH', `exam_attempts?id=eq.${Number(id)}`, patch, { Prefer: 'return=minimal' }); },
  async submit(id, patch) { await sbRest('PATCH', `exam_attempts?id=eq.${Number(id)}`, Object.assign({ status: 'submitted', submitted_at: new Date().toISOString() }, patch), { Prefer: 'return=minimal' }); },
  async remove(id) { await sbRest('DELETE', `exams?id=eq.${Number(id)}`); },
  async report(r) { await sbRest('POST', 'exam_reports', r, { Prefer: 'return=minimal' }); },
  async ins(table, rows, select) { return sbRest('POST', `${table}${select ? '?select=' + select : ''}`, rows, { Prefer: select ? 'return=representation' : 'return=minimal' }); },
  async import(norm, onProgress) { return importPack(norm, { ins: XBS.ins, del: XBS.remove }, onProgress); }
};

/* ================================================================
   Backend 2: demo mode (kept in this browser; a sample exam is added for you to try)
   ================================================================ */
const XBD = (() => {
  const KEYN = 'voyage.demo.exams';
  const db = () => ls.get(KEYN) || { seq: 0, exams: [], exam_images: [], exam_passages: [], exam_questions: [], attempts: [], reports: [], fixes: [], seeded: false };
  const save = d => ls.set(KEYN, d);
  const clone = o => JSON.parse(JSON.stringify(o));
  const D_ME = 'demo';
  async function ins(table, rows, select) {
    const d = db(), out = [];
    rows.forEach(r => { const row = Object.assign({ id: ++d.seq }, clone(r)); if (table === 'exams') Object.assign(row, { created_by: D_ME, created_at: new Date().toISOString() }); (d[table] = d[table] || []).push(row); out.push(select ? clone(row) : null); });
    save(d); return select ? out : null;
  }
  async function del(id) {
    const d = db(); d.exams = d.exams.filter(e => e.id !== id);
    ['exam_images', 'exam_passages', 'exam_questions', 'attempts', 'reports'].forEach(t => { d[t] = d[t].filter(x => x.exam_id !== id); });
    save(d);
  }
  return {
    async library() {
      let d = db();
      if (!d.seeded) {
        d.seeded = true; save(d);
        try {
          const pack = await (await fetch('samples/sample-exam.json')).json(), v = validatePack(pack);
          if (v.ok) await importPack(v.norm, { ins, del }, () => {});
        } catch (e) { /* the demo still works without the sample */ }
        d = db();
      }
      return { exams: clone(d.exams).sort((a, b) => b.id - a.id), attempts: clone(d.attempts).sort((a, b) => b.id - a.id), reports: clone(d.reports.filter(r => r.status === 'open')) };
    },
    async load(id) {
      const d = db(), ex = d.exams.find(e => e.id === Number(id));
      if (!ex) throw new Error('This exam was not found. It may have been deleted.');
      const f = t => clone(d[t].filter(x => x.exam_id === ex.id));
      return { exam: clone(ex), qs: f('exam_questions').sort((a, b) => a.n - b.n), ps: f('exam_passages'), im: f('exam_images') };
    },
    async openAttempt(examId) { const a = db().attempts.find(x => x.exam_id === Number(examId) && x.status === 'in_progress'); return a ? clone(a) : null; },
    async attempt(id) { const a = db().attempts.find(x => x.id === Number(id)); return a ? clone(a) : null; },
    async start(examId, endsAt) {
      const d = db(), a = { id: ++d.seq, exam_id: Number(examId), status: 'in_progress', started_at: new Date().toISOString(), ends_at: endsAt, submitted_at: null, resp: {}, cur: 0, score_raw: null, score_conf: null, q_total: null };
      d.attempts.push(a); save(d); return clone(a);
    },
    async save(id, patch) { const d = db(), a = d.attempts.find(x => x.id === Number(id)); if (a && a.status === 'in_progress') { Object.assign(a, clone(patch)); save(d); } },
    async submit(id, patch) { const d = db(), a = d.attempts.find(x => x.id === Number(id)); if (a) { Object.assign(a, clone(patch), { status: 'submitted', submitted_at: new Date().toISOString() }); save(d); } },
    remove: del,
    async report(r) { const d = db(); d.reports.push(Object.assign({ id: ++d.seq, user_id: D_ME, status: 'open', created_at: new Date().toISOString() }, clone(r))); save(d); },
    async reports(examId) {
      const d = db(), n = Number(examId), reps = d.reports.filter(r => r.exam_id === n && r.status === 'open');
      const fixes = (d.fixes || []).filter(f => f.exam_id === n).sort((a, b) => b.id - a.id).slice(0, 8);
      const ids = new Set(reps.concat(fixes).map(r => r.question_id));
      const qs = d.exam_questions.filter(q => ids.has(q.id)).sort((a, b) => a.n - b.n), im = {};
      d.exam_images.filter(i => i.exam_id === n).forEach(i => { im[i.id] = i.data; });
      return clone({ reports: reps, fixes, qs, im });
    },
    async scores() { return clone(db().attempts.filter(a => a.status === 'submitted' && a.score_raw != null).map(a => Object.assign({ attempt_id: a.id, user_id: D_ME }, a))); },
    async insightData() {
      const d = db(), atts = clone(d.attempts.filter(a => a.status === 'submitted')), qs = {};
      atts.forEach(a => { qs[a.exam_id] = clone(d.exam_questions.filter(q => q.exam_id === a.exam_id).sort((x, y) => x.n - y.n)); });
      return { atts, qs };
    },
    async fix(questionId, action, answer) {
      const d = db(), q = d.exam_questions.find(x => x.id === Number(questionId)); if (!q) throw new Error('That question no longer exists.');
      const old = { a: q.answer, s: q.status };
      if (action === 'set_answer') { q.answer = Number(answer); q.status = 'ok'; }
      else if (action === 'drop') q.status = 'dropped'; else if (action === 'all_correct') q.status = 'all_correct'; else if (action === 'restore') q.status = 'ok';
      (d.fixes = d.fixes || []).push({ id: ++d.seq, exam_id: q.exam_id, question_id: q.id, user_id: D_ME, action, old_answer: old.a, new_answer: q.answer, old_status: old.s, new_status: q.status, created_at: new Date().toISOString() });
      d.reports.forEach(r => { if (r.question_id === q.id && r.status === 'open') r.status = action === 'dismiss' ? 'rejected' : 'fixed'; });
      const qs = d.exam_questions.filter(x => x.exam_id === q.exam_id && x.status !== 'dropped');
      d.attempts.filter(a => a.exam_id === q.exam_id && a.status === 'submitted').forEach(a => {
        const S = scoreAttempt(qs, a.resp); a.q_total = S.total; a.score_raw = S.raw; a.score_conf = S.conf;
      });
      save(d);
    },
    ins,
    async import(norm, onProgress) { return importPack(norm, { ins, del }, onProgress); }
  };
})();
const XB = DEMO ? XBD : XBS;

/* Sends a checked pack to the database in small pieces. If anything fails, the half-made exam is removed again. */
async function importPack(norm, io, onProgress) {
  const say = onProgress || (() => {});
  say('Creating the exam…');
  const exam = (await io.ins('exams', [{ title: norm.title, source: norm.source, pattern: norm.pattern, duration_min: norm.duration, sections: norm.sections.map(s => ({ code: s.code, name: s.name, count: s.count })), q_count: norm.questions.length }], 'id'))[0];
  try {
    const imgId = {}, passId = {};
    const keys = Object.keys(norm.images);
    for (let i = 0, batch = [], size = 0; i <= keys.length; i++) {
      const k = keys[i];
      if (k !== undefined) { batch.push(k); size += norm.images[k].length; }
      if (batch.length && (k === undefined || size > 1.2e6)) {
        const out = await io.ins('exam_images', batch.map(key => ({ exam_id: exam.id, key, data: norm.images[key] })), 'id,key');
        out.forEach(r => { imgId[r.key] = r.id; }); say(`Uploading figures… ${Object.keys(imgId).length}/${keys.length}`);
        batch = []; size = 0;
      }
    }
    const pk = Object.keys(norm.passages);
    if (pk.length) {
      const out = await io.ins('exam_passages', pk.map(key => { const p = norm.passages[key]; return { exam_id: exam.id, key, sec: normSec(p.sec) || '', body: String(p.text || ''), image_id: p.img ? imgId[p.img] : null }; }), 'id,key');
      out.forEach(r => { passId[r.key] = r.id; });
    }
    const rows = norm.questions.map(q => ({
      exam_id: exam.id, n: q.n, sec: q.sec, topic: q.topic, passage_id: q.ps ? passId[q.ps] : null, stem: q.q, image_id: q.img ? imgId[q.img] : null,
      options: q.o.map(o => (o.startsWith('img:') ? 'img:' + imgId[o.slice(4)] : o)), answer: q.ai, solution: q.sol
    }));
    for (let i = 0; i < rows.length; i += 40) {
      await io.ins('exam_questions', rows.slice(i, i + 40), 'id');
      say(`Uploading questions… ${Math.min(i + 40, rows.length)}/${rows.length}`);
    }
  } catch (e) {
    try { await io.del(exam.id); } catch (e2) { /* nothing more to do */ }
    throw e;
  }
  return exam;
}

/* ================================================================
   The Mocks page: the practice exam library
   ================================================================ */
const XS = { scores: null, ins: null, loading: '', error: '' };
const MTABS = [['exams', 'Exams'], ['board', 'Scoreboard'], ['insights', 'Insights']];
function mocksBody() { const t = ui.exams.tab || 'exams'; return t === 'board' ? boardHTML() : t === 'insights' ? insightsHTML() : libHTML(); }
function mocksDraw() { const el = $('#exam-lib'); if (el && ui.route === 'mocks') el.innerHTML = mocksBody(); }
VIEWS.mocks = function () {
  const t = ui.exams.tab || 'exams';
  return `<div class="page">
    <header class="page-head"><div><p class="eyebrow">Practice exams</p><h1 class="display">Mocks</h1></div>
      <div class="head-actions"><button class="btn" data-act="examPractice">${ico('sparkle', 18)}Practice test</button><button class="btn primary" data-act="examImport">${ico('upload', 18)}Import a mock</button></div></header>
    <div class="toolbar"><div class="seg">${MTABS.map(([id, l]) => `<button class="seg-btn ${t === id ? 'active' : ''}" data-act="mocksTab" data-v="${id}">${l}</button>`).join('')}</div></div>
    <div id="exam-lib">${mocksBody()}</div></div>`;
};
ACT.mocksTab = el => { ui.exams.tab = el.dataset.v; $$('[data-act=mocksTab]').forEach(b => b.classList.toggle('active', b === el)); mocksDraw(); xTabLoad(true); };
ACT.sbGuess = el => { ui.exams.sbGuess = el.checked; mocksDraw(); };
function xTabLoad(force) {
  const t = ui.exams.tab || 'exams';
  if (t === 'exams') return xLibLoad(force);
  if (t === 'board') return xScoreLoad(force);
  return xInsLoad(force);
}
async function xScoreLoad(force) {
  if (XS.loading === 'board') return; XS.loading = 'board';
  try { await xLibLoad(); XS.scores = await XB.scores(); XS.error = ''; } catch (e) { if (e && e.kind === 'auth') return tFail(e); XS.error = e && e.status === 404 ? 'setup' : "Can't reach your database right now."; }
  XS.loading = ''; mocksDraw();
}
async function xInsLoad(force) {
  if (XS.loading === 'ins') return; XS.loading = 'ins';
  try {
    await xLibLoad(); const d = await XB.insightData();
    const items = d.atts.map(a => ({ attempt: a, exam: XL.exams.find(e => e.id === a.exam_id), qs: d.qs[a.exam_id] || [] })).filter(i => i.exam);
    XS.ins = buildInsights(items); XS.error = '';
  } catch (e) { if (e && e.kind === 'auth') return tFail(e); XS.error = "Can't reach your database right now."; }
  XS.loading = ''; mocksDraw();
}

/* ---------- scoreboard: you and your friend, finished scores only ---------- */
function lineChart(series) {
  const W = 640, H = 220, L = 38, R = 70, T = 14, B = 26, n = Math.max(2, ...series.map(s => s.pts.length));
  const all = series.flatMap(s => s.pts), lo = Math.max(0, Math.floor(Math.min(...all) / 10) * 10 - 10), hi = Math.min(100, Math.ceil(Math.max(...all) / 10) * 10 + 10);
  const X = i => L + (W - L - R) * (n === 1 ? 0 : i / (n - 1)), Y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo || 1));
  const grid = []; for (let v = lo; v <= hi; v += 10) grid.push(`<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${v}%</text>`);
  const lines = series.map(s => `<polyline class="x-line" pathLength="1" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${s.pts.map((v, i) => `${X(i)},${Y(v)}`).join(' ')}"/>${s.pts.map((v, i) => `<circle class="x-pt" style="--k:${i}" cx="${X(i)}" cy="${Y(v)}" r="3.5" fill="${s.color}"><title>${esc(s.name)}: ${Math.round(v)}%</title></circle>`).join('')}<text x="${X(s.pts.length - 1) + 8}" y="${Y(s.pts[s.pts.length - 1]) + 4}" font-size="12" font-weight="600" fill="${s.color}">${esc(s.name)} ${Math.round(s.pts[s.pts.length - 1])}%</text>`).join('');
  return `<svg class="x-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Score trend, percent correct per mock">${grid.join('')}${lines}<text x="${L}" y="${H - 6}" font-size="11" fill="var(--muted)">Mock 1</text><text x="${W - R}" y="${H - 6}" text-anchor="end" font-size="11" fill="var(--muted)">Latest</text></svg>`;
}
function boardData(g) {
  const me = meId(), rows = XS.scores || [], mine = [], theirs = [];
  rows.forEach(r => { (r.user_id === me || r.user_id === 'demo' ? mine : theirs).push(r); });
  const val = r => (g ? r.score_raw : r.score_conf), pct = r => (r.q_total ? val(r) / r.q_total * 100 : 0);
  const best = list => { const m = {}; list.forEach(r => { if (!m[r.exam_id] || val(r) > val(m[r.exam_id]) || (val(r) === val(m[r.exam_id]) && r.attempt_id > m[r.exam_id].attempt_id)) m[r.exam_id] = r; }); return m; };
  const bm = best(mine), bt = best(theirs), seq = list => list.slice().sort((a, b) => new Date(a.submitted_at) - new Date(b.submitted_at));
  return { mine, theirs, bm, bt, val, pct, seqM: seq(mine), seqT: seq(theirs) };
}
function boardHTML() {
  if (XS.error === 'setup') return `<section class="card">${empty('file', 'One quick step first', 'Run the latest supabase/exams.sql in the Supabase SQL Editor, then reopen this page.')}</section>`;
  if (!XS.scores) return XS.error ? `<section class="card">${empty('file', "Can't connect right now", XS.error)}</section>` : '<section class="card"><p class="muted" style="text-align:center;padding:30px 0">Loading…</p></section>';
  const g = ui.exams.sbGuess !== false, D2 = boardData(g), other = tName(), avg = l => (l.length ? l.reduce((s, r) => s + D2.pct(r), 0) / l.length : null);
  const exIds = [...new Set(XS.scores.map(r => r.exam_id))].filter(id => XL.exams.some(e => e.id === id));
  if (!exIds.length) return `<section class="card">${empty('trend', 'No scores yet', 'Finish a mock and your score shows up here. Your friend’s finished scores appear next to yours.')}</section>`;
  const cell = r => (r ? `<b>${D2.val(r)}</b> / ${r.q_total}<span class="muted"> · ${Math.round(D2.pct(r))}%</span>` : '<span class="muted">–</span>');
  let w = 0, l = 0, t = 0;
  const rows = exIds.map(id => {
    const e = XL.exams.find(x => x.id === id), a = D2.bm[id], b = D2.bt[id]; let res = '<span class="muted">–</span>';
    if (a && b) { const d = D2.pct(a) - D2.pct(b); if (Math.abs(d) < 0.05) { t++; res = '<span class="pill">Tie</span>'; } else if (d > 0) { w++; res = '<span class="pill ok">You lead</span>'; } else { l++; res = `<span class="pill warn">${esc(other)} leads</span>`; } }
    return `<tr><td>${esc(e.title)}</td><td class="num">${cell(a)}</td><td class="num">${cell(b)}</td><td>${res}</td></tr>`;
  }).join('');
  const am = avg(Object.values(D2.bm)), at = avg(Object.values(D2.bt));
  const kpi = (lab, v, sub) => `<div class="card kpi"><p class="kpi-label">${lab}</p><p class="kpi-value">${v}</p><p class="kpi-sub">${sub}</p></div>`;
  const bestOf = m => { const v = Object.values(m); return v.length ? Math.round(Math.max(...v.map(D2.pct))) + '%' : '–'; };
  const lead = w + l + t ? (w > l ? `You are ahead ${w}–${l}` : l > w ? `${esc(other)} is ahead ${l}–${w}` : `Level at ${w}–${l}`) : 'No shared mocks yet';
  const chart = D2.seqM.length + D2.seqT.length >= 2 && (D2.seqM.length ? 1 : 0) + (D2.seqT.length ? 1 : 0) ? lineChart([{ name: 'You', color: 'var(--accent)', pts: D2.seqM.map(D2.pct) }, { name: other, color: '#e07a00', pts: D2.seqT.map(D2.pct) }].filter(x => x.pts.length)) : '';
  return `<section class="card x-board-top"><div><p class="eyebrow">Head to head</p><h2 class="x-lead">${lead}</h2><p class="muted">Compared on each person's best attempt per mock, as a percentage of the marks available.</p></div>
      <label class="switch-row"><span>Include guesses</span><input type="checkbox" data-act="sbGuess" ${g ? 'checked' : ''}><i class="switch"></i></label></section>
    <section class="grid g4 x-kpi2">${kpi('Mocks finished', `${Object.keys(D2.bm).length} · ${Object.keys(D2.bt).length}`, `You · ${esc(other)}`)}${kpi('Average', `${am == null ? '–' : Math.round(am) + '%'} · ${at == null ? '–' : Math.round(at) + '%'}`, 'You · ' + esc(other))}${kpi('Best', `${bestOf(D2.bm)} · ${bestOf(D2.bt)}`, 'You · ' + esc(other))}${kpi('Attempts', `${D2.mine.length} · ${D2.theirs.length}`, 'including retakes')}</section>
    <section class="card"><table class="imp-table x-board"><thead><tr><th>Mock</th><th class="num">You</th><th class="num">${esc(other)}</th><th></th></tr></thead><tbody>${rows}</tbody></table></section>
    ${chart ? `<section class="card"><h2 class="section-title" style="margin-bottom:6px">Score trend</h2><p class="muted" style="margin-bottom:6px">Percent correct at each finished mock, oldest to newest.</p>${chart}</section>` : ''}`;
}

/* ---------- insights: only from your own finished mocks ---------- */
function insightsHTML() {
  if (!XS.ins) return XS.error ? `<section class="card">${empty('file', "Can't connect right now", XS.error)}</section>` : '<section class="card"><p class="muted" style="text-align:center;padding:30px 0">Working it out…</p></section>';
  const I = XS.ins;
  if (!I.count) return `<section class="card">${empty('sparkle', 'Nothing to analyse yet', 'Finish a mock and your strengths, weak topics and timing show up here. They get sharper with every mock.')}</section>`;
  const tips = insightTips(I), pc = x => Math.round(x * 100) + '%';
  const secRows = I.sections.slice().sort((a, b) => a.acc - b.acc).map(x => `<tr><td>${esc(x.name)}</td><td class="num">${x.att}/${x.n}</td><td class="num">${pc(x.acc)}</td><td class="num">${fmtMin(x.avgT)}</td><td class="num muted">${fmtMin(x.avgBudget)}</td></tr>`).join('');
  const weak = I.topics.filter(t => t.n >= 3).slice(0, 8);
  return `<section class="card"><h2 class="section-title" style="margin-bottom:10px">What to work on</h2><ul class="x-tips">${tips.map(t => `<li>${esc(t)}</li>`).join('') || '<li>Keep sitting mocks; advice appears once there is enough to go on.</li>'}</ul><p class="muted" style="margin-top:10px">From ${I.count} finished mock${I.count > 1 ? 's' : ''}.</p></section>
    <section class="card"><h2 class="section-title" style="margin-bottom:6px">By section</h2><table class="imp-table"><thead><tr><th>Section</th><th class="num">Attempted</th><th class="num">Accuracy</th><th class="num">Avg time</th><th class="num">Budget</th></tr></thead><tbody>${secRows}</tbody></table></section>
    ${weak.length ? `<section class="card"><h2 class="section-title" style="margin-bottom:6px">Weakest topics</h2><p class="muted" style="margin-bottom:10px">Topics with at least 3 questions across your mocks, lowest accuracy first.</p><table class="imp-table"><thead><tr><th>Topic</th><th class="num">Right</th><th class="num">Accuracy</th></tr></thead><tbody>${weak.map(t => `<tr><td>${esc(t.topic)}<span class="tag" style="margin-left:8px">${esc(t.sec)}</span></td><td class="num">${t.ok} / ${t.n}</td><td class="num">${pc(t.acc)}</td></tr>`).join('')}</tbody></table></section>` : ''}
    ${I.sinks.length ? `<section class="card"><h2 class="section-title" style="margin-bottom:6px">Time sinks</h2><p class="muted" style="margin-bottom:10px">Wrong answers that took far longer than the budget.</p><table class="imp-table"><tbody>${I.sinks.map(x => `<tr><td>${esc(x.exam)} · ${esc(x.sec)} Q${x.n}</td><td class="num">${fmtMin(x.t)}</td></tr>`).join('')}</tbody></table></section>` : ''}
    ${I.trend.length > 1 ? `<section class="card"><h2 class="section-title" style="margin-bottom:6px">Your trend</h2>${lineChart([{ name: 'You', color: 'var(--accent)', pts: I.trend.map(t => t.pct) }])}</section>` : ''}`;
}

let xLibTimer = 0;
AFTER.mocks = function () {
  xTabLoad(true);
  if (!xLibTimer) xLibTimer = setInterval(() => { if (ui.route === 'mocks' && !document.hidden && !document.querySelector('.sheet')) xTabLoad(true); }, 20000);   // a friend's new report shows up by itself
};   // always refresh when you open the page, so a mock your friend just added shows up
/* Home page cards: filled in once your attempts are loaded */
AFTER.home = async function () {
  await xLibLoad();
  const done = XL.attempts.filter(a => a.status === 'submitted' && a.q_total);
  const n = $('#hx-n'); if (!n) return;
  n.textContent = done.length;
  if (!done.length) return;
  const pct = a => a.score_raw / a.q_total * 100, best = done.reduce((b, a) => (pct(a) > pct(b) ? a : b), done[0]), last = done[0];
  const ex = id => (XL.exams.find(e => e.id === id) || {}).title || 'Mock';
  $('#hx-sub').textContent = `Latest ${last.score_raw}/${last.q_total}`;
  $('#hx-best').textContent = Math.round(pct(best)) + '%';
  $('#hx-best-sub').textContent = `${best.score_raw}/${best.q_total} · ${ex(best.exam_id)}`;
};

async function xLibLoad(force) {
  if (XL.loading || (!force && XL.loaded && Date.now() - XL.at < 15000)) return;
  XL.loading = true;
  try { const r = await XB.library(); XL.exams = r.exams; XL.attempts = r.attempts; XL.reports = r.reports || []; XL.loaded = true; XL.error = ''; XL.at = Date.now(); }
  catch (e) {
    if (e && e.kind === 'auth') { XL.loading = false; return tFail(e); }
    XL.error = e && e.status === 404 ? 'setup' : "Can't reach your database right now.";
  }
  XL.loading = false;
  mocksDraw();
}
function myAttempts(examId) {
  const list = XL.attempts.filter(a => a.exam_id === examId);
  return { open: list.find(a => a.status === 'in_progress') || null, last: list.find(a => a.status === 'submitted') || null, n: list.filter(a => a.status === 'submitted').length };
}
function libHTML() {
  if (XL.error === 'setup') return `<section class="card">${empty('file', 'One quick step first', 'Practice exams need a few tables in your database. Run supabase/exams.sql once in the Supabase SQL Editor, then reopen this page.')}</section>`;
  if (XL.error && !XL.loaded) return `<section class="card">${empty('file', "Can't connect right now", XL.error, '<button class="btn primary" data-act="examRetry">Try again</button>')}</section>`;
  if (!XL.loaded) return '<section class="card"><p class="muted" style="text-align:center;padding:30px 0">Loading…</p></section>';
  if (!XL.exams.length) return `<section class="card">${empty('file', 'No practice exams yet', 'Import a mock to sit it like the real CET: timer, question palette, marking and results. One import is shared with your friend.', `<div class="empty-actions"><button class="btn primary" data-act="examImport">${ico('upload', 18)}Import a mock</button><button class="btn" data-act="examSample">Try the sample exam</button></div>`)}</section>`;
  return `<div class="exam-list">${XL.exams.map(examCard).join('')}</div>`;
}
ACT.examRetry = () => { XL.error = ''; xLibLoad(true); };
function examCard(e) {
  const my = myAttempts(e.id), pat = EXAM_PATTERNS[e.pattern];
  const mine = e.created_by === meId();
  const secs = (e.sections || []).map(s => `<span class="tag">${esc(s.code)} ${s.count}</span>`).join('');
  let status = '', main;
  if (my.open) {
    const left = (new Date(my.open.ends_at).getTime() - Date.now()) / 1000;
    status = left > 0 ? `<span class="pill accent">In progress · ${Math.ceil(left / 60)} min left</span>` : '<span class="pill">Time is up, tap to finish</span>';
    main = `<a class="btn primary" href="#/exam/${e.id}">${ico('play', 18)}${left > 0 ? 'Resume' : 'Finish'}</a>`;
  } else {
    if (my.last) status = `<span class="pill ok">Last: ${my.last.score_raw}/${my.last.q_total}${my.last.score_conf !== my.last.score_raw ? ` · ${my.last.score_conf} without guesses` : ''}</span>`;
    main = `<a class="btn primary" href="#/exam/${e.id}">${ico('play', 18)}${my.n ? 'Take again' : 'Start exam'}</a>${my.last ? `<a class="btn" href="#/result/${my.last.id}">Last result</a>` : ''}`;
  }
  return `<article class="card exam-card"><header class="exam-card-head"><div><h3>${esc(e.title)}</h3>${e.source ? `<p class="muted">${esc(e.source)}</p>` : ''}</div>
      ${mine ? `<button class="icon-btn" data-act="examMenu" data-id="${e.id}" aria-label="More">${ico('more', 20)}</button>` : ''}</header>
    <p class="exam-meta">${e.q_count} questions · ${e.duration_min} min${pat ? ' · ' + pat.label : ' · Custom'} · added by ${mine ? 'you' : esc(tName())}</p>
    <div class="tags">${secs}</div>
    <div class="exam-actions">${main}${status}${XL.reports.filter(r => r.exam_id === e.id).length ? `<button class="btn warn-btn" data-act="examReports" data-id="${e.id}">${ico('flag', 16)}Reported (${XL.reports.filter(r => r.exam_id === e.id).length})</button>` : ''}</div></article>`;
}
ACT.examMenu = el => {
  const e = XL.exams.find(x => String(x.id) === el.dataset.id); if (!e) return;
  tMenu(e.title, [{ label: 'Delete this mock for both of us', icon: 'trash', danger: true, fn: () => confirmBox({
    title: 'Delete this mock?', text: `${e.title}, all its questions and every attempt on it (yours and ${tName()}'s) will be removed. This cannot be undone.`, action: 'Delete',
    onConfirm: async () => { try { await XB.remove(e.id); XL.exams = XL.exams.filter(x => x.id !== e.id); mocksDraw(); XS.scores = null; XS.ins = null; toast('Mock deleted'); } catch (err) { tFail(err, "Couldn't delete it."); } }
  }) }]);
};

/* ---------- fixing reported questions ---------- */
const FIX_NAMES = { set_answer: 'changed the answer', drop: 'removed the question', all_correct: 'gave everyone the mark', restore: 'put the question back', dismiss: 'dismissed the report' };
const whoName = u => (u === meId() || u === 'demo' ? 'You' : tName());
ACT.examReports = el => {
  const examId = Number(el.dataset.id), e = XL.exams.find(x => x.id === examId); if (!e) return;
  const sh = openSheet({ title: `Reported questions · ${e.title}`, wide: true, html: '<div id="x-rep-body"><p class="muted" style="text-align:center;padding:24px 0">Loading…</p></div>' });
  repFill(sh, examId);
};
async function repFill(sh, examId) {
  const box = $('#x-rep-body', sh.el); if (!box) return;
  let d; try { d = await XB.reports(examId); } catch (err) { box.innerHTML = `<p class="muted">Couldn't load the reports.</p>`; return; }
  const optH = (o, im) => { const m = /^img:(\d+)$/.exec(o); return m && im[m[1]] ? `<img src="${im[m[1]]}" alt="Option figure">` : esc(o); };
  const byQ = {}; d.reports.forEach(r => { (byQ[r.question_id] = byQ[r.question_id] || []).push(r); });
  const items = d.qs.filter(q => byQ[q.id]).map(q => `<article class="fx" data-q="${q.id}"><header class="rv-head"><b>${esc(q.sec)} · Q${q.n}</b>${q.status !== 'ok' ? `<span class="pill">${q.status === 'dropped' ? 'Removed from scoring' : 'Everyone gets the mark'}</span>` : ''}</header>
      ${q.stem ? `<p class="x-stem fx-stem">${esc(q.stem)}</p>` : ''}${q.image_id && d.im[q.image_id] ? `<img class="x-fig" src="${d.im[q.image_id]}" alt="Figure">` : ''}
      <div class="rv-opts">${q.options.map((o, i) => `<div class="rv-opt ${q.answer === i ? 'correct' : ''}"><span class="x-letter">${LETTERS[i]}</span><span class="x-otext">${optH(o, d.im)}</span>${q.answer === i ? '<em class="ok">Current answer</em>' : ''}</div>`).join('')}</div>
      ${q.solution ? `<details class="rv-sol"><summary>Book solution</summary><p>${esc(q.solution)}</p></details>` : ''}
      <ul class="fx-reports">${byQ[q.id].map(r => `<li><b>${esc(whoName(r.user_id))}</b>: ${esc((REPORT_REASONS.find(x => x[0] === r.reason) || [0, r.reason])[1])}${r.suggested != null ? ` · thinks it is <b>${LETTERS[r.suggested]}</b>` : ''}${r.note ? `<br><span class="muted">${esc(r.note)}</span>` : ''}</li>`).join('')}</ul>
      <div class="fx-actions"><span class="muted">Set the answer to</span>${q.options.map((o, i) => `<button class="btn sm" data-fx="set_answer" data-i="${i}" ${q.answer === i ? 'disabled' : ''}>${LETTERS[i]}</button>`).join('')}</div>
      <div class="fx-actions"><button class="btn sm" data-fx="all_correct">Everyone gets the mark</button><button class="btn sm" data-fx="drop">Remove the question</button><button class="btn sm" data-fx="dismiss">Answer is fine, dismiss</button></div></article>`).join('');
  const qn = id => { const q = d.qs.find(x => x.id === id); return q ? `${q.sec} Q${q.n}` : 'a question'; };
  const log = d.fixes.length ? `<h3 class="x-h3">Recent fixes</h3><ul class="fx-log">${d.fixes.map(f => `<li><span>${esc(whoName(f.user_id))} ${FIX_NAMES[f.action]} on ${esc(qn(f.question_id))}${f.action === 'set_answer' ? ` (${LETTERS[f.old_answer]} → ${LETTERS[f.new_answer]})` : ''}</span>${f.action === 'dismiss' ? '' : `<button class="btn sm" data-undo="${f.id}">Undo</button>`}</li>`).join('')}</ul>` : '';
  box.innerHTML = `${items || '<p class="muted" style="text-align:center;padding:20px 0">No open reports. Nothing to fix.</p>'}${log}`;
  const run = async (qid, action, ans) => {
    $$('button', box).forEach(b => { b.disabled = true; });
    try { await XB.fix(qid, action, ans); toast("Fixed. Everyone's scores are updated."); XS.scores = null; XS.ins = null; xLibLoad(true); await repFill(sh, examId); }
    catch (err) { toast((err && err.message) || "Couldn't save that fix. Try again.", 'error'); repFill(sh, examId); }
  };
  $$('[data-fx]', box).forEach(b => b.addEventListener('click', () => {
    const qid = Number(b.closest('.fx').dataset.q), a = b.dataset.fx;
    if (a === 'drop' || a === 'all_correct') return confirmBox({ title: a === 'drop' ? 'Remove this question?' : 'Give everyone the mark?', text: a === 'drop' ? 'It will not count for anyone, and the total drops by one. You can undo this from the fix list.' : 'Everyone gets this mark, right or wrong. You can undo this from the fix list.', action: 'Yes', onConfirm: () => run(qid, a) });
    run(qid, a, b.dataset.i);
  }));
  $$('[data-undo]', box).forEach(b => b.addEventListener('click', () => {
    const f = d.fixes.find(x => x.id === Number(b.dataset.undo)); if (!f) return;
    if (f.action === 'set_answer') run(f.question_id, 'set_answer', f.old_answer); else run(f.question_id, 'restore');
  }));
}

/* ---------- importing a pack ---------- */
ACT.examImport = () => {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json'; inp.style.display = 'none';
  inp.addEventListener('change', async () => {
    const f = inp.files && inp.files[0]; inp.remove(); if (!f) return;
    if (f.size > 25e6) return toast('That file is too big (25 MB at most).', 'error');
    let pack; try { pack = JSON.parse(await f.text()); } catch (e) { return toast("That file isn't a valid mock pack (it could not be read as JSON).", 'error'); }
    examPreview(pack);
  });
  document.body.appendChild(inp); inp.click();
};
ACT.examSample = async () => {
  try { const res = await fetch('samples/sample-exam.json'); if (!res.ok) throw new Error(); examPreview(await res.json()); }
  catch (e) { toast("Couldn't load the sample exam.", 'error'); }
};
function examPreview(pack) {
  const v = validatePack(pack), s = v.summary;
  const dup = s && XL.exams.some(e => e.title.trim().toLowerCase() === s.title.toLowerCase());
  const secRows = s ? s.sections.map(x => `<tr><td>${esc(x.name)}</td><td class="num">${x.count}</td><td class="num muted">${x.expected || ''}</td></tr>`).join('') : '';
  const sheet = openSheet({
    title: 'Import mock', wide: true,
    html: `${s ? `<div class="imp-head"><h3>${esc(s.title || 'Untitled')}</h3><p class="muted">${esc(s.source)}</p>
        <p class="imp-facts"><b>${s.total}</b> questions · <b>${s.duration}</b> min · ${EXAM_PATTERNS[s.pattern] ? EXAM_PATTERNS[s.pattern].label : 'Custom pattern'} · ${s.figures} figures · ${s.passages} passages · ${s.solutions} solutions</p></div>
        ${secRows ? `<table class="imp-table"><thead><tr><th>Section</th><th class="num">Found</th><th class="num">Expected</th></tr></thead><tbody>${secRows}</tbody></table>` : ''}` : ''}
      ${v.errors.length ? `<div class="imp-box bad"><b>Fix these before importing</b><ul>${v.errors.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}
      ${dup ? '<div class="imp-box warn"><b>Heads up</b><ul><li>A mock with this title is already in your bank. Importing again makes a second copy.</li></ul></div>' : ''}
      ${v.warnings.length ? `<div class="imp-box warn"><b>Worth a look</b><ul>${v.warnings.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}
      ${v.ok ? '<p class="sheet-note">This mock will be shared with everyone who has a login here.</p>' : ''}
      <div class="form-actions" style="display:flex"><button class="btn" data-no>Cancel</button><button class="btn primary" data-go ${v.ok ? '' : 'disabled'}>Import</button></div>
      <p class="imp-progress" id="imp-progress" hidden></p>`
  });
  $('[data-no]', sheet.el).addEventListener('click', sheet.close);
  $('[data-go]', sheet.el).addEventListener('click', async e => {
    const btn = e.currentTarget, prog = $('#imp-progress', sheet.el);
    btn.disabled = true; $('[data-no]', sheet.el).disabled = true; prog.hidden = false;
    try {
      await XB.import(v.norm, m => { prog.textContent = m; });
      sheet.close(); toast('Mock imported'); XL.at = 0; await xLibLoad(true);
    } catch (err) {
      if (err && err.kind === 'auth') { sheet.close(); return tFail(err); }
      btn.disabled = false; $('[data-no]', sheet.el).disabled = false;
      prog.textContent = (err && err.message) || 'The import failed. Nothing was saved. Try again.';
      prog.classList.add('bad');
    }
  });
}


/* ---------- practice test maker: mixes questions from chapters (or mocks) already in the bank ---------- */
ACT.examPractice = () => {
  if (!XL.exams.length) return toast('Import a chapter or a mock first. Then you can build practice tests from it.', 'error');
  const mem = ls.get('voyage.practice') || {}, mustMem = mem.must || {};
  const sh = openSheet({
    title: 'Build a practice test', wide: true,
    html: `<p class="sheet-note">Tick the chapters to practise from. For each one, list the question numbers you struggled with. They are always included, and the rest is filled in evenly from all the chapters you tick. Passages stay whole.</p>
      <div class="pr-list">${XL.exams.map(e => `<div class="pr-row" data-id="${e.id}" data-title="${esc(e.title)}"><label class="pr-pick"><input type="checkbox"><span><b>${esc(e.title)}</b><small>${e.q_count} questions</small></span></label><input class="pr-must" placeholder="Must include, e.g. 2, 6, 9-11" autocomplete="off" value="${esc(mustMem[e.title] || '')}" hidden></div>`).join('')}</div>
      <div class="form pr-opts">
        <label class="field half"><span>Number of questions</span><input id="pr-count" type="number" inputmode="numeric" min="5" max="200" value="${Number(mem.count) || 60}"></label>
        <label class="field half"><span>Time allowed</span><select id="pr-pace">${PRACTICE_PACES.map(([v, l]) => `<option value="${v}" ${Number(mem.pace || 1.25) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field"><span>Name (optional)</span><input id="pr-title" maxlength="100" placeholder="Practice, ${esc(new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }))}" autocomplete="off"></label>
      </div>
      <div id="pr-out"></div>
      <div class="form-actions" style="display:flex"><button class="btn" data-no>Cancel</button><button class="btn primary" data-prev>Preview</button></div>`
  });
  const out = $('#pr-out', sh.el), prev = $('[data-prev]', sh.el);
  $('[data-no]', sh.el).addEventListener('click', sh.close);
  $$('.pr-row', sh.el).forEach(r => {
    const cb = $('input[type=checkbox]', r), must = $('.pr-must', r);
    cb.addEventListener('change', () => { must.hidden = !cb.checked; r.classList.toggle('on', cb.checked); if (cb.checked) must.focus(); out.innerHTML = ''; });
  });
  let loaded = null;
  const say = (m, bad) => { out.innerHTML = `<p class="imp-progress ${bad ? 'bad' : ''}">${esc(m)}</p>`; };
  const settings = () => {
    const rows = $$('.pr-row', sh.el).filter(r => $('input[type=checkbox]', r).checked);
    return { rows, count: Math.round(Number($('#pr-count', sh.el).value)), pace: Number($('#pr-pace', sh.el).value) || 1, title: $('#pr-title', sh.el).value.trim() };
  };
  const draw = () => {
    const S = settings(), sources = loaded.sources;
    const res = buildPractice(sources, { count: S.count, pace: S.pace, title: S.title || `Practice, ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} (${sources.length} chapter${sources.length > 1 ? 's' : ''})` });
    const v = validatePack(res.pack), R = res.report, warn = [];
    loaded.bad.forEach(b => warn.push(`${b.title}: "${b.tokens.join(', ')}" is not a question number or range, so it was ignored.`));
    R.missing.forEach(m => warn.push(`${m.title} has no question ${m.nums.join(', ')} (or it was removed from scoring), so ${m.nums.length > 1 ? 'they were' : 'it was'} skipped.`));
    if (R.over) warn.push(`You asked for ${R.mustTotal} must-include questions but only ${R.requested} in total, so the test has ${R.total}.`);
    else if (R.short) warn.push(`Only ${R.total} questions are available from the chapters you ticked, so the test has ${R.total}, not ${R.requested}.`);
    const secTags = Object.keys(R.counts).map(c => `<span class="tag">${esc(c)} ${R.counts[c]}</span>`).join('');
    out.innerHTML = `<div class="imp-head"><p class="imp-facts"><b>${R.total}</b> questions · <b>${R.minutes}</b> min · ${sources.length} chapter${sources.length > 1 ? 's' : ''}</p><div class="tags">${secTags}</div></div>
      <table class="imp-table"><thead><tr><th>Chapter</th><th class="num">In test</th><th class="num">Must</th></tr></thead><tbody>${R.perSource.map(x => `<tr><td>${esc(x.title)}</td><td class="num">${x.n}<span class="muted"> / ${x.available}</span></td><td class="num">${x.must || '–'}</td></tr>`).join('')}</tbody></table>
      ${v.errors.length ? `<div class="imp-box bad"><b>Can't build this</b><ul>${v.errors.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}
      ${warn.length ? `<div class="imp-box warn"><b>Worth a look</b><ul>${warn.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}
      <p class="sheet-note">Like every exam here, this is shared with ${esc(tName())}. Questions you reported as wrong in the original are left out.</p>
      <div class="form-actions" style="display:flex;gap:10px"><button class="btn" data-shuffle>Shuffle again</button><button class="btn primary" data-make ${v.ok && R.total ? '' : 'disabled'}>Create practice test</button></div>
      <p class="imp-progress" id="pr-prog" hidden></p>`;
    $('[data-shuffle]', out).addEventListener('click', draw);
    out.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    $('[data-make]', out).addEventListener('click', async e => {
      const btn = e.currentTarget, prog = $('#pr-prog', out); btn.disabled = true; prog.hidden = false; prog.classList.remove('bad');
      try {
        await XB.import(v.norm, m => { prog.textContent = m; });
        const must = Object.assign({}, mustMem); loaded.rows.forEach(r => { must[r.dataset.title] = $('.pr-must', r).value.trim(); });
        ls.set('voyage.practice', { must, count: S.count, pace: S.pace });
        sh.close(); toast('Practice test ready'); XL.at = 0; await xLibLoad(true);
      } catch (err) {
        if (err && err.kind === 'auth') { sh.close(); return tFail(err); }
        btn.disabled = false; prog.textContent = (err && err.message) || 'That failed and nothing was saved. Try again.'; prog.classList.add('bad');
      }
    });
  };
  prev.addEventListener('click', async () => {
    const S = settings();
    if (!S.rows.length) return say('Tick at least one chapter.', true);
    if (!(S.count >= 5 && S.count <= 200)) return say('Choose between 5 and 200 questions.', true);
    prev.disabled = true; say('Loading the chapters…');
    try {
      const data = await Promise.all(S.rows.map(r => XB.load(Number(r.dataset.id))));
      const bad = [];
      const sources = data.map((d, i) => { const src = practiceSource(d, i), m = parseNumList($('.pr-must', S.rows[i]).value); src.must = m.nums; if (m.bad.length) bad.push({ title: src.title, tokens: m.bad }); return src; });
      loaded = { sources, rows: S.rows, bad };
      draw();
    } catch (err) {
      if (err && err.kind === 'auth') { sh.close(); return tFail(err); }
      say((err && err.message) || "Couldn't load those chapters. Try again.", true);
    }
    prev.disabled = false;
  });
};

/* ================================================================
   Exam runtime
   ================================================================ */
const REPORT_REASONS = [['wrong_key', 'The marked answer is wrong'], ['wrong_option', 'An option is wrong or missing'], ['missing_figure', 'A figure or passage is missing'], ['typo', 'Typo or unclear text'], ['unclear', 'The question is confusing'], ['other', 'Something else']];
const fsOK = () => !!(document.fullscreenEnabled && document.documentElement.requestFullscreen);

function xBuild(data) {
  X.exam = data.exam; X.qs = data.qs; X.imgs = {}; X.pass = {};
  data.im.forEach(i => { X.imgs[i.id] = i.data; });
  data.ps.forEach(p => { X.pass[p.id] = p; });
  X.secs = (data.exam.sections || []).map(s => ({ code: s.code, name: s.name, idx: [] }));
  const byCode = {}; X.secs.forEach(s => { byCode[s.code] = s; });
  X.qs.forEach((q, i) => { (byCode[q.sec] || (byCode[q.sec] = (X.secs.push({ code: q.sec, name: q.sec, idx: [] }), X.secs[X.secs.length - 1]))).idx.push(i); });
  X.secs = X.secs.filter(s => s.idx.length);
  X.order = []; X.secs.forEach(s => s.idx.forEach(i => X.order.push(i)));
  X.secOf = {}; X.secs.forEach((s, si) => s.idx.forEach((qi, k) => { X.secOf[qi] = { si, k }; }));
  X.secCur = {};
  X.withGuess = true;
}
async function xOpen(examId) {
  const gen = ++xGen;
  X = { examId: Number(examId), state: 'loading', gen };
  xRender();
  try {
    const data = await XB.load(examId);
    if (!X || X.gen !== gen) return;
    xBuild(data);
    const att = await XB.openAttempt(examId);
    if (!X || X.gen !== gen) return;
    if (att) {
      const loc = ls.get('voyage.exam.' + att.id);
      const useLocal = loc && loc.u > (loc.s || 0) && loc.resp;
      X.att = att; X.resp = useLocal ? loc.resp : (att.resp || {}); X.cur = Math.min(Math.max(0, (useLocal ? loc.cur : att.cur) || 0), X.order.length - 1);
      X.endsAt = new Date(att.ends_at).getTime();
      if (Date.now() >= X.endsAt) return xSubmit(true);
      X.state = 'running'; xStart(); toast('Welcome back, your exam is still running');
    } else X.state = 'intro';
  } catch (e) {
    if (!X || X.gen !== gen) return;
    if (e && e.kind === 'auth') return tFail(e);
    X.state = 'error'; X.error = (e && e.message) || "Couldn't load this exam.";
  }
  xRender();
}
async function xOpenResult(attId) {
  const gen = ++xGen;
  X = { examId: 0, state: 'loading', gen };
  xRender();
  try {
    const att = await XB.attempt(attId);
    if (!att) throw new Error('This result was not found.');
    const data = await XB.load(att.exam_id);
    if (!X || X.gen !== gen) return;
    X.examId = att.exam_id; xBuild(data); X.att = att; X.resp = att.resp || {}; X.endsAt = new Date(att.ends_at).getTime();
    if (att.status !== 'submitted') { location.hash = '#/exam/' + att.exam_id; return; }
    X.state = 'result';
  } catch (e) {
    if (!X || X.gen !== gen) return;
    if (e && e.kind === 'auth') return tFail(e);
    X.state = 'error'; X.error = (e && e.message) || "Couldn't load this result.";
  }
  xRender();
}
function xStop() { if (X) { clearInterval(X.tickId); clearInterval(X.saveId); clearTimeout(X.saveT); X.tickId = X.saveId = null; } }
function xStart() {
  xStop();
  X.last = Date.now();
  if (!X.resp[X.qs[X.order[X.cur]].id]) X.resp[X.qs[X.order[X.cur]].id] = {};
  X.resp[X.qs[X.order[X.cur]].id].v = 1;
  X.tickId = setInterval(xTick, 1000);
  X.saveId = setInterval(xFlush, 15000);
}
function xLeave() { if (!X) return; if (X.state === 'running') { xFlush(); } xStop(); X = null; document.body.classList.remove('exam-mode'); }
const xImmersive = () => ui.route === 'exam' && !!X && X.state === 'running';
function xSyncMode() { document.body.classList.toggle('exam-mode', xImmersive()); }
const xQ = () => X.qs[X.order[X.cur]];
const xRec = q => X.resp[q.id] || (X.resp[q.id] = {});

function xTick() {
  if (!X || X.state !== 'running') return;
  const now = Date.now(), dt = Math.max(0, Math.min(30, Math.round((now - X.last) / 1000)));
  X.last = now;
  const left = (X.endsAt - now) / 1000;
  if (dt) { const r = xRec(xQ()); r.t = (r.t || 0) + dt; }
  const t = $('#x-time');
  if (t) { t.textContent = fmtClock(left); const box = t.closest('.x-timer'); if (box) { box.classList.toggle('low', left < 600); box.classList.toggle('crit', left < 60); } }
  if (left <= 0) xSubmit(true);
}
function xDirty() {
  X.dirty = true; X.u = Date.now();
  ls.set('voyage.exam.' + X.att.id, { resp: X.resp, cur: X.cur, u: X.u, s: X.synced || 0 });
  clearTimeout(X.saveT); X.saveT = setTimeout(xFlush, 2500);
  xSyncLabel('saving');
}
async function xFlush() {
  if (!X || X.state !== 'running' || !X.att || !X.dirty || X.flushing) return;
  X.flushing = true; const u = X.u, gen = X.gen;
  try {
    await XB.save(X.att.id, { resp: X.resp, cur: X.cur });
    if (!X || X.gen !== gen) return;
    X.synced = Date.now(); if (X.u === u) X.dirty = false;
    ls.set('voyage.exam.' + X.att.id, { resp: X.resp, cur: X.cur, u: X.u, s: X.synced });
    xSyncLabel(X.dirty ? 'saving' : 'saved');
  } catch (e) {
    if (X && X.gen === gen) xSyncLabel('offline');
    if (e && e.kind === 'auth' && X && X.gen === gen) { /* keep the answers on this device; sign-in will resume it */ }
  }
  if (X && X.gen === gen) X.flushing = false;
}
function xSyncLabel(s) { const el = $('#x-sync'); if (!el) return; el.className = 'x-sync ' + s; el.textContent = s === 'saved' ? 'Saved' : s === 'saving' ? 'Saving…' : 'Offline, saved on this device'; }
document.addEventListener('visibilitychange', () => { if (document.hidden && X && X.state === 'running') xFlush(); });
window.addEventListener('online', () => { if (X && X.state === 'running') xFlush(); });
window.addEventListener('beforeunload', e => { if (X && X.state === 'running') { e.preventDefault(); e.returnValue = ''; } });

/* ---------- screens ---------- */
VIEWS.exam = function () { return `<div class="x-root" id="exam-root">${xScreen()}</div>`; };
VIEWS.result = VIEWS.exam;
AFTER.exam = function () {
  const id = Number(ui.arg);
  if (!id) { location.hash = '#/mocks'; return; }
  if (!X || X.examId !== id || X.gen !== xGen) { xOpen(id); return; }
  if (X.state === 'running' && !X.tickId) xStart();
  xSyncMode();
};
AFTER.result = function () {
  const id = Number(ui.arg);
  if (!id) { location.hash = '#/mocks'; return; }
  if (!X || !X.att || X.att.id !== id || X.state !== 'result') xOpenResult(id);
};
function xRender() {
  const root = $('#exam-root'); if (!root) return;
  root.innerHTML = xScreen();
  xSyncMode();
  window.scrollTo(0, 0);
}
function xScreen() {
  if (!X || X.state === 'loading') return '<div class="x-center"><div class="x-spin"></div><p class="muted">Loading the exam…</p></div>';
  if (X.state === 'error') return `<div class="x-center"><div class="card x-msg"><h2>Something went wrong</h2><p class="muted">${esc(X.error)}</p><div class="x-intro-actions"><a class="btn" href="#/mocks">Back to mocks</a><button class="btn primary" data-act="xRetry">Try again</button></div></div></div>`;
  if (X.state === 'savefail') return `<div class="x-center"><div class="card x-msg"><h2>Time is up</h2><p class="muted">Your answers are safe on this device, but they could not be sent yet. Check your connection and try again.</p><div class="x-intro-actions"><button class="btn primary" data-act="xRetrySubmit">Submit again</button></div></div></div>`;
  if (X.state === 'intro') return introHTML();
  if (X.state === 'result') return resultHTML();
  return runHTML();
}
ACT.xRetry = () => { const id = X ? X.examId : Number(ui.arg); X = null; if (ui.route === 'result') xOpenResult(ui.arg); else xOpen(id); };
ACT.xRetrySubmit = () => xSubmit(true);

function introHTML() {
  const e = X.exam, pat = EXAM_PATTERNS[e.pattern];
  return `<div class="x-intro"><section class="card">
    <p class="eyebrow">${pat ? pat.label : 'Custom exam'}</p><h1 class="display" style="font-size:clamp(28px,5vw,40px)">${esc(e.title)}</h1>${e.source ? `<p class="muted">${esc(e.source)}</p>` : ''}
    <div class="x-facts"><div><b>${X.qs.length}</b><span>questions</span></div><div><b>${e.duration_min}</b><span>minutes</span></div><div><b>${X.secs.length}</b><span>sections</span></div><div><b>+1</b><span>per answer, no negative</span></div></div>
    <table class="imp-table"><tbody>${X.secs.map(s => `<tr><td>${esc(s.name)}</td><td class="num">${s.idx.length} questions</td></tr>`).join('')}</tbody></table>
    <h3 class="x-h3">Before you begin</h3>
    <ul class="x-rules">
      <li>The clock runs for the whole exam and never pauses. When it reaches zero, the exam is submitted for you.</li>
      <li>Move between sections and questions whenever you like. Each question is worth 1 mark and there is no negative marking, so answer everything.</li>
      <li>Pick an option to answer. <b>Clear Response</b> removes it. <b>Mark for Review</b> flags a question to come back to; marked answers still count.</li>
      <li>Not sure and picked at random? Press <b>Guess</b>. Your result then shows your score with and without the guesses.</li>
      <li>Spotted a mistake in a question or its answer? Press <b>Report</b>. It is saved for fixing later.</li>
      <li>Your progress saves by itself. If the tab closes, open the exam again to carry on until the time is up.</li>
    </ul>
    <div class="x-legend">${legendHTML()}</div>
    <p class="muted x-keys">Keys: A–E or 1–5 to answer, → next, ← previous, M mark, G guess, C clear.</p>
    <label class="switch-row"><span>I have read the instructions</span><input type="checkbox" id="x-read" data-inp="xRead"><i class="switch"></i></label>
    ${fsOK() ? '<label class="switch-row"><span>Go full screen</span><input type="checkbox" id="x-fs" checked><i class="switch"></i></label>' : ''}
    <div class="x-intro-actions"><a class="btn" href="#/mocks">Back</a><button class="btn primary" id="x-begin" data-act="xBegin" disabled>Begin exam</button></div>
  </section></div>`;
}
INP.xRead = el => { const b = $('#x-begin'); if (b) b.disabled = !el.checked; };
function legendHTML() {
  return [['a', 'Answered'], ['na', 'Not answered'], ['nv', 'Not visited'], ['m', 'Marked for review'], ['am', 'Answered and marked']].map(([k, l]) => `<span class="x-lg"><i class="x-sq ${k}"></i>${l}</span>`).join('');
}
ACT.xBegin = async el => {
  if (!X || X.state !== 'intro') return;
  el.disabled = true;
  const wantFs = $('#x-fs') && $('#x-fs').checked;
  if (wantFs) { try { document.documentElement.requestFullscreen().catch(() => {}); } catch (e) { /* optional */ } }
  try {
    const endsAt = new Date(Date.now() + X.exam.duration_min * 60000).toISOString();
    X.att = await XB.start(X.examId, endsAt);
    X.resp = {}; X.cur = 0; X.endsAt = new Date(X.att.ends_at).getTime(); X.state = 'running'; xStart(); xDirty(); xRender();
  } catch (e) {
    el.disabled = false;
    if (e && e.kind === 'auth') return tFail(e);
    toast((e && e.message) || "Couldn't start the exam. Try again.", 'error');
  }
};

/* the running exam is drawn in five parts so a click only redraws what changed */
function runHTML() {
  return `<div class="exam"><header class="x-head" id="x-head">${headHTML()}</header><nav class="x-secs" id="x-secs">${secsHTML()}</nav>
    <div class="x-main"><section class="x-qpane" id="x-q">${qHTML()}</section><aside class="x-pal" id="x-pal">${palHTML()}</aside></div>
    <footer class="x-bar" id="x-bar">${barHTML()}</footer></div>`;
}
function xParts(parts, keepScroll) {
  const q = $('#x-q'), y = q ? q.scrollTop : 0;
  const map = { head: ['#x-head', headHTML], secs: ['#x-secs', secsHTML], q: ['#x-q', qHTML], pal: ['#x-pal', palHTML], bar: ['#x-bar', barHTML] };
  parts.forEach(p => { const el = $(map[p][0]); if (el) el.innerHTML = map[p][1](); });
  const q2 = $('#x-q'); if (q2) q2.scrollTop = keepScroll ? y : 0;
  const cur = $('#x-pal .x-n.cur'); if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
}
function headHTML() {
  const left = (X.endsAt - Date.now()) / 1000;
  return `<div class="x-title">${esc(X.exam.title)}</div>
    <div class="x-cand"><div class="avatar sm">${esc((profile.name || '?')[0].toUpperCase())}</div><span>${esc(profile.name)}</span></div>
    <span class="x-sync saved" id="x-sync">${X.dirty ? 'Saving…' : 'Saved'}</span>
    <div class="x-timer ${left < 600 ? 'low' : ''} ${left < 60 ? 'crit' : ''}"><small>Time left</small><b id="x-time">${fmtClock(left)}</b></div>
    <button class="icon-btn x-only-small" data-act="xPalette" aria-label="Question palette">${ico('grid', 22)}</button>
    ${fsOK() ? `<button class="icon-btn x-only-big" data-act="xFull" aria-label="Full screen">${ico('expand', 20)}</button>` : ''}
    <button class="btn sm primary x-only-small" data-act="xSubmit">Submit</button>`;
}
function secsHTML() {
  const cur = X.secOf[X.order[X.cur]].si;
  return X.secs.map((s, i) => { const done = s.idx.filter(qi => { const r = X.resp[X.qs[qi].id]; return r && r.a != null; }).length; return `<button class="x-sec ${i === cur ? 'active' : ''}" data-act="xSection" data-i="${i}">${esc(s.name)}<span>${done}/${s.idx.length}</span></button>`; }).join('');
}
function optHTML(o) { const m = /^img:(\d+)$/.exec(o); return m && X.imgs[m[1]] ? `<img src="${X.imgs[m[1]]}" alt="Option figure">` : esc(o); }
function qHTML() {
  const q = xQ(), r = X.resp[q.id] || {}, pos = X.secOf[X.order[X.cur]];
  const sec = X.secs[pos.si], p = q.passage_id ? X.pass[q.passage_id] : null;
  const body = `<div class="x-qhead"><b>Question ${pos.k + 1}</b><span class="muted">of ${sec.idx.length} · ${esc(sec.name)}</span><span class="x-marks">1 mark</span></div>
    ${q.stem ? `<p class="x-stem">${esc(q.stem)}</p>` : ''}${q.image_id && X.imgs[q.image_id] ? `<img class="x-fig" src="${X.imgs[q.image_id]}" alt="Figure for the question">` : ''}
    <div class="x-opts" role="radiogroup" aria-label="Options">${q.options.map((o, i) => `<button type="button" role="radio" aria-checked="${r.a === i}" class="x-opt ${r.a === i ? 'sel' : ''}" data-act="xPick" data-i="${i}"><span class="x-letter">${LETTERS[i]}</span><span class="x-otext">${optHTML(o)}</span></button>`).join('')}</div>`;
  if (!p) return `<div class="x-qbody">${body}</div>`;
  return `<div class="x-split"><div class="x-passage"><p class="x-ptitle">Read the passage</p>${p.body ? `<p>${esc(p.body)}</p>` : ''}${p.image_id && X.imgs[p.image_id] ? `<img class="x-fig" src="${X.imgs[p.image_id]}" alt="Figure for the passage">` : ''}</div><div class="x-qbody">${body}</div></div>`;
}
function palHTML() {
  const pos = X.secOf[X.order[X.cur]], sec = X.secs[pos.si];
  const qs = sec.idx.map(i => X.qs[i]), c = paletteCounts(qs, X.resp);
  return `<div class="x-pal-head"><small>Section</small><b>${esc(sec.name)}</b></div>
    <div class="x-counts"><span><i class="x-sq a"></i>${c.a} Answered</span><span><i class="x-sq na"></i>${c.na} Not answered</span><span><i class="x-sq nv"></i>${c.nv} Not visited</span><span><i class="x-sq m"></i>${c.m} Marked</span><span><i class="x-sq am"></i>${c.am} Answered and marked</span></div>
    <div class="x-grid">${sec.idx.map((qi, k) => { const st = qState(X.resp[X.qs[qi].id]); const g = X.resp[X.qs[qi].id] && X.resp[X.qs[qi].id].g; return `<button class="x-n ${st} ${X.order[X.cur] === qi ? 'cur' : ''}" data-act="xJump" data-q="${qi}" aria-label="Question ${k + 1}">${k + 1}${g ? '<i class="x-gdot"></i>' : ''}</button>`; }).join('')}</div>
    <button class="btn primary block x-only-big" data-act="xSubmit">Submit exam</button>`;
}
function barHTML() {
  const q = xQ(), r = X.resp[q.id] || {}, answered = r.a != null;
  return `<button class="btn" data-act="xPrev" ${X.cur === 0 ? 'disabled' : ''}>Previous</button>
    <button class="btn ${r.m ? 'on' : ''}" data-act="xMark">${r.m ? 'Unmark review' : 'Mark for Review & Next'}</button>
    <button class="btn" data-act="xClear" ${answered ? '' : 'disabled'}>Clear Response</button>
    <button class="btn guess ${r.g ? 'on' : ''}" data-act="xGuess" ${answered ? '' : 'disabled'} aria-pressed="${!!r.g}">${ico('sparkle', 17)}Guess</button>
    <button class="btn" data-act="xReport">${ico('flag', 17)}Report</button>
    <span class="grow"></span>
    <button class="btn primary" data-act="xNext">Save & Next</button>`;
}

/* ---------- moving and answering ---------- */
function xGo(pos, keepScroll) {
  pos = Math.max(0, Math.min(X.order.length - 1, pos));
  const changedSec = X.secOf[X.order[pos]].si !== X.secOf[X.order[X.cur]].si;
  X.cur = pos; const q = xQ(); xRec(q).v = 1; X.secCur[X.secOf[X.order[pos]].si] = pos;
  xDirty();
  xParts(changedSec ? ['secs', 'q', 'pal', 'bar'] : ['secs', 'q', 'pal', 'bar'], keepScroll);
}
ACT.xNext = () => { if (X.cur >= X.order.length - 1) { toast("That's the last question. Check the palette, then submit."); return; } xGo(X.cur + 1); };
ACT.xPrev = () => xGo(X.cur - 1);
ACT.xJump = el => { if (X.palSheet) { X.palSheet.close(); X.palSheet = null; } xGo(X.order.indexOf(Number(el.dataset.q))); };
ACT.xSection = el => { const si = Number(el.dataset.i), s = X.secs[si]; xGo(X.secCur[si] != null ? X.secCur[si] : X.order.indexOf(s.idx[0])); };
function xPickNow(i) {
  const q = xQ(); if (i < 0 || i >= q.options.length) return;
  const r = xRec(q); r.a = i; r.v = 1; xDirty(); xParts(['secs', 'q', 'pal', 'bar'], true);
}
ACT.xPick = el => xPickNow(Number(el.dataset.i));
ACT.xClear = () => { const r = xRec(xQ()); delete r.a; delete r.g; xDirty(); xParts(['secs', 'q', 'pal', 'bar'], true); };
ACT.xGuess = () => { const r = xRec(xQ()); if (r.a == null) return toast('Pick an answer first, then mark it as a guess.'); r.g = r.g ? 0 : 1; if (!r.g) delete r.g; xDirty(); xParts(['pal', 'bar'], true); };
ACT.xMark = () => {
  const r = xRec(xQ());
  if (r.m) { delete r.m; xDirty(); return xParts(['q', 'pal', 'bar'], true); }
  r.m = 1; xDirty();
  if (X.cur < X.order.length - 1) xGo(X.cur + 1); else { xParts(['pal', 'bar'], true); toast('Marked for review'); }
};
ACT.xFull = () => { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (e) { /* optional */ } };
ACT.xPalette = () => {
  X.palSheet = openSheet({ title: 'Question palette', html: `<div class="x-pal x-pal-sheet">${palHTML()}<button class="btn primary block" data-act="xSubmit">Submit exam</button></div>`, onClose: () => { if (X) X.palSheet = null; } });
};
document.addEventListener('keydown', e => {
  if (!X || X.state !== 'running' || overlays.length || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target && e.target.matches && e.target.matches('input, textarea, select')) return;
  const k = e.key.toLowerCase();
  if ('abcde'.includes(k) && k.length === 1) { e.preventDefault(); xPickNow('abcde'.indexOf(k)); }
  else if ('12345'.includes(k) && k.length === 1) { e.preventDefault(); xPickNow(Number(k) - 1); }
  else if (k === 'arrowright') { e.preventDefault(); ACT.xNext(); }
  else if (k === 'arrowleft') { e.preventDefault(); ACT.xPrev(); }
  else if (k === 'm') ACT.xMark(); else if (k === 'g') ACT.xGuess(); else if (k === 'c') ACT.xClear();
});

/* ---------- reporting a question ---------- */
ACT.xReport = () => reportQuestion(xQ());
function reportQuestion(q) {
  const pos = X.secOf[X.qs.indexOf(q)];
  const s = openSheet({
    title: `Report question ${pos.k + 1}`,
    html: `<p class="sheet-note">Tell us what looks wrong. It is saved and can be corrected later, and your marks are adjusted when it is.</p>
      <form class="form" id="x-report"><label class="field"><span>What is wrong?</span><select name="reason">${REPORT_REASONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <label class="field"><span>What do you think the answer is? (optional)</span><select name="suggested"><option value="">Not sure</option>${q.options.map((o, i) => `<option value="${i}">${LETTERS[i]}</option>`).join('')}</select></label>
      <label class="field"><span>Note (optional)</span><textarea name="note" rows="3" maxlength="600" placeholder="e.g. the book's solution says 45, not 54"></textarea></label>
      <p class="form-err" id="x-rep-err" role="alert"></p>
      <div class="form-actions"><span></span><button class="btn primary" type="submit">Send report</button></div></form>`
  });
  const f = $('#x-report', s.el);
  f.addEventListener('submit', async e => {
    e.preventDefault(); const btn = $('button[type=submit]', f); btn.disabled = true;
    try {
      await XB.report({ question_id: q.id, exam_id: X.examId, reason: f.elements.reason.value, note: f.elements.note.value.trim(), suggested: f.elements.suggested.value === '' ? null : Number(f.elements.suggested.value) });
      s.close(); toast('Reported. Thank you');
    } catch (err) { btn.disabled = false; $('#x-rep-err', s.el).textContent = (err && err.message) || "Couldn't send the report. Try again."; }
  });
};

/* ---------- submitting ---------- */
ACT.xSubmit = () => {
  if (X.palSheet) { X.palSheet.close(); X.palSheet = null; }
  const rows = X.secs.map(s => { const c = paletteCounts(s.idx.map(i => X.qs[i]), X.resp); return `<tr><td>${esc(s.name)}</td><td class="num">${s.idx.length}</td><td class="num">${c.a + c.am}</td><td class="num">${c.na + c.m + c.nv}</td><td class="num">${c.m + c.am}</td></tr>`; }).join('');
  const left = Math.max(0, (X.endsAt - Date.now()) / 1000);
  const sh = openSheet({
    title: 'Submit the exam?', wide: true,
    html: `<table class="imp-table"><thead><tr><th>Section</th><th class="num">Total</th><th class="num">Answered</th><th class="num">Not answered</th><th class="num">Marked</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="sheet-note">You still have <b>${fmtMin(left)}</b>. After submitting you cannot change your answers. Unanswered questions score 0, and there is no negative marking.</p>
      <div class="form-actions" style="display:flex"><button class="btn" data-no>Keep going</button><button class="btn primary" data-yes>Submit exam</button></div>`
  });
  $('[data-no]', sh.el).addEventListener('click', sh.close);
  $('[data-yes]', sh.el).addEventListener('click', () => { sh.close(); xSubmit(false); });
};
async function xSubmit(auto) {
  if (!X || !X.att || X.submitting || X.state === 'result') return;
  X.submitting = true; xStop();
  const gen = X.gen;
  overlays.slice().forEach(o => o.close());
  const sc = scoreAttempt(X.qs, X.resp);
  try {
    await XB.submit(X.att.id, { resp: X.resp, cur: X.cur, score_raw: sc.raw, score_conf: sc.conf, q_total: sc.total });
  } catch (e) {
    if (!X || X.gen !== gen) return;
    X.submitting = false;
    ls.set('voyage.exam.' + X.att.id, { resp: X.resp, cur: X.cur, u: Date.now(), s: 0 });
    if (e && e.kind === 'auth') return tFail(e);
    X.state = 'savefail'; xRender(); return;
  }
  if (!X || X.gen !== gen) return;
  ls.del('voyage.exam.' + X.att.id);
  X.att.status = 'submitted'; X.att.submitted_at = new Date().toISOString(); X.att.score_raw = sc.raw; X.att.score_conf = sc.conf; X.att.q_total = sc.total;
  X.state = 'result'; X.submitting = false; XL.at = 0;
  if (document.fullscreenElement) { try { document.exitFullscreen(); } catch (e) { /* ok */ } }
  xRender();
  if (auto) toast("Time's up. Your exam was submitted");
}

/* ---------- result: score, estimated percentile, review with solutions, focus areas ---------- */
X_TAB_DEFAULT = 'overview';
function xTopics(g) {
  const m = {};
  X.qs.forEach((q, i) => {
    if (q.status === 'dropped' || !q.topic) return;
    const r = X.resp[q.id] || {}, ans = r.a != null, free = q.status === 'all_correct', right = free || (ans && r.a === q.answer);
    const t = m[q.topic] || (m[q.topic] = { topic: q.topic, sec: q.sec, n: 0, att: 0, ok: 0, time: 0 });
    t.n++; t.time += Number(r.t) || 0;
    if (ans) t.att++;
    if (right && (g || !r.g)) t.ok++;
  });
  return Object.values(m).map(t => Object.assign(t, { acc: t.n ? t.ok / t.n : 0 })).sort((a, b) => a.acc - b.acc || b.n - a.n);
}
function resultHTML() {
  const S = scoreAttempt(X.qs, X.resp), g = X.withGuess, tab = X.tab || X_TAB_DEFAULT;
  const big = g ? S.raw : S.conf, wrong = S.wrong;
  const used = Math.max(0, Math.min(X.att.submitted_at ? new Date(X.att.submitted_at).getTime() : X.endsAt, X.endsAt) - new Date(X.att.started_at).getTime()) / 1000;
  const hit = S.guessed ? Math.round(S.guessCorrect / S.guessed * 100) : null;
  const est = estPercentile(X.exam.pattern, big, S.total);
  const tile = (l, v, sub = '') => `<div class="card kpi"><p class="kpi-label">${l}</p><p class="kpi-value">${v}</p><p class="kpi-sub">${sub}</p></div>`;
  const head = `<header class="page-head"><div><p class="eyebrow">Result</p><h1 class="display" style="font-size:clamp(28px,5vw,44px)">${esc(X.exam.title)}</h1></div><div class="head-actions"><a class="btn" href="#/mocks">Back to mocks</a></div></header>
    <section class="card x-score"><div class="x-bigscore"><b>${big}</b><span>out of ${S.total}</span></div>
      <div class="x-score-side">
      ${est ? `<p class="x-pct"><small>Estimated percentile${est.provisional ? ' (provisional)' : ''}</small><b>${fmtPct(est.lo)} – ${fmtPct(est.hi)}</b></p><p class="muted x-pct-note">${esc(est.note)}</p>` : '<p class="muted">Percentile is shown for full-length 200 or 150 question mocks only.</p>'}
      <label class="switch-row"><span>Include my guesses</span><input type="checkbox" data-act="xToggleGuess" ${g ? 'checked' : ''}><i class="switch"></i></label>
      <p class="x-both"><span>With guesses <b>${S.raw}</b></span><span>Without <b>${S.conf}</b></span></p></div></section>
    <div class="toolbar"><div class="seg">${[['overview', 'Overview'], ['review', 'Review answers']].map(([id, l]) => `<button class="seg-btn ${tab === id ? 'active' : ''}" data-act="xResTab" data-v="${id}">${l}</button>`).join('')}</div></div>`;
  let body;
  if (tab === 'review') body = reviewHTML();
  else {
    const rows = X.secs.map(s => {
      const t = S.sections[s.code] || blankTally(), sc = g ? t.raw : t.conf;
      return `<tr><td>${esc(s.name)}</td><td class="num"><b>${sc}</b> / ${t.total}</td><td class="num">${t.attempted}</td><td class="num">${t.attempted ? Math.round((g ? t.correct : t.conf) / t.attempted * 100) + '%' : '–'}</td><td class="num">${t.guessed || ''}</td><td class="num">${fmtMin(t.time)}</td></tr>`;
    }).join('');
    const topics = xTopics(g), weak = topics.filter(t => t.n >= 2 && t.acc < 0.6).slice(0, 6);
    body = `<section class="grid g4">${tile('Attempted', `${S.attempted}`, `${S.skipped} skipped`)}${tile('Correct', `${g ? S.correct : S.conf}`, `${wrong} wrong`)}${tile('Guesses', `${S.guessed}`, hit == null ? 'none marked' : `${hit}% were right`)}${tile('Time used', fmtMin(used), `of ${X.exam.duration_min} min`)}</section>
    <section class="card"><table class="imp-table x-sec-table"><thead><tr><th>Section</th><th class="num">Score</th><th class="num">Attempted</th><th class="num">Accuracy</th><th class="num">Guesses</th><th class="num">Time</th></tr></thead><tbody>${rows}</tbody></table></section>
    ${topics.length ? `<section class="card"><h2 class="section-title" style="margin-bottom:6px">Where to focus</h2>
      <p class="muted" style="margin-bottom:10px">${weak.length ? 'Topics where you got under 60% right, weakest first.' : 'No weak topic stands out in this mock.'}</p>
      <table class="imp-table"><thead><tr><th>Topic</th><th class="num">Right</th><th class="num">Accuracy</th><th class="num">Time</th></tr></thead><tbody>${(weak.length ? weak : topics.slice(0, 5)).map(t => `<tr><td>${esc(t.topic)}<span class="tag" style="margin-left:8px">${esc(t.sec)}</span></td><td class="num">${t.ok} / ${t.n}</td><td class="num">${Math.round(t.acc * 100)}%</td><td class="num">${fmtMin(t.time)}</td></tr>`).join('')}</tbody></table></section>` : ''}`;
  }
  return `<div class="x-result"><div class="page">${head}${body}</div></div>`;
}
ACT.xToggleGuess = el => { X.withGuess = el.checked; xResRedraw(); };
ACT.xResTab = el => { X.tab = el.dataset.v; xResRedraw(); };
ACT.xResFilter = el => { X.rf = el.dataset.v; xResRedraw(true); };
function xResRedraw(top) { const r = $('#exam-root'); if (r) { const y = window.scrollY; r.innerHTML = resultHTML(); window.scrollTo(0, top ? y : y); } }

function reviewHTML() {
  const f = X.rf || 'all';
  const items = [];
  X.order.forEach(qi => {
    const q = X.qs[qi], r = X.resp[q.id] || {}, ans = r.a != null, free = q.status === 'all_correct';
    const right = free || (ans && r.a === q.answer);
    const kind = q.status === 'dropped' ? 'dropped' : !ans && !free ? 'skipped' : right ? 'right' : 'wrong';
    const keep = { all: true, wrong: kind === 'wrong', skipped: kind === 'skipped', guessed: !!(ans && r.g), marked: !!r.m, right: kind === 'right' }[f];
    if (keep) items.push({ q, qi, r, kind, ans });
  });
  const filters = [['all', 'All'], ['wrong', 'Wrong'], ['skipped', 'Skipped'], ['guessed', 'Guessed'], ['marked', 'Marked'], ['right', 'Right']];
  return `<div class="toolbar"><div class="seg">${filters.map(([id, l]) => `<button class="seg-btn ${f === id ? 'active' : ''}" data-act="xResFilter" data-v="${id}">${l}</button>`).join('')}</div></div>
    ${items.length ? items.map(reviewItem).join('') : '<section class="card"><p class="muted" style="text-align:center;padding:24px 0">Nothing here.</p></section>'}`;
}
function reviewItem(it) {
  const { q, qi, r, kind } = it, pos = X.secOf[qi], sec = X.secs[pos.si], p = q.passage_id ? X.pass[q.passage_id] : null;
  const badge = { right: '<span class="pill ok">Correct</span>', wrong: '<span class="pill bad">Wrong</span>', skipped: '<span class="pill">Not answered</span>', dropped: '<span class="pill">Removed from scoring</span>' }[kind];
  const opts = q.options.map((o, i) => {
    const mine = r.a === i, correct = q.answer === i;
    return `<div class="rv-opt ${correct ? 'correct' : ''} ${mine && !correct ? 'mine-wrong' : ''}"><span class="x-letter">${LETTERS[i]}</span><span class="x-otext">${optHTML(o)}</span>${mine ? '<em>Your answer</em>' : ''}${correct ? '<em class="ok">Correct answer</em>' : ''}</div>`;
  }).join('');
  return `<article class="card rv"><header class="rv-head"><b>${esc(sec.name)} · Q${pos.k + 1}</b>${badge}${r.g ? '<span class="pill warn">Guess</span>' : ''}${r.m ? '<span class="pill accent">Marked</span>' : ''}<span class="muted">${fmtMin(r.t || 0)}</span><span class="grow"></span>
      <button class="btn sm" data-act="xReportRv" data-q="${qi}">${ico('flag', 15)}Report</button></header>
    ${p ? `<div class="x-passage rv-pass"><p class="x-ptitle">Passage</p>${p.body ? `<p>${esc(p.body)}</p>` : ''}${p.image_id && X.imgs[p.image_id] ? `<img class="x-fig" src="${X.imgs[p.image_id]}" alt="">` : ''}</div>` : ''}
    ${q.stem ? `<p class="x-stem">${esc(q.stem)}</p>` : ''}${q.image_id && X.imgs[q.image_id] ? `<img class="x-fig" src="${X.imgs[q.image_id]}" alt="Figure">` : ''}
    <div class="rv-opts">${opts}</div>
    ${q.solution ? `<details class="rv-sol"><summary>Solution</summary><p>${esc(q.solution)}</p></details>` : ''}</article>`;
}
ACT.xReportRv = el => reportQuestion(X.qs[Number(el.dataset.q)]);
