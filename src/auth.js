import { HttpError } from './http.js';

// Gói Workers miễn phí chỉ cho ~10ms CPU mỗi request nên số vòng lặp phải vừa phải.
// Bù lại: khoá tạm khi nhập sai nhiều lần (xem limit()).
const ITERATIONS = 20000;
const COOKIE = 'phuctea_session';
const enc = new TextEncoder();

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const randomHex = (bytes) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
export const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));

async function pbkdf2(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: ITERATIONS }, key, 256));
}

export async function hashPassword(password) {
  const salt = randomHex(16);
  return { salt, hash: await pbkdf2(password, salt) };
}

export function checkPasswordFormat(password) {
  if (typeof password !== 'string' || [...password].length !== 8) {
    throw new HttpError(400, 'Mật khẩu phải có đúng 8 ký tự.');
  }
  return password;
}

// So sánh qua hash để thời gian trả lời không tiết lộ đúng được bao nhiêu ký tự.
export async function safeEqual(a, b) {
  return (await sha256(String(a))) === (await sha256(String(b)));
}

export async function verifyPassword(password, user) {
  // Tài khoản không tồn tại vẫn tính hash để thời gian phản hồi giống nhau.
  const hash = await pbkdf2(password, user?.pass_salt ?? 'no-such-user');
  return !!user && (await safeEqual(hash, user.pass_hash));
}

// Ghi 1 lần thử rồi đếm. Quá max lần trong windowMs thì chặn.
export async function limit(db, key, max, windowMs) {
  const now = Date.now();
  const [, , count] = await db.batch([
    db.prepare('DELETE FROM attempts WHERE at < ?').bind(now - 24 * 3600e3),
    db.prepare('INSERT INTO attempts (key, at) VALUES (?,?)').bind(key, now),
    db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE key = ? AND at > ?').bind(key, now - windowMs),
  ]);
  if (count.results[0].n > max) {
    throw new HttpError(429, `Thử sai quá nhiều lần. Đợi ${Math.ceil(windowMs / 60000)} phút rồi thử lại.`);
  }
}

export const clearAttempts = (db, key) => db.prepare('DELETE FROM attempts WHERE key = ?').bind(key).run();

export async function createSession(db, user, request) {
  const token = randomHex(32);
  const ttl = user.role === 'owner' ? 7 * 86400 : 12 * 3600;
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').bind(await sha256(token), user.id, Date.now() + ttl * 1000),
  ]);
  return cookie(token, ttl, request);
}

export function cookie(value, maxAge, request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

export const readToken = (request) =>
  (request.headers.get('Cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})`))?.[1];

export async function currentUser(db, request) {
  const token = readToken(request);
  if (!token) return null;
  return db.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`).bind(await sha256(token), Date.now()).first();
}
