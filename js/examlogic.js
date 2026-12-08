/* Voyage — practice-exam logic. No screen code in here, so it can be tested on its own.
   Patterns, the mock-pack checker (used by the importer) and scoring. */

const EXAM_SECTIONS = { LR: 'Logical Reasoning', AR: 'Abstract Reasoning', QA: 'Quantitative Aptitude', VA: 'Verbal Ability & RC' };
const EXAM_PATTERNS = {
  old200: { label: 'Old pattern', total: 200, duration: 150, sections: [['LR', 75], ['AR', 25], ['QA', 50], ['VA', 50]] },
  new150: { label: 'New pattern', total: 150, duration: 120, sections: [['LR', 60], ['AR', 10], ['QA', 40], ['VA', 40]] }
};
const SECTION_ALIAS = {
  lr: 'LR', logical: 'LR', 'logical reasoning': 'LR', ar: 'AR', abstract: 'AR', 'abstract reasoning': 'AR',
  qa: 'QA', quant: 'QA', quants: 'QA', 'quantitative aptitude': 'QA', va: 'VA', verbal: 'VA', varc: 'VA', 'verbal ability': 'VA', 'verbal ability & rc': 'VA'
};
const LETTERS = 'ABCDE';
const normSec = x => { const s = String(x == null ? '' : x).trim(); return SECTION_ALIAS[s.toLowerCase()] || s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12); };
const IMG_RE = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;

/* Checks a mock pack and turns it into clean data. Returns { ok, errors, warnings, summary, norm }. */
function validatePack(pack) {
  const errors = [], warnings = [];
  const E = m => { if (errors.length < 40) errors.push(m); };
  const W = m => { if (warnings.length < 40) warnings.push(m); };
  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) return { ok: false, errors: ['This file is not a Voyage mock pack.'], warnings, summary: null, norm: null };
  if (pack.voyage_mock !== 1) E('This does not look like a Voyage mock pack (the "voyage_mock": 1 marker is missing).');

  const title = String(pack.title == null ? '' : pack.title).trim();
  if (!title) E('The mock needs a title.'); else if (title.length > 120) E('The title is too long (120 characters at most).');
  const source = String(pack.source == null ? '' : pack.source).trim().slice(0, 200);
  const pattern = pack.pattern;
  let defs = [], duration = 0;
  if (EXAM_PATTERNS[pattern]) {
    defs = EXAM_PATTERNS[pattern].sections.map(([code, count]) => ({ code, name: EXAM_SECTIONS[code], count }));
    duration = EXAM_PATTERNS[pattern].duration;
  } else if (pattern === 'custom') {
    defs = (Array.isArray(pack.sections) ? pack.sections : []).map(s => { const code = normSec(s && s.code); return { code, name: String((s && s.name) || EXAM_SECTIONS[code] || code).slice(0, 60), count: Number(s && s.count) || 0 }; });
    duration = Number(pack.duration) || 0;
    if (!defs.length || defs.some(d => !d.code)) E('A custom mock needs a "sections" list, each with a code and a name.');
    if (!(duration >= 1 && duration <= 300)) E('A custom mock needs "duration" in minutes (1 to 300).');
  } else E('"pattern" must be "old200", "new150" or "custom".');
  const codes = new Set(defs.map(d => d.code));

  const images = pack.images && typeof pack.images === 'object' && !Array.isArray(pack.images) ? pack.images : {};
  let bytes = 0;
  Object.keys(images).forEach(k => {
    const v = images[k];
    if (k.length > 40) E(`Figure "${k.slice(0, 20)}…": the name is too long.`);
    else if (typeof v !== 'string' || !IMG_RE.test(v)) E(`Figure "${k}" must be a PNG, JPEG or WebP data URL.`);
    else if (v.length > 450000) E(`Figure "${k}" is too big (${Math.round(v.length / 1024)} KB, the limit is 440 KB). Compress it.`);
    else bytes += v.length;
  });
  const passages = pack.passages && typeof pack.passages === 'object' && !Array.isArray(pack.passages) ? pack.passages : {};
  Object.keys(passages).forEach(k => {
    const p = passages[k] || {};
    if (k.length > 40) E(`Passage "${k.slice(0, 20)}…": the name is too long.`);
    if (!String(p.text || '').trim() && !(p.img && images[p.img])) E(`Passage "${k}" has no text or figure.`);
    if (String(p.text || '').length > 20000) E(`Passage "${k}" is longer than 20,000 characters.`);
    if (p.img && !images[p.img]) E(`Passage "${k}": figure "${p.img}" is not in the pack.`);
    if (p.sec && !codes.has(normSec(p.sec))) E(`Passage "${k}": section "${p.sec}" is not in this mock.`);
  });

  const raw = Array.isArray(pack.questions) ? pack.questions : null;
  if (!raw || !raw.length) E('The pack has no questions.');
  else if (raw.length > 400) E('A mock can have at most 400 questions.');
  const seen = new Set(), counts = {}, usedImg = new Set(), usedPass = new Set(), stems = new Map(), questions = [];
  let noSol = 0, noTopic = 0;
  (raw || []).slice(0, 400).forEach((q, i) => {
    if (!q || typeof q !== 'object') return E(`Entry #${i + 1} is not a valid question.`);
    const label = `Question ${q.n != null ? q.n : '#' + (i + 1)}`;
    const n = Number(q.n);
    if (!Number.isInteger(n) || n < 1 || n > 400) E(`${label}: the number "n" must be a whole number from 1 to 400.`);
    else if (seen.has(n)) E(`${label}: this number is used twice.`);
    seen.add(n);
    const sec = normSec(q.sec);
    if (!codes.has(sec)) E(`${label}: section "${q.sec}" is not one of ${[...codes].join(', ') || '(none)'}.`);
    const text = String(q.q == null ? '' : q.q).trim();
    if (!text && !(q.img && images[q.img])) E(`${label}: it has no question text and no figure.`);
    if (text.length > 8000) E(`${label}: the question text is longer than 8,000 characters.`);
    if (q.img) { if (!images[q.img]) E(`${label}: figure "${q.img}" is not in the pack.`); else usedImg.add(q.img); }
    const o = q.o;
    if (!Array.isArray(o) || o.length < 2 || o.length > 5) E(`${label}: it needs 2 to 5 options (found ${Array.isArray(o) ? o.length : 0}).`);
    else o.forEach((x, j) => {
      if (typeof x !== 'string' || !x.trim()) E(`${label}: option ${LETTERS[j]} is empty.`);
      else if (x.startsWith('img:')) { if (!images[x.slice(4)]) E(`${label}: option ${LETTERS[j]} uses figure "${x.slice(4)}", which is not in the pack.`); else usedImg.add(x.slice(4)); }
      else if (x.length > 1000) E(`${label}: option ${LETTERS[j]} is longer than 1,000 characters.`);
    });
    const a = String(q.a == null ? '' : q.a).trim().toUpperCase();
    const ai = LETTERS.indexOf(a);
    if (a.length !== 1 || ai < 0) E(`${label}: the answer "a" must be A, B, C, D or E${q.a == null ? ' (it is missing)' : ''}.`);
    else if (Array.isArray(o) && ai >= o.length) E(`${label}: the answer is ${a} but there are only ${o.length} options.`);
    if (q.ps) { if (!passages[q.ps]) E(`${label}: passage "${q.ps}" is not in the pack.`); else { usedPass.add(q.ps); if (passages[q.ps].sec && normSec(passages[q.ps].sec) !== sec) W(`${label}: its passage belongs to a different section.`); } }
    const sol = String(q.sol == null ? '' : q.sol).trim();
    if (sol.length > 10000) E(`${label}: the solution is longer than 10,000 characters.`);
    if (!sol) noSol++;
    const topic = String(q.topic == null ? '' : q.topic).trim().slice(0, 80);
    if (!topic) noTopic++;
    if (text.length > 25) { if (stems.has(text)) W(`${label} has the same text as question ${stems.get(text)}.`); else stems.set(text, n); }
    counts[sec] = (counts[sec] || 0) + 1;
    questions.push({ n, sec, topic, ps: q.ps || '', q: text, img: q.img || '', o: Array.isArray(o) ? o.map(String) : [], a: ai, ai, sol });
  });

  const sections = [];
  defs.forEach(d => {
    const found = counts[d.code] || 0;
    if (pattern !== 'custom' && found && found !== d.count) W(`${d.name}: found ${found} questions, the ${EXAM_PATTERNS[pattern].label.toLowerCase()} has ${d.count}.`);
    if (pattern === 'custom' && d.count && found !== d.count) W(`${d.name}: the pack says ${d.count} questions but ${found} were found.`);
    if (pattern !== 'custom' && !found) W(`${d.name}: no questions found (the ${EXAM_PATTERNS[pattern].label.toLowerCase()} expects ${d.count}).`);
    if (found) sections.push({ code: d.code, name: d.name, count: found, expected: d.count });
  });
  const total = questions.length;
  if (EXAM_PATTERNS[pattern] && total && total !== EXAM_PATTERNS[pattern].total) W(`${total} questions in total, the ${EXAM_PATTERNS[pattern].label.toLowerCase()} has ${EXAM_PATTERNS[pattern].total}. The mock still works, but percentile estimates will be less accurate.`);
  const unused = Object.keys(images).filter(k => !usedImg.has(k) && !Object.values(passages).some(p => p && p.img === k));
  if (unused.length) W(`${unused.length} figure(s) are not used by any question: ${unused.slice(0, 5).join(', ')}.`);
  if (total && noSol) W(`${noSol} of ${total} questions have no solution.`);
  if (total && noTopic) W(`${noTopic} of ${total} questions have no chapter or topic, so they will not appear in chapter insights.`);
  if (bytes > 12e6) W('This pack is large (over 12 MB). Importing may take a while.');

  const sortedQ = questions.slice().sort((x, y) => x.n - y.n);
  return {
    ok: errors.length === 0, errors, warnings,
    summary: { title, source, pattern, duration, sections, total, figures: Object.keys(images).length, passages: Object.keys(passages).length, solutions: total - noSol, topics: total - noTopic, bytes },
    norm: errors.length ? null : { title, source, pattern, duration, sections, passages, images, questions: sortedQ }
  };
}

/* ---------- state of one question on the palette (same meaning as the real exam) ---------- */
function qState(r) {
  if (!r || !r.v) return 'nv';                       // not visited
  const answered = r.a != null && r.a >= 0;
  if (r.m) return answered ? 'am' : 'm';             // answered and marked / marked for review
  return answered ? 'a' : 'na';                      // answered / not answered
}

/* ---------- scoring: 1 mark each, no negative marking ---------- */
function blankTally() { return { total: 0, attempted: 0, correct: 0, wrong: 0, skipped: 0, guessed: 0, guessCorrect: 0, raw: 0, conf: 0, time: 0 }; }
function scoreAttempt(qs, resp) {
  resp = resp || {};
  const S = blankTally(); S.sections = {};
  qs.forEach(q => {
    if (q.status === 'dropped') return;                // a broken question taken out of the exam
    const r = resp[q.id] || {};
    const answered = r.a != null && r.a >= 0;
    const free = q.status === 'all_correct';           // a broken question where everyone gets the mark
    const right = free || (answered && r.a === q.answer);
    const guess = answered && !!r.g;
    const T = S.sections[q.sec] || (S.sections[q.sec] = blankTally());
    [S, T].forEach(t => {
      t.total++; t.time += Number(r.t) || 0;
      if (answered) t.attempted++; else t.skipped++;
      if (right) { t.correct++; t.raw++; if (!guess) t.conf++; }
      else if (answered) t.wrong++;
      if (guess) { t.guessed++; if (right) t.guessCorrect++; }
    });
  });
  return S;
}

/* palette counts for one set of questions */
function paletteCounts(qs, resp) {
  const c = { nv: 0, na: 0, a: 0, m: 0, am: 0 };
  qs.forEach(q => { c[qState((resp || {})[q.id])]++; });
  return c;
}

const fmtClock = sec => { sec = Math.max(0, Math.round(sec)); return `${pad(Math.floor(sec / 3600))}:${pad(Math.floor(sec % 3600 / 60))}:${pad(sec % 60)}`; };
const fmtMin = sec => { sec = Math.round(sec); const m = Math.floor(sec / 60), s = sec % 60; return m ? `${m}m ${pad(s)}s` : `${s}s`; };


/* ---------- practice tests: a mixed set built from chapter packs (or any exams already in the bank) ---------- */
const PRACTICE_RATE = { LR: 0.75, AR: 0.5, QA: 1.05, VA: 0.6 };   // minutes per question, close to the real CET pace (150 min for 200)
const PRACTICE_PACES = [[1, 'Exam pace'], [1.25, 'Relaxed, 25% extra'], [1.5, 'Learning, 50% extra']];
function practiceMinutes(counts, pace) {
  let m = 0;
  Object.keys(counts).forEach(c => { m += counts[c] * (PRACTICE_RATE[c] || 0.8); });
  m *= Number(pace) > 0 ? Number(pace) : 1;
  return Math.min(300, Math.max(5, Math.ceil(m / 5) * 5));
}
/* "2, 6, 9-11" -> { nums: Set{2,6,9,10,11}, bad: [] } */
function parseNumList(text) {
  const nums = new Set(), bad = [];
  String(text == null ? '' : text).replace(/\s*[-–]\s*/g, '-').split(/[\s,;]+/).filter(Boolean).forEach(t => {
    const m = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(t);
    if (!m) { bad.push(t); return; }
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (b < a || b - a > 400) { bad.push(t); return; }
    for (let i = a; i <= b; i++) nums.add(i);
  });
  return { nums, bad };
}
/* One stored exam (as the database returns it) turned into a source the builder can pick from.
   Questions that were removed or made free in the Reported sheet are left out. A passage and all its questions stay together. */
function practiceSource(data, si) {
  const im = {}, ps = {};
  (data.im || []).forEach(i => { im[i.id] = i.data; });
  (data.ps || []).forEach(p => { ps[p.id] = p; });
  const live = (data.qs || []).filter(q => !q.status || q.status === 'ok').slice().sort((a, b) => a.n - b.n);
  const units = [], byPass = {};
  live.forEach(q => {
    if (q.passage_id && ps[q.passage_id]) {
      const u = byPass[q.passage_id] || (byPass[q.passage_id] = (units.push({ si, qs: [], must: false }), units[units.length - 1]));
      u.qs.push(q);
    } else units.push({ si, qs: [q], must: false });
  });
  return { si, title: data.exam.title, im, ps, units, have: new Set(live.map(q => q.n)), must: new Set() };
}
/* Picks the questions and builds a normal mock pack (pattern "custom") that validatePack and the importer accept.
   Must-include questions go in first, then the rest is filled one chapter at a time so every chapter is represented evenly. */
function buildPractice(sources, opts) {
  opts = opts || {};
  const rng = opts.rng || Math.random, count = Math.max(1, Math.min(400, Math.floor(opts.count) || 60));
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
  const missing = [], chosen = [], taken = sources.map(() => 0), mustN = sources.map(() => 0);
  let total = 0;
  sources.forEach((s, i) => {
    const miss = [...(s.must || [])].filter(n => !s.have.has(n)).sort((a, b) => a - b);
    if (miss.length) missing.push({ title: s.title, nums: miss });
    s.units.forEach(u => {
      u.si = i;
      u.must = u.qs.some(q => s.must && s.must.has(q.n));
      if (u.must) { chosen.push(u); taken[i] += u.qs.length; mustN[i] += u.qs.length; total += u.qs.length; }
    });
  });
  const mustTotal = total;
  const pools = sources.map(s => shuffle(s.units.filter(u => !u.must)));
  for (let go = true; go && total < count;) {
    go = false;
    sources.map((_, i) => i).sort((a, b) => taken[a] - taken[b]).forEach(i => {
      if (total >= count) return;
      const k = pools[i].findIndex(u => total + u.qs.length <= count);
      if (k < 0) return;
      const u = pools[i].splice(k, 1)[0];
      chosen.push(u); taken[i] += u.qs.length; total += u.qs.length; go = true;
    });
  }
  const rank = c => { const i = ['LR', 'AR', 'QA', 'VA'].indexOf(c); return i < 0 ? 9 : i; };
  const bySec = {};
  chosen.forEach(u => { const c = u.qs[0].sec; (bySec[c] = bySec[c] || []).push(u); });
  const codes = Object.keys(bySec).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const images = {}, passages = {}, questions = [], counts = {};
  let n = 0;
  codes.forEach(c => shuffle(bySec[c]).forEach(u => {
    const s = sources[u.si];
    const fig = id => { const k = 'f' + u.si + '_' + id; if (!images[k] && s.im[id]) images[k] = s.im[id]; return k; };
    u.qs.forEach(q => {
      let ps = '';
      if (q.passage_id) {
        const p = s.ps[q.passage_id], k = 'p' + u.si + '_' + q.passage_id;
        if (!passages[k]) passages[k] = { sec: q.sec, text: String(p.body || ''), img: p.image_id ? fig(p.image_id) : undefined };
        ps = k;
      }
      const o = (q.options || []).map(x => { const m = /^img:(\d+)$/.exec(x); return m ? 'img:' + fig(Number(m[1])) : x; });
      questions.push({
        n: ++n, sec: q.sec, topic: q.topic || s.title, ps, q: q.stem || '', img: q.image_id ? fig(q.image_id) : '', o, a: LETTERS[q.answer],
        sol: ((q.solution ? q.solution + '\n' : '') + '[' + s.title + ' · Q' + q.n + ']').slice(0, 9000)
      });
      counts[q.sec] = (counts[q.sec] || 0) + 1;
    });
  }));
  const minutes = practiceMinutes(counts, opts.pace);
  const names = sources.map(s => s.title).join('; ');
  const pack = {
    voyage_mock: 1, title: String(opts.title || 'Practice test').slice(0, 120), source: ('Practice from: ' + names).slice(0, 200),
    pattern: 'custom', duration: minutes, sections: codes.map(c => ({ code: c, name: EXAM_SECTIONS[c] || c, count: counts[c] })), images, passages, questions
  };
  return { pack, report: { total, requested: count, mustTotal, over: mustTotal > count, short: total < count, missing, minutes, counts, perSource: sources.map((s, i) => ({ title: s.title, n: taken[i], must: mustN[i], available: s.have.size })) } };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { PRACTICE_RATE, PRACTICE_PACES, practiceMinutes, parseNumList, practiceSource, buildPractice, EXAM_SECTIONS, EXAM_PATTERNS, validatePack, qState, scoreAttempt, paletteCounts, fmtClock, fmtMin, normSec, buildInsights, insightTips };

/* Insights across all of one person's finished mocks.
   items: [{ attempt: {id, exam_id, resp, started_at, submitted_at, q_total, score_raw, score_conf}, exam: {title, duration_min, sections}, qs: [{id, sec, topic, answer, status}] }]  */
function buildInsights(items) {
  const sections = {}, topics = {}, sinks = [], trend = [];
  let guessN = 0, guessOk = 0, skipped = 0, answered = 0, budgetSum = 0, budgetN = 0;
  items.forEach(({ attempt, exam, qs }) => {
    const resp = attempt.resp || {}, live = qs.filter(q => q.status !== 'dropped');
    const budget = live.length ? exam.duration_min * 60 / live.length : 0; budgetSum += budget * live.length; budgetN += live.length;
    const secName = {}; (exam.sections || []).forEach(x => { secName[x.code] = x.name; });
    live.forEach(q => {
      const r = resp[q.id] || {}, ans = r.a != null, free = q.status === 'all_correct', right = free || (ans && r.a === q.answer), t = Number(r.t) || 0;
      const S = sections[q.sec] || (sections[q.sec] = { code: q.sec, name: secName[q.sec] || q.sec, n: 0, att: 0, ok: 0, okNoGuess: 0, time: 0, budget: 0 });
      S.n++; S.time += t; S.budget += budget; if (ans) { S.att++; answered++; } if (right) { S.ok++; if (!r.g) S.okNoGuess++; }
      if (!ans && !free) skipped++;
      if (ans && r.g) { guessN++; if (right) guessOk++; }
      if (q.topic) { const T = topics[q.topic] || (topics[q.topic] = { topic: q.topic, sec: q.sec, n: 0, att: 0, ok: 0, time: 0 }); T.n++; T.time += t; if (ans) T.att++; if (right) T.ok++; }
      if (ans && !right && t > Math.max(120, budget * 2.5)) sinks.push({ exam: exam.title, sec: q.sec, n: q.n, t });
    });
    const tot = attempt.q_total || live.length;
    trend.push({ id: attempt.id, exam: exam.title, at: attempt.submitted_at, pct: tot ? attempt.score_raw / tot * 100 : 0, pctConf: tot ? attempt.score_conf / tot * 100 : 0 });
  });
  trend.sort((a, b) => new Date(a.at) - new Date(b.at));
  const secList = Object.values(sections).map(x => Object.assign(x, { acc: x.att ? x.ok / x.att : 0, avgT: x.n ? x.time / x.n : 0, avgBudget: x.n ? x.budget / x.n : 0 }));
  const topicList = Object.values(topics).map(t => Object.assign(t, { acc: t.n ? t.ok / t.n : 0 })).sort((a, b) => a.acc - b.acc || b.n - a.n);
  sinks.sort((a, b) => b.t - a.t);
  return { count: items.length, sections: secList, topics: topicList, guess: { n: guessN, ok: guessOk }, skipped, answered, sinks: sinks.slice(0, 5), sinkCount: sinks.length, trend };
}
/* Plain-language advice from the numbers above. Returns up to six short lines. */
function insightTips(I) {
  const tips = [], pc = x => Math.round(x * 100) + '%';
  if (!I.count) return tips;
  const secs = I.sections.filter(x => x.att >= 10).sort((a, b) => a.acc - b.acc);
  if (secs.length > 1) tips.push(`Weakest section: ${secs[0].name} (${pc(secs[0].acc)} of what you attempt is right). Strongest: ${secs[secs.length - 1].name} (${pc(secs[secs.length - 1].acc)}).`);
  const slow = I.sections.filter(x => x.n >= 10 && x.avgBudget > 0 && x.avgT > x.avgBudget * 1.3).sort((a, b) => b.avgT / b.avgBudget - a.avgT / a.avgBudget);
  if (slow.length) tips.push(`You are slow in ${slow[0].name}: about ${fmtMin(slow[0].avgT)} a question against a budget of ${fmtMin(slow[0].avgBudget)}. Time spent here comes out of other sections.`);
  const fast = I.sections.filter(x => x.att >= 10 && x.avgBudget > 0 && x.avgT < x.avgBudget * 0.6 && x.acc < 0.6);
  if (fast.length) tips.push(`In ${fast[0].name} you answer fast but get ${pc(fast[0].acc)} right. Slowing down a little would pay off.`);
  if (I.guess.n >= 10) { const r = I.guess.ok / I.guess.n; tips.push(r >= 0.3 ? `Your guesses are right ${pc(r)} of the time (blind luck is about 25%). With no negative marking, keep guessing instead of leaving blanks.` : `Your guesses are right only ${pc(r)} of the time, close to luck. Still never leave a blank (no negative marking), but spend your real time on questions you can solve.`); }
  if (I.skipped > 0) tips.push(`You left ${I.skipped} question${I.skipped > 1 ? 's' : ''} blank across your mocks. There is no negative marking, so a blank is a lost chance. Fill every answer before time ends.`);
  if (I.sinkCount) tips.push(`${I.sinkCount} wrong answer${I.sinkCount > 1 ? 's' : ''} took more than twice the usual time. Park a question after about two minutes and come back to it.`);
  if (I.trend.length >= 3) { const a = I.trend.slice(-3), b = I.trend.slice(-6, -3), m = x => x.reduce((s, t) => s + t.pct, 0) / x.length; if (b.length) { const d = m(a) - m(b); tips.push(d >= 2 ? `Trend: your last three mocks average ${Math.round(d)} points higher than the three before. Keep going.` : d <= -2 ? `Trend: your last three mocks average ${Math.round(-d)} points lower than the three before. Check which section slipped.` : 'Trend: your scores are flat over the last six mocks. Work on the weakest topics below to move them.'); } }
  return tips.slice(0, 6);
}
