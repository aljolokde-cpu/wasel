'use strict';
// WASL server: no npm dependencies. Node 18+. ffmpeg is optional (enables 480p copies).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const env = process.env;
const PORT = +env.PORT || 3000;
const DATA = path.resolve(env.DATA_DIR || path.join(__dirname, 'data'));
const FILES = path.join(DATA, 'files');
const PUBLIC = path.join(__dirname, 'public');
const MAX_FILE = (+env.MAX_FILE_MB || 2048) * 1048576;
const MAX_STORAGE = (+env.MAX_STORAGE_MB || 10240) * 1048576;
const TTL = (+env.ROOM_TTL_HOURS || 24) * 3600e3;
const MAX_CHUNK = 8 * 1048576, MAX_MEMBERS = 8, MAX_FILES = 10, MAX_ROOMS = 500;
const EMOJI = ['❤️', '😂', '😮', '😢', '🔥', '👍'];
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
if (env.TURN_URL) ICE.push({ urls: env.TURN_URL, username: env.TURN_USER, credential: env.TURN_PASS });
const FFMPEG = env.TRANSCODE !== '0' && spawnSync('ffmpeg', ['-version']).status === 0;

fs.mkdirSync(FILES, { recursive: true });
const DB = path.join(DATA, 'rooms.json');
const rooms = new Map();
try {
  for (const r of JSON.parse(fs.readFileSync(DB))) {
    r.online = new Map(); r.state.playing = false;
    for (const f of r.files) if (f.low === 'working') f.low = 'none';
    rooms.set(r.code, r);
  }
} catch (e) { if (e.code !== 'ENOENT') console.error('Could not read rooms.json:', e.message); }

let saveTimer;
function writeDb() {
  clearTimeout(saveTimer); saveTimer = null;
  const list = [...rooms.values()].map(({ online, ...r }) => r);
  fs.writeFileSync(DB + '.tmp', JSON.stringify(list));
  fs.renameSync(DB + '.tmp', DB);
}
const save = () => { saveTimer ||= setTimeout(writeDb, 500); };

const rid = n => crypto.randomBytes(n).toString('hex');
function newCode() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do c = 'MRF-' + Array.from({ length: 5 }, () => a[crypto.randomInt(a.length)]).join(''); while (rooms.has(c));
  return c;
}
const filePath = (f, low) => path.join(FILES, f.id + (low ? '.low.mp4' : ''));
const used = () => [...rooms.values()].reduce((s, r) => s + r.files.reduce((a, f) => a + f.size + (f.lowSize || 0), 0), 0);

const fail = (status, error) => Object.assign(new Error(error), { status });
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0, over = false;
    req.on('data', d => { size += d.length; if (size > limit) over = true; else parts.push(d); });
    req.on('end', () => over ? reject(fail(413, 'too_large')) : resolve(Buffer.concat(parts)));
    req.on('error', reject);
    req.on('aborted', () => reject(fail(400, 'aborted')));
  });
}
async function readJson(req) {
  if (!String(req.headers['content-type']).startsWith('application/json')) throw fail(415, 'json_required');
  try { const v = JSON.parse(await readBody(req, 64 * 1024)); if (v && typeof v === 'object') return v; } catch (e) { if (e.status) throw e; }
  throw fail(400, 'bad_json');
}

const hits = new Map();
function limit(req, key, max) {
  const ip = (env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
  const k = key + ip, now = Date.now();
  let h = hits.get(k);
  if (!h || now > h.until) hits.set(k, h = { n: 0, until: now + 60000 });
  if (++h.n > max) throw fail(429, 'slow_down');
}

/* ---------- room events ---------- */
const emit = (res, type, data) => res.write(`data: ${JSON.stringify({ type, ...data })}\n\n`);
function broadcast(room, type, data, except) {
  for (const [id, res] of room.online) if (id !== except) emit(res, type, data);
}
const people = r => [...r.online.keys()].map(id => { const m = r.members[id]; return { id, name: m.name, host: id === r.host, voice: !!m.voice, muted: !!m.muted, talking: !!m.talking }; });
const fileList = r => r.files.filter(f => f.done).map(({ id, name, size, mime, low, by }) => ({ id, name, size, mime, low, by }));
const stateNow = r => ({ playing: r.state.playing, time: r.state.time + (r.state.playing ? (Date.now() - r.state.at) / 1000 : 0) });
const pushPeople = r => broadcast(r, 'people', { members: people(r) });
const pushFiles = r => { broadcast(r, 'files', { files: fileList(r) }); save(); };

function auth(code, token) {
  const room = rooms.get(code);
  if (!room) throw fail(404, 'no_room');
  const id = Object.keys(room.members).find(k => room.members[k].token === token);
  if (!id) throw fail(401, 'bad_token');
  room.seen = Date.now();
  return { room, id, me: room.members[id] };
}
const cleanName = n => String(n || '').trim().slice(0, 20) || 'Guest';
function addMember(room, name) {
  const id = rid(8), token = rid(24);
  room.members[id] = { name: cleanName(name), token };
  return { code: room.code, id, token };
}
function deleteFile(room, f) {
  room.files = room.files.filter(x => x !== f);
  for (const low of [false, true]) fs.rm(filePath(f, low), { force: true }, () => {});
}

/* ---------- uploads ---------- */
// Same sampled fingerprint as the browser: first, middle and last MiB.
function fingerprint(file, size) {
  const h = crypto.createHash('sha256'), fd = fs.openSync(file, 'r'), MB = 1048576;
  for (const start of [0, Math.max(0, Math.floor(size / 2) - MB / 2), Math.max(0, size - MB)]) {
    const b = Buffer.alloc(Math.min(MB, size - start));
    fs.readSync(fd, b, 0, b.length, start); h.update(b);
  }
  fs.closeSync(fd);
  return size + '-' + h.digest('hex').slice(0, 24);
}
let transcoding = false;
function transcodeNext() {
  if (!FFMPEG || transcoding) return;
  for (const room of rooms.values()) {
    const f = room.files.find(x => x.done && x.low === 'queued');
    if (!f) continue;
    transcoding = true; f.low = 'working'; pushFiles(room);
    const out = filePath(f, true);
    const p = spawn('ffmpeg', ['-v', 'error', '-y', '-protocol_whitelist', 'file', '-i', filePath(f), '-vf', 'scale=-2:min(480\\,ih)', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out], { stdio: 'ignore' });
    const done = code => {
      transcoding = false;
      if (!room.files.includes(f)) fs.rm(out, { force: true }, () => {});
      else {
        f.low = code === 0 ? 'ready' : 'none';
        if (code === 0) f.lowSize = fs.statSync(out).size;
        pushFiles(room);
      }
      transcodeNext();
    };
    p.once('error', () => done(1)); p.once('close', done);
    return;
  }
}
const writing = new Set();
async function upload(req, res, url, fileId) {
  const { room, id } = auth(url.searchParams.get('room'), req.headers['x-token']);
  const f = room.files.find(x => x.id === fileId);
  if (!f || (f.by !== id && id !== room.host)) throw fail(404, 'no_upload');
  if (req.method === 'DELETE') {
    if (f.done) throw fail(409, 'already_done');
    deleteFile(room, f); save(); return json(res, 200, {});
  }
  if (req.method !== 'PUT' || f.done) throw fail(405, 'not_allowed');
  if (writing.has(f.id)) throw fail(409, 'busy');
  writing.add(f.id);
  try {
    const chunk = await readBody(req, MAX_CHUNK);
    if (!room.files.includes(f)) throw fail(404, 'no_upload');
    const offset = fs.existsSync(filePath(f)) ? fs.statSync(filePath(f)).size : 0;
    if (+url.searchParams.get('offset') !== offset) return json(res, 409, { error: 'offset', offset });
    if (offset + chunk.length > f.size) throw fail(413, 'too_large');
    await fs.promises.appendFile(filePath(f), chunk);
    const end = offset + chunk.length;
    if (end === f.size) {
      if (f.fp.includes('-') && fingerprint(filePath(f), f.size) !== f.fp) { deleteFile(room, f); save(); throw fail(422, 'corrupt'); }
      f.done = true;
      f.low = FFMPEG && f.mime.startsWith('video/') ? 'queued' : 'none';
      pushFiles(room); transcodeNext();
    }
    json(res, 200, { offset: end, done: f.done });
  } finally { writing.delete(f.id); }
}

/* ---------- media streaming with Range ---------- */
function media(req, res, url, fileId) {
  const { room } = auth(url.searchParams.get('room'), url.searchParams.get('token'));
  const f = room.files.find(x => x.id === fileId && x.done);
  if (!f) throw fail(404, 'no_file');
  const low = url.searchParams.get('q') === 'low' && f.low === 'ready';
  const size = low ? f.lowSize : f.size;
  const headers = { 'Content-Type': low ? 'video/mp4' : f.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' };
  let start = 0, end = size - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(+m[2], size - 1); } else start = Math.max(0, size - +m[2]);
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(status, headers);
  const s = fs.createReadStream(filePath(f, low), { start, end });
  s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res);
}

/* ---------- API ---------- */
async function api(req, res, url) {
  const p = url.pathname.split('/').filter(Boolean); // api, rooms, CODE, action
  if (p[1] === 'config') return json(res, 200, { ice: ICE, maxFile: MAX_FILE, transcode: FFMPEG });
  if (p[1] === 'uploads' && p[2]) return upload(req, res, url, p[2]);
  if (p[1] !== 'rooms') throw fail(404, 'not_found');

  if (!p[2] && req.method === 'POST') {
    limit(req, 'create', 10);
    const body = await readJson(req);
    if (rooms.size >= MAX_ROOMS) throw fail(503, 'server_full');
    const room = { code: newCode(), members: {}, files: [], chat: [], media: null, state: { playing: false, time: 0, at: Date.now() }, seen: Date.now(), online: new Map() };
    const session = addMember(room, body.name);
    room.host = session.id; rooms.set(room.code, room); save();
    return json(res, 201, session);
  }
  const code = p[2], action = p[3];
  if (action === 'join' && req.method === 'POST') {
    limit(req, 'join', 20);
    const body = await readJson(req), room = rooms.get(code);
    if (!room) throw fail(404, 'no_room');
    if (room.online.size >= MAX_MEMBERS) throw fail(403, 'room_full');
    // Forget the oldest offline guests so the member table cannot grow without bound.
    const stale = Object.keys(room.members).filter(k => k !== room.host && !room.online.has(k));
    while (Object.keys(room.members).length >= 40 && stale.length) delete room.members[stale.shift()];
    if (Object.keys(room.members).length >= 40) throw fail(403, 'room_full');
    const session = addMember(room, body.name); save();
    return json(res, 201, session);
  }
  const { room, id, me } = auth(code, action === 'events' ? url.searchParams.get('token') : req.headers['x-token']);

  if (action === 'events') {
    if (!room.online.has(id) && room.online.size >= MAX_MEMBERS) throw fail(403, 'room_full');
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    room.online.get(id)?.end();
    room.online.set(id, res);
    Object.assign(me, { voice: false, muted: false, talking: false });
    emit(res, 'snapshot', { members: people(room), files: fileList(room), media: room.media, chat: room.chat, ...stateNow(room) });
    pushPeople(room);
    res.on('close', () => {
      if (room.online.get(id) !== res) return;
      room.online.delete(id); me.voice = false; room.seen = Date.now();
      if (!room.online.size) { room.state = { ...stateNow(room), playing: false, at: Date.now() }; save(); }
      pushPeople(room);
    });
    return;
  }
  if (action === 'ping') return json(res, 200, {});
  if (action === 'uploads' && req.method === 'POST') {
    const b = await readJson(req);
    const size = +b.size, mime = String(b.mime), fp = String(b.fp).slice(0, 80), name = String(b.name).slice(0, 120);
    if (!Number.isSafeInteger(size) || size <= 0) throw fail(400, 'bad_size');
    if (size > MAX_FILE) throw fail(413, 'too_large');
    if (!/^(video|audio)\/[\w.+-]+$/.test(mime)) throw fail(415, 'bad_type');
    let f = room.files.find(x => x.fp === fp && x.size === size && (x.done || x.by === id));
    if (!f) {
      if (room.files.length >= MAX_FILES) throw fail(409, 'too_many_files');
      if (used() + room.files.filter(x => !x.done).length + size > MAX_STORAGE) throw fail(507, 'storage_full');
      f = { id: rid(16), name, size, mime, fp, by: id, done: false, at: Date.now() };
      room.files.push(f); save();
    }
    const offset = f.done ? size : fs.existsSync(filePath(f)) ? fs.statSync(filePath(f)).size : 0;
    return json(res, 200, { id: f.id, offset, done: f.done });
  }
  if (action === 'send' && req.method === 'POST') {
    const b = await readJson(req), host = id === room.host;
    if (b.type === 'chat') {
      limit(req, 'chat' + id, 60);
      const text = String(b.text || '').trim().slice(0, 300);
      if (text) {
        const msg = { from: id, name: me.name, text };
        room.chat.push(msg); room.chat = room.chat.slice(-50); save();
        broadcast(room, 'chat', msg, id);
      }
    } else if (b.type === 'react') {
      limit(req, 'react' + id, 120);
      if (EMOJI.includes(b.emoji)) broadcast(room, 'react', { emoji: b.emoji }, id);
    } else if (b.type === 'state') {
      if (!Number.isFinite(b.time)) throw fail(400, 'bad_time');
      room.state = { playing: !!b.playing, time: Math.max(0, b.time), at: Date.now() };
      broadcast(room, 'state', stateNow(room), id); save();
    } else if (b.type === 'status') {
      Object.assign(me, { voice: !!b.voice, muted: !!b.muted, talking: !!b.talking }); pushPeople(room);
    } else if (b.type === 'signal') {
      const to = room.online.get(String(b.to));
      if (to) emit(to, 'signal', { from: id, data: b.data });
    } else if (b.type === 'select') {
      if (!host) throw fail(403, 'host_only');
      const f = room.files.find(x => x.id === b.file && x.done), link = String(b.url || '').slice(0, 1000);
      if (f) room.media = { file: f.id, name: f.name };
      else if (/^https:\/\/\S+$/.test(link)) room.media = { url: link, name: link.split('?')[0].split('/').pop().slice(0, 80) };
      else throw fail(400, 'bad_media');
      room.state = { playing: false, time: 0, at: Date.now() }; save();
      broadcast(room, 'media', { media: room.media });
    } else if (b.type === 'delete') {
      if (!host) throw fail(403, 'host_only');
      const f = room.files.find(x => x.id === b.file);
      if (f) {
        deleteFile(room, f);
        if (room.media?.file === f.id) { room.media = null; broadcast(room, 'media', { media: null }); }
        pushFiles(room);
      }
    } else if (b.type === 'leave') {
      const stream = room.online.get(id);
      room.online.delete(id); stream?.end();
      if (host) {
        broadcast(room, 'closed', {});
        for (const res2 of room.online.values()) res2.end();
        for (const f of [...room.files]) deleteFile(room, f);
        rooms.delete(room.code);
      } else { delete room.members[id]; pushPeople(room); }
      save();
    } else throw fail(400, 'bad_type');
    return json(res, 200, {});
  }
  throw fail(404, 'not_found');
}

/* ---------- static ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const STATIC = new Set(fs.readdirSync(PUBLIC));
function statics(res, url) {
  const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (!STATIC.has(name)) throw fail(404, 'not_found');
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(name)] || 'application/octet-stream', 'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; media-src 'self' https: blob:; connect-src 'self'",
  });
  fs.createReadStream(path.join(PUBLIC, name)).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else if (url.pathname.startsWith('/media/')) media(req, res, url, url.pathname.slice(7));
    else statics(res, url);
  } catch (e) {
    if (!e.status) console.error(e);
    if (res.headersSent) res.destroy(); else { req.resume(); json(res, e.status || 500, { error: e.status ? e.message : 'server_error' }); }
  }
});
server.requestTimeout = 120000;

setInterval(() => {
  for (const r of rooms.values()) {
    for (const res of r.online.values()) res.write(': keep-alive\n\n');
    if (r.state.playing) broadcast(r, 'state', { ...stateNow(r), beat: true });
  }
}, 5000).unref();
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) if (!r.online.size && now - r.seen > TTL) { for (const f of [...r.files]) deleteFile(r, f); rooms.delete(code); save(); }
  for (const [k, h] of hits) if (now > h.until) hits.delete(k);
}, 60000).unref();

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { writeDb(); process.exit(0); });
server.listen(PORT, () => { console.log(`WASL on http://localhost:${PORT} (480p copies: ${FFMPEG ? 'on' : 'off'})`); transcodeNext(); });
