// 1. Paste your Supabase project URL and anon (publishable) key here.
const SUPABASE_URL = 'https://YOUR-PROJECT.supabase.co';
const SUPABASE_KEY = 'YOUR-ANON-KEY';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const db = window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY, { realtime: { params: { eventsPerSecond: 30 } } });
let code = null, S = null, chan = null, poll, endAt = 0, avatar = '🐱', page = 'home', lastTurn = 0, lastPhase = '', syncing = false;

function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e.t); e.t = setTimeout(() => e.classList.remove('on'), 2500); }
function go(id) {
  if (id === page) return;
  const old = $('#' + page); page = id; old.classList.add('out');
  setTimeout(() => { $$('.page').forEach(p => p.classList.remove('on', 'out')); $('#' + page).classList.add('on'); scrollTo(0, 0); }, 200);
  if (id === 'board') hall();
}
async function rpc(fn, args) {
  if (!db || SUPABASE_URL.includes('YOUR-')) throw Error('Add your Supabase keys in script.js first.');
  const { data: { session } } = await db.auth.getSession();
  if (!session) { const { error } = await db.auth.signInAnonymously(); if (error) throw error; }
  const { data, error } = await db.rpc(fn, args); if (error) throw error; return data;
}
const ping = () => chan?.send({ type: 'broadcast', event: 'ping', payload: {} });
async function act(a, v = '') {
  try { const r = await rpc('act', { p_code: code, p_action: a, p_val: v }); await sync(); ping(); return r; }
  catch (e) { toast(e.message); }
}
async function sync() {
  if (!code || syncing) return; syncing = true;
  const c = code;
  try { const s = await rpc('sync', { p_code: c }); if (c === code) render(s); }
  catch (e) { if (/not in|not found/i.test(e.message)) { leave(false); toast('You are no longer in that room.'); } }
  syncing = false;
}
async function enter(c, btn) {
  const name = $('#' + page + ' .name').value.trim();
  if (!name) return toast('Enter your player name.');
  if (c === '') return toast('Enter the room code.');
  btn?.classList.add('busy');
  try {
    const made = c === null;
    code = await rpc('join', { p_code: c, p_name: name, p_avatar: avatar });
    localStorage.dg = JSON.stringify({ code, name });
    if (made) for (const el of $$('#create select')) await rpc('act', { p_code: code, p_action: el.dataset.k, p_val: el.value });
    connect();
  } catch (e) { code = null; toast(e.message); }
  btn?.classList.remove('busy');
}
function connect() {
  strokes = JSON.parse(sessionStorage['dg' + code] || '[]'); redoStack = []; redraw();
  chan = db.channel('room:' + code)
    .on('broadcast', { event: 'ping' }, sync)
    .on('broadcast', { event: 'typing' }, () => { const t = $('#typing'); t.textContent = 'Someone is guessing...'; clearTimeout(t.t); t.t = setTimeout(() => t.textContent = '', 1500); })
    .on('broadcast', { event: 'st' }, ({ payload: p }) => {
      if (S?.me === S?.drawer) return;
      let s = strokes.find(x => x.id === p.id);
      if (!s) strokes.push(s = { id: p.id, c: p.c, w: p.w, p: [] });
      const from = Math.max(0, s.p.length - 2); s.p.push(...p.p); line(s, from);
    })
    .on('broadcast', { event: 'all' }, ({ payload }) => { if (S?.me !== S?.drawer) { strokes = payload.s; redraw(); } })
    .on('broadcast', { event: 'need' }, () => { if (S && S.me === S.drawer) sendAll(); })
    .subscribe(st => { if (st === 'SUBSCRIBED') { chan.send({ type: 'broadcast', event: 'need', payload: {} }); ping(); } });
  poll = setInterval(sync, 2000); sync();
}
async function leave(tell = true) {
  clearInterval(poll);
  if (tell && code) { try { await rpc('act', { p_code: code, p_action: 'leave', p_val: '' }); ping(); } catch {} }
  if (chan) db.removeChannel(chan);
  chan = code = S = null; lastTurn = 0; lastPhase = ''; delete localStorage.dg; go('home');
}

const OPTS = { secs: ['Drawing time', [30, 60, 90, 120], 60], rounds: ['Rounds', [1, 2, 3, 5, 10], 3], diff: ['Difficulty', ['easy', 'medium', 'hard', 'surprise'], 'easy'] };
const options = k => OPTS[k][1].map(v => `<option value="${v}" ${v === OPTS[k][2] ? 'selected' : ''}>${v}${k === 'secs' ? ' seconds' : ''}</option>`).join('');
$$('.settings').forEach(box => box.innerHTML = Object.keys(OPTS).map(k => `<label>${OPTS[k][0]} <select data-k="${k}">${options(k)}</select></label>`).join(''));
$('#nextDiff').innerHTML = options('diff');
$$('#lobbySet select, #nextDiff').forEach(el => el.onchange = () => act(el.dataset.k || 'diff', el.value));

function html(el, h) { if (el._h !== h) { el._h = h; el.innerHTML = h; } }
function countUp(el, to) {
  const from = +el.dataset.from || 0, t0 = performance.now();
  const f = t => { const k = Math.min(1, (t - t0) / 900); el.textContent = Math.round(from + (to - from) * k); if (k < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}
const rows = (list, gained) => list.map((p, i) => `<li><b>${i + 1}</b><span>${p.avatar} ${esc(p.name)}${p.uid === S.drawer && !gained ? ' ✏️' : ''}<small>${p.correct} correct${p.online ? '' : ', disconnected'}</small></span>${gained ? `<em>+${p.gained}</em>` : ''}<b data-from="${gained ? p.score - p.gained : p.score}" data-to="${p.score}">${p.score}</b></li>`).join('');

function render(s) {
  const first = !S; S = s; endAt = Date.now() + s.left * 1000;
  const host = s.me === s.host, mine = s.me === s.drawer, ranked = [...s.players].sort((a, b) => b.score - a.score);
  const me = s.players.find(p => p.uid === s.me), artist = s.players.find(p => p.uid === s.drawer);
  document.body.className = host ? 'host-view' : 'guest-view';
  if (s.turn_id !== lastTurn) {
    if (!first) { strokes = []; redoStack = []; delete sessionStorage['dg' + code]; redraw(); }
    lastTurn = s.turn_id; $('#guess').value = '';
  }
  const changed = s.phase !== lastPhase; lastPhase = s.phase;
  $$('#lobbySet select, #nextDiff').forEach(el => { el.value = s[el.dataset.k || 'diff']; el.disabled = !host; });
  if (s.phase === 'lobby') {
    go('lobby'); $('#code').textContent = s.code; $('#count').textContent = `${s.players.length}/10 players`;
    html($('#slots'), Array.from({ length: 10 }, (_, i) => {
      const p = s.players.find(x => x.seat === i);
      return p ? `<div class="slot"><i>${p.avatar}</i><b>${esc(p.name)}</b><p>${p.uid === s.host ? 'Host, ' : ''}${p.online ? 'connected' : 'disconnected'}</p>${host && p.uid !== s.me ? `<button class="link" data-kick="${p.uid}">Remove</button>` : ''}</div>` : `<div class="slot empty">Open seat ${i + 1}</div>`;
    }).join(''));
  } else if (s.phase === 'choose' || s.phase === 'draw') {
    go('game');
    $('#round').textContent = `ROUND ${s.round}/${s.rounds}`;
    $('#drawer').textContent = mine ? 'You are drawing' : `${artist?.name || 'Someone'} is ${s.phase === 'draw' ? 'drawing' : 'getting ready'}`;
    $('#num').textContent = `${s.players.length} players`;
    $('#secret').hidden = !mine; $('#secret h2').textContent = mine ? s.word.toUpperCase() : '';
    $('#pre').hidden = s.phase !== 'choose'; $('#tools').style.visibility = mine ? 'visible' : 'hidden';
    $('#guessBar').hidden = mine || me.guessed || s.phase !== 'draw';
    html($('.live'), rows(ranked));
    const right = s.players.filter(p => p.guessed).length;
    html($('#chat'), (right > 1 ? `<li><b>${right} players got it right!</b></li>` : '') + s.msgs.map(m => `<li>${esc(m)}</li>`).reverse().join(''));
  } else if (changed) {
    go(s.phase);
    if (s.phase === 'results') {
      $('#answer').textContent = (s.word || '').toUpperCase();
      $('#artist').textContent = `Drawn by ${artist?.name || 'a player who left'}. ${s.players.filter(p => p.guessed).map(p => p.name).join(', ') || 'Nobody'} guessed correctly.`;
      html($('.res'), rows(ranked, true));
    } else {
      $('#winner').textContent = ranked[0]?.name || '';
      html($('.podium'), rows(ranked.slice(0, 3))); confetti();
    }
    $$('#' + s.phase + ' [data-to]').forEach(el => countUp(el, +el.dataset.to));
  }
}
setInterval(() => {
  if (!S) return;
  const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000)), total = S.phase === 'draw' ? S.secs : 15;
  $('#time').textContent = left; $('#arc').style.strokeDashoffset = 100 - 100 * left / total;
  $('.ring').classList.toggle('low', S.phase === 'draw' && left <= 10);
  if (!left) sync();
}, 250);
function confetti() {
  for (let i = 0; i < 90; i++) {
    const c = document.createElement('i'); c.className = 'confetti';
    c.style.cssText = `left:${Math.random() * 100}vw;background:${COLORS[i % COLORS.length]};animation-delay:${Math.random()}s`;
    document.body.append(c); setTimeout(() => c.remove(), 4500);
  }
}
async function hall() {
  try { const h = await rpc('top'); $('#hall').innerHTML = h.map((r, i) => `<li><b>${i + 1}</b><span>${esc(r.name)}</span><b>${r.score}</b></li>`).join('') || '<li>No finished games yet. Create a room to set the first score.</li>'; }
  catch (e) { toast(e.message); }
}

// Canvas
const COLORS = ['#111111', '#e53935', '#1e66f5', '#2e9e44', '#f5c400', '#fb8500', '#8e44ad', '#ec5fa0', '#8b5a2b'];
const cv = $('canvas'), ctx = cv.getContext('2d');
let strokes = [], redoStack = [], cur = null, sent = 0, color = COLORS[0], size = 10, tool = 'pen', lastSend = 0;
$('#colors').innerHTML = COLORS.map((c, i) => `<button data-color="${c}" style="background:${c}" class="${i ? '' : 'sel'}" aria-label="Colour ${['black','red','blue','green','yellow','orange','purple','pink','brown'][i]}"></button>`).join('');
function line(s, from = 0) {
  if (s.clear) { ctx.fillStyle = '#fff'; return ctx.fillRect(0, 0, 800, 600); }
  const p = s.p; ctx.strokeStyle = s.c; ctx.lineWidth = s.w; ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(p[from], p[from + 1]);
  for (let i = from; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.stroke();
}
function redraw() { line({ clear: 1 }); strokes.forEach(s => line(s)); }
const save = () => { try { sessionStorage['dg' + code] = JSON.stringify(strokes); } catch {} };
const sendAll = () => chan?.send({ type: 'broadcast', event: 'all', payload: { s: strokes } });
const point = e => { const r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * 800 / r.width), Math.round((e.clientY - r.top) * 600 / r.height)]; };
function flush() {
  if (!cur || sent >= cur.p.length) return;
  chan.send({ type: 'broadcast', event: 'st', payload: { id: cur.id, c: cur.c, w: cur.w, p: cur.p.slice(sent) } });
  sent = cur.p.length; lastSend = Date.now();
}
cv.onpointerdown = e => {
  if (!S || S.me !== S.drawer || S.phase !== 'draw') return;
  cv.setPointerCapture(e.pointerId); redoStack = []; sent = 0;
  const p = point(e); cur = { id: Math.random().toString(36).slice(2), c: tool === 'eraser' ? '#ffffff' : color, w: size, p: [...p, ...p] };
  strokes.push(cur); line(cur); flush();
};
cv.onpointermove = e => { if (!cur) return; cur.p.push(...point(e)); line(cur, cur.p.length - 4); if (Date.now() - lastSend > 60) flush(); };
cv.onpointerup = cv.onpointercancel = () => { if (cur) { flush(); cur = null; save(); sendAll(); } };
function edit(k) {
  if (!S || S.me !== S.drawer || S.phase !== 'draw') return;
  if (k === 'undo' && strokes.length) redoStack.push(strokes.pop());
  if (k === 'redo' && redoStack.length) strokes.push(redoStack.pop());
  if (k === 'clear') { strokes.push({ clear: 1 }); redoStack = []; }
  redraw(); save(); sendAll();
}

// Controls
async function guess() {
  const i = $('#guess'), v = i.value.trim(); if (!v) return toast('Type a guess first.');
  i.value = ''; const r = await act('guess', v);
  if (r === 'correct') { toast('Correct! 🎉'); confetti(); }
  else if (r === 'close') toast('Almost! Try again.');
}
$('#send').onclick = guess;
$('#guess').onkeydown = e => { if (e.key === 'Enter') guess(); };
let typed = 0;
$('#guess').oninput = () => { if (Date.now() - typed > 1000) { typed = Date.now(); chan?.send({ type: 'broadcast', event: 'typing', payload: {} }); } };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.classList.contains('btn')) { const r = b.getBoundingClientRect(), i = document.createElement('span'); i.className = 'ripple'; i.style.cssText = `left:${e.clientX - r.left - 10}px;top:${e.clientY - r.top - 10}px`; b.append(i); setTimeout(() => i.remove(), 600); }
  const d = b.dataset;
  const pick = sel => { $$(sel).forEach(x => x.classList.remove('sel')); b.classList.add('sel'); };
  if (d.go) code ? toast('Exit the room first.') : go(d.go);
  if (d.scroll) code ? toast('Exit the room first.') : (go('home'), setTimeout(() => $('#' + d.scroll).scrollIntoView(), 260));
  if (d.act) act(d.act);
  if (d.kick) act('kick', d.kick);
  if (d.leave !== undefined) leave();
  if (d.av) { avatar = d.av; $$('.avatars button').forEach(x => x.classList.toggle('sel', x.dataset.av === avatar)); }
  if (d.tool) { tool = d.tool; pick('[data-tool]'); }
  if (d.color) { color = d.color; tool = 'pen'; pick('[data-color]'); }
  if (d.size) { size = +d.size; pick('[data-size]'); }
  if (d.edit) edit(d.edit);
});
$$('.avatars').forEach(a => a.innerHTML = [...'🐱🐶🦊🐼🐸🐵🦁🐙🦄🐧'].map(x => `<button data-av="${x}" class="${x === avatar ? 'sel' : ''}">${x}</button>`).join(''));
$('#createBtn').onclick = e => enter(null, e.currentTarget);
$('#joinBtn').onclick = e => enter($('#codeIn').value.trim().toUpperCase(), e.currentTarget);
const copy = t => navigator.clipboard.writeText(t).then(() => toast('Copied'), () => toast(t));
$('#copyCode').onclick = () => copy(code);
$('#copyLink').onclick = () => copy(`${location.origin}${location.pathname}?room=${code}`);
addEventListener('pointermove', e => { $('#dot').style.left = e.clientX + 'px'; $('#dot').style.top = e.clientY + 'px'; });
if (innerWidth <= 800) $('#side').open = false;

$('#loader h1').innerHTML = [...'DRAW & GUESS'].map((c, i) => `<span style="animation-delay:${i * .07}s">${esc(c)}</span>`).join('');
setTimeout(() => { $('#loader').style.opacity = 0; setTimeout(() => $('#loader').remove(), 500); }, 1700);
const saved = JSON.parse(localStorage.dg || 'null'), invite = new URLSearchParams(location.search).get('room');
if (saved) $$('.name').forEach(i => i.value = saved.name);
if (saved && (!invite || invite === saved.code)) { code = saved.code; rpc('sync', { p_code: code }).then(connect, () => { code = null; delete localStorage.dg; }); }
else if (invite) { $('#codeIn').value = invite; go('join'); }
