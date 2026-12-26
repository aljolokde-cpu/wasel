'use strict';
const L = { ar: {}, en: {} };
`yourName|اسمك|Your name
currentRoom|الغرفة الحالية|Current room
backRoom|العودة للغرفة|Back to room
create|إنشاء غرفة جديدة|Create a new room
joinTitle|الانضمام برمز الغرفة|Join with a room code
join|انضمام|Join
noRoom|لست في غرفة. أنشئ غرفة أو انضم من الرئيسية.|You are not in a room. Create or join one from Home.
home|الرئيسية|Home
room|الغرفة|Room
share|مشاركة|Share
noMedia|لم يُختر ملف للمشاهدة بعد|Nothing selected to watch yet
tap|اضغط للمزامنة والتشغيل|Tap to sync and play
pick|رفع ملف للغرفة|Upload a file to the room
useUrl|تشغيل الرابط|Play link
send|إرسال|Send
voice|الدردشة الصوتية|Voice chat
voiceOff|الخروج من الصوت|Leave voice
leave|مغادرة الغرفة|Leave room
library|مكتبة الغرفة|Room library
all|الكل|All
videos|فيديو|Video
audios|صوت|Audio
settings|الإعدادات|Settings
language|اللغة|Language
notif|تنبيه عند وصول رسالة|Notify on new message
quality|جودة التشغيل|Playback quality
auto|تلقائي|Auto
original|الأصلية|Original
saver|توفير البيانات (480p)|Data saver (480p)
install|تثبيت التطبيق|Install app
iosHint|في iPhone: زر المشاركة ثم "إضافة إلى الشاشة الرئيسية"|On iPhone: Share, then Add to Home Screen
logout|تسجيل الخروج ومسح البيانات|Sign out and erase data
cancel|إلغاء|Cancel
connecting|جارٍ الاتصال…|Connecting…
reconnect|انقطع الاتصال، تتم إعادة المحاولة…|Connection lost, retrying…
preparing|جارٍ التحقق من الملف|Checking the file
uploading|جارٍ الرفع|Uploading
uploaded|تم رفع الملف والتحقق منه|File uploaded and verified
play|تشغيل|Play
remove|حذف|Delete
emptyLib|لا توجد ملفات بعد|No files yet
making|يجري تجهيز نسخة 480p|Preparing 480p copy
you|أنت|You
host|المضيف|Host
talking|يتحدث|Speaking
listening|في الصوت|In voice
muted|صامت|Muted
off|خارج الصوت|Not in voice
micJoin|اضغط للانضمام إلى الصوت|Tap to join voice
micOn|المايك مفتوح، اضغط للكتم|Mic is on, tap to mute
micMuted|المايك مكتوم، اضغط للفتح|Muted, tap to unmute
micErr|المايك غير متاح. يلزم https وإذن المتصفح|Microphone unavailable. Needs https and permission
badCode|اكتب رمزاً صحيحاً مثل MRF-AB123|Enter a valid code like MRF-AB123
copied|تم نسخ الدعوة|Invite copied
invite|انضم إلى غرفتي في WASL|Join my WASL room
badFile|المتصفح لا يستطيع تشغيل هذا الملف. انتظر نسخة 480p أو استخدم MP4|This browser cannot play the file. Wait for the 480p copy or use MP4
offline|لا يوجد اتصال بالإنترنت|You are offline
confirmOut|ستغادر الغرفة وتُمسح بياناتك من هذا الجهاز. متابعة؟|You will leave the room and erase data on this device. Continue?
confirmLeave|أنت المضيف. المغادرة تغلق الغرفة وتحذف ملفاتها. متابعة؟|You are the host. Leaving closes the room and deletes its files. Continue?
newMsg|رسالة من|Message from
no_room|الغرفة غير موجودة أو انتهت|Room not found or expired
room_full|الغرفة ممتلئة|Room is full
closed|أغلق المضيف الغرفة|The host closed the room
too_large|الملف أكبر من الحد المسموح|File is larger than allowed
storage_full|مساحة السيرفر ممتلئة|Server storage is full
too_many_files|وصلت الغرفة إلى حد الملفات. احذف ملفاً|Room file limit reached. Delete one
bad_type|ارفع ملف فيديو أو صوت فقط|Upload video or audio only
corrupt|وصل الملف تالفاً. ارفعه مرة أخرى|File arrived damaged. Upload again
slow_down|محاولات كثيرة، انتظر دقيقة|Too many attempts, wait a minute
host_only|المضيف فقط يختار ما يُشاهد|Only the host picks what to watch
bad_media|رابط https مباشر غير صحيح|Not a valid direct https link
error|حدث خطأ، حاول مرة أخرى|Something went wrong, try again`.split('\n').forEach(line => { const [k, ar, en] = line.split('|'); L.ar[k] = ar; L.en[k] = en; });

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const store = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const prefs = Object.assign({ name: '', lang: 'ar', notif: true, quality: 'auto', saver: false }, load('wasl.prefs', {}));
const t = k => L[prefs.lang][k] || L[prefs.lang].error;
const video = $('#video'), stage = $('#stage'), EMOJI = ['❤️', '😂', '😮', '😢', '🔥', '👍'];

let session = load('wasl.session', null);   // {code,id,token}
let source = null, members = [], files = [], mediaInfo = null, config = { ice: [] };
let play = { playing: false, time: 0, at: Date.now() }, lastControl = 0, seeking = false;
let mic = { stream: null, muted: false, talking: false, timer: 0, ctx: null };
const peers = new Map();
let tab = 'all', job = null, toastTimer, idleTimer, queue = Promise.resolve(), installEvent = null;

function toast(msg) { const n = $('#toast'); n.textContent = msg; n.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => n.hidden = true, 3500); }
function go(name) {
  $$('main>section').forEach(s => s.hidden = s.id !== 's-' + name);
  $$('nav button').forEach(b => b.dataset.go === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  scrollTo(0, 0);
}

async function api(url, { body, method = body === undefined ? 'GET' : 'POST', raw, signal } = {}) {
  const headers = session ? { 'X-Token': session.token } : {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers, signal, body: raw || (body === undefined ? undefined : JSON.stringify(body)) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'error'), { status: res.status, data });
  return data;
}
const report = e => { if (e.name !== 'AbortError') toast(t(e.message)); };
// Messages go out one at a time so WebRTC signals and playback commands keep their order.
function send(msg) {
  const s = session;
  if (!s) return Promise.resolve();
  return queue = queue.then(() => session === s ? api(`/api/rooms/${s.code}/send`, { body: msg }) : null).catch(report);
}

/* ---------- session ---------- */
async function enter(code) {
  const name = prefs.name.trim();
  try {
    const next = await api(code ? `/api/rooms/${code}/join` : '/api/rooms', { body: { name } });
    if (session) await send({ type: 'leave' });
    reset(); session = next; store('wasl.session', session); connect(); go('room');
  } catch (e) { toast(e.status ? t(e.message) : t('offline')); }
}
function connect() {
  source?.close();
  const s = session;
  source = new EventSource(`/api/rooms/${s.code}/events?token=${s.token}`);
  source.onmessage = e => { if (session === s) onEvent(JSON.parse(e.data)); };
  source.onerror = async () => {
    if (session !== s) return;
    toast(t('reconnect')); stopVoice(true);
    try { await api(`/api/rooms/${s.code}/ping`); if (session === s && source.readyState === EventSource.CLOSED) setTimeout(() => session === s && connect(), 3000); }
    catch (err) {
      if (session !== s) return;
      if (err.status === 401 || err.status === 404) { end(); toast(t('no_room')); }
      else if (source.readyState === EventSource.CLOSED) setTimeout(() => session === s && connect(), 3000);
    }
  };
  render();
}
function reset() {
  source?.close(); source = null; stopVoice(true); job?.abort.abort(); job = null; $('#modal').hidden = true;
  members = []; files = []; mediaInfo = null; play = { playing: false, time: 0, at: Date.now() };
  unload(); exitCine(); $$('.msgs').forEach(n => n.replaceChildren());
}
function end() { session = null; store('wasl.session', null); reset(); render(); go('home'); }

function onEvent(d) {
  if (d.type === 'snapshot') {
    ({ members, files } = d);
    $$('.msgs').forEach(n => n.replaceChildren()); d.chat.forEach(m => addMsg(m.name, m.text, m.from === session.id));
    setState(d); setMedia(d.media); render();
  } else if (d.type === 'people') { members = d.members; syncPeers(); render(); }
  else if (d.type === 'files') { files = d.files; loadMedia(); render(); }
  else if (d.type === 'media') { play = { playing: false, time: 0, at: Date.now() }; setMedia(d.media); render(); }
  else if (d.type === 'state') { if (!d.beat || Date.now() - lastControl > 1500) setState(d); }
  else if (d.type === 'chat') { addMsg(d.name, d.text, false); notify(d); }
  else if (d.type === 'react') fly(d.emoji);
  else if (d.type === 'signal') onSignal(d.from, d.data);
  else if (d.type === 'closed') { end(); toast(t('closed')); }
}

/* ---------- media and sync ---------- */
function setMedia(m) { mediaInfo = m; loadMedia(); }
function mediaUrl() {
  if (!mediaInfo || !session) return null;
  if (mediaInfo.url) return mediaInfo.url;
  const f = files.find(x => x.id === mediaInfo.file);
  if (!f) return null;
  const slow = ['slow-2g', '2g', '3g'].includes(navigator.connection?.effectiveType);
  const low = f.low === 'ready' && (prefs.saver || (prefs.quality === 'low') || (prefs.quality === 'auto' && slow));
  return `/media/${f.id}?room=${session.code}&token=${session.token}${low ? '&q=low' : ''}`;
}
function loadMedia() {
  const url = mediaUrl();
  if (!url) return unload();
  if (video.getAttribute('src') !== url) { video.src = url; video.load(); }
  paint();
}
function unload() { if (video.getAttribute('src')) { video.pause(); video.removeAttribute('src'); video.load(); } $('#tap').hidden = true; paint(); }
const expected = () => { const x = play.time + (play.playing ? (Date.now() - play.at) / 1000 : 0); return Number.isFinite(video.duration) ? Math.min(x, video.duration) : x; };
function setState(d) { play = { playing: d.playing, time: d.time, at: Date.now() }; apply(); }
function apply() {
  if (!video.getAttribute('src') || video.readyState < 1) return paint();
  const x = expected();
  if (Math.abs(video.currentTime - x) > (play.playing ? 1.2 : .3)) video.currentTime = x;
  if (play.playing && !(Number.isFinite(video.duration) && x >= video.duration - .1)) {
    if (video.paused) video.play().then(() => { $('#tap').hidden = true; if (!play.playing) video.pause(); }).catch(e => { if (e.name === 'NotAllowedError') $('#tap').hidden = false; });
  } else { video.pause(); $('#tap').hidden = true; }
  paint();
}
function control(playing, time) {
  if (!video.getAttribute('src')) return toast(t('noMedia'));
  const max = Number.isFinite(video.duration) ? video.duration : Infinity;
  play = { playing, time: Math.max(0, Math.min(time, max)), at: Date.now() };
  lastControl = Date.now(); apply(); send({ type: 'state', playing, time: play.time });
}
const fmt = s => { if (!Number.isFinite(s)) return '0:00'; s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
function paint() {
  $('#empty').hidden = !!video.getAttribute('src');
  $('#play').textContent = play.playing ? '❚❚' : '▶';
  if (!seeking) $('#seek').value = video.duration ? Math.round(video.currentTime / video.duration * 1000) : 0;
  $('#time').textContent = fmt(video.currentTime) + ' / ' + fmt(video.duration);
}

/* ---------- upload (chunked, resumable) ---------- */
async function fingerprint(file) {
  if (!crypto.subtle) return 's' + file.size + '_' + file.lastModified;
  const MB = 1048576, parts = [];
  for (const start of [0, Math.max(0, Math.floor(file.size / 2) - MB / 2), Math.max(0, file.size - MB)]) parts.push(await file.slice(start, start + MB).arrayBuffer());
  const hash = await crypto.subtle.digest('SHA-256', await new Blob(parts).arrayBuffer());
  return file.size + '-' + [...new Uint8Array(hash)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}
function progress(p) { $('#pct').textContent = p + '%'; $('#mBar').style.width = p + '%'; }
async function upload(file) {
  if (!session || job) return;
  const s = session, mine = job = { abort: new AbortController(), id: null }, signal = mine.abort.signal;
  $('#mTitle').textContent = t('preparing'); progress(0); $('#modal').hidden = false;
  try {
    const fp = await fingerprint(file);
    const mime = file.type || (/\.(mp3|m4a|wav|ogg)$/i.test(file.name) ? 'audio/mpeg' : /\.mkv$/i.test(file.name) ? 'video/x-matroska' : '');
    const info = await api(`/api/rooms/${s.code}/uploads`, { body: { name: file.name, size: file.size, mime, fp }, signal });
    mine.id = info.id;
    let { offset, done } = info, errors = 0;
    $('#mTitle').textContent = t('uploading');
    while (!done) {
      progress(Math.floor(offset / file.size * 100));
      try {
        const r = await api(`/api/uploads/${info.id}?room=${s.code}&offset=${offset}`, { method: 'PUT', raw: file.slice(offset, offset + 2 * 1048576), signal });
        offset = r.offset; done = r.done; errors = 0;
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        if (e.data?.error === 'offset') { offset = e.data.offset; if (++errors > 5) throw e; continue; }
        if ((e.status && e.status < 500 && e.message !== 'busy') || ++errors > 5) throw e;
        await new Promise(r => setTimeout(r, 1000 * errors));
      }
    }
    progress(100); toast(t('uploaded'));
    if (members.find(m => m.id === s.id)?.host) await send({ type: 'select', file: info.id });
  } catch (e) { if (session === s) report(e.status || e.name === 'AbortError' ? e : new Error('offline')); }
  if (job === mine) { job = null; $('#modal').hidden = true; }
}
function cancelUpload() {
  if (!job) return;
  const { abort, id } = job;
  abort.abort(); job = null; $('#modal').hidden = true;
  if (id && session) api(`/api/uploads/${id}?room=${session.code}`, { method: 'DELETE' }).catch(() => {});
}

/* ---------- chat, reactions, notifications ---------- */
function addMsg(name, text, me) {
  $$('.msgs').forEach(box => { box.append(el('div', { className: 'msg' + (me ? ' me' : '') }, el('b', { textContent: name }), el('span', { textContent: text }))); while (box.children.length > 100) box.firstChild.remove(); box.scrollTop = box.scrollHeight; });
}
function fly(emoji) {
  for (let i = 0; i < 3; i++) { const s = el('span', { textContent: emoji }); s.style.left = 8 + Math.random() * 80 + '%'; s.style.animationDelay = i * .18 + 's'; $('#fly').append(s); setTimeout(() => s.remove(), 3300); }
}
function notify(d) {
  if (!prefs.notif) return;
  const title = t('newMsg') + ' ' + d.name;
  if (document.hidden && window.Notification?.permission === 'granted') navigator.serviceWorker?.ready.then(r => r.showNotification(title, { body: d.text, icon: '/icon-192.png', tag: 'wasl' }));
  else if ($('#s-room').hidden) toast(title);
}

/* ---------- voice (WebRTC mesh, signalled through the server) ---------- */
const myStatus = () => send({ type: 'status', voice: !!mic.stream, muted: mic.muted, talking: mic.talking });
async function toggleMic() {
  if (!session) return;
  if (mic.stream) { mic.muted = !mic.muted; mic.stream.getAudioTracks().forEach(a => a.enabled = !mic.muted); mic.talking = false; render(); return myStatus(); }
  if (mic.pending) return;
  mic.pending = true;
  const s = session;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { toast(t('micErr')); return; }
  finally { mic.pending = false; }
  if (session !== s) return stream.getTracks().forEach(x => x.stop());
  mic.stream = stream; mic.muted = false;
  try {
    mic.ctx = new (window.AudioContext || window.webkitAudioContext)(); mic.ctx.resume();
    const an = mic.ctx.createAnalyser(); an.fftSize = 256; mic.ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.frequencyBinCount);
    mic.timer = setInterval(() => { an.getByteFrequencyData(buf); const loud = !mic.muted && buf.reduce((a, b) => a + b, 0) / buf.length > 18; if (loud !== mic.talking) { mic.talking = loud; myStatus(); } }, 400);
  } catch {}
  render(); myStatus();
}
function makePeer(id) {
  dropPeer(id);
  const pc = new RTCPeerConnection({ iceServers: config.ice }), p = { pc, audio: el('audio', { autoplay: true }), waiting: [] };
  peers.set(id, p); document.body.append(p.audio);
  mic.stream.getTracks().forEach(tr => pc.addTrack(tr, mic.stream));
  pc.onicecandidate = e => { if (e.candidate) send({ type: 'signal', to: id, data: { candidate: e.candidate } }); };
  pc.ontrack = e => { p.audio.srcObject = e.streams[0]; p.audio.play().catch(() => document.addEventListener('click', () => p.audio.play(), { once: true })); };
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && peers.get(id) === p) { dropPeer(id); setTimeout(syncPeers, 2000); } };
  return p;
}
function dropPeer(id) { const p = peers.get(id); if (!p) return; peers.delete(id); p.pc.close(); p.audio.remove(); }
async function offer(id) {
  const p = makePeer(id);
  await p.pc.setLocalDescription(await p.pc.createOffer());
  send({ type: 'signal', to: id, data: { sdp: p.pc.localDescription } });
}
const early = new Map();
async function onSignal(from, data) {
  if (!mic.stream || !data) return;
  try {
    if (data.sdp?.type === 'offer') {
      const p = makePeer(from);
      await p.pc.setRemoteDescription(data.sdp);
      for (const c of early.get(from) || []) await p.pc.addIceCandidate(c);
      early.delete(from);
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      send({ type: 'signal', to: from, data: { sdp: p.pc.localDescription } });
    } else if (data.sdp) {
      const p = peers.get(from);
      if (p) { await p.pc.setRemoteDescription(data.sdp); for (const c of p.waiting.splice(0)) await p.pc.addIceCandidate(c); }
    } else if (data.candidate) {
      const p = peers.get(from);
      if (!p) early.set(from, [...(early.get(from) || []), data.candidate]);
      else if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.candidate);
      else p.waiting.push(data.candidate);
    }
  } catch (e) { console.warn('voice signal', e); }
}
function syncPeers() {
  const meIn = mic.stream && members.some(m => m.id === session?.id && m.voice);
  [...peers.keys()].forEach(id => { if (!mic.stream || !members.some(m => m.id === id && m.voice)) dropPeer(id); });
  if (meIn) members.forEach(m => { if (m.voice && m.id !== session.id && !peers.has(m.id) && session.id < m.id) offer(m.id).catch(e => console.warn('voice offer', e)); });
}
function stopVoice(silent) {
  clearInterval(mic.timer); mic.stream?.getTracks().forEach(x => x.stop()); mic.ctx?.close().catch(() => {});
  mic = { stream: null, muted: false, talking: false, timer: 0, ctx: null };
  [...peers.keys()].forEach(dropPeer); early.clear();
  if (!silent) { render(); myStatus(); }
}

/* ---------- full screen ---------- */
function fit() { if (stage.classList.contains('cine')) stage.classList.toggle('rot', innerHeight > innerWidth); }
function enterCine() {
  stage.classList.add('cine'); $('#cEmoBtn').hidden = false;
  Promise.resolve(document.documentElement.requestFullscreen?.()).then(() => screen.orientation?.lock?.('landscape')).catch(() => {}).finally(fit);
  fit(); wake();
}
function exitCine() {
  stage.classList.remove('cine', 'rot', 'idle'); $('#cEmoBtn').hidden = $('#cineChat').hidden = $('#cineEmos').hidden = true;
  try { screen.orientation?.unlock?.(); } catch {}
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
function wake() { stage.classList.remove('idle'); clearTimeout(idleTimer); idleTimer = setTimeout(() => { if (play.playing && $('#cineChat').hidden && $('#cineEmos').hidden) stage.classList.add('idle'); }, 4000); }

/* ---------- rendering ---------- */
function render() {
  const inRoom = !!session, amHost = members.some(m => m.id === session?.id && m.host);
  $('#current').hidden = $('#roomBody').hidden = !inRoom; $('#noRoom').hidden = inRoom;
  $('#curCode').textContent = $('#roomCode').textContent = session?.code || '';
  $('#mediaName').textContent = $('#cineName').textContent = mediaInfo?.name || t('noMedia');
  const current = files.find(f => f.id === mediaInfo?.file);
  $('#badge').textContent = current && ['queued', 'working'].includes(current.low) ? t('making') : '';
  $('#urlForm').hidden = !amHost;
  $('#people').replaceChildren(...members.map(m => el('div', { className: 'row' },
    el('span', { className: 'av' + (m.talking ? ' talk' : ''), textContent: [...m.name][0] }),
    el('span', { className: 'grow' }, el('b', { textContent: m.name + (m.id === session?.id ? ` (${t('you')})` : '') + (m.host ? ' · ' + t('host') : '') }),
      el('div', { className: 'mu', textContent: t(m.voice ? (m.muted ? 'muted' : m.talking ? 'talking' : 'listening') : 'off') })))));
  $('#mic').className = mic.stream && !mic.muted ? 'pri' : '';
  $('#mic').textContent = $('#cMic').textContent = mic.stream && mic.muted ? '🔇' : '🎙️';
  $('#micState').textContent = t(!mic.stream ? 'micJoin' : mic.muted ? 'micMuted' : 'micOn');
  $('#mic').setAttribute('aria-label', $('#micState').textContent);
  $('#voiceOff').hidden = !mic.stream;
  const shown = files.filter(f => tab === 'all' || f.mime.startsWith(tab));
  $('#lib').replaceChildren(...(shown.length ? shown.map(f => {
    const playBtn = el('button', { className: 'grow', textContent: '▶ ' + t('play'), onclick: () => { send({ type: 'select', file: f.id }); go('room'); } });
    const del = el('button', { className: 'danger', textContent: t('remove'), onclick: () => send({ type: 'delete', file: f.id }) });
    return el('div', { className: 'card' }, el('b', { className: 'ell', textContent: (f.mime.startsWith('audio') ? '🎵 ' : '🎬 ') + f.name }),
      el('span', { className: 'mu', textContent: (f.size / 1048576).toFixed(1) + ' MB' }), ...(amHost ? [el('div', { className: 'row' }, playBtn, del)] : []));
  }) : [el('p', { className: 'card mu', textContent: t(inRoom ? 'emptyLib' : 'noRoom') })]));
  paint();
}
function applyLang() {
  document.documentElement.lang = prefs.lang; document.documentElement.dir = prefs.lang === 'ar' ? 'rtl' : 'ltr';
  $$('[data-i]').forEach(n => n.textContent = t(n.dataset.i));
  $$('.chatForm input').forEach(i => i.setAttribute('aria-label', t('send')));
  render();
}
const savePrefs = () => store('wasl.prefs', prefs);

/* ---------- events ---------- */
$$('[data-go]').forEach(b => b.onclick = () => { exitCine(); go(b.dataset.go); });
$('#backRoom').onclick = () => go('room');
$('#create').onclick = async e => { e.target.disabled = true; await enter(); e.target.disabled = false; };
$('#joinForm').onsubmit = e => {
  e.preventDefault();
  let c = $('#joinCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^MRF/, '');
  if (c.length !== 5) return toast(t('badCode'));
  c = 'MRF-' + c;
  session?.code === c ? go('room') : enter(c);
};
$('#leave').onclick = async () => { if (members.some(m => m.id === session.id && m.host) && !confirm(t('confirmLeave'))) return; await send({ type: 'leave' }); end(); };
$('#share').onclick = async () => {
  const text = `${t('invite')}: ${session.code}\n${location.origin}/?room=${session.code}`;
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast(t('copied')); } }
  catch (e) { if (e.name !== 'AbortError') toast(session.code); }
};
$('#file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) upload(f); };
$('#cancel').onclick = cancelUpload;
$('#urlForm').onsubmit = e => { e.preventDefault(); send({ type: 'select', url: $('#url').value.trim() }); };
$('#play').onclick = () => control(!play.playing, video.ended ? 0 : video.currentTime);
$('#back10').onclick = () => control(play.playing, video.currentTime - 10);
$('#fwd10').onclick = () => control(play.playing, video.currentTime + 10);
$('#seek').oninput = () => seeking = true;
$('#seek').onchange = e => { seeking = false; if (video.duration) control(play.playing, e.target.value / 1000 * video.duration); };
$('#tap').onclick = apply;
video.addEventListener('loadedmetadata', apply);
video.addEventListener('timeupdate', paint);
video.addEventListener('ended', () => { if (play.playing) control(false, video.duration); });
video.addEventListener('error', () => { if (video.getAttribute('src')) toast(t('badFile')); });
$('#full').onclick = () => stage.classList.contains('cine') ? exitCine() : enterCine();
$('#exit').onclick = exitCine;
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && stage.classList.contains('cine')) exitCine(); else fit(); });
addEventListener('resize', fit);
addEventListener('keydown', e => { if (e.key === 'Escape') exitCine(); });
stage.addEventListener('pointerdown', wake);
$('#cChatBtn').onclick = () => { $('#cineEmos').hidden = true; $('#cineChat').hidden = !$('#cineChat').hidden; wake(); };
$('#cEmoBtn').onclick = () => { $('#cineChat').hidden = true; $('#cineEmos').hidden = !$('#cineEmos').hidden; wake(); };
$('#mic').onclick = $('#cMic').onclick = toggleMic;
$('#voiceOff').onclick = () => stopVoice();
['#emos', '#cineEmos'].forEach(s => EMOJI.forEach(emoji => $(s).append(el('button', { type: 'button', textContent: emoji, onclick: () => { if (session) { fly(emoji); send({ type: 'react', emoji }); } } }))));
$$('.chatForm').forEach(f => f.onsubmit = e => {
  e.preventDefault();
  const i = f.querySelector('input'), text = i.value.trim();
  if (!text || !session) return;
  addMsg(prefs.name.trim() || 'Guest', text, true); send({ type: 'chat', text }); i.value = '';
});
$$('#tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; $$('#tabs button').forEach(x => x.classList.toggle('on', x === b)); render(); });
$('#name').value = prefs.name; $('#name').oninput = e => { prefs.name = e.target.value; savePrefs(); };
$('#lang').value = prefs.lang; $('#lang').onchange = e => { prefs.lang = e.target.value; savePrefs(); applyLang(); };
$('#quality').value = prefs.quality; $('#quality').onchange = e => { prefs.quality = e.target.value; savePrefs(); loadMedia(); };
$('#saver').checked = prefs.saver; $('#saver').onchange = e => { prefs.saver = e.target.checked; savePrefs(); loadMedia(); };
$('#notif').checked = prefs.notif; $('#notif').onchange = async e => { prefs.notif = e.target.checked; savePrefs(); if (prefs.notif && window.Notification?.permission === 'default') await Notification.requestPermission(); };
$('#logout').onclick = async () => { if (!confirm(t('confirmOut'))) return; await send({ type: 'leave' }); store('wasl.prefs', null); store('wasl.session', null); location.reload(); };
addEventListener('offline', () => toast(t('offline')));
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; $('#install').hidden = false; });
$('#install').onclick = async () => { await installEvent?.prompt(); installEvent = null; $('#install').hidden = true; };
$('#iosHint').hidden = !/iphone|ipad/i.test(navigator.userAgent) || matchMedia('(display-mode: standalone)').matches;
navigator.serviceWorker?.register('/sw.js').catch(() => {});

applyLang(); go('home');
api('/api/config').then(c => config = c).catch(() => {});
const invited = new URLSearchParams(location.search).get('room');
if (invited) $('#joinCode').value = invited.slice(0, 9);
if (session) { connect(); if (!invited) go('room'); }
