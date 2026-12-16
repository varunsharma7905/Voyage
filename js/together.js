/* Voyage — Together: a simple chat, shared posts and Google Meet links between you and a friend.
   Chat is private to the two of you (the database enforces it). Posts and meetings are shared by everyone with a login.
   Live updates use light polling (every 3 s while the chat is open, every 20 s otherwise), so there is nothing to install. */

Object.assign(ICONS, {
  chat: '<path d="M20.5 11.5a7.5 7.5 0 0 1-10.8 6.7L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20.5 11.5z"/>',
  video: '<rect x="3" y="6.5" width="12.5" height="11" rx="3"/><path d="M15.5 10.5l5-3v9l-5-3z"/>',
  users: '<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 5.5a3.3 3.3 0 0 1 0 6.2M18 14c2 .6 3.5 2.3 3.5 5"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowdown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  ticks: '<path d="M2.5 12.5l4.5 4.5L16 7.5"/><path d="M11 15.5l1.5 1.5L21.5 7.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  trash: '<path d="M4.5 7h15M10 7V5h4v2M6.5 7l.8 12h9.4l.8-12M10 11v5M14 11v5"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
  bookmark: '<path d="M7 4h10v16l-5-3.5L7 20z"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  edit: '<path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 2.8 0l.2.2a2 2 0 0 1 0 2.8L8 19z"/>',
  minus: '<path d="M5 12h14"/>'
});

const T = {
  gen: 0, ready: false, error: '', setup: false,
  me: null, partner: null,
  msgs: [], hasMore: false, retention: null,
  posts: [], meets: [],
  loaded: { chat: false, posts: false, meets: false },
  unread: 0, newPosts: 0, live: 0,
  offline: false, timer: null, busy: false, seq: 0, sig: '', lastPurge: 0, lastCounts: 0
};
ui.together = { tab: ls.get('voyage.togetherTab', 'chat'), draft: '' };
const T_TABS = [['chat', 'Chat'], ['posts', 'Posts'], ['meet', 'Meet']];
const T_PAGE = 100;

/* ---------- small helpers ---------- */
const tName = () => (T.partner && T.partner.name) || 'your friend';
const tTime = s => new Date(s).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const tDayKey = s => iso(new Date(s));
function tDay(s) {
  const k = tDayKey(s), t = todayISO(), d = diffDays(k, t);
  if (d === 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d > 1 && d < 7) return new Date(s).toLocaleDateString('en-IN', { weekday: 'long' });
  return new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: k.slice(0, 4) === t.slice(0, 4) ? undefined : 'numeric' });
}
function tAgo(s) {
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  if (m < 60 * 24) return Math.round(m / 60) + ' h ago';
  return tDay(s) + ', ' + tTime(s);
}
function linkify(text) {                       // text is escaped first, then only http(s) links are made clickable
  return esc(text).replace(/(https?:\/\/[^\s<]+)/g, u => {
    const tail = (u.match(/[.,;:!?)\]]+$/) || [''])[0];
    const url = u.slice(0, u.length - tail.length);
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${tail}`;
  });
}
const MEET_IN_TEXT = /(?:^|\s)(https:\/\/meet\.google\.com\/[A-Za-z0-9_\/-]+)/;
function meetUrl(text) {                       // pulls a clean Meet link out of whatever was pasted
  const t = String(text || '').trim();
  if (/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(t)) return 'https://meet.google.com/' + t.toLowerCase();
  const m = /(?:^|[\s(<])(?:https?:\/\/)?meet\.google\.com\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)?)/.exec(t);
  if (!m || ['new', 'landing', 'about'].includes(m[1].toLowerCase())) return '';
  return 'https://meet.google.com/' + m[1];
}
function openOut(url) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; document.body.appendChild(a); a.click(); a.remove(); }
const tPlural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function tAvatar(name, cls = '') { return `<div class="avatar ${cls}">${esc((name || '?')[0].toUpperCase())}</div>`; }
function tMenu(title, items) {
  const s = openSheet({ title, html: `<div class="menu">${items.map((it, i) => `<button class="menu-item ${it.danger ? 'danger' : ''}" data-i="${i}">${it.icon ? ico(it.icon, 20) : ''}<span>${esc(it.label)}</span></button>`).join('')}</div>` });
  $('.menu', s.el).addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (!b) return; s.close(); items[+b.dataset.i].fn(); });
}
function tFail(e, fallback) {
  if (e && e.kind === 'auth') return signOut((e && e.message) || 'Please sign in again.');
  toast((e && e.message) || fallback || 'Something went wrong. Try again.', 'error');
}
function tMutate(job, rollback) {              // posts and meetings: optimistic, saved one at a time in the background
  enqueue(async () => {
    try { await job(); } catch (e) { if (rollback) rollback(); failed({ error: e.kind, message: e.message }); }
  });
}

/* ================================================================
   Backend 1: Supabase
   ================================================================ */
const TBS = {
  me: () => SB.session.user.id,
  async people() { return sbRest('GET', 'profiles?select=id,name&order=created_at.asc,id.asc'); },
  async setName(name) {
    const me = TBS.me();
    const r = await sbRest('PATCH', `profiles?id=eq.${me}`, { name }, { Prefer: 'return=representation' });
    if (!r || !r.length) await sbRest('POST', 'profiles', { id: me, name }, { Prefer: 'return=minimal' });
  },
  msg(r) { return { id: r.id, mine: r.sender_id === TBS.me(), body: r.body, at: r.created_at, read: !!r.read_at }; },
  async messages(before) {
    const me = TBS.me(), p = T.partner.id;
    const pair = `or=(and(sender_id.eq.${me},recipient_id.eq.${p},sender_hidden.eq.false),and(sender_id.eq.${p},recipient_id.eq.${me},recipient_hidden.eq.false))`;
    const rows = await sbRest('GET', `messages?select=id,sender_id,body,created_at,read_at&${pair}${before ? '&id=lt.' + Number(before) : ''}&order=id.desc&limit=${T_PAGE}`);
    return (rows || []).map(TBS.msg).reverse();
  },
  async send(body) {
    const out = await sbRest('POST', 'messages?select=id,sender_id,body,created_at,read_at', { recipient_id: T.partner.id, body }, { Prefer: 'return=representation' });
    return TBS.msg(out[0]);
  },
  async markRead() {
    await sbRest('PATCH', `messages?sender_id=eq.${T.partner.id}&recipient_id=eq.${TBS.me()}&read_at=is.null`, { read_at: new Date().toISOString() }, { Prefer: 'return=minimal' });
  },
  async hide(m) { await sbRest('PATCH', `messages?id=eq.${Number(m.id)}`, m.mine ? { sender_hidden: true } : { recipient_hidden: true }, { Prefer: 'return=minimal' }); },
  async remove(m) { await sbRest('DELETE', `messages?id=eq.${Number(m.id)}`); },
  async clear(days) { await sbRest('POST', 'rpc/clear_chat', { partner: T.partner.id, older_than_days: days || null }); },
  async getRetention() {
    const me = TBS.me(), p = T.partner.id;
    const rows = await sbRest('GET', `chat_settings?select=retention_days&or=(and(user_a.eq.${me},user_b.eq.${p}),and(user_a.eq.${p},user_b.eq.${me}))`);
    return rows && rows[0] ? rows[0].retention_days : null;
  },
  async setRetention(days) { await sbRest('POST', 'rpc/set_chat_retention', { partner: T.partner.id, days: days || null }); },
  async purge() { await sbRest('POST', 'rpc/purge_chat', {}); },
  async unread() {
    const rows = await sbRest('GET', `messages?select=id&recipient_id=eq.${TBS.me()}&read_at=is.null&recipient_hidden=eq.false&limit=100`);
    return (rows || []).length;
  },
  post(r) {
    return { id: r.id, mine: r.user_id === TBS.me(), by: r.user_id, kind: r.kind, body: r.body, due: r.due_on || '', target: r.target == null ? '' : r.target, unit: r.unit || '',
      progress: r.progress || 0, done: !!r.done, doneBy: r.done_by || '', doneAt: r.done_at || '', pinned: !!r.pinned, at: r.created_at };
  },
  postDb(p) {
    const o = {};
    if ('kind' in p) o.kind = p.kind;
    if ('body' in p) o.body = p.body;
    if ('due' in p) o.due_on = p.due || null;
    if ('target' in p) o.target = p.target === '' || p.target == null ? null : Number(p.target);
    if ('unit' in p) o.unit = p.unit || '';
    if ('pinned' in p) o.pinned = !!p.pinned;
    if ('progress' in p) o.progress = Number(p.progress) || 0;
    if ('done' in p) o.done = !!p.done;
    return o;
  },
  async posts() { return ((await sbRest('GET', 'posts?select=*&order=pinned.desc,id.desc&limit=200')) || []).map(TBS.post); },
  async addPost(p) {
    const body = TBS.postDb(p); delete body.progress; delete body.done;
    const out = await sbRest('POST', 'posts?select=*', body, { Prefer: 'return=representation' });
    return TBS.post(out[0]);
  },
  async editPost(id, patch) { await sbRest('PATCH', `posts?id=eq.${Number(id)}`, TBS.postDb(patch), { Prefer: 'return=minimal' }); },
  async removePost(id) { await sbRest('DELETE', `posts?id=eq.${Number(id)}`); },
  async newPosts(seen) {
    const rows = await sbRest('GET', `posts?select=id&user_id=neq.${TBS.me()}&id=gt.${Number(seen) || 0}&limit=50`);
    return (rows || []).length;
  },
  meet(r) { return { id: r.id, mine: r.user_id === TBS.me(), by: r.user_id, title: r.title || '', url: r.url, starts: r.starts_at || '', ended: !!r.ended, at: r.created_at }; },
  async meets() { return ((await sbRest('GET', 'meetings?select=*&order=id.desc&limit=30')) || []).map(TBS.meet); },
  async addMeet(m) {
    const out = await sbRest('POST', 'meetings?select=*', { title: m.title || '', url: m.url, starts_at: m.starts || null }, { Prefer: 'return=representation' });
    return TBS.meet(out[0]);
  },
  async endMeet(id) { await sbRest('PATCH', `meetings?id=eq.${Number(id)}`, { ended: true }, { Prefer: 'return=minimal' }); },
  async removeMeet(id) { await sbRest('DELETE', `meetings?id=eq.${Number(id)}`); }
};

/* ================================================================
   Backend 2: demo mode (stored in this browser, with a friendly pretend Kiran)
   ================================================================ */
const TBD = (() => {
  const KEYN = 'voyage.demo.together', ME = 'demo', PARTNER = { id: 'demo-kiran', name: 'Kiran' };
  const REPLIES = ['Nice, that works for me.', 'On it. Give me ten minutes.', 'Haha okay, deal.', 'Did you finish that chapter yet?', 'Let us do a Meet tonight and go through the doubts.'];
  const mins = n => new Date(Date.now() - n * 60000).toISOString();
  function db() {
    let d = ls.get(KEYN);
    if (!d) {
      d = { seq: 20, retention: null, replyN: 0,
        msgs: [
          { id: 1, from: 'k', body: 'Did you finish Percentages?', at: mins(60 * 26), readAt: mins(60 * 25), hideMe: false, hideK: false },
          { id: 2, from: 'me', body: 'Yes, starting Time & Work now.', at: mins(60 * 25), readAt: mins(60 * 24), hideMe: false, hideK: false },
          { id: 3, from: 'k', body: 'Nice. I am stuck on Permutation & Combination, can we go through it together?', at: mins(35), readAt: null, hideMe: false, hideK: false }
        ],
        posts: [
          { id: 2, by: PARTNER.id, kind: 'goal', body: 'Finish the Quant chapters before the first full mock', due: addDays(todayISO(), 9), target: 12, unit: 'chapters', progress: 5, done: false, doneBy: '', pinned: true, at: mins(60 * 30) },
          { id: 1, by: ME, kind: 'note', body: 'Mock test on Sunday morning, 10 am. Let us compare scores after.', due: '', target: '', unit: '', progress: 0, done: false, doneBy: '', pinned: false, at: mins(60 * 5) }
        ],
        meets: []
      };
      ls.set(KEYN, d);
    }
    return d;
  }
  const save = d => ls.set(KEYN, d);
  const visible = (m, d) => (m.from === 'me' ? !m.hideMe : !m.hideK);
  const toMsg = m => ({ id: m.id, mine: m.from === 'me', body: m.body, at: m.at, read: !!m.readAt });
  const toPost = p => Object.assign({}, p, { mine: p.by === ME });
  const toMeet = m => Object.assign({}, m, { mine: m.by === ME });
  const wait = () => sleep(60);
  return {
    async people() { return [{ id: ME, name: profile.name }, PARTNER]; },
    async setName() {},
    async messages(before) {
      await wait(); const d = db();
      let rows = d.msgs.filter(m => visible(m, d) && (!before || m.id < before)).sort((a, b) => a.id - b.id);
      return rows.slice(-T_PAGE).map(toMsg);
    },
    async send(body) {
      await wait(); const d = db(); const m = { id: ++d.seq, from: 'me', body, at: new Date().toISOString(), readAt: null, hideMe: false, hideK: false };
      d.msgs.push(m); save(d);
      setTimeout(() => { const x = db(); const r = x.msgs.find(q => q.id === m.id); if (r && !r.readAt) { r.readAt = new Date().toISOString(); save(x); } }, 1800);
      setTimeout(() => { const x = db(); x.msgs.push({ id: ++x.seq, from: 'k', body: REPLIES[x.replyN++ % REPLIES.length], at: new Date().toISOString(), readAt: null, hideMe: false, hideK: false }); save(x); }, 4200);
      return toMsg(m);
    },
    async markRead() { const d = db(); d.msgs.forEach(m => { if (m.from === 'k' && !m.readAt) m.readAt = new Date().toISOString(); }); save(d); },
    async hide(m) { const d = db(), r = d.msgs.find(x => x.id === m.id); if (r) { r.hideMe = true; save(d); } },
    async remove(m) { const d = db(); d.msgs = d.msgs.filter(x => x.id !== m.id); save(d); },
    async clear(days) {
      const d = db(), cut = days ? Date.now() - days * 864e5 : Infinity;
      d.msgs.forEach(m => { if (new Date(m.at).getTime() < cut) m.hideMe = true; });
      save(d);
    },
    async getRetention() { return db().retention; },
    async setRetention(days) { const d = db(); d.retention = days || null; save(d); },
    async purge() {
      const d = db(); if (!d.retention) return;
      const cut = Date.now() - d.retention * 864e5; d.msgs = d.msgs.filter(m => new Date(m.at).getTime() >= cut); save(d);
    },
    async unread() { const d = db(); return d.msgs.filter(m => m.from === 'k' && !m.readAt && !m.hideMe).length; },
    async posts() { await wait(); return db().posts.map(toPost); },
    async addPost(p) { const d = db(); const row = Object.assign({ progress: 0, done: false, doneBy: '', pinned: false }, p, { id: ++d.seq, by: ME, at: new Date().toISOString() }); d.posts.push(row); save(d); return toPost(row); },
    async editPost(id, patch) {
      const d = db(), r = d.posts.find(x => x.id === id); if (!r) return;
      Object.assign(r, patch);
      if ('done' in patch) r.doneBy = patch.done ? ME : '';
      save(d);
    },
    async removePost(id) { const d = db(); d.posts = d.posts.filter(x => x.id !== id); save(d); },
    async newPosts(seen) { return db().posts.filter(p => p.by !== ME && p.id > (seen || 0)).length; },
    async meets() { await wait(); return db().meets.slice().sort((a, b) => b.id - a.id).map(toMeet); },
    async addMeet(m) { const d = db(); const row = { id: ++d.seq, by: ME, title: m.title || '', url: m.url, starts: m.starts || '', ended: false, at: new Date().toISOString() }; d.meets.push(row); save(d); return toMeet(row); },
    async endMeet(id) { const d = db(), r = d.meets.find(x => x.id === id); if (r) { r.ended = true; save(d); } },
    async removeMeet(id) { const d = db(); d.meets = d.meets.filter(x => x.id !== id); save(d); }
  };
})();

const TB = DEMO ? TBD : TBS;
const meId = () => (DEMO ? 'demo' : SB.session && SB.session.user.id);

/* ================================================================
   Start, stop, polling
   ================================================================ */
function tReset() {
  clearTimeout(T.timer);
  Object.assign(T, { ready: false, error: '', setup: false, me: null, partner: null, msgs: [], hasMore: false, retention: null, posts: [], meets: [],
    loaded: { chat: false, posts: false, meets: false }, unread: 0, newPosts: 0, live: 0, offline: false, busy: false, sig: '', lastCounts: 0 });
  ui.together.draft = '';
}
function tStop() { T.gen++; tReset(); tBadge(); }
async function tStart() {
  tReset(); const gen = ++T.gen;
  await tConnect(gen);
  if (gen === T.gen) tTick(gen);
}
async function tConnect(gen) {
  try {
    const people = await TB.people();
    if (gen !== T.gen) return;
    const mine = people.find(x => x.id === meId());
    T.me = { id: meId(), name: profile.name };
    T.partner = people.find(x => x.id !== meId()) || null;
    if (!mine || mine.name !== profile.name) TB.setName(profile.name).catch(() => { /* not important */ });
    T.ready = true; T.error = ''; T.setup = false;
    if (T.partner) {
      TB.getRetention().then(v => { if (gen === T.gen) { T.retention = v; updateChatHead(); } }).catch(() => {});
      tPurge(true);
    }
  } catch (e) {
    if (gen !== T.gen) return;
    if (e && e.kind === 'auth') return tFail(e);
    T.ready = false;
    T.setup = !!e && (e.status === 404 || /schema cache|does not exist|Could not find/i.test(e.message || ''));
    T.error = T.setup ? '' : "Can't reach your database right now.";
  }
  if (gen === T.gen && ui.route === 'together') renderView(true);
}
function tFresh() { T.msgs = []; T.hasMore = false; T.loaded.chat = false; T.sig = ''; }
function tPurge(force) {
  if (!force && Date.now() - T.lastPurge < 10 * 60000) return;
  T.lastPurge = Date.now();
  TB.purge().catch(() => {});
}
const tChatOpen = () => ui.route === 'together' && ui.together.tab === 'chat' && !document.hidden;
function tKick() { clearTimeout(T.timer); T.timer = setTimeout(() => tTick(T.gen), 0); }
async function tTick(gen) {
  if (gen !== T.gen) return;
  clearTimeout(T.timer);
  if (T.busy) return;
  T.busy = true;
  try {
    if (!T.ready) await tConnect(gen);
    else if (!T.partner) { const p = await TB.people(); T.partner = p.find(x => x.id !== meId()) || null; if (T.partner && ui.route === 'together') renderView(true); }
    else {
      tPurge(false);
      const tab = ui.route === 'together' ? ui.together.tab : '';
      if (tab === 'chat' && !document.hidden) await tPollChat();
      else if (tab === 'posts') await tLoadPosts();
      else if (tab === 'meet') await tLoadMeets();
      if (Date.now() - T.lastCounts > 15000) { T.lastCounts = Date.now(); await tPollCounts(tab); }   // badges don't need to be checked every 3 s
    }
    if (gen === T.gen) { if (T.offline) { T.offline = false; updateChatHead(); } }
  } catch (e) {
    if (e && e.kind === 'auth') { T.busy = false; return tFail(e); }
    if (gen === T.gen && !T.offline) { T.offline = true; updateChatHead(); }
  }
  T.busy = false;
  if (gen !== T.gen) return;
  const wait = document.hidden ? 60000 : !T.ready || !T.partner ? 20000 : tChatOpen() ? 3000 : ui.route === 'together' ? 8000 : 20000;
  T.timer = setTimeout(() => tTick(gen), T.offline ? Math.max(wait, 8000) : wait);
}
async function tPollCounts(tab) {
  const r = await TB.getRetention(); if (r !== T.retention) { T.retention = r; updateChatHead(); }   // the other person may have changed auto-delete
  if (tab !== 'chat') { T.unread = await TB.unread(); }
  if (tab !== 'posts') T.newPosts = await TB.newPosts(ls.get('voyage.postsSeen.' + meId(), 0));
  if (tab !== 'meet') { const m = await TB.meets(); T.meets = m; T.loaded.meets = true; T.live = m.filter(x => !x.mine && tMeetState(x) === 'live').length; }
  tBadge();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && T.gen && (DEMO || SB.session)) tKick(); });
window.addEventListener('online', () => { if (T.gen && (DEMO || SB.session)) tKick(); });

function tBadge() {
  const n = (ui.together.tab === 'chat' && ui.route === 'together' ? 0 : T.unread) + T.newPosts + (ui.together.tab === 'meet' && ui.route === 'together' ? 0 : T.live);
  $$('[data-badge="together"]').forEach(b => { b.textContent = n > 9 ? '9+' : String(n); b.hidden = !n; });
  const seg = $('#t-seg'); if (seg) seg.innerHTML = tSegHTML();
}

/* ================================================================
   The Together screen
   ================================================================ */
function tSegHTML() {
  const bits = { chat: T.unread, posts: T.newPosts, meet: T.live };
  return T_TABS.map(([id, label]) => `<button class="seg-btn ${ui.together.tab === id ? 'active' : ''}" data-act="tTab" data-v="${id}">${label}${bits[id] && ui.together.tab !== id ? `<span class="seg-dot">${bits[id] > 9 ? '9+' : bits[id]}</span>` : ''}</button>`).join('');
}
ACT.tTab = el => {
  const v = el.dataset.v; if (v === ui.together.tab) return;
  ui.together.tab = v; ls.set('voyage.togetherTab', v);
  history.replaceState(null, '', '#/together/' + v);
  renderView(true);
};

VIEWS.together = function () {
  const tab = ui.together.tab;
  let body;
  if (T.setup) body = `<section class="card">${empty('chat', 'One quick step first', 'Chat, posts and meetings need a few tables in your database. Run supabase/together.sql once in the Supabase SQL Editor (step 7 in SETUP.md), then reopen this page.')}</section>`;
  else if (T.error && !T.ready) body = `<section class="card">${empty('chat', "Can't connect right now", T.error, '<button class="btn primary" data-act="tRetry">Try again</button>')}</section>`;
  else if (!T.ready) body = '<section class="card"><p class="muted" style="text-align:center;padding:30px 0">Opening…</p></section>';
  else if (!T.partner) body = `<section class="card">${empty('users', 'Nobody here yet', 'Add your friend as a user in Supabase (Authentication → Users → Add user). Once they exist, this page finds them by itself.')}</section>`;
  else body = tab === 'posts' ? postsHTML() : tab === 'meet' ? meetHTML() : chatHTML();
  const actions = tab === 'posts' && T.ready && T.partner
    ? `<button class="btn" data-act="postNew" data-k="goal">${ico('check', 18)}Goal</button><button class="btn primary" data-act="postNew" data-k="note">${ico('plus', 18)}Post</button>` : '';
  return `<div class="page together t-${tab}">
    <header class="page-head"><div><p class="eyebrow">${T.partner ? 'You and ' + esc(T.partner.name) : 'Chat, posts and calls'}</p><h1 class="display">Together</h1></div><div class="head-actions">${actions}</div></header>
    <div class="toolbar"><div class="seg" id="t-seg">${tSegHTML()}</div></div>
    ${body}</div>`;
};
ACT.tRetry = () => { T.error = ''; tStart(); renderView(true); };

AFTER.together = function () {
  if (!T.gen) return;
  tKick();
  if (!(T.ready && T.partner)) return;
  const tab = ui.together.tab;
  if (tab === 'chat') {
    const list = $('#chat-list'), inp = $('#chat-input');
    if (list) {
      list.scrollTop = list.scrollHeight;
      list.addEventListener('scroll', () => { if (tNear(list)) { const b = $('#to-bottom'); if (b) b.hidden = true; } }, { passive: true });
    }
    if (inp) { tFit(inp); tSendState(); if (window.matchMedia('(hover: hover) and (pointer: fine)').matches && !overlays.length) inp.focus({ preventScroll: true }); }
    T.sig = '';
  }
  if (tab === 'posts') ls.set('voyage.postsSeen.' + meId(), T.posts.reduce((m, p) => Math.max(m, typeof p.id === 'number' ? p.id : 0), ls.get('voyage.postsSeen.' + meId(), 0)));
};
const tNear = el => el.scrollHeight - el.scrollTop - el.clientHeight < 90;

/* ================================================================
   Chat
   ================================================================ */
function chatHTML() {
  return `<section class="card chat">
    <div class="chat-head">${tAvatar(tName())}<div class="chat-who"><b>${esc(tName())}</b><small id="chat-sub">${chatSub()}</small></div>
      <button class="icon-btn" data-act="chatSettings" aria-label="Chat settings">${ico('sliders', 21)}</button></div>
    <div class="chat-list" id="chat-list">${chatListHTML()}</div>
    <button class="to-bottom" id="to-bottom" data-act="chatBottom" hidden>${ico('arrowdown', 16)}New messages</button>
    <form class="composer" id="chat-form" autocomplete="off">
      <textarea id="chat-input" data-inp="chatDraft" rows="1" maxlength="4000" placeholder="Message" enterkeyhint="send" aria-label="Message">${esc(ui.together.draft)}</textarea>
      <button class="send" type="submit" aria-label="Send">${ico('send', 20)}</button>
    </form></section>`;
}
function chatSub() {
  if (T.offline) return 'Offline, trying again…';
  if (T.retention) return `Messages delete after ${T.retention === 1 ? '24 hours' : T.retention + ' days'}`;
  return 'Only the two of you can see this chat';
}
function updateChatHead() { const s = $('#chat-sub'); if (s) s.textContent = chatSub(); s && s.classList.toggle('warn', T.offline); }
const tTicks = read => `<span class="ticks ${read ? 'seen' : ''}" aria-label="${read ? 'Seen' : 'Sent'}">${ico(read ? 'ticks' : 'check', 15)}</span>`;
function msgHTML(m, cont) {
  const key = m.id != null ? m.id : m.key;
  const meet = MEET_IN_TEXT.exec(m.body);
  let text = m.body, join = '';
  if (meet) { text = m.body.replace(meet[1], '').trim(); join = `<a class="join-btn" href="${esc(meet[1])}" target="_blank" rel="noopener noreferrer">${ico('video', 18)}Join Google Meet</a>`; }
  const status = !m.mine ? '' : m.state === 'sending' ? `<span class="ticks">${ico('clock', 13)}</span>` : m.state === 'failed' ? '' : tTicks(m.read);
  const failed = m.state === 'failed' ? '<span class="fail">Not sent. Tap to retry</span>' : '';
  return `<div class="msg ${m.mine ? 'mine' : 'theirs'} ${cont ? 'cont' : ''}"><div class="bubble ${m.state === 'failed' ? 'bad' : ''}" data-act="msgMenu" data-key="${key}">${text ? `<span class="mtext">${linkify(text)}</span>` : ''}${join}<span class="mmeta">${failed}${tTime(m.at)}${status}</span></div></div>`;
}
function chatListHTML() {
  if (!T.loaded.chat) return '<p class="chat-note">Loading…</p>';
  if (!T.msgs.length) return `<div class="chat-empty">${ico('chat', 36)}<b>No messages yet</b><small>Say hi to ${esc(tName())}.</small></div>`;
  let html = T.hasMore ? '<button class="chat-more" data-act="chatMore">Load earlier messages</button>' : '';
  let lastDay = '', lastMine = null;
  T.msgs.forEach(m => {
    const day = tDayKey(m.at);
    if (day !== lastDay) { html += `<div class="day-sep"><span>${tDay(m.at)}</span></div>`; lastDay = day; lastMine = null; }
    html += msgHTML(m, lastMine === m.mine); lastMine = m.mine;
  });
  return html;
}
const chatSig = () => T.msgs.map(m => (m.id != null ? m.id : m.key) + (m.read ? 'r' : '') + (m.state || '')).join('|') + (T.hasMore ? '+' : '') + T.loaded.chat;
function renderChatList(opts = {}) {
  const el = $('#chat-list'); if (!el) return;
  const sig = chatSig(); if (sig === T.sig && !opts.force) return; T.sig = sig;
  const near = tNear(el), prevH = el.scrollHeight, prevTop = el.scrollTop;
  const last = T.msgs[T.msgs.length - 1];
  el.innerHTML = chatListHTML();
  if (opts.prepend) el.scrollTop = prevTop + (el.scrollHeight - prevH);
  else if (opts.bottom || near || (last && last.mine)) el.scrollTop = el.scrollHeight;
  else if (opts.incoming) { const b = $('#to-bottom'); if (b) b.hidden = false; el.scrollTop = prevTop; }
  else el.scrollTop = prevTop;
}
function tMerge(server) {                     // the server list, plus anything still being sent from this device
  const minId = server.length ? server[0].id : -1;
  const older = server.length ? T.msgs.filter(m => m.id != null && !m.state && m.id < minId) : [];
  const local = T.msgs.filter(m => m.state);
  return older.concat(server, local.filter(l => !server.some(s => s.id === l.id)));
}
async function tPollChat() {
  const gen = T.gen;
  const rows = await TB.messages();
  if (gen !== T.gen) return;
  const firstLoad = !T.loaded.chat;
  const before = T.msgs.filter(m => !m.mine && m.id != null).length;
  if (firstLoad) T.hasMore = rows.length >= T_PAGE;
  T.msgs = tMerge(rows); T.loaded.chat = true;
  const incoming = T.msgs.filter(m => !m.mine && m.id != null).length > before && !firstLoad;
  const unseen = T.msgs.some(m => !m.mine && !m.read);
  if (unseen && tChatOpen() && document.hasFocus()) {
    try { await TB.markRead(); T.msgs.forEach(m => { if (!m.mine) m.read = true; }); T.unread = 0; } catch (e) { /* tries again next time */ }
  }
  if (ui.route === 'together' && ui.together.tab === 'chat') renderChatList({ bottom: firstLoad, incoming });
  tBadge();
}
INP.chatDraft = el => { ui.together.draft = el.value; tFit(el); tSendState(); };
function tFit(el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 132) + 'px'; }
function tSendState() { const b = $('#chat-form .send'), i = $('#chat-input'); if (b && i) b.disabled = !i.value.trim(); }
document.addEventListener('keydown', e => {
  if (e.target && e.target.id === 'chat-input' && e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    e.preventDefault(); const f = $('#chat-form'); if (f) f.requestSubmit();
  }
});
document.addEventListener('submit', e => {
  if (e.target.id === 'chat-form') { e.preventDefault(); const i = $('#chat-input'); const text = i.value; i.value = ''; ui.together.draft = ''; tFit(i); tSendState(); tSend(text); }
  if (e.target.id === 'join-form') { e.preventDefault(); const v = e.target.elements.code.value, u = meetUrl(v); if (!u) return toast("That doesn't look like a Meet link or code.", 'error'); openOut(u); e.target.reset(); }
});
async function tSend(text, existing) {
  text = String(text || '').trim(); if (!text || !T.partner) return;
  const m = existing || { key: 'tmp' + (++T.seq), id: null, mine: true, body: text, at: new Date().toISOString(), read: false };
  m.state = 'sending';
  if (!existing) T.msgs.push(m);
  if (ui.route === 'together' && ui.together.tab === 'chat') renderChatList({ bottom: true });
  try {
    const row = await TB.send(text);
    Object.assign(m, row, { state: '' }); delete m.key;
    T.msgs = T.msgs.filter(x => x === m || x.id !== m.id);
  } catch (e) {
    m.state = 'failed';
    if (e && e.kind === 'auth') return tFail(e);
  }
  if (ui.route === 'together' && ui.together.tab === 'chat') renderChatList();
}
const tFindMsg = key => T.msgs.find(m => String(m.id != null ? m.id : m.key) === String(key));
ACT.chatBottom = () => { const el = $('#chat-list'); if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); const b = $('#to-bottom'); if (b) b.hidden = true; };
ACT.chatMore = async () => {
  const first = T.msgs.find(m => m.id != null); if (!first) return;
  try {
    const rows = await TB.messages(first.id);
    T.hasMore = rows.length >= T_PAGE;
    T.msgs = rows.concat(T.msgs);
    renderChatList({ prepend: true, force: true });
  } catch (e) { tFail(e, "Couldn't load older messages."); }
};
ACT.msgMenu = (el, e) => {
  if (e.target.closest('a')) return;
  const m = tFindMsg(el.dataset.key); if (!m) return;
  if (m.state === 'sending') return;
  if (m.state === 'failed') {
    return tMenu('Message not sent', [
      { label: 'Try again', icon: 'send', fn: () => tSend(m.body, m) },
      { label: 'Remove', icon: 'trash', danger: true, fn: () => { T.msgs = T.msgs.filter(x => x !== m); renderChatList(); } }
    ]);
  }
  const items = [{ label: 'Copy text', icon: 'copy', fn: () => { (navigator.clipboard ? navigator.clipboard.writeText(m.body) : Promise.reject()).then(() => toast('Copied'), () => toast("Couldn't copy", 'error')); } },
    { label: 'Delete for me', icon: 'trash', danger: !m.mine, fn: () => tDeleteMsg(m, false) }];
  if (m.mine) items.push({ label: 'Delete for everyone', icon: 'trash', danger: true, fn: () => tDeleteMsg(m, true) });
  tMenu(m.mine ? `Sent ${tTime(m.at)}${m.read ? ' · Seen' : ''}` : `Received ${tTime(m.at)}`, items);
};
async function tDeleteMsg(m, everyone) {
  const keep = T.msgs.slice();
  T.msgs = T.msgs.filter(x => x !== m); renderChatList();
  try { await (everyone ? TB.remove(m) : TB.hide(m)); }
  catch (e) { T.msgs = keep; renderChatList(); tFail(e, "Couldn't delete that message."); }
}

/* chat settings: auto-delete and clear */
const RETENTION_CHOICES = [['', 'Off'], ['1', 'After 24 hours'], ['7', 'After 7 days'], ['30', 'After 30 days'], ['90', 'After 90 days'], ['custom', 'Choose days…']];
ACT.chatSettings = () => {
  const cur = T.retention, preset = cur && RETENTION_CHOICES.some(([v]) => v === String(cur));
  const sel = cur ? (preset ? String(cur) : 'custom') : '';
  const s = openSheet({
    title: 'Chat settings',
    html: `<form class="form" id="chat-set">
      <label class="field"><span>Delete messages automatically</span><select name="mode">${RETENTION_CHOICES.map(([v, l]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field" id="days-field" ${sel === 'custom' ? '' : 'hidden'}><span>Number of days</span><input type="number" name="days" min="1" max="3650" inputmode="numeric" value="${cur && !preset ? cur : ''}" placeholder="e.g. 45"></label>
      <p class="sheet-note" style="grid-column:span 2;margin:0">Old messages are removed for both of you. This applies to messages already in the chat, too.</p>
      <div class="form-actions"><span></span><button class="btn primary" type="submit">Save</button></div></form>
      <div class="set-sep"></div>
      <form class="form" id="chat-clear">
      <label class="field"><span>Clear chat (only on your side)</span><select name="age"><option value="">Everything</option><option value="7">Older than 7 days</option><option value="30">Older than 30 days</option></select></label>
      <div class="form-actions"><span></span><button class="btn" type="submit" style="color:var(--danger)">Clear for me</button></div></form>`
  });
  const set = $('#chat-set', s.el);
  set.elements.mode.addEventListener('change', () => { $('#days-field', s.el).hidden = set.elements.mode.value !== 'custom'; });
  set.addEventListener('submit', e => {
    e.preventDefault();
    const mode = set.elements.mode.value;
    const days = mode === '' ? null : mode === 'custom' ? Math.round(Number(set.elements.days.value)) : Number(mode);
    if (mode === 'custom' && !(days >= 1 && days <= 3650)) { set.elements.days.focus(); return toast('Enter a number of days between 1 and 3650.', 'error'); }
    const doomed = days ? T.msgs.filter(m => m.id != null && Date.now() - new Date(m.at).getTime() > days * 864e5).length : 0;
    const apply = async () => {
      try { await TB.setRetention(days); T.retention = days; await TB.purge(); tFresh(); await tPollChat(); updateChatHead(); toast(days ? `Messages now delete after ${days === 1 ? '24 hours' : days + ' days'}` : 'Auto-delete is off'); }
      catch (err) { tFail(err, "Couldn't save that setting."); }
    };
    s.close();
    if (doomed) confirmBox({ title: 'Delete old messages?', text: `${tPlural(doomed, 'message')} older than ${days === 1 ? '24 hours' : days + ' days'} will be deleted for both of you.`, action: 'Delete and save', onConfirm: apply });
    else apply();
  });
  $('#chat-clear', s.el).addEventListener('submit', e => {
    e.preventDefault();
    const age = Number(e.target.elements.age.value) || null;
    s.close();
    confirmBox({ title: 'Clear this chat?', text: `${age ? `Messages older than ${age} days` : 'All messages'} will disappear from your side. ${tName()} keeps their copy.`, action: 'Clear', onConfirm: async () => {
      try { await TB.clear(age); tFresh(); await tPollChat(); toast('Chat cleared'); } catch (err) { tFail(err, "Couldn't clear the chat."); }
    } });
  });
};

/* ================================================================
   Posts
   ================================================================ */
const POST_UNITS = ['chapters', 'mocks', 'words', 'pages', 'hours', 'questions'];
const pid = p => (p.sid !== undefined ? p.sid : p.id);
const tSortPosts = () => { T.posts.sort((a, b) => (b.pinned - a.pinned) || ((typeof b.id === 'string' ? 1e12 : b.id) - (typeof a.id === 'string' ? 1e12 : a.id))); };
const tWho = id => (id === meId() ? 'you' : tName());
function postsHTML() {
  if (!T.loaded.posts) return '<section class="card"><p class="muted" style="text-align:center;padding:30px 0">Loading…</p></section>';
  return `<div id="posts-feed">${postsFeed()}</div>`;
}
function postsFeed() {
  if (!T.posts.length) return `<section class="card">${empty('bookmark', 'Nothing posted yet', `Share a note, or set a goal like "10 chapters by 15 Dec". ${tName()} sees it too.`, `<button class="btn primary" data-act="postNew" data-k="goal">${ico('check', 18)}Set a goal</button>`)}</section>`;
  return T.posts.map(postHTML).join('');
}
function dueText(due, done) {
  const d = diffDays(todayISO(), due);
  const when = fmt(due);
  if (done) return `Was due ${when}`;
  if (d > 1) return `Due ${when} · ${d} days left`;
  if (d === 1) return `Due tomorrow, ${when}`;
  if (d === 0) return 'Due today';
  return `Overdue by ${tPlural(-d, 'day')} · ${when}`;
}
function postHTML(p) {
  const goal = p.kind === 'goal', hasT = goal && p.target > 0;
  const pct = hasT ? Math.min(100, p.progress / p.target * 100) : (p.done ? 100 : 0);
  const late = goal && !p.done && p.due && diffDays(todayISO(), p.due) < 0;
  let g = '';
  if (goal) {
    g = `<div class="goal ${p.done ? 'is-done' : ''}">
      ${hasT ? `<div class="goal-top"><b>${p.progress}<span> / ${p.target}${p.unit ? ' ' + esc(p.unit) : ''}</span></b>
        <span class="step"><button class="icon-btn" data-act="postStep" data-id="${p.id}" data-d="-1" aria-label="One less" ${p.progress <= 0 ? 'disabled' : ''}>${ico('minus', 18)}</button><button class="icon-btn plus" data-act="postStep" data-id="${p.id}" data-d="1" aria-label="One more">${ico('plus', 18)}</button></span></div>` : ''}
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="goal-foot"><span class="${late ? 'late' : ''}">${p.done ? `${ico('check', 14)} Done${p.doneBy ? ' by ' + esc(tWho(p.doneBy)) : ''}${p.due ? ' · ' + dueText(p.due, true) : ''}` : p.due ? dueText(p.due) : 'No deadline'}</span>
        <button class="btn sm ${p.done ? '' : 'primary'}" data-act="postDone" data-id="${p.id}">${p.done ? 'Reopen' : 'Mark done'}</button></div></div>`;
  }
  return `<article class="card post ${p.pinned ? 'pinned' : ''}" data-id="${p.id}">
    <header class="post-head">${tAvatar(p.mine ? profile.name : tName(), 'sm')}<div class="post-who"><b>${p.mine ? 'You' : esc(tName())}</b><small>${tAgo(p.at)}</small></div>
      ${p.pinned ? `<span class="pill accent">${ico('bookmark', 13)}Pinned</span>` : ''}${goal ? '<span class="pill">Goal</span>' : ''}
      ${p.mine ? `<button class="icon-btn" data-act="postMenu" data-id="${p.id}" aria-label="More">${ico('more', 20)}</button>` : ''}</header>
    <p class="post-body">${linkify(p.body)}</p>${g}</article>`;
}
function renderPosts() { const f = $('#posts-feed'); if (f && ui.route === 'together' && ui.together.tab === 'posts') { const y = window.scrollY; f.innerHTML = postsFeed(); window.scrollTo(0, y); } }
async function tLoadPosts() {
  const gen = T.gen, rows = await TB.posts();
  if (gen !== T.gen || pending) return;
  T.posts = rows.concat(T.posts.filter(p => typeof p.id === 'string'));
  tSortPosts();
  const firstLoad = !T.loaded.posts; T.loaded.posts = true;
  if (ui.together.tab === 'posts' && ui.route === 'together') {
    const key = '$' + T.posts.map(p => [p.id, p.body, p.progress, p.done, p.pinned, p.due, p.target].join('~')).join('|');
    if (firstLoad) renderView(true); else if (key !== T.postsKey) renderPosts();
    T.postsKey = key;
    ls.set('voyage.postsSeen.' + meId(), T.posts.reduce((m, p) => Math.max(m, typeof p.id === 'number' ? p.id : 0), ls.get('voyage.postsSeen.' + meId(), 0)));
    T.newPosts = 0; tBadge();
  }
}
const tFindPost = id => T.posts.find(p => String(p.id) === String(id));
function postFields(kind) {
  return kind === 'goal'
    ? [{ name: 'body', label: 'What are we aiming for?', type: 'textarea', rows: 3, required: true, placeholder: 'e.g. Finish all Quant chapters' },
       { name: 'target', label: 'How many', type: 'number', half: true, placeholder: 'e.g. 10' },
       { name: 'unit', label: 'Of what', type: 'combo', half: true, options: POST_UNITS, placeholder: 'chapters' },
       { name: 'due', label: 'Finish by', type: 'date' },
       { name: 'pinned', label: 'Pin to the top', type: 'switch' }]
    : [{ name: 'body', label: 'What do you want to share?', type: 'textarea', rows: 4, required: true, placeholder: 'A note, a plan, a link…' },
       { name: 'pinned', label: 'Pin to the top', type: 'switch' }];
}
ACT.postNew = el => {
  const kind = el.dataset.k === 'goal' ? 'goal' : 'note';
  openForm({
    title: kind === 'goal' ? 'New goal' : 'New post', fields: postFields(kind), submitLabel: 'Post',
    note: `${tName()} will see this too.`, values: {},
    onSubmit(v) {
      const row = { kind, body: v.body, due: kind === 'goal' ? v.due : '', target: kind === 'goal' && v.target ? Math.max(1, Math.round(v.target)) : '', unit: kind === 'goal' ? v.unit : '', pinned: !!v.pinned };
      const p = Object.assign({ id: 'n' + (++T.seq), mine: true, by: meId(), progress: 0, done: false, doneBy: '', at: new Date().toISOString() }, row);
      T.posts.push(p); tSortPosts(); T.loaded.posts = true; renderView(true);
      tMutate(async () => { const saved = await TB.addPost(row); p.sid = saved.id; p.id = saved.id; tSortPosts(); renderPosts(); }, () => { T.posts = T.posts.filter(x => x !== p); renderPosts(); });
      toast('Posted');
    }
  });
};
ACT.postMenu = el => {
  const p = tFindPost(el.dataset.id); if (!p) return;
  tMenu(p.kind === 'goal' ? 'Your goal' : 'Your post', [
    { label: 'Edit', icon: 'edit', fn: () => tEditPost(p) },
    { label: p.pinned ? 'Unpin' : 'Pin to the top', icon: 'bookmark', fn: () => tPatchPost(p, { pinned: !p.pinned }) },
    { label: 'Delete', icon: 'trash', danger: true, fn: () => confirmBox({ title: 'Delete this post?', text: `${tName()} will not see it any more.`, action: 'Delete', onConfirm: () => {
      const keep = T.posts.slice(); T.posts = T.posts.filter(x => x !== p); renderPosts();
      tMutate(async () => { if (typeof pid(p) === 'number') await TB.removePost(pid(p)); }, () => { T.posts = keep; tSortPosts(); renderPosts(); });
    } }) }
  ]);
};
function tPatchPost(p, patch) {
  const old = {}; Object.keys(patch).forEach(k => { old[k] = p[k]; });
  Object.assign(p, patch); tSortPosts(); renderPosts();
  tMutate(async () => { if (typeof pid(p) === 'number') await TB.editPost(pid(p), patch); }, () => { Object.assign(p, old); tSortPosts(); renderPosts(); });
}
function tEditPost(p) {
  openForm({
    title: p.kind === 'goal' ? 'Edit goal' : 'Edit post', fields: postFields(p.kind), values: p,
    onSubmit(v) {
      const patch = { body: v.body, pinned: !!v.pinned };
      if (p.kind === 'goal') Object.assign(patch, { due: v.due, target: v.target ? Math.max(1, Math.round(v.target)) : '', unit: v.unit });
      tPatchPost(p, patch); toast('Saved');
    }
  });
}
ACT.postStep = (el, e) => {
  const p = tFindPost(el.dataset.id); if (!p) return;
  const next = Math.max(0, p.progress + Number(el.dataset.d));
  if (next === p.progress) return;
  const patch = { progress: next };
  if (p.target > 0) { if (next >= p.target && !p.done) patch.done = true; else if (next < p.target && p.done) patch.done = false; }
  if (patch.done) burst(e.clientX, e.clientY);
  tPatchPost(p, patch);
};
ACT.postDone = (el, e) => {
  const p = tFindPost(el.dataset.id); if (!p) return;
  const done = !p.done, patch = { done };
  if (done && p.target > 0 && p.progress < p.target) patch.progress = p.target;
  if (done) { burst(e.clientX, e.clientY); toast('Goal reached'); }
  tPatchPost(p, patch);
};

/* ================================================================
   Google Meet
   ================================================================ */
function tMeetState(m) {
  if (m.ended) return 'past';
  const now = Date.now();
  if (m.starts) {
    const s = new Date(m.starts).getTime();
    if (now < s - 15 * 60000) return 'upcoming';
    return now <= s + 3 * 3600000 ? 'live' : 'past';
  }
  return now - new Date(m.at).getTime() <= 12 * 3600000 ? 'live' : 'past';
}
function meetHTML() {
  return `<section class="card meet-hero"><div class="meet-ico">${ico('video', 30)}</div>
      <div class="meet-copy"><h2>Start a Google Meet</h2><p class="muted">Meet opens in a new tab. Come back, paste the link, and ${esc(tName())} can join in one tap.</p></div>
      <div class="meet-btns"><button class="btn primary" data-act="meetStart">${ico('video', 18)}Start now</button><button class="btn" data-act="meetShare">${ico('calendar', 18)}Share link</button></div></section>
    <section class="card"><form id="join-form" class="join-form" autocomplete="off"><label class="field" style="flex:1"><span>Join with a link or code</span>
      <input name="code" placeholder="meet.google.com/abc-defg-hij" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false"></label><button class="btn" type="submit">Join</button></form></section>
    <div id="meet-list">${meetListHTML()}</div>`;
}
function meetRow(m) {
  const st = tMeetState(m), host = m.mine ? 'You' : esc(tName());
  const when = m.starts ? `${tDay(m.starts)}, ${tTime(m.starts)}` : tAgo(m.at);
  return `<div class="row meet-row" data-id="${m.id}"><span class="meet-dot ${st}">${ico('video', 18)}</span>
    <span class="row-main"><span class="row-title">${esc(m.title || 'Google Meet')}</span><span class="row-sub">${host} · ${st === 'upcoming' ? 'Scheduled ' : ''}${when}</span></span>
    ${st === 'live' ? '<span class="pill ok">Live</span>' : st === 'upcoming' ? '<span class="pill accent">Upcoming</span>' : ''}
    ${st !== 'past' ? `<a class="btn sm primary" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Join</a>` : ''}
    <button class="icon-btn" data-act="meetMenu" data-id="${m.id}" aria-label="More">${ico('more', 20)}</button></div>`;
}
function meetListHTML() {
  if (!T.loaded.meets) return '<p class="muted" style="text-align:center;padding:20px">Loading…</p>';
  if (!T.meets.length) return '';
  const group = (title, list) => list.length ? `<p class="when-title">${title}</p><section class="card list">${list.map(meetRow).join('')}</section>` : '';
  const by = s => T.meets.filter(m => tMeetState(m) === s);
  return group('Live now', by('live')) + group('Upcoming', by('upcoming').reverse()) + group('Earlier', by('past').slice(0, 8));
}
function renderMeets() { const l = $('#meet-list'); if (l && ui.route === 'together' && ui.together.tab === 'meet') l.innerHTML = meetListHTML(); }
async function tLoadMeets() {
  const gen = T.gen, rows = await TB.meets();
  if (gen !== T.gen || pending) return;
  T.meets = rows; T.loaded.meets = true; T.live = rows.filter(x => !x.mine && tMeetState(x) === 'live').length;
  renderMeets(); tBadge();
}
ACT.meetStart = () => { openOut('https://meet.google.com/new'); setTimeout(() => meetSheet(true), 250); };
ACT.meetShare = () => meetSheet(false);
function meetSheet(fresh) {
  const s = openSheet({
    title: fresh ? 'Share your meeting' : 'Share or schedule',
    html: `<p class="sheet-note">${fresh ? 'In Meet, copy the link it shows you, then come back here and paste it.' : 'Paste a Meet link to share it now, or pick a time to schedule it.'}</p>
      <form class="form" id="meet-form">
        <label class="field"><span>Meeting link</span><div class="input-row"><input name="url" placeholder="meet.google.com/abc-defg-hij" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off"><button type="button" class="btn sm" data-paste>Paste</button></div></label>
        <label class="field"><span>Title (optional)</span><input name="title" maxlength="80" placeholder="e.g. Quant doubts" autocomplete="off"></label>
        <label class="field"><span>When (leave empty for right now)</span><input type="datetime-local" name="when"></label>
        <label class="switch-row"><span>Also send it in the chat</span><input type="checkbox" name="chat" checked><i class="switch"></i></label>
        <p class="form-err" id="meet-err" role="alert"></p>
        <div class="form-actions"><span></span><button class="btn primary" type="submit">Share with ${esc(tName())}</button></div></form>`
  });
  const f = $('#meet-form', s.el), err = $('#meet-err', s.el);
  $('[data-paste]', s.el).addEventListener('click', async () => {
    try { const t = await navigator.clipboard.readText(), u = meetUrl(t); if (u) { f.elements.url.value = u; err.textContent = ''; } else toast("There's no Meet link on your clipboard.", 'error'); }
    catch (e) { toast('Paste it into the box instead.', 'error'); f.elements.url.focus(); }
  });
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) setTimeout(() => f.elements.url.focus(), 300);
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const url = meetUrl(f.elements.url.value);
    if (!url) { err.textContent = 'That is not a Google Meet link. It looks like meet.google.com/abc-defg-hij.'; f.elements.url.focus(); return; }
    let starts = '';
    if (f.elements.when.value) { const d = new Date(f.elements.when.value); if (!isNaN(d)) starts = d.toISOString(); }
    const title = f.elements.title.value.trim();
    const btn = $('button[type=submit]', f); btn.disabled = true;
    try {
      const saved = await TB.addMeet({ title, url, starts });
      T.meets.unshift(saved); T.loaded.meets = true;
      if (f.elements.chat.checked) {
        const line = `📹 ${title || 'Join me on Google Meet'}${starts ? ` · ${tDay(starts)}, ${tTime(starts)}` : ''}\n${url}`;
        try { const row = await TB.send(line); T.msgs.push(row); T.sig = ''; } catch (e2) { toast("Shared, but the chat message didn't go through.", 'error'); }
      }
      s.close(); renderMeets(); tBadge(); toast(`Shared with ${tName()}`);
    } catch (e2) { btn.disabled = false; err.textContent = e2.message || 'Could not share that. Try again.'; }
  });
}
function calUrl(m) {
  const st = m.starts ? new Date(m.starts) : new Date(), en = new Date(st.getTime() + 3600000);
  const f = d => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(m.title || 'Google Meet')}&dates=${f(st)}/${f(en)}&details=${encodeURIComponent('Join: ' + m.url)}&location=${encodeURIComponent(m.url)}`;
}
ACT.meetMenu = el => {
  const m = T.meets.find(x => String(x.id) === el.dataset.id); if (!m) return;
  const st = tMeetState(m);
  const items = [{ label: 'Copy link', icon: 'copy', fn: () => { (navigator.clipboard ? navigator.clipboard.writeText(m.url) : Promise.reject()).then(() => toast('Link copied'), () => toast("Couldn't copy", 'error')); } },
    { label: 'Add to Google Calendar', icon: 'calendar', fn: () => openOut(calUrl(m)) }];
  if (st !== 'past') items.push({ label: 'End this meeting', icon: 'check', fn: () => { m.ended = true; renderMeets(); tMutate(async () => { await TB.endMeet(m.id); }, () => { m.ended = false; renderMeets(); }); } });
  if (m.mine) items.push({ label: 'Delete', icon: 'trash', danger: true, fn: () => { const keep = T.meets.slice(); T.meets = T.meets.filter(x => x !== m); renderMeets(); tMutate(async () => { await TB.removeMeet(m.id); }, () => { T.meets = keep; renderMeets(); }); } });
  tMenu(m.title || 'Google Meet', items);
};
