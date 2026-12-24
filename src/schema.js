// Cấu trúc database D1 (SQLite). Được tạo tự động ở bước "Thiết lập lần đầu".
// Mọi câu lệnh đều chạy lại được nhiều lần mà không mất dữ liệu.
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,

  `CREATE TABLE IF NOT EXISTS users (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     role TEXT NOT NULL CHECK (role IN ('owner','staff')),
     name TEXT NOT NULL,
     title TEXT NOT NULL DEFAULT '',
     email TEXT UNIQUE,
     phone TEXT UNIQUE,
     pass_hash TEXT NOT NULL,
     pass_salt TEXT NOT NULL,
     rate INTEGER NOT NULL DEFAULT 0,
     allowance INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL)`,
  // Chỉ được có đúng 1 chủ quán.
  `CREATE UNIQUE INDEX IF NOT EXISTS one_owner ON users(role) WHERE role = 'owner'`,

  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash TEXT PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id),
     expires_at INTEGER NOT NULL)`,

  // Đếm số lần nhập sai để khoá tạm (chống đoán mật khẩu / PIN).
  `CREATE TABLE IF NOT EXISTS attempts (key TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS attempts_key ON attempts(key, at)`,

  `CREATE TABLE IF NOT EXISTS shifts (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER NOT NULL REFERENCES users(id),
     check_in_at INTEGER NOT NULL,
     check_out_at INTEGER,
     hours REAL NOT NULL DEFAULT 0)`,
  // Mỗi nhân viên chỉ có tối đa 1 ca đang mở.
  `CREATE UNIQUE INDEX IF NOT EXISTS one_open_shift ON shifts(user_id) WHERE check_out_at IS NULL`,

  `CREATE TABLE IF NOT EXISTS attendance_logs (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER NOT NULL REFERENCES users(id),
     at INTEGER NOT NULL,
     action TEXT NOT NULL,
     device TEXT NOT NULL,
     gps TEXT NOT NULL,
     flag TEXT NOT NULL CHECK (flag IN ('ok','fraud')),
     note TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS logs_at ON attendance_logs(at)`,

  `CREATE TABLE IF NOT EXISTS ingredients (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     unit TEXT NOT NULL,
     stock REAL NOT NULL CHECK (stock >= 0),
     min REAL NOT NULL,
     cost_per_unit REAL NOT NULL)`,

  `CREATE TABLE IF NOT EXISTS menu_items (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     cat TEXT NOT NULL,
     price INTEGER NOT NULL,
     emoji TEXT NOT NULL)`,

  `CREATE TABLE IF NOT EXISTS recipes (
     menu_item_id TEXT NOT NULL REFERENCES menu_items(id),
     ingredient_id TEXT NOT NULL REFERENCES ingredients(id),
     qty REAL NOT NULL CHECK (qty > 0),
     PRIMARY KEY (menu_item_id, ingredient_id))`,

  `CREATE TABLE IF NOT EXISTS orders (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     client_ref TEXT NOT NULL UNIQUE,
     created_at INTEGER NOT NULL,
     table_name TEXT NOT NULL,
     items TEXT NOT NULL,
     discount_pct INTEGER NOT NULL,
     total INTEGER NOT NULL,
     cost REAL NOT NULL,
     method TEXT NOT NULL,
     user_id INTEGER NOT NULL REFERENCES users(id))`,
  `CREATE INDEX IF NOT EXISTS orders_at ON orders(created_at)`,
];

// Menu và kho MẪU (lấy từ bản demo). Không có đơn hàng hay nhân viên giả.
const INGREDIENTS = [
  ['coffee', 'Hạt Cà phê Arabica/Robusta', 'g', 1200, 500, 350],
  ['condensed_milk', 'Sữa đặc Ngôi Sao', 'ml', 850, 400, 45],
  ['fresh_milk', 'Sữa tươi thanh trùng', 'ml', 450, 600, 38],
  ['matcha', 'Bột Matcha Uji Nhật', 'g', 180, 100, 2200],
  ['peach_tea', 'Trà đen & Đào ngâm', 'ml', 1500, 500, 30],
  ['boba', 'Trân châu đen đường nâu', 'g', 0, 300, 85],
  ['cup', 'Ly nhựa PET 500ml + Nắp', 'cái', 140, 50, 1100],
  ['croissant_dough', 'Bánh Croissant bơ Pháp', 'cái', 12, 5, 14000],
];

const MENU = [
  ['cf-sua-da', 'Cà phê Sữa Đá', 'Cà phê', 32000, '🧋', { coffee: 20, condensed_milk: 35, cup: 1 }],
  ['bac-xiu', 'Bạc Xỉu Kem Sữa', 'Cà phê', 38000, '🥛', { coffee: 12, condensed_milk: 30, fresh_milk: 120, cup: 1 }],
  ['americano', 'Americano Đá', 'Cà phê', 35000, '☕', { coffee: 18, cup: 1 }],
  ['matcha-latte', 'Matcha Latte Nhật', 'Trà & Sữa', 48000, '🍵', { matcha: 6, fresh_milk: 160, condensed_milk: 15, cup: 1 }],
  ['tra-dao', 'Trà Đào Cam Sả', 'Trà & Sữa', 42000, '🍑', { peach_tea: 180, cup: 1 }],
  ['sua-tuoi-tc', 'Sữa Tươi Trân Châu', 'Trà & Sữa', 45000, '🧋', { fresh_milk: 180, boba: 50, cup: 1 }],
  ['croissant', 'Bánh Croissant Nóng', 'Bánh ngọt', 35000, '🥐', { croissant_dough: 1 }],
];

export function seedStatements(db) {
  const out = [];
  for (const row of INGREDIENTS) {
    out.push(db.prepare('INSERT OR IGNORE INTO ingredients VALUES (?,?,?,?,?,?)').bind(...row));
  }
  for (const [id, name, cat, price, emoji, recipe] of MENU) {
    out.push(db.prepare('INSERT OR IGNORE INTO menu_items VALUES (?,?,?,?,?)').bind(id, name, cat, price, emoji));
    for (const [ing, qty] of Object.entries(recipe)) {
      out.push(db.prepare('INSERT OR IGNORE INTO recipes VALUES (?,?,?)').bind(id, ing, qty));
    }
  }
  return out;
}
