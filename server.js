const express = require('express');
const multer = require('multer');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const app = express();
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const FILES = path.join(DATA, 'uploads');
const DB_FILE = path.join(DATA, 'library.json');
fs.mkdirSync(FILES, { recursive: true });
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify({ users: [], media: [] }, null, 2));
const secretFile = path.join(DATA, '.session-secret');
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(48));
const secret = fs.readFileSync(secretFile);

function readDb() { try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { return { users: [], media: [] }; } }
function writeDb(db) { const temp = DB_FILE + '.tmp'; fs.writeFileSync(temp, JSON.stringify(db, null, 2)); fs.renameSync(temp, DB_FILE); }
function tokenFor(user) {
  const payload = Buffer.from(JSON.stringify({ id: user.id, exp: Date.now() + 1000 * 60 * 60 * 24 * 30 })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function currentUser(req) {
  const token = req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith('dodoflix_session='))?.slice('dodoflix_session='.length);
  if (!token) return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest();
  let actual; try { actual = Buffer.from(signature, 'base64url'); } catch { return null; }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try { const data = JSON.parse(Buffer.from(payload, 'base64url').toString()); if (data.exp < Date.now()) return null; return readDb().users.find(u => u.id === data.id) || null; } catch { return null; }
}
function requireUser(req, res, next) { const user = currentUser(req); if (!user) return res.status(401).json({ error: 'Entre na sua conta local para continuar.' }); req.user = user; next(); }
function safeUser(user) { return { id: user.id, name: user.name, email: user.email, role: user.role, profiles: user.profiles || [], activeProfileId: user.activeProfileId || user.profiles?.[0]?.id || '' }; }
function cleanMedia(item) { const { videoFile, ...safe } = item; const episodes=(safe.episodes||[]).map(({videoFile:episodeFile,...episode})=>({...episode,videoUrl:episodeFile?`/media/${episode.id}`:null})); return { ...safe, episodes, videoUrl: videoFile ? `/media/${item.id}` : null }; }
function signIn(res, user) { res.cookie('dodoflix_session', tokenFor(user), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 30 * 86400 * 1000, path: '/' }); }
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(ROOT, 'public')));

app.get('/api/me', (req, res) => { const user=currentUser(req); if(!user)return res.json({user:null}); const db=readDb(); const stored=db.users.find(u=>u.id===user.id); if(!stored.profiles?.length){const profile={id:crypto.randomUUID(),name:stored.name,avatar:'',createdAt:new Date().toISOString()};stored.profiles=[profile];stored.activeProfileId=profile.id;writeDb(db);} res.json({user:safeUser(stored)}); });
app.post('/api/register', (req, res) => {
  const name = String(req.body.name || '').trim(); const email = String(req.body.email || '').trim().toLowerCase(); const password = String(req.body.password || '');
  if (name.length < 2 || name.length > 60 || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8 || password.length > 200) return res.status(400).json({ error: 'Informe nome, e-mail válido e senha com pelo menos 8 caracteres.' });
  const db = readDb(); if (db.users.some(u => u.email === email)) return res.status(409).json({ error: 'Este e-mail já tem uma conta local.' });
  const salt = crypto.randomBytes(16); const profile = { id: crypto.randomUUID(), name, avatar: '', createdAt: new Date().toISOString() }; const user = { id: crypto.randomUUID(), name, email, role: db.users.length ? 'user' : 'admin', profiles: [profile], activeProfileId: profile.id, salt: salt.toString('hex'), passwordHash: crypto.scryptSync(password, salt, 64).toString('hex'), createdAt: new Date().toISOString() };
  db.users.push(user); writeDb(db); signIn(res, user); res.status(201).json({ user: safeUser(user) });
});
app.post('/api/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(); const password = String(req.body.password || '');
  const user = readDb().users.find(u => u.email === email); if (!user) return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  const hash = crypto.scryptSync(password, Buffer.from(user.salt, 'hex'), 64); const saved = Buffer.from(user.passwordHash, 'hex');
  if (hash.length !== saved.length || !crypto.timingSafeEqual(hash, saved)) return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  signIn(res, user); res.json({ user: safeUser(user) });
});
app.post('/api/logout', (_req, res) => { res.clearCookie('dodoflix_session', { path: '/' }); res.json({ ok: true }); });
app.get('/api/profiles', requireUser, (req, res) => { const user=readDb().users.find(u=>u.id===req.user.id); res.json({ profiles:user?.profiles||[], activeProfileId:user?.activeProfileId||user?.profiles?.[0]?.id||'' }); });
app.post('/api/profiles/:id/select', requireUser, (req, res) => {
  const db=readDb(); const user=db.users.find(u=>u.id===req.user.id); const profile=user?.profiles?.find(p=>p.id===req.params.id); if(!profile)return res.status(404).json({error:'Perfil não encontrado.'});
  user.activeProfileId=profile.id; writeDb(db); res.json({user:safeUser(user),profile});
});
app.get('/api/catalog', requireUser, (req, res) => {
  const db = readDb(); const list = db.media.filter(m => req.user.role === 'admin' || m.ownerId === req.user.id || m.visibility === 'shared').map(cleanMedia).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ media: list });
});
app.get('/api/search', requireUser, (req, res) => { const q = String(req.query.q || '').toLocaleLowerCase('pt-BR'); const db = readDb(); const media = db.media.filter(m => (req.user.role === 'admin' || m.ownerId === req.user.id || m.visibility === 'shared') && `${m.title} ${m.description} ${m.genre}`.toLocaleLowerCase('pt-BR').includes(q)).map(cleanMedia); res.json({ media }); });
app.get('/uploads/:filename', requireUser, (req, res) => { const db=readDb(); const url=`/uploads/${path.basename(req.params.filename)}`; const allowed=db.media.some(m=>(req.user.role==='admin'||m.ownerId===req.user.id||m.visibility==='shared')&&(m.poster===url||m.backdrop===url||m.episodes?.some(e=>e.thumbnail===url)))||db.users.some(u=>u.id===req.user.id&&u.profiles?.some(p=>p.avatar===url)); if(!allowed)return res.status(404).end(); res.sendFile(path.join(FILES,path.basename(req.params.filename))); });

const storage = multer.diskStorage({ destination: (_req,_file,cb) => cb(null, FILES), filename: (_req,file,cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase().slice(0,10)}`) });
const upload = multer({ storage, limits: { fileSize: Number(process.env.MAX_UPLOAD_BYTES || 20 * 1024 * 1024 * 1024), files: 3 }, fileFilter: (_req,file,cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const ok = file.fieldname === 'video' ? ['.mp4','.m4v','.webm','.mov','.mkv'].includes(ext) : ['.jpg','.jpeg','.png','.webp','.avif'].includes(ext);
  cb(ok ? null : new Error('Formato de arquivo não aceito.'), ok);
} });
const profileUpload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024, files: 1 }, fileFilter: (_req,file,cb) => { const ext=path.extname(file.originalname).toLowerCase(); const ok=['.jpg','.jpeg','.png','.webp','.avif'].includes(ext); cb(ok?null:new Error('Use uma imagem JPG, PNG, WebP ou AVIF.'),ok); } });
function fileUrl(file) { return file ? `/uploads/${path.basename(file.filename)}` : ''; }
app.post('/api/profiles', requireUser, profileUpload.single('avatar'), (req, res) => {
  const name=String(req.body.name||'').trim(); const db=readDb(); const user=db.users.find(u=>u.id===req.user.id); user.profiles ||= [];
  if(name.length<1||name.length>30)return res.status(400).json({error:'O nome do perfil deve ter de 1 a 30 caracteres.'});
  if(user.profiles.length>=5)return res.status(409).json({error:'Esta conta já tem 5 perfis.'});
  const profile={id:crypto.randomUUID(),name,avatar:fileUrl(req.file),createdAt:new Date().toISOString()}; user.profiles.push(profile); writeDb(db); res.status(201).json({user:safeUser(user),profile});
});
app.put('/api/profiles/:id', requireUser, profileUpload.single('avatar'), (req, res) => {
  const db=readDb(); const user=db.users.find(u=>u.id===req.user.id); const profile=user?.profiles?.find(p=>p.id===req.params.id); if(!profile)return res.status(404).json({error:'Perfil não encontrado.'});
  const name=String(req.body.name||'').trim(); if(name.length<1||name.length>30)return res.status(400).json({error:'O nome do perfil deve ter de 1 a 30 caracteres.'});
  profile.name=name; if(req.file){const old=profile.avatar?.split('/').pop(); profile.avatar=fileUrl(req.file); if(old){const oldPath=path.join(FILES,path.basename(old)); if(fs.existsSync(oldPath))fs.unlinkSync(oldPath);}}
  writeDb(db); res.json({user:safeUser(user),profile});
});
function canEdit(item, user) { return user.role === 'admin' || item.ownerId === user.id; }
app.post('/api/media', requireUser, upload.fields([{ name: 'video', maxCount: 1 }, { name: 'poster', maxCount: 1 }, { name: 'backdrop', maxCount: 1 }]), (req, res) => {
  const title = String(req.body.title || '').trim(); const type = req.body.type === 'series' ? 'series' : 'movie';
  if (!title) return res.status(400).json({ error: 'Informe o título.' });
  const files = req.files || {}; const video = files.video?.[0];
  if (type === 'movie' && !video) return res.status(400).json({ error: 'Escolha o arquivo do filme.' });
  const item = { id: crypto.randomUUID(), ownerId: req.user.id, title, type, description: String(req.body.description || '').trim(), year: String(req.body.year || '').trim(), genre: String(req.body.genre || '').trim(), ageRating: String(req.body.ageRating || 'Livre'), poster: fileUrl(files.poster?.[0]), backdrop: fileUrl(files.backdrop?.[0]), videoFile: video?.filename || '', episodes: [], visibility: 'private', createdAt: new Date().toISOString() };
  const db = readDb(); db.media.push(item); writeDb(db); res.status(201).json({ media: cleanMedia(item) });
});
app.post('/api/media/:id/episodes', requireUser, upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]), (req, res) => {
  const db = readDb(); const item = db.media.find(m => m.id === req.params.id); if (!item) return res.status(404).json({ error: 'Série não encontrada.' }); if (!canEdit(item, req.user)) return res.status(403).json({ error: 'Você não pode editar esta série.' });
  if (item.type !== 'series') return res.status(400).json({ error: 'Este título não é uma série.' }); const files=req.files||{}; const video=files.video?.[0]; const thumbnail=files.thumbnail?.[0]; if (!video) return res.status(400).json({ error: 'Escolha o arquivo do episódio.' });
  const season = Math.max(1, Number(req.body.season) || 1); const number = Math.max(1, Number(req.body.number) || 1);
  item.episodes.push({ id: crypto.randomUUID(), season, number, title: String(req.body.title || `Episódio ${number}`).trim(), description: String(req.body.description || '').trim(), duration: Math.max(0, Math.round(Number(req.body.duration) || 0)), videoFile: video.filename, thumbnail: fileUrl(thumbnail), createdAt: new Date().toISOString() }); item.episodes.sort((a,b) => a.season-b.season || a.number-b.number); writeDb(db); res.status(201).json({ media: cleanMedia(item) });
});
app.put('/api/media/:id', requireUser, (req, res) => {
  const db = readDb(); const item = db.media.find(m => m.id === req.params.id); if (!item) return res.status(404).json({ error: 'Título não encontrado.' }); if (!canEdit(item, req.user)) return res.status(403).json({ error: 'Você não pode editar este título.' });
  for (const key of ['title','description','year','genre','ageRating']) if (req.body[key] !== undefined) item[key] = String(req.body[key]).trim(); writeDb(db); res.json({ media: cleanMedia(item) });
});
app.delete('/api/media/:id', requireUser, (req, res) => {
  const db = readDb(); const item = db.media.find(m => m.id === req.params.id); if (!item) return res.status(404).json({ error: 'Título não encontrado.' }); if (!canEdit(item, req.user)) return res.status(403).json({ error: 'Você não pode remover este título.' });
  for (const filename of [item.videoFile, item.poster?.split('/').pop(), item.backdrop?.split('/').pop(), ...(item.episodes || []).flatMap(e => [e.videoFile, e.thumbnail?.split('/').pop()])]) if (filename) { const file = path.join(FILES, path.basename(filename)); if (fs.existsSync(file)) fs.unlinkSync(file); }
  db.media = db.media.filter(m => m.id !== item.id); writeDb(db); res.json({ ok: true });
});
app.get('/media/:id', requireUser, (req, res) => {
  const item = readDb().media.find(m => m.id === req.params.id || m.episodes?.some(e => e.id === req.params.id)); if (!item) return res.status(404).end(); if (req.user.role !== 'admin' && item.ownerId !== req.user.id && item.visibility !== 'shared') return res.status(403).end();
  const episode = item.episodes?.find(e => e.id === req.params.id); const filename = episode?.videoFile || item.videoFile; if (!filename) return res.status(404).end(); res.sendFile(path.join(FILES, path.basename(filename)));
});
app.get('*path', (_req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));
app.use((err, _req, res, _next) => { const message = err instanceof multer.MulterError ? (err.code === 'LIMIT_FILE_SIZE' ? 'O arquivo ultrapassa o limite configurado.' : 'Falha no envio do arquivo.') : err.message || 'Erro inesperado.'; res.status(400).json({ error: message }); });
app.listen(PORT, HOST, () => console.log(`DodoFlix disponível em http://localhost:${PORT}`));
