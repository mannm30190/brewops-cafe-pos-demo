import { HttpError, str, num } from './http.js';

// Giá phụ thu do máy chủ quyết định, không tin giá gửi lên từ trình duyệt.
const SIZES = { S: -4000, M: 0, L: 6000 };
const TOPPINGS = { 'Không': 0, 'Kem Cheese (+8k)': 8000, 'Thạch Đào (+5k)': 5000 };

export async function createOrder(db, user, body) {
  const clientRef = str(body.clientRef, 64);
  if (clientRef.length < 8) throw new HttpError(400, 'Thiếu mã đơn.');

  // Bấm 2 lần hoặc mạng chập chờn gửi lại: trả về đơn cũ, không trừ kho lần nữa.
  const existing = () => db.prepare('SELECT id, total, created_at FROM orders WHERE client_ref = ?')
    .bind(clientRef).first();
  const before = await existing();
  if (before) return before;

  const lines = body.items;
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 50) {
    throw new HttpError(400, 'Đơn hàng trống hoặc quá dài.');
  }
  const discount = num(body.discountPct, 0, 100, 'Giảm giá');
  if (![0, 10, 20].includes(discount)) throw new HttpError(400, 'Giảm giá không hợp lệ.');
  if (!['VietQR', 'Tiền mặt'].includes(body.method)) throw new HttpError(400, 'Cách thanh toán không hợp lệ.');

  const [menu, recipes, ingredients] = (await db.batch([
    db.prepare('SELECT * FROM menu_items'),
    db.prepare('SELECT * FROM recipes'),
    db.prepare('SELECT * FROM ingredients'),
  ])).map((r) => r.results);

  let subtotal = 0;
  let cost = 0;
  const summary = [];
  const used = new Map();
  for (const line of lines) {
    const dish = menu.find((m) => m.id === line?.dishId);
    if (!dish) throw new HttpError(400, 'Món không còn trong menu.');
    if (!Object.hasOwn(SIZES, line.size) || !Object.hasOwn(TOPPINGS, line.topping)) {
      throw new HttpError(400, 'Size hoặc topping không hợp lệ.');
    }
    const qty = num(line.qty, 1, 100, 'Số lượng');
    if (!Number.isInteger(qty)) throw new HttpError(400, 'Số lượng không hợp lệ.');
    subtotal += (dish.price + SIZES[line.size] + TOPPINGS[line.topping]) * qty;
    summary.push(`${qty}x ${dish.name}`);
    for (const r of recipes.filter((x) => x.menu_item_id === dish.id)) {
      const ing = ingredients.find((i) => i.id === r.ingredient_id);
      cost += ing.cost_per_unit * r.qty * qty;
      used.set(ing.id, (used.get(ing.id) ?? 0) + r.qty * qty);
    }
  }
  for (const [id, amount] of used) {
    const ing = ingredients.find((i) => i.id === id);
    if (ing.stock < amount) throw new HttpError(409, `Kho không đủ ${ing.name}.`);
  }

  const total = Math.round(subtotal * (1 - discount / 100));
  try {
    // batch = một giao dịch: lỗi ở đâu (vd kho âm) thì huỷ toàn bộ đơn.
    await db.batch([
      db.prepare(
        `INSERT INTO orders (client_ref, created_at, table_name, items, discount_pct, total, cost, method, user_id)
         VALUES (?,?,?,?,?,?,?,?,?)`)
        .bind(clientRef, Date.now(), str(body.table, 30) || 'Mang về', summary.join(', '),
          discount, total, cost, body.method, user.id),
      ...[...used].map(([id, amount]) =>
        db.prepare('UPDATE ingredients SET stock = stock - ? WHERE id = ?').bind(amount, id)),
    ]);
  } catch (e) {
    const saved = await existing();
    if (saved) return saved;
    if (String(e).includes('CHECK constraint')) throw new HttpError(409, 'Kho vừa hết nguyên liệu, hãy kiểm tra lại.');
    throw e;
  }
  return existing();
}
