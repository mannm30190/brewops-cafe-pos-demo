// Kiểm tra API đầu-cuối trên máy chủ chạy thử. Cần database TRỐNG.
// Cách chạy: xem HUONG-DAN.md, mục "Cho người làm kỹ thuật".
import test from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const KEY = process.env.SETUP_KEY ?? 'local-test-setup-key';
const SHOP = { lat: 11.5643, lng: 108.9886 };

function client() {
  let cookie = '';
  return async (path, body, headers = {}) => {
    const res = await fetch(BASE + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
}

const owner = client();
const staffA = client();
const staffB = client();
const punchBody = (pin, extra = {}) => ({ pin, confirmed: true, deviceId: 'DEV-AAAAAA111111', ...SHOP, accuracy: 10, ...extra });

test('thiết lập lần đầu', async () => {
  assert.equal((await owner('/api/state')).data.needsSetup, true);
  const form = { setupKey: KEY, name: 'Chủ', email: 'chu@example.com', phone: '0900000001', password: 'matkhau1' };
  assert.equal((await owner('/api/setup', { ...form, setupKey: 'sai-ma-sai-ma' })).status, 403);
  assert.equal((await owner('/api/setup', { ...form, password: '1234567' })).status, 400);
  assert.equal((await owner('/api/setup', form)).status, 200);
  assert.equal((await owner('/api/setup', form)).status, 409);
});

test('đăng nhập bằng email hoặc SĐT', async () => {
  assert.equal((await owner('/api/login', { mode: 'email', identifier: 'chu@example.com', password: 'sai12345' })).status, 401);
  assert.equal((await owner('/api/login', { mode: 'phone', identifier: '0900000001', password: 'matkhau1' })).status, 200);
  const s = (await owner('/api/state')).data;
  assert.equal(s.menu.length, 7);
  assert.equal(s.ingredients.length, 8);
  assert.match(s.counterPin, /^\d{4}$/);
});

test('tạo nhân viên và phân quyền', async () => {
  for (const [email, c] of [['a@example.com', staffA], ['b@example.com', staffB]]) {
    assert.equal((await owner('/api/staff', { name: email, email, password: 'nhanvien', rate: 30000 })).status, 200);
    assert.equal((await c('/api/login', { mode: 'email', identifier: email, password: 'nhanvien' })).status, 200);
  }
  assert.equal((await owner('/api/staff', { name: 'x', email: 'a@example.com', password: 'nhanvien', rate: 1 })).status, 409);
  const s = (await staffA('/api/state')).data;
  for (const secret of ['counterPin', 'staff', 'orders', 'ingredients', 'menu']) assert.equal(s[secret], undefined);
  assert.equal((await staffA('/api/pin', {})).status, 403);
  assert.equal((await staffA('/api/orders', {})).status, 403);
  assert.equal((await client()('/api/pin', {})).status, 401);
  assert.equal((await owner('/api/pin', {}, { Origin: 'https://evil.example' })).status, 403);
});

test('chấm công chống gian lận', async () => {
  let pin = (await owner('/api/state')).data.counterPin;
  assert.equal((await staffA('/api/punch', punchBody(pin))).status, 409); // chưa cài vị trí quán
  assert.equal((await owner('/api/shop', { ...SHOP, radius: 100 })).status, 200);
  assert.equal((await staffA('/api/punch', punchBody(pin, { lat: SHOP.lat + 0.01 }))).status, 403);
  assert.equal((await staffA('/api/punch', punchBody('0000'))).status, 403);
  assert.equal((await staffA('/api/punch', punchBody(pin, { confirmed: false }))).status, 400);
  assert.deepEqual((await staffA('/api/punch', punchBody(pin))).data, { action: 'in', flag: 'ok' });
  // Nhân viên B dùng chung điện thoại với A
  assert.equal((await staffB('/api/punch', punchBody(pin))).data.flag, 'fraud');
  assert.equal((await staffA('/api/punch', punchBody(pin))).data.action, 'out');
  const s = (await owner('/api/state')).data;
  assert.ok(s.today.fraud >= 3);
  assert.equal(s.staff.filter((x) => x.checkInAt).length, 1);
});

test('đoán PIN bị khoá', async () => {
  let last;
  for (let i = 0; i < 7; i++) last = await staffB('/api/punch', punchBody('0000'));
  assert.equal(last.status, 429);
});

test('bán hàng trừ kho, không trừ 2 lần, không bán âm kho', async () => {
  const stock = async (id) => (await owner('/api/state')).data.ingredients.find((i) => i.id === id).stock;
  const order = {
    clientRef: 'don-hang-0001', discountPct: 10, method: 'Tiền mặt', table: 'Bàn 01',
    items: [{ dishId: 'cf-sua-da', size: 'L', topping: 'Không', qty: 2, unitPrice: 1 }],
  };
  const first = await owner('/api/orders', order);
  assert.equal(first.data.total, 68400); // (32000+6000)*2 - 10%
  assert.equal((await owner('/api/orders', order)).data.id, first.data.id);
  assert.equal(await stock('coffee'), 1160);
  const boba = { ...order, clientRef: 'don-hang-0002', items: [{ dishId: 'sua-tuoi-tc', size: 'M', topping: 'Không', qty: 1 }] };
  assert.equal((await owner('/api/orders', boba)).status, 409);
  // 2 đơn cùng lúc, kho chỉ đủ 1 đơn croissant x12
  const big = (ref) => ({ ...order, clientRef: ref, items: [{ dishId: 'croissant', size: 'M', topping: 'Không', qty: 12 }] });
  const both = await Promise.all([owner('/api/orders', big('don-cung-luc-1')), owner('/api/orders', big('don-cung-luc-2'))]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await stock('croissant_dough'), 0);
});

test('nhập kho, sửa công thức, thêm món', async () => {
  assert.equal((await owner('/api/restock', { ingredientId: 'boba', amount: 600 })).status, 200);
  assert.equal((await owner('/api/restock', { ingredientId: 'boba', amount: -5 })).status, 400);
  assert.equal((await owner('/api/recipe', { dishId: 'americano', ingredientId: 'coffee', qty: 25 })).status, 200);
  const { data } = await owner('/api/menu', { name: '<img src=x onerror=alert(1)>', cat: "a'b", price: 45000 });
  const dish = (await owner('/api/state')).data.menu.find((m) => m.id === data.id);
  assert.equal(dish.recipe.length, 2);
});

test('đặt lại mật khẩu đăng xuất phiên cũ; khôi phục chủ quán', async () => {
  const s = (await owner('/api/state')).data;
  const a = s.staff.find((x) => x.email === 'a@example.com');
  assert.equal((await owner('/api/staff/password', { staffId: a.id, password: 'moi12345' })).status, 200);
  assert.equal((await staffA('/api/state')).data.user, null);
  assert.equal((await owner('/api/recover-owner', { setupKey: KEY, password: 'matkhau2' })).status, 200);
  assert.equal((await owner('/api/state')).data.user, null);
  assert.equal((await owner('/api/login', { mode: 'email', identifier: 'chu@example.com', password: 'matkhau2' })).status, 200);
  await owner('/api/logout', {});
  assert.equal((await owner('/api/state')).data.user, null);
});
