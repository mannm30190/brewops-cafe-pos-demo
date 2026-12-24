import { HttpError, json, readBody, str, num } from './http.js';
import {
  hashPassword, checkPasswordFormat, verifyPassword, safeEqual, limit, clearAttempts,
  createSession, currentUser, cookie, readToken, sha256, randomHex,
} from './auth.js';
import { SCHEMA, seedStatements } from './schema.js';
import { punch, startOfDay, startOfMonth } from './attendance.js';
import { createOrder } from './orders.js';

const newPin = () => String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));

async function getSettings(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

const setSetting = (db, key, value) => db.prepare(
  'INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  .bind(key, String(value));

async function hasOwner(db) {
  const table = await db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='users'").first();
  return !!table && !!(await db.prepare("SELECT 1 AS x FROM users WHERE role = 'owner'").first());
}

// SETUP_KEY là mã bí mật bạn đặt trong Cloudflare. Dùng để tạo / khôi phục tài khoản chủ quán.
async function requireSetupKey(env, request, db, value) {
  if (!env.SETUP_KEY || env.SETUP_KEY.length < 12) {
    throw new HttpError(503, 'Chưa cài SETUP_KEY (tối thiểu 12 ký tự) trong Cloudflare.');
  }
  const key = `setup:${request.headers.get('CF-Connecting-IP') ?? 'local'}`;
  await limit(db, key, 5, 15 * 60e3);
  if (!(await safeEqual(str(value, 200), env.SETUP_KEY))) throw new HttpError(403, 'Mã thiết lập không đúng.');
  await clearAttempts(db, key);
}

function readContact(body) {
  const email = str(body.email).toLowerCase() || null;
  const phone = str(body.phone, 20).replace(/[\s.-]/g, '') || null;
  if (!email && !phone) throw new HttpError(400, 'Cần Email hoặc Số điện thoại.');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Email không hợp lệ.');
  if (phone && !/^\+?\d{8,15}$/.test(phone)) throw new HttpError(400, 'Số điện thoại không hợp lệ.');
  return { email, phone };
}

const publicUser = (u) => ({ id: u.id, role: u.role, name: u.name, title: u.title });

async function staffState(db, user) {
  const [shift, logs] = await db.batch([
    db.prepare('SELECT check_in_at FROM shifts WHERE user_id = ? AND check_out_at IS NULL').bind(user.id),
    db.prepare('SELECT at, action, device, gps, flag FROM attendance_logs WHERE user_id = ? ORDER BY id DESC LIMIT 30')
      .bind(user.id),
  ]);
  return {
    user: publicUser(user), now: Date.now(),
    checkInAt: shift.results[0]?.check_in_at ?? null, logs: logs.results,
  };
}

async function ownerState(db, user) {
  const now = Date.now();
  const day = startOfDay(now);
  const [staff, logs, ingredients, menu, recipes, orders, today, month] = (await db.batch([
    db.prepare(
      `SELECT u.id, u.name, u.title, u.email, u.phone, u.rate, u.allowance,
         (SELECT check_in_at FROM shifts WHERE user_id = u.id AND check_out_at IS NULL) AS checkInAt,
         (SELECT COALESCE(SUM(hours), 0) FROM shifts WHERE user_id = u.id AND check_in_at >= ?) AS hours
       FROM users u WHERE u.role = 'staff' ORDER BY u.id`).bind(startOfMonth(now)),
    db.prepare(
      `SELECT l.at, l.action, l.device, l.gps, l.flag, l.note, u.name AS staffName
       FROM attendance_logs l JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 100`),
    db.prepare('SELECT id, name, unit, stock, min, cost_per_unit AS costPerUnit FROM ingredients ORDER BY rowid'),
    db.prepare('SELECT * FROM menu_items ORDER BY rowid'),
    db.prepare('SELECT * FROM recipes ORDER BY rowid'),
    db.prepare(
      `SELECT id, created_at AS at, table_name AS tableName, items, total, cost, method
       FROM orders WHERE created_at >= ? ORDER BY id DESC LIMIT 6`).bind(day),
    db.prepare(
      `SELECT COUNT(*) AS count, COALESCE(SUM(total), 0) AS total, COALESCE(SUM(cost), 0) AS cost,
         (SELECT COUNT(*) FROM attendance_logs WHERE flag = 'fraud' AND at >= ?) AS fraud
       FROM orders WHERE created_at >= ?`).bind(day, day),
    db.prepare('SELECT key, value FROM settings'),
  ])).map((r) => r.results);
  const settings = Object.fromEntries(month.map((r) => [r.key, r.value]));
  return {
    user: publicUser(user), now,
    counterPin: settings.counter_pin,
    shop: settings.shop_lat ? { radius: Number(settings.radius_m) } : null,
    staff, logs, ingredients, orders, today: today[0],
    menu: menu.map((m) => ({
      ...m,
      recipe: recipes.filter((r) => r.menu_item_id === m.id).map((r) => ({ ingId: r.ingredient_id, qty: r.qty })),
    })),
  };
}

// ---- Các lệnh không cần đăng nhập ----
const publicRoutes = {
  'POST /api/setup': async ({ db, env, request, body }) => {
    await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    await requireSetupKey(env, request, db, body.setupKey);
    if (await hasOwner(db)) throw new HttpError(409, 'Đã thiết lập rồi. Hãy đăng nhập.');
    const contact = readContact(body);
    const { salt, hash } = await hashPassword(checkPasswordFormat(body.password));
    await db.batch([
      db.prepare(
        `INSERT INTO users (role, name, title, email, phone, pass_hash, pass_salt, created_at)
         VALUES ('owner', ?, 'Chủ quán', ?, ?, ?, ?, ?)`)
        .bind(str(body.name) || 'Chủ quán', contact.email, contact.phone, hash, salt, Date.now()),
      setSetting(db, 'counter_pin', newPin()),
      setSetting(db, 'radius_m', 100),
      ...seedStatements(db),
    ]);
    return json({ ok: true });
  },

  'POST /api/login': async ({ db, request, body }) => {
    const id = str(body.identifier).toLowerCase();
    const password = checkPasswordFormat(body.password);
    const column = body.mode === 'phone' ? 'phone' : 'email';
    const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
    await limit(db, `ip:${ip}`, 30, 15 * 60e3);
    await limit(db, `login:${id}`, 5, 15 * 60e3);
    const user = await db.prepare(`SELECT * FROM users WHERE ${column} = ?`).bind(id).first();
    if (!(await verifyPassword(password, user))) throw new HttpError(401, 'Sai tài khoản hoặc mật khẩu.');
    await clearAttempts(db, `login:${id}`);
    return json({ ok: true }, 200, { 'Set-Cookie': await createSession(db, user, request) });
  },

  'POST /api/recover-owner': async ({ db, env, request, body }) => {
    await requireSetupKey(env, request, db, body.setupKey);
    const owner = await db.prepare("SELECT * FROM users WHERE role = 'owner'").first();
    const { salt, hash } = await hashPassword(checkPasswordFormat(body.password));
    await db.batch([
      db.prepare('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?').bind(hash, salt, owner.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(owner.id),
      db.prepare('DELETE FROM attempts WHERE key IN (?,?)').bind(`login:${owner.email}`, `login:${owner.phone}`),
    ]);
    return json({ ok: true, email: owner.email, phone: owner.phone });
  },

  'POST /api/logout': async ({ db, request }) => {
    const token = readToken(request);
    if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0, request) });
  },
};

// ---- Chỉ nhân viên ----
const staffRoutes = {
  'POST /api/punch': async ({ db, user, body }) => json(await punch(db, user, body, await getSettings(db))),
};

// ---- Chỉ chủ quán ----
const ownerRoutes = {
  'POST /api/staff': async ({ db, body }) => {
    const name = str(body.name);
    if (!name) throw new HttpError(400, 'Vui lòng nhập tên.');
    const contact = readContact(body);
    const rate = Math.round(num(body.rate, 0, 10e6, 'Lương/giờ'));
    const { salt, hash } = await hashPassword(checkPasswordFormat(body.password));
    try {
      await db.prepare(
        `INSERT INTO users (role, name, title, email, phone, pass_hash, pass_salt, rate, created_at)
         VALUES ('staff', ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(name, str(body.title) || 'Nhân viên', contact.email, contact.phone, hash, salt, rate, Date.now()).run();
    } catch (e) {
      if (String(e).includes('UNIQUE')) throw new HttpError(409, 'Email hoặc SĐT này đã có người dùng.');
      throw e;
    }
    return json({ ok: true });
  },

  'POST /api/staff/password': async ({ db, body }) => {
    const id = num(body.staffId, 1, 1e12, 'Nhân viên');
    const { salt, hash } = await hashPassword(checkPasswordFormat(body.password));
    const staff = await db.prepare("SELECT * FROM users WHERE id = ? AND role = 'staff'").bind(id).first();
    if (!staff) throw new HttpError(404, 'Không tìm thấy nhân viên.');
    await db.batch([
      db.prepare('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?').bind(hash, salt, id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
      db.prepare('DELETE FROM attempts WHERE key IN (?,?)').bind(`login:${staff.email}`, `login:${staff.phone}`),
    ]);
    return json({ ok: true });
  },

  'POST /api/pin': async ({ db }) => {
    const pin = newPin();
    await setSetting(db, 'counter_pin', pin).run();
    return json({ counterPin: pin });
  },

  'POST /api/shop': async ({ db, body }) => {
    const lat = num(body.lat, -90, 90, 'Vĩ độ');
    const lng = num(body.lng, -180, 180, 'Kinh độ');
    const radius = Math.round(num(body.radius, 20, 1000, 'Bán kính (20-1000m)'));
    await db.batch([
      setSetting(db, 'shop_lat', lat), setSetting(db, 'shop_lng', lng), setSetting(db, 'radius_m', radius),
    ]);
    return json({ ok: true });
  },

  'POST /api/orders': async ({ db, user, body }) => json(await createOrder(db, user, body)),

  'POST /api/restock': async ({ db, body }) => {
    const ing = await db.prepare('SELECT * FROM ingredients WHERE id = ?').bind(str(body.ingredientId)).first();
    if (!ing) throw new HttpError(404, 'Không tìm thấy nguyên liệu.');
    const added = num(body.amount, 0.001, 1e6, 'Số lượng nhập');
    await db.prepare('UPDATE ingredients SET stock = stock + ? WHERE id = ?').bind(added, ing.id).run();
    return json({ ok: true });
  },

  'POST /api/recipe': async ({ db, body }) => {
    const qty = num(body.qty, 0.001, 100000, 'Định lượng');
    const res = await db.prepare('UPDATE recipes SET qty = ? WHERE menu_item_id = ? AND ingredient_id = ?')
      .bind(qty, str(body.dishId), str(body.ingredientId)).run();
    if (!res.meta.changes) throw new HttpError(404, 'Không tìm thấy công thức.');
    return json({ ok: true });
  },

  'POST /api/menu': async ({ db, body }) => {
    const name = str(body.name);
    if (!name) throw new HttpError(400, 'Vui lòng nhập tên món.');
    const price = Math.round(num(body.price, 1000, 10e6, 'Giá bán'));
    const id = `dish-${randomHex(6)}`;
    await db.batch([
      db.prepare('INSERT INTO menu_items VALUES (?,?,?,?,?)')
        .bind(id, name, str(body.cat, 30) || 'Cà phê', price, '🥤'),
      // Công thức khởi điểm giống bản demo; chỉ thêm nếu nguyên liệu tồn tại.
      db.prepare("INSERT INTO recipes SELECT ?, id, CASE id WHEN 'coffee' THEN 18 ELSE 1 END FROM ingredients WHERE id IN ('coffee','cup')")
        .bind(id),
    ]);
    return json({ id });
  },
};

async function handle(request, env) {
  const db = env.DB;
  const { pathname } = new URL(request.url);
  const route = `${request.method} ${pathname}`;

  if (route === 'GET /api/state') {
    if (!(await hasOwner(db))) return json({ needsSetup: true });
    const user = await currentUser(db, request);
    if (!user) return json({ user: null });
    return json(user.role === 'owner' ? await ownerState(db, user) : await staffState(db, user));
  }

  const handler = publicRoutes[route] ?? staffRoutes[route] ?? ownerRoutes[route];
  if (!handler) throw new HttpError(404, 'Không tìm thấy.');
  const body = await readBody(request);
  const ctx = { db, env, request, body };

  if (!publicRoutes[route]) {
    ctx.user = await currentUser(db, request);
    if (!ctx.user) throw new HttpError(401, 'Phiên đăng nhập đã hết. Hãy đăng nhập lại.');
    const needed = ownerRoutes[route] ? 'owner' : 'staff';
    if (ctx.user.role !== needed) throw new HttpError(403, 'Bạn không có quyền làm việc này.');
  } else if (route !== 'POST /api/setup' && !(await hasOwner(db))) {
    throw new HttpError(409, 'Chưa thiết lập lần đầu.');
  }
  return handler(ctx);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Lỗi máy chủ. Thử lại sau.' }, 500);
    }
  },
};
