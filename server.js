import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import axios from 'axios';

const ROOT_ADMIN_EMAIL = (process.env.ROOT_ADMIN_EMAIL || 'test@deadrituals.ru').trim().toLowerCase();
const AUTO_ADMIN_EMAILS = new Set([ROOT_ADMIN_EMAIL, 'test@deadrituals.ru'].filter(Boolean).map(email => email.trim().toLowerCase()));
const YK_SHOP_ID = process.env.YK_SHOP_ID || '';
const YK_SECRET_KEY = process.env.YK_SECRET_KEY || '';
const YK_API_URL = 'https://api.yookassa.ru/v3/payments';
const configuredPrice = Number(process.env.GAME_PRICE_RUB || 499);
const GAME_PRICE_RUB = Number.isFinite(configuredPrice) && configuredPrice > 0 ? configuredPrice : 499;
const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const COOKIE_SECURE = process.env.COOKIE_SECURE === 'true';

const rootDir = process.cwd();
const dataDir = process.env.DATA_DIR || path.join(rootDir, 'data');
const uploadsDir = process.env.UPLOADS_DIR || path.join(rootDir, 'uploads', 'avatars');
const uploadDir = process.env.PUBLIC_UPLOAD_DIR || path.join(rootDir, 'upload');
const iconDir = path.join(uploadDir, 'icn');
const gameDir = path.join(uploadDir, 'game');
const databaseFile = path.join(dataDir, 'database.sqlite');
const legacyJsonFile = path.join(dataDir, 'database.json');

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadsDir, { recursive: true });
fs.mkdirSync(iconDir, { recursive: true });
fs.mkdirSync(gameDir, { recursive: true });

const db = new Database(databaseFile);
db.pragma('journal_mode = DELETE');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    nickname TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pass_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    avatar_url TEXT,
    has_game INTEGER NOT NULL DEFAULT 0,
    balance REAL NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    payment_id TEXT NOT NULL UNIQUE,
    amount REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    method TEXT NOT NULL DEFAULT 'yookassa',
    created_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS security_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    ip TEXT NOT NULL,
    details TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
`);

const statements = {
  userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
  userByNickname: db.prepare('SELECT * FROM users WHERE nickname = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  insertUser: db.prepare('INSERT INTO users (id, email, nickname, pass_hash, role, avatar_url, has_game, balance, created_at) VALUES (@id, @email, @nickname, @pass_hash, @role, @avatar_url, @has_game, @balance, @created_at)'),
  insertUserAuto: db.prepare('INSERT INTO users (email, nickname, pass_hash, role, avatar_url, has_game, balance, created_at) VALUES (@email, @nickname, @pass_hash, @role, @avatar_url, @has_game, @balance, @created_at)'),
  updateUser: db.prepare('UPDATE users SET email=@email, nickname=@nickname, role=@role, avatar_url=@avatar_url, has_game=@has_game, balance=@balance WHERE id=@id'),
  updateRole: db.prepare('UPDATE users SET role=? WHERE id=?'),
  updateEmail: db.prepare('UPDATE users SET email=? WHERE id=?'),
  updatePassword: db.prepare('UPDATE users SET pass_hash=? WHERE id=?'),
  updateAvatar: db.prepare('UPDATE users SET avatar_url=? WHERE id=?'),
  buyWithBalance: db.prepare('UPDATE users SET balance=balance-?, has_game=1 WHERE id=? AND has_game=0 AND balance>=?'),
  grantGame: db.prepare('UPDATE users SET has_game=1 WHERE id=?'),
  deleteUser: db.prepare('DELETE FROM users WHERE id=?'),
  allUsers: db.prepare('SELECT id,email,nickname,role,avatar_url,has_game,balance,created_at FROM users ORDER BY id DESC'),
  insertSession: db.prepare('INSERT INTO sessions (sid,user_id,expires_at,created_at) VALUES (?,?,?,?)'),
  sessionUser: db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.sid=? AND s.expires_at>?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE sid=?'),
  insertPayment: db.prepare('INSERT INTO payments (user_id,payment_id,amount,status,method,created_at) VALUES (?,?,?,?,?,?)'),
  paymentByExternalId: db.prepare('SELECT * FROM payments WHERE payment_id=?'),
  updatePaymentStatus: db.prepare('UPDATE payments SET status=? WHERE payment_id=?'),
  totalRevenue: db.prepare("SELECT COALESCE(SUM(amount),0) total FROM payments WHERE status='succeeded'"),
  getSetting: db.prepare('SELECT value FROM site_settings WHERE key=?'),
  setSetting: db.prepare('INSERT INTO site_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'),
  insertLog: db.prepare('INSERT INTO security_logs (type,ip,details,created_at) VALUES (?,?,?,?)'),
  logs: db.prepare('SELECT * FROM security_logs ORDER BY id DESC LIMIT 50')
};

statements.setSetting.run('maintenance', statements.getSetting.get('maintenance')?.value || 'false');
statements.setSetting.run('reg_disabled', statements.getSetting.get('reg_disabled')?.value || 'false');

function isAutoAdminEmail(email) {
  return AUTO_ADMIN_EMAILS.has(normalizeEmail(email));
}

function ensureAutoAdmin(user) {
  if (!user || !isAutoAdminEmail(user.email) || user.role === 'admin') return user;
  statements.updateRole.run('admin', user.id);
  return { ...user, role: 'admin' };
}

function firstExistingPublicIcon(filenames) {
  const filename = filenames.find(name => fs.existsSync(path.join(iconDir, name)));
  return filename ? `/upload/icn/${encodeURIComponent(filename)}` : null;
}

function gameCoverUrl() {
  return firstExistingPublicIcon(['game-cover.png', 'game-cover.jpg', 'game-cover.jpeg', 'game-cover.webp', 'icon.png']);
}

function getGameDownload() {
  const allowedExt = new Set(['.exe', '.msi', '.zip', '.rar', '.7z']);
  const files = fs.readdirSync(gameDir, { withFileTypes: true })
    .filter(file => file.isFile() && allowedExt.has(path.extname(file.name).toLowerCase()))
    .map(file => file.name)
    .sort((a, b) => a.localeCompare(b));
  const filename = files[0];
  return filename ? { filename, filePath: path.join(gameDir, filename) } : null;
}

function migrateLegacyJson() {
  if (!fs.existsSync(legacyJsonFile) || statements.allUsers.all().length > 0) return;
  const legacy = JSON.parse(fs.readFileSync(legacyJsonFile, 'utf8'));
  const migrate = db.transaction(() => {
    for (const user of legacy.users || []) {
      statements.insertUser.run({
        id: user.id,
        email: user.email,
        nickname: user.nickname,
        pass_hash: user.pass_hash,
        role: user.role || 'user',
        avatar_url: user.avatar_url || null,
        has_game: user.has_game ? 1 : 0,
        balance: Number(user.balance || 0),
        created_at: Number(user.created_at || Date.now())
      });
    }
    for (const session of legacy.sessions || []) {
      statements.insertSession.run(session.sid, session.user_id, session.expires_at, session.created_at);
    }
    for (const payment of legacy.payments || []) {
      statements.insertPayment.run(payment.user_id, payment.payment_id, payment.amount, payment.status || 'pending', payment.method || 'yookassa', payment.created_at);
    }
    for (const [key, value] of Object.entries(legacy.settings || {})) statements.setSetting.run(key, String(Boolean(value)));
    for (const log of legacy.securityLogs || []) statements.insertLog.run(log.type, log.ip, log.details || '', log.created_at);
  });
  migrate();
  fs.renameSync(legacyJsonFile, `${legacyJsonFile}.migrated`);
  console.log('Migrated data/database.json to data/database.sqlite');
}

migrateLegacyJson();

function promoteAutoAdmins() {
  for (const email of AUTO_ADMIN_EMAILS) {
    const user = statements.userByEmail.get(email);
    if (user && user.role !== 'admin') statements.updateRole.run('admin', user.id);
  }
}

promoteAutoAdmins();

function publicUser(user) {
  if (!user) return null;
  const { pass_hash, ...safe } = user;
  return safe;
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function validateEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

function validatePassword(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

function validateNickname(value) {
  if (typeof value !== 'string') return 'Введите никнейм';
  const nickname = value.trim();
  if (nickname.length < 3 || nickname.length > 32) return 'Длина никнейма должна быть от 3 до 32 символов';
  if (!/^[a-zA-Zа-яА-ЯёЁ0-9 _-]+$/u.test(nickname)) return 'Никнейм содержит недопустимые символы';
  return null;
}

function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').filter(Boolean).map(cookie => {
    const [key, ...value] = cookie.split('=');
    return [key.trim(), decodeURIComponent(value.join('='))];
  }));
}

function setSidCookie(res, sid) {
  const secure = COOKIE_SECURE ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${14 * 24 * 3600}${secure}`);
}

function currentUser(req) {
  const sid = parseCookies(req).sid;
  return sid ? ensureAutoAdmin(statements.sessionUser.get(sid, Date.now())) : null;
}

function authMiddleware(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  req.user = user;
  next();
}

function adminMiddleware(req, res, next) {
  if (req.user?.role !== 'admin') {
    logSecurityEvent('admin_access_denied', req, `User ${req.user?.email || 'unknown'} tried admin access`);
    return res.status(403).json({ error: 'Access denied' });
  }
  next();
}

function getSetting(key) {
  return statements.getSetting.get(key)?.value === 'true';
}

function logSecurityEvent(type, req, details = '') {
  const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
  statements.insertLog.run(type, ip, details, Date.now());
}

const rateMap = new Map();
setInterval(() => rateMap.clear(), 5 * 60 * 1000).unref();
function rateLimit(windowMs, limit) {
  return (req, res, next) => {
    if (/\.(jpg|jpeg|png|webp|gif|css|js|woff2?|ico|mp4|svg)$/.test(req.path)) return next();
    const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const entry = rateMap.get(key) || { count: 0, startedAt: now };
    if (now - entry.startedAt > windowMs) Object.assign(entry, { count: 0, startedAt: now });
    entry.count += 1;
    rateMap.set(key, entry);
    if (entry.count > limit) return res.status(429).json({ error: 'Too many requests' });
    next();
  };
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use(rateLimit(60_000, 80));
app.use((req, res, next) => {
  if (!getSetting('maintenance') || req.path.startsWith('/api/auth/login') || req.path.startsWith('/admin') || currentUser(req)?.role === 'admin') return next();
  if (req.path.startsWith('/api/')) return res.status(503).json({ error: 'Maintenance' });
  res.status(503).send('<body style="background:#000;color:#fff;display:grid;place-items:center;height:100vh"><h1>MAINTENANCE</h1></body>');
});
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const storage = multer.diskStorage({
  destination: (req, file, callback) => callback(null, uploadsDir),
  filename: (req, file, callback) => {
    const ext = file.mimetype === 'image/png' ? '.png' : file.mimetype === 'image/webp' ? '.webp' : '.jpg';
    callback(null, `avatar_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, callback) => callback(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype))
});

app.get('/api/shop/products', (req, res) => res.json({
  products: [{
    id: 'deadrituals',
    title: 'Dead Rituals: Полное издание',
    price: GAME_PRICE_RUB,
    currency: 'RUB',
    cover_url: gameCoverUrl()
  }]
}));

app.get('/api/game/status', (req, res) => {
  const game = getGameDownload();
  res.json({ available: Boolean(game), filename: game?.filename || null });
});

app.get('/download-game', (req, res) => {
  const game = getGameDownload();
  if (!game) return res.status(404).json({ error: 'Игра ещё в разработке' });
  res.download(game.filePath, game.filename);
});

app.post('/api/shop/buy-balance', authMiddleware, (req, res) => {
  if (req.user.has_game) return res.status(409).json({ error: 'Игра уже куплена' });
  const purchase = db.transaction(() => {
    const result = statements.buyWithBalance.run(GAME_PRICE_RUB, req.user.id, GAME_PRICE_RUB);
    if (!result.changes) return false;
    statements.insertPayment.run(req.user.id, `balance_${crypto.randomUUID()}`, GAME_PRICE_RUB, 'succeeded', 'balance', Date.now());
    return true;
  });
  if (!purchase()) return res.status(400).json({ error: 'Недостаточно средств на балансе' });
  res.json({ ok: true, user: publicUser(statements.userById.get(req.user.id)) });
});

app.post('/api/auth/register', rateLimit(60_000, 5), (req, res) => {
  if (getSetting('reg_disabled')) return res.status(403).json({ error: 'Регистрация временно отключена' });
  const email = normalizeEmail(req.body.email);
  const nickname = typeof req.body.nickname === 'string' ? req.body.nickname.trim() : '';
  const password = req.body.password;
  const nicknameError = validateNickname(nickname);
  if (!validateEmail(email)) return res.status(400).json({ error: 'Введите корректную почту' });
  if (nicknameError) return res.status(400).json({ error: nicknameError });
  if (!validatePassword(password)) return res.status(400).json({ error: 'Пароль должен содержать от 8 до 128 символов' });
  if (statements.userByEmail.get(email)) return res.status(409).json({ error: 'Почта уже занята' });
  if (statements.userByNickname.get(nickname)) return res.status(409).json({ error: 'Никнейм уже занят' });
  const data = {
    email, nickname, pass_hash: bcrypt.hashSync(password, 10),
    role: isAutoAdminEmail(email) ? 'admin' : 'user',
    avatar_url: null, has_game: 0, balance: 0, created_at: Date.now()
  };
  const result = statements.insertUserAuto.run(data);
  const sid = crypto.randomUUID();
  statements.insertSession.run(sid, result.lastInsertRowid, Date.now() + 1209600000, Date.now());
  setSidCookie(res, sid);
  res.json({ ok: true, user: publicUser(statements.userById.get(result.lastInsertRowid)) });
});

app.post('/api/auth/login', rateLimit(60_000, 10), (req, res) => {
  const email = normalizeEmail(req.body.email);
  let user = statements.userByEmail.get(email);
  if (!user || typeof req.body.password !== 'string' || !bcrypt.compareSync(req.body.password, user.pass_hash)) {
    logSecurityEvent('auth_fail', req, `Email: ${email}`);
    return res.status(401).json({ error: 'Неверная почта или пароль' });
  }
  user = ensureAutoAdmin(user);
  const sid = crypto.randomUUID();
  statements.insertSession.run(sid, user.id, Date.now() + 1209600000, Date.now());
  setSidCookie(res, sid);
  res.json({ ok: true });
});

app.get('/api/auth/me', authMiddleware, (req, res) => res.json(publicUser(req.user)));
app.post('/api/auth/logout', (req, res) => {
  const sid = parseCookies(req).sid;
  if (sid) statements.deleteSession.run(sid);
  const secure = COOKIE_SECURE ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
  res.json({ ok: true });
});

app.post('/api/user/avatar', authMiddleware, upload.single('avatar'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Выберите изображение' });
  const url = `/uploads/avatars/${req.file.filename}`;
  statements.updateAvatar.run(url, req.user.id);
  res.json({ ok: true, url });
});
app.post('/api/user/email', authMiddleware, (req, res) => {
  const email = normalizeEmail(req.body.newEmail);
  if (!validateEmail(email)) return res.status(400).json({ error: 'Введите корректную почту' });
  if (statements.userByEmail.get(email) && req.user.email !== email) return res.status(409).json({ error: 'Почта уже занята' });
  if (isAutoAdminEmail(req.user.email) && email !== req.user.email) return res.status(400).json({ error: 'Почту главного администратора нельзя изменить' });
  statements.updateEmail.run(email, req.user.id);
  res.json({ ok: true });
});
app.post('/api/user/password', authMiddleware, (req, res) => {
  if (!validatePassword(req.body.newPassword)) return res.status(400).json({ error: 'Пароль должен содержать от 8 до 128 символов' });
  statements.updatePassword.run(bcrypt.hashSync(req.body.newPassword, 10), req.user.id);
  res.json({ ok: true });
});

app.post('/api/payment/create', authMiddleware, async (req, res) => {
  if (req.user.has_game) return res.status(409).json({ error: 'Игра уже куплена' });
  if (!YK_SHOP_ID || !YK_SECRET_KEY) return res.status(503).json({ error: 'Оплата ещё не настроена администратором' });
  try {
    const auth = Buffer.from(`${YK_SHOP_ID}:${YK_SECRET_KEY}`).toString('base64');
    const response = await axios.post(YK_API_URL, {
      amount: { value: GAME_PRICE_RUB.toFixed(2), currency: 'RUB' },
      capture: true,
      confirmation: { type: 'redirect', return_url: 'https://deadrituals.ru/profile?payment=return' },
      description: `Dead Rituals (User #${req.user.id})`,
      metadata: { user_id: String(req.user.id), product_id: 'deadrituals' }
    }, { headers: { Authorization: `Basic ${auth}`, 'Idempotence-Key': crypto.randomUUID(), 'Content-Type': 'application/json' } });
    const payment = response.data;
    statements.insertPayment.run(req.user.id, payment.id, GAME_PRICE_RUB, payment.status || 'pending', 'yookassa', Date.now());
    res.json({ ok: true, confirmation_url: payment.confirmation.confirmation_url, payment_id: payment.id });
  } catch (error) {
    console.error('Payment create error:', error.response?.data || error.message);
    res.status(502).json({ error: 'Не удалось создать платёж' });
  }
});
app.post('/api/payment/check', authMiddleware, async (req, res) => {
  const payment = statements.paymentByExternalId.get(req.body.payment_id);
  if (!payment || payment.user_id !== req.user.id) return res.status(404).json({ error: 'Платёж не найден' });
  if (payment.status === 'succeeded') {
    statements.grantGame.run(req.user.id);
    return res.json({ ok: true, status: 'succeeded' });
  }
  if (!YK_SHOP_ID || !YK_SECRET_KEY) return res.status(503).json({ error: 'Оплата не настроена' });
  try {
    const auth = Buffer.from(`${YK_SHOP_ID}:${YK_SECRET_KEY}`).toString('base64');
    const response = await axios.get(`${YK_API_URL}/${payment.payment_id}`, { headers: { Authorization: `Basic ${auth}` } });
    statements.updatePaymentStatus.run(response.data.status, payment.payment_id);
    if (response.data.status === 'succeeded') statements.grantGame.run(req.user.id);
    res.json({ ok: true, status: response.data.status });
  } catch {
    res.status(502).json({ error: 'Не удалось проверить платёж' });
  }
});

app.get('/api/admin/stats', authMiddleware, adminMiddleware, (req, res) => {
  res.json({ totalUsers: statements.allUsers.all().length, totalRevenue: statements.totalRevenue.get().total, users: statements.allUsers.all() });
});
app.post('/api/admin/update_user', authMiddleware, adminMiddleware, (req, res) => {
  const user = statements.userById.get(Number(req.body.id));
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  const email = normalizeEmail(req.body.email);
  const nickname = typeof req.body.nickname === 'string' ? req.body.nickname.trim() : '';
  const nicknameError = validateNickname(nickname);
  const balance = Number(req.body.balance);
  if (!validateEmail(email) || nicknameError || !Number.isFinite(balance)) return res.status(400).json({ error: nicknameError || 'Некорректные данные' });
  if (isAutoAdminEmail(user.email) && (email !== user.email || req.body.role !== 'admin')) return res.status(400).json({ error: 'Нельзя изменить права главного администратора' });
  const duplicateEmail = statements.userByEmail.get(email);
  const duplicateNickname = statements.userByNickname.get(nickname);
  if (duplicateEmail && duplicateEmail.id !== user.id) return res.status(409).json({ error: 'Почта уже занята' });
  if (duplicateNickname && duplicateNickname.id !== user.id) return res.status(409).json({ error: 'Никнейм уже занят' });
  statements.updateUser.run({ ...user, email, nickname, balance, role: req.body.role === 'admin' ? 'admin' : 'user', has_game: req.body.has_game ? 1 : 0 });
  res.json({ ok: true });
});
app.post('/api/admin/ban', authMiddleware, adminMiddleware, (req, res) => {
  const user = statements.userById.get(Number(req.body.id));
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  if (user.id === req.user.id || isAutoAdminEmail(user.email)) return res.status(400).json({ error: 'Этого пользователя нельзя удалить' });
  statements.deleteUser.run(user.id);
  res.json({ ok: true });
});
app.get('/api/admin/settings', authMiddleware, adminMiddleware, (req, res) => res.json({ maintenance: getSetting('maintenance'), reg_disabled: getSetting('reg_disabled') }));
app.post('/api/admin/settings', authMiddleware, adminMiddleware, (req, res) => {
  statements.setSetting.run('maintenance', String(Boolean(req.body.maintenance)));
  statements.setSetting.run('reg_disabled', String(Boolean(req.body.reg_disabled)));
  res.json({ ok: true });
});
app.get('/api/admin/security_logs', authMiddleware, adminMiddleware, (req, res) => res.json({ logs: statements.logs.all() }));

const sendRootFile = file => (req, res) => res.sendFile(path.join(rootDir, file));
app.get('/', sendRootFile('index.html'));
app.get('/index.html', sendRootFile('index.html'));
app.get('/styles.css', sendRootFile('styles.css'));
app.get('/script.js', sendRootFile('script.js'));
app.get('/auth.js', sendRootFile('auth.js'));
app.get(['/profile', '/profile/'], sendRootFile('profile/profile.html'));
app.get(['/admin', '/admin/'], sendRootFile('admin/admin.html'));
app.get(['/trl', '/trl/', '/trl/index.html'], sendRootFile('trl/trailer.html'));
app.use('/upload', express.static(uploadDir, { maxAge: IS_PRODUCTION ? '1d' : 0 }));
app.use('/uploads', express.static(path.join(rootDir, 'uploads'), { maxAge: IS_PRODUCTION ? '1d' : 0 }));
app.use('/profile', express.static(path.join(rootDir, 'profile')));
app.use('/admin', express.static(path.join(rootDir, 'admin')));
app.use('/auth', express.static(path.join(rootDir, 'auth')));
app.use('/trl', express.static(path.join(rootDir, 'trl')));
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) return res.status(400).json({ error: 'Некорректный файл аватара' });
  console.error(error);
  res.status(500).json({ error: 'Server error' });
});

app.listen(PORT, '0.0.0.0', () => console.log(`Server running on ${PORT}; SQLite database: ${databaseFile}`));
