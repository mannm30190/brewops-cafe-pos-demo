// --- MÃ THIẾT BỊ (phát hiện chấm công hộ) ---
function getDeviceId() {
  let id = localStorage.getItem('phuctea_device_id');
  if (!/^DEV-[A-Z0-9]{6,32}$/.test(id || '')) {
    id = 'DEV-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    localStorage.setItem('phuctea_device_id', id);
  }
  return id;
}

// --- TRẠNG THÁI: dữ liệu thật lấy từ máy chủ, chỉ giỏ hàng và giao diện nằm ở máy ---
const state = {
  user: null,
  loginMode: 'email',
  activeTab: 'dashboard',
  posCategory: 'Tất cả',
  posTable: 'Mang về',
  discountPct: 0,
  invFilter: 'all',
  selectedRecipeId: null,
  paymentMethod: 'VietQR',
  counterPin: '----',
  shop: null,
  clockOffset: 0,
  checkInAt: null,
  staff: [], inventory: [], menu: [], orders: [], auditLogs: [],
  today: { count: 0, total: 0, cost: 0, fraud: 0 },
  cart: [],
  orderRef: null,
  modalItem: null,
  modalSize: 'M',
  modalTopping: 'Không',
  modalNote: '100% Đường, 100% Đá',
  resetStaffId: null
};

async function api(path, body) {
  let res;
  try {
    res = await fetch(path, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
  } catch {
    throw new Error('Mất kết nối mạng. Kiểm tra Wifi/4G rồi thử lại.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/api/login') await refresh();
    throw new Error(data.error || 'Có lỗi xảy ra.');
  }
  return data;
}

// Bọc mọi thao tác: chặn bấm liên tục và hiện lỗi cho người dùng.
let busy = false;
async function run(fn) {
  if (busy) return;
  busy = true;
  try { await fn(); } catch (e) { showToast(e.message, '❌'); } finally { busy = false; }
}

async function refresh() {
  const d = await api('/api/state');
  state.needsSetup = !!d.needsSetup;
  state.user = d.user || null;
  if (state.user) {
    state.clockOffset = d.now - Date.now();
    if (state.user.role === 'staff') {
      state.checkInAt = d.checkInAt;
      state.auditLogs = d.logs;
    } else {
      Object.assign(state, {
        staff: d.staff, inventory: d.ingredients, menu: d.menu, orders: d.orders,
        auditLogs: d.logs, today: d.today, counterPin: d.counterPin, shop: d.shop
      });
      if (!state.menu.some(m => m.id === state.selectedRecipeId)) state.selectedRecipeId = state.menu[0]?.id;
    }
  }
  renderAppShell();
}

const TABS = [
  { id: 'dashboard', label: 'Tổng quan', icon: '📊' },
  { id: 'pos', label: 'POS Bán hàng', icon: '🧾' },
  { id: 'recipes', label: 'Công thức & Cost', icon: '🧪' },
  { id: 'inventory', label: 'Kho & Cảnh báo', icon: '📦' },
  { id: 'staff', label: 'Nhân sự & Lương', icon: '👥' }
];

// --- HELPERS ---
const vnd = (n) => Math.round(n).toLocaleString('vi-VN') + 'đ';
const getIng = (id) => state.inventory.find(i => i.id === id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num2 = (n) => Math.round(n * 1000) / 1000;
const TZ = 'Asia/Ho_Chi_Minh';
const fmtTime = (ms) => new Date(ms).toLocaleTimeString('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const fmtWhen = (ms) => `${fmtTime(ms)} ${new Date(ms).toLocaleDateString('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit' })}`;

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Trình duyệt không hỗ trợ GPS.'));
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => reject(new Error('Không lấy được GPS. Hãy bật định vị và cho phép trình duyệt dùng vị trí.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}

function showToast(msg, icon = '✅') {
  const t = document.getElementById('toast');
  document.getElementById('toast-icon').textContent = icon;
  document.getElementById('toast-msg').textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => t.classList.add('hidden'), 3200);
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function togglePassVis(id) {
  const el = document.getElementById(id);
  el.type = el.type === 'password' ? 'text' : 'password';
}

// --- AUTHENTICATION ---
function setLoginMode(mode) {
  state.loginMode = mode;
  const emailBtn = document.getElementById('login-mode-email');
  const phoneBtn = document.getElementById('login-mode-phone');
  const label = document.getElementById('login-id-label');
  const input = document.getElementById('login-id-input');

  if (mode === 'email') {
    emailBtn.className = 'py-2 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm';
    phoneBtn.className = 'py-2 rounded-lg text-xs font-bold text-[var(--muted-foreground)]';
    label.textContent = 'Email đăng nhập';
    input.placeholder = 'VD: chuquan@example.com';
  } else {
    phoneBtn.className = 'py-2 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm';
    emailBtn.className = 'py-2 rounded-lg text-xs font-bold text-[var(--muted-foreground)]';
    label.textContent = 'Số điện thoại đăng nhập';
    input.placeholder = 'VD: 0901234567';
  }
  document.getElementById('login-error').classList.add('hidden');
}

function handleSetup(e) {
  e.preventDefault();
  const v = (id) => document.getElementById(id).value;
  run(async () => {
    await api('/api/setup', { setupKey: v('su-key'), name: v('su-name'), email: v('su-email'), phone: v('su-phone'), password: v('su-pass') });
    e.target.reset();
    showToast('Đã tạo tài khoản. Hãy đăng nhập!', '🎉');
    await refresh();
  });
}

function handleLogin(e) {
  e.preventDefault();
  const identifier = document.getElementById('login-id-input').value.trim();
  const password = document.getElementById('login-pass-input').value;
  const errEl = document.getElementById('login-error');
  errEl.classList.add('hidden');
  run(async () => {
    try {
      await api('/api/login', { mode: state.loginMode, identifier, password });
    } catch (err) {
      errEl.textContent = '❌ ' + err.message;
      errEl.classList.remove('hidden');
      return;
    }
    document.getElementById('login-pass-input').value = '';
    await refresh();
    showToast(`Xin chào ${state.user.name}!`, state.user.role === 'owner' ? '👑' : '🧑‍🍳');
  });
}

function logout() {
  run(async () => {
    await api('/api/logout', {});
    state.cart = [];
    state.discountPct = 0;
    state.activeTab = 'dashboard';
    document.querySelectorAll('input[type=password]').forEach(i => i.value = '');
    ['receipt-modal', 'mobile-cart-modal', 'drink-modal'].forEach(closeModal);
    await refresh();
    switchTabVisibility('dashboard');
    showToast('Đã đăng xuất an toàn', '👋');
  });
}

// --- FORGOT PASSWORD ---
function openForgotModal() {
  setForgotRole('owner');
  document.getElementById('forgot-modal').classList.remove('hidden');
}

function setForgotRole(role) {
  const oBtn = document.getElementById('fg-role-owner');
  const sBtn = document.getElementById('fg-role-staff');
  if (role === 'owner') {
    oBtn.className = 'py-2 rounded-xl text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent';
    sBtn.className = 'py-2 rounded-xl text-xs font-bold border border-[var(--border)]';
    document.getElementById('fg-owner-flow').classList.remove('hidden');
    document.getElementById('fg-staff-notice').classList.add('hidden');
  } else {
    sBtn.className = 'py-2 rounded-xl text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent';
    oBtn.className = 'py-2 rounded-xl text-xs font-bold border border-[var(--border)]';
    document.getElementById('fg-owner-flow').classList.add('hidden');
    document.getElementById('fg-staff-notice').classList.remove('hidden');
  }
}

function confirmOwnerReset() {
  const setupKey = document.getElementById('fg-key').value;
  const password = document.getElementById('fg-new-pass').value;
  run(async () => {
    await api('/api/recover-owner', { setupKey, password });
    document.getElementById('fg-key').value = '';
    document.getElementById('fg-new-pass').value = '';
    closeModal('forgot-modal');
    showToast('Đã đổi mật khẩu Chủ quán!', '🎉');
  });
}

// --- APP SHELL ROUTING ---
function renderAppShell() {
  const authEl = document.getElementById('auth-screen');
  const staffEl = document.getElementById('staff-portal');
  const ownerEl = document.getElementById('owner-portal');

  const setupEl = document.getElementById('setup-screen');
  [authEl, setupEl, staffEl, ownerEl].forEach(el => el.classList.add('hidden'));

  if (state.needsSetup) {
    setupEl.classList.remove('hidden');
  } else if (!state.user) {
    authEl.classList.remove('hidden');
    setLoginMode(state.loginMode);
  } else if (state.user.role === 'staff') {
    staffEl.classList.remove('hidden');
    renderStaffPortal();
  } else {
    ownerEl.classList.remove('hidden');
    document.getElementById('owner-name-rail').textContent = state.user.name;
    renderAllOwner();
  }
}

// --- STAFF PORTAL (ATTENDANCE ONLY + ANTI-FRAUD) ---
function renderStaffPortal() {
  const s = state.user;
  document.getElementById('sp-user-name').textContent = s.name;
  document.getElementById('sp-user-role').textContent = `${s.title} • Chỉ có quyền Chấm công`;
  document.getElementById('sp-device-badge').textContent = `Thiết bị: ${getDeviceId()}`;

  const badge = document.getElementById('sp-shift-status');
  const btn = document.getElementById('sp-action-btn');
  if (state.checkInAt) {
    badge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[var(--success)]/15 text-[var(--success)]';
    badge.textContent = `● Đang trong ca (từ ${fmtWhen(state.checkInAt)})`;
    btn.textContent = 'Check-out Kết thúc ca';
    btn.className = 'w-full py-3.5 rounded-xl bg-[var(--error)] text-white font-bold text-sm shadow-sm';
  } else {
    badge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[var(--muted-foreground)]/15 text-[var(--muted-foreground)]';
    badge.textContent = '○ Chưa vào ca';
    btn.textContent = 'Check-in Bắt đầu ca';
    btn.className = 'w-full py-3.5 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] font-bold text-sm shadow-sm';
  }

  document.getElementById('sp-history-list').innerHTML = state.auditLogs.length === 0
    ? `<div class="text-[var(--muted-foreground)]">Chưa có lịch sử chấm công.</div>`
    : state.auditLogs.map(l => `
        <div class="p-2.5 rounded-xl bg-[var(--background)] border border-[var(--border)] flex items-center justify-between gap-2">
          <div>
            <div class="font-bold">${esc(l.action)} lúc ${fmtWhen(l.at)}</div>
            <div class="text-[var(--muted-foreground)]">${esc(l.gps)} • ${esc(l.device)}</div>
          </div>
          <span class="px-2 py-0.5 rounded-full font-semibold ${l.flag === 'ok' ? 'bg-[var(--success)]/15 text-[var(--success)]' : 'bg-[var(--error)]/15 text-[var(--error)]'}">
            ${l.flag === 'ok' ? 'Hợp lệ' : 'Cảnh báo'}
          </span>
        </div>
      `).join('');
}

function staffPunch() {
  const pin = document.getElementById('sp-pin-input').value.trim();
  const confirmed = document.getElementById('sp-selfie-check').checked;
  if (!pin) return showToast('Hãy nhập mã PIN quầy.', '⚠️');
  if (!confirmed) return showToast('Hãy tick xác nhận đang có mặt tại quán!', '⚠️');
  run(async () => {
    const gpsEl = document.getElementById('sp-gps-status');
    gpsEl.textContent = '⏳ Đang lấy vị trí...';
    try {
      const pos = await getPosition();
      const r = await api('/api/punch', { pin, confirmed, deviceId: getDeviceId(), ...pos });
      document.getElementById('sp-pin-input').value = '';
      document.getElementById('sp-selfie-check').checked = false;
      const msg = r.action === 'in' ? 'Check-in thành công!' : `Check-out thành công (+${r.hours}h công)!`;
      showToast(r.flag === 'ok' ? msg : 'Đã ghi nhận nhưng có cảnh báo, chủ quán sẽ xem lại.', r.flag === 'ok' ? '✅' : '⚠️');
    } finally {
      gpsEl.textContent = '📍 Điện thoại sẽ hỏi quyền vị trí khi bạn bấm nút bên dưới.';
      await refresh();
    }
  });
}

// --- OWNER: MENU, COSTING, STOCK HELPERS ---
function calcDishCost(dish) {
  return dish.recipe.reduce((sum, r) => {
    const ing = getIng(r.ingId);
    return sum + (ing ? ing.costPerUnit * r.qty : 0);
  }, 0);
}

function getCartUsedQty(ingId) {
  let used = 0;
  for (const c of state.cart) {
    const dish = state.menu.find(m => m.id === c.dishId);
    if (!dish) continue;
    const r = dish.recipe.find(x => x.ingId === ingId);
    if (r) used += r.qty * c.qty;
  }
  return used;
}

function checkDishAvailable(dish, includeCart = true) {
  for (const r of dish.recipe) {
    const ing = getIng(r.ingId);
    const alreadyInCart = includeCart ? getCartUsedQty(r.ingId) : 0;
    if (!ing || (ing.stock - alreadyInCart) < r.qty) {
      return { ok: false, missing: ing ? ing.name : 'Nguyên liệu' };
    }
  }
  return { ok: true };
}

function getLowStockItems() {
  return state.inventory.filter(i => i.stock <= i.min);
}

// --- OWNER NAVIGATION ---
function switchTabVisibility(tabId) {
  state.activeTab = tabId;
  TABS.forEach(t => {
    const sec = document.getElementById('tab-' + t.id);
    if (sec) sec.classList.toggle('hidden', t.id !== tabId);
  });
  const current = TABS.find(t => t.id === tabId);
  document.getElementById('mobile-header-title').textContent = current ? current.label : 'PhucTea';
}

function switchTab(tabId) {
  switchTabVisibility(tabId);
  renderAllOwner();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  run(refresh);
}

function renderNav() {
  const lowCount = getLowStockItems().length;
  const fraudCount = state.today.fraud;
  const mobilePill = document.getElementById('mobile-alert-pill');
  if (lowCount > 0) {
    mobilePill.classList.remove('hidden');
    document.getElementById('mobile-alert-count').textContent = lowCount;
  } else {
    mobilePill.classList.add('hidden');
  }

  document.getElementById('desktop-nav').innerHTML = TABS.map(t => {
    const active = state.activeTab === t.id;
    let badge = '';
    if (t.id === 'inventory' && lowCount > 0) badge = `<span class="ml-auto px-1.5 py-0.5 rounded-full bg-[var(--error)]/15 text-[var(--error)] text-xs font-bold">${lowCount}</span>`;
    if (t.id === 'staff' && fraudCount > 0) badge = `<span class="ml-auto px-1.5 py-0.5 rounded-full bg-[var(--warning)]/20 text-[var(--warning)] text-xs font-bold">${fraudCount}</span>`;
    return `
      <button onclick="switchTab('${t.id}')" class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${active ? 'bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm' : 'text-[var(--muted-foreground)] hover:bg-[var(--card)] hover:text-[var(--foreground)]'}">
        <span>${t.icon}</span>
        <span class="truncate">${t.label}</span>
        ${badge}
      </button>
    `;
  }).join('');

  document.getElementById('mobile-nav').innerHTML = TABS.map(t => {
    const active = state.activeTab === t.id;
    const dot = (t.id === 'inventory' && lowCount > 0) ? `<span class="absolute top-1 right-2 w-2 h-2 rounded-full bg-[var(--error)]"></span>` : '';
    return `
      <button onclick="switchTab('${t.id}')" class="relative flex flex-col items-center justify-center py-1 px-2 rounded-xl min-w-0 flex-1 ${active ? 'text-[var(--primary)] font-bold' : 'text-[var(--muted-foreground)]'}">
        ${dot}
        <span class="text-lg leading-none">${t.icon}</span>
        <span class="text-xs mt-1 truncate max-w-full">${t.label.split(' ')[0]}</span>
      </button>
    `;
  }).join('');
}

// --- TAB 1: DASHBOARD ---
function renderDashboard() {
  const totalRev = state.today.total;
  const totalCost = state.today.cost;
  const grossProfit = totalRev - totalCost;
  const margin = totalRev > 0 ? Math.round((grossProfit / totalRev) * 100) : 0;
  const lowItems = getLowStockItems();
  const fraudCount = state.today.fraud;

  document.getElementById('dashboard-kpis').innerHTML = `
    <div class="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 space-y-1">
      <div class="text-xs text-[var(--muted-foreground)]">Doanh thu hôm nay</div>
      <div class="text-xl md:text-2xl font-bold tabular-nums">${vnd(totalRev)}</div>
      <div class="text-xs text-[var(--success)] font-medium">${state.today.count} đơn hoàn thành</div>
    </div>
    <div class="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 space-y-1">
      <div class="text-xs text-[var(--muted-foreground)]">Lãi gộp (sau Giá Cost)</div>
      <div class="text-xl md:text-2xl font-bold tabular-nums text-[var(--success)]">${vnd(grossProfit)}</div>
      <div class="text-xs text-[var(--muted-foreground)]">Biên lãi TB: <strong class="text-[var(--foreground)]">${margin}%</strong></div>
    </div>
    <div class="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 space-y-1">
      <div class="text-xs text-[var(--muted-foreground)]">Cảnh báo kho</div>
      <div class="text-xl md:text-2xl font-bold tabular-nums ${lowItems.length > 0 ? 'text-[var(--error)]' : 'text-[var(--success)]'}">${lowItems.length} món</div>
      <div class="text-xs text-[var(--muted-foreground)]">${lowItems.length > 0 ? 'Cần nhập thêm nguyên liệu' : 'Kho đang ổn định'}</div>
    </div>
    <div class="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 space-y-1">
      <div class="text-xs text-[var(--muted-foreground)]">An ninh chấm công</div>
      <div class="text-xl md:text-2xl font-bold tabular-nums ${fraudCount > 0 ? 'text-[var(--error)]' : 'text-[var(--success)]'}">${fraudCount} cảnh báo</div>
      <div class="text-xs text-[var(--muted-foreground)]">${state.staff.filter(s => s.checkInAt).length}/${state.staff.length} NV đang trực</div>
    </div>
  `;

  const alertsEl = document.getElementById('dashboard-alerts');
  alertsEl.innerHTML = lowItems.length === 0
    ? `<div class="p-3 rounded-xl bg-[var(--success)]/10 text-[var(--success)] text-xs font-medium">✅ Tất cả nguyên liệu đều trên ngưỡng an toàn.</div>`
    : lowItems.map(i => `
        <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--error)]/10 border border-[var(--error)]/20">
          <div class="min-w-0">
            <div class="text-xs font-bold text-[var(--error)] truncate">${i.stock <= 0 ? '🔴 HẾT HÀNG:' : '🟠 SẮP HẾT:'} ${esc(i.name)}</div>
            <div class="text-xs text-[var(--muted-foreground)] tabular-nums">Còn ${num2(i.stock)}${esc(i.unit)} (Ngưỡng tối thiểu: ${i.min}${esc(i.unit)})</div>
          </div>
          <button onclick="quickRestock('${i.id}')" class="shrink-0 px-2.5 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] text-xs font-semibold">+ Nhập nhanh</button>
        </div>
      `).join('');

  document.getElementById('dashboard-staff').innerHTML = state.staff.map(s => `
    <div class="flex items-center justify-between p-2 rounded-xl bg-[var(--background)] border border-[var(--border)]">
      <div class="min-w-0">
        <div class="text-xs font-semibold truncate">${esc(s.name)}</div>
        <div class="text-xs text-[var(--muted-foreground)] truncate">${esc(s.title)}</div>
      </div>
      <span class="shrink-0 px-2 py-0.5 rounded-full text-xs font-medium ${s.checkInAt ? 'bg-[var(--success)]/15 text-[var(--success)]' : 'bg-[var(--muted-foreground)]/15 text-[var(--muted-foreground)]'}">
        ${s.checkInAt ? '● ' + fmtTime(s.checkInAt) : 'Nghỉ ca'}
      </span>
    </div>
  `).join('');

  document.getElementById('orders-count-label').textContent = `${state.today.count} đơn hôm nay`;
  document.getElementById('dashboard-orders').innerHTML = state.orders.map(o => `
    <div class="py-2.5 flex items-center justify-between gap-3">
      <div class="min-w-0">
        <div class="text-xs font-bold flex items-center gap-2">
          <span>#ORD-${o.id}</span>
          <span class="text-[var(--muted-foreground)] font-normal">• ${esc(o.tableName)} • ${fmtTime(o.at)} • ${esc(o.method)}</span>
        </div>
        <div class="text-xs text-[var(--muted-foreground)] truncate mt-0.5">${esc(o.items)}</div>
      </div>
      <div class="text-right shrink-0 tabular-nums">
        <div class="text-xs font-bold">${vnd(o.total)}</div>
        <div class="text-xs text-[var(--success)]">Cost: ${vnd(o.cost)}</div>
      </div>
    </div>
  `).join('');
}

// --- TAB 2: POS ---
function setCategory(i) {
  state.posCategory = ['Tất cả', ...new Set(state.menu.map(m => m.cat))][i];
  renderPOS();
}

function warnMissing(dishId) {
  const avail = checkDishAvailable(state.menu.find(m => m.id === dishId), true);
  showToast(`Kho không đủ ${avail.missing || 'nguyên liệu'} cho món này!`, '⚠️');
}

function renderPOS() {
  const cats = ['Tất cả', ...new Set(state.menu.map(m => m.cat))];
  document.getElementById('pos-categories').innerHTML = cats.map((c, i) => {
    const active = state.posCategory === c;
    return `<button onclick="setCategory(${i})" class="px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition ${active ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'bg-[var(--card)] border-[var(--border)] text-[var(--muted-foreground)]'}">${esc(c)}</button>`;
  }).join('');

  const q = (document.getElementById('pos-search').value || '').toLowerCase();
  const filtered = state.menu.filter(m =>
    (state.posCategory === 'Tất cả' || m.cat === state.posCategory) &&
    m.name.toLowerCase().includes(q)
  );

  document.getElementById('pos-menu-grid').innerHTML = filtered.map(m => {
    const avail = checkDishAvailable(m, true);
    const cost = calcDishCost(m);
    return `
      <button onclick="${avail.ok ? `openDrinkModal('${m.id}')` : `warnMissing('${m.id}')`}" class="text-left bg-[var(--card)] border border-[var(--border)] rounded-2xl p-3.5 flex flex-col justify-between gap-2 transition ${avail.ok ? 'hover:border-[var(--primary)] active:scale-[0.98]' : 'opacity-55 cursor-not-allowed'}">
        <div class="flex items-start justify-between gap-2">
          <span class="text-2xl">${esc(m.emoji)}</span>
          ${!avail.ok ? `<span class="px-2 py-0.5 rounded-full bg-[var(--error)]/15 text-[var(--error)] text-xs font-bold">Hết NL</span>` : `<span class="text-xs text-[var(--muted-foreground)] tabular-nums">Cost ${vnd(cost)}</span>`}
        </div>
        <div>
          <div class="text-sm font-bold leading-snug">${esc(m.name)}</div>
          <div class="text-sm font-bold text-[var(--primary)] mt-1 tabular-nums">${vnd(m.price)}</div>
        </div>
      </button>
    `;
  }).join('');

  renderCart();
}

function getModalUnitPrice() {
  if (!state.modalItem) return 0;
  let extra = 0;
  if (state.modalSize === 'S') extra -= 4000;
  if (state.modalSize === 'L') extra += 6000;
  if (state.modalTopping === 'Kem Cheese (+8k)') extra += 8000;
  if (state.modalTopping === 'Thạch Đào (+5k)') extra += 5000;
  return state.modalItem.price + extra;
}

function openDrinkModal(dishId) {
  const dish = state.menu.find(m => m.id === dishId);
  if (!dish) return;
  state.modalItem = dish;
  state.modalSize = 'M';
  state.modalTopping = 'Không';
  state.modalNote = '100% Đường, 100% Đá';
  document.getElementById('modal-drink-name').textContent = `${dish.emoji} ${dish.name}`;
  renderModalOptions();
  document.getElementById('drink-modal').classList.remove('hidden');
}

function renderModalOptions() {
  document.getElementById('modal-drink-price').textContent = vnd(getModalUnitPrice());
  const sizes = [
    { k: 'S', label: 'Size S (-4k)' },
    { k: 'M', label: 'Size M (+0đ)' },
    { k: 'L', label: 'Size L (+6k)' }
  ];
  const toppings = ['Không', 'Kem Cheese (+8k)', 'Thạch Đào (+5k)'];
  const notes = ['100% Đường, 100% Đá', '70% Đường, Ít đá', '50% Đường, Ít đá', 'Nóng / Không đá'];

  document.getElementById('modal-sizes').innerHTML = sizes.map(s => `
    <button onclick="state.modalSize='${s.k}';renderModalOptions()" class="py-2 px-2 rounded-xl text-xs font-semibold border ${state.modalSize === s.k ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'border-[var(--border)]'}">${s.label}</button>
  `).join('');
  document.getElementById('modal-toppings').innerHTML = toppings.map(t => `
    <button onclick="state.modalTopping='${t}';renderModalOptions()" class="py-2 px-2 rounded-xl text-xs font-medium border ${state.modalTopping === t ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'border-[var(--border)]'}">${t}</button>
  `).join('');
  document.getElementById('modal-notes').innerHTML = notes.map(n => `
    <button onclick="state.modalNote='${n}';renderModalOptions()" class="py-2 px-2.5 rounded-xl text-xs font-medium border ${state.modalNote === n ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'border-[var(--border)]'}">${n}</button>
  `).join('');
}

function confirmAddToCart() {
  const d = state.modalItem;
  if (!d) return;
  const avail = checkDishAvailable(d, true);
  if (!avail.ok) {
    showToast(`Kho không đủ ${avail.missing}!`, '⚠️');
    return;
  }
  const unitPrice = getModalUnitPrice();
  const topLabel = state.modalTopping === 'Không' ? '' : `, ${state.modalTopping}`;
  const key = `${d.id}|${state.modalSize}|${state.modalTopping}|${state.modalNote}`;
  const existing = state.cart.find(c => c.key === key);
  if (existing) {
    existing.qty += 1;
  } else {
    state.cart.push({
      key, dishId: d.id, name: d.name, emoji: d.emoji,
      size: state.modalSize, topping: state.modalTopping, note: state.modalNote + topLabel,
      unitPrice, qty: 1
    });
  }
  closeModal('drink-modal');
  renderPOS();
  showToast(`Đã thêm ${d.name}`, '🛒');
}

function updateCartQty(idx, delta) {
  const c = state.cart[idx];
  if (!c) return;
  if (delta > 0) {
    const dish = state.menu.find(m => m.id === c.dishId);
    const avail = checkDishAvailable(dish, true);
    if (!avail.ok) {
      showToast(`Không thể thêm: kho hết ${avail.missing}!`, '⚠️');
      return;
    }
  }
  c.qty += delta;
  if (c.qty <= 0) state.cart.splice(idx, 1);
  renderPOS();
}

function clearCart() {
  state.cart = [];
  state.discountPct = 0;
  renderPOS();
}

function renderCart() {
  const totalItems = state.cart.reduce((s, c) => s + c.qty, 0);
  const subTotal = state.cart.reduce((s, c) => s + c.unitPrice * c.qty, 0);
  const totalPrice = Math.round(subTotal * (1 - state.discountPct / 100));

  const itemsHtml = state.cart.length === 0
    ? `<div class="py-8 text-center text-xs text-[var(--muted-foreground)]">Chưa có món nào. Chọn món bên menu để lên đơn!</div>`
    : state.cart.map((c, idx) => `
        <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--background)] border border-[var(--border)]">
          <div class="min-w-0">
            <div class="text-xs font-bold truncate">${esc(c.emoji)} ${esc(c.name)} (${c.size})</div>
            <div class="text-xs text-[var(--muted-foreground)] truncate">${esc(c.note)}</div>
            <div class="text-xs font-semibold text-[var(--primary)] mt-0.5 tabular-nums">${vnd(c.unitPrice * c.qty)}</div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button onclick="updateCartQty(${idx}, -1)" class="w-7 h-7 rounded-lg border border-[var(--border)] font-bold text-xs">-</button>
            <span class="w-5 text-center text-xs font-bold tabular-nums">${c.qty}</span>
            <button onclick="updateCartQty(${idx}, 1)" class="w-7 h-7 rounded-lg border border-[var(--border)] font-bold text-xs">+</button>
          </div>
        </div>
      `).join('');

  const footerHtml = `
    <div class="flex items-center justify-between text-xs">
      <span class="text-[var(--muted-foreground)]">Giảm giá:</span>
      <div class="flex gap-1">
        ${[0, 10, 20].map(p => `<button onclick="state.discountPct=${p};renderCart()" class="px-2 py-1 rounded-lg border font-medium ${state.discountPct === p ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'border-[var(--border)]'}">${p === 0 ? 'Không' : `-${p}%`}</button>`).join('')}
      </div>
    </div>
    <div class="flex items-center justify-between text-xs">
      <span class="text-[var(--muted-foreground)]">Thanh toán:</span>
      <div class="flex gap-1.5">
        ${['VietQR', 'Tiền mặt'].map(m => `<button onclick="state.paymentMethod='${m}';renderCart()" class="px-2.5 py-1 rounded-lg border font-medium ${state.paymentMethod === m ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'border-[var(--border)]'}">${m}</button>`).join('')}
      </div>
    </div>
    <div class="flex items-center justify-between text-sm font-bold">
      <span>Tổng (${totalItems} món)</span>
      <span class="text-lg text-[var(--primary)] tabular-nums">${vnd(totalPrice)}</span>
    </div>
    <button onclick="checkoutOrder()" ${totalItems === 0 ? 'disabled' : ''} class="w-full py-3 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] font-bold text-sm shadow-sm disabled:opacity-40">
      Thanh toán & Xuất Bill
    </button>
  `;

  document.getElementById('desktop-cart-items').innerHTML = itemsHtml;
  document.getElementById('desktop-cart-footer').innerHTML = footerHtml;
  document.getElementById('mobile-cart-items').innerHTML = itemsHtml;
  document.getElementById('mobile-cart-footer').innerHTML = footerHtml;

  const mobileBar = document.getElementById('mobile-cart-bar');
  if (state.activeTab === 'pos' && totalItems > 0) {
    mobileBar.classList.remove('hidden');
    document.getElementById('mobile-cart-summary').textContent = `🛒 ${totalItems} món • ${state.posTable}`;
    document.getElementById('mobile-cart-total').textContent = `${vnd(totalPrice)} →`;
  } else {
    mobileBar.classList.add('hidden');
  }
}

function openMobileCart() { document.getElementById('mobile-cart-modal').classList.remove('hidden'); }

function checkoutOrder() {
  if (state.cart.length === 0) return;
  // Cùng một giỏ thì giữ cùng mã đơn, để gửi lại không bị tính tiền 2 lần.
  const items = state.cart.map(c => ({ dishId: c.dishId, size: c.size, topping: c.topping, qty: c.qty }));
  const content = JSON.stringify([items, state.discountPct, state.posTable, state.paymentMethod]);
  if (state.orderRef?.content !== content) state.orderRef = { content, id: crypto.randomUUID() };
  run(async () => {
    const subTotal = state.cart.reduce((s, c) => s + c.unitPrice * c.qty, 0);
    const receiptLines = state.cart.map(c => ({ label: `${c.qty}x ${c.name} (${c.size})`, amount: c.unitPrice * c.qty }));
    const discount = state.discountPct;
    const order = await api('/api/orders', {
      clientRef: state.orderRef.id, items, discountPct: discount,
      table: state.posTable, method: state.paymentMethod
    });

    document.getElementById('rc-meta').textContent = `#ORD-${order.id} • ${state.posTable} • ${fmtWhen(order.created_at)} • ${state.paymentMethod}`;
    document.getElementById('rc-items').innerHTML = receiptLines.map(l => `
      <div class="flex justify-between"><span>${esc(l.label)}</span><span>${vnd(l.amount)}</span></div>
    `).join('');
    document.getElementById('rc-totals').innerHTML = `
      <div class="flex justify-between"><span>Tạm tính:</span><span>${vnd(subTotal)}</span></div>
      ${discount > 0 ? `<div class="flex justify-between"><span>Giảm giá (${discount}%):</span><span>-${vnd(subTotal - order.total)}</span></div>` : ''}
      <div class="flex justify-between text-sm font-bold pt-1"><span>TỔNG CỘNG:</span><span>${vnd(order.total)}</span></div>
    `;

    state.cart = [];
    state.discountPct = 0;
    state.orderRef = null;
    closeModal('mobile-cart-modal');
    renderCart();
    document.getElementById('receipt-modal').classList.remove('hidden');
    showToast(`Đã thanh toán ${vnd(order.total)} & trừ kho!`, '🎉');
    await refresh();
  });
}

// --- TAB 3: RECIPES & COST ---
function renderRecipes() {
  document.getElementById('recipe-dish-list').innerHTML = state.menu.map(m => {
    const active = state.selectedRecipeId === m.id;
    const cost = calcDishCost(m);
    const margin = Math.round(((m.price - cost) / m.price) * 100);
    return `
      <button onclick="state.selectedRecipeId='${m.id}';renderRecipes()" class="w-full text-left p-3 rounded-xl flex items-center justify-between gap-2 transition ${active ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'hover:bg-[var(--background)]'}">
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="text-lg">${esc(m.emoji)}</span>
          <div class="min-w-0">
            <div class="text-xs font-bold truncate">${esc(m.name)}</div>
            <div class="text-xs ${active ? 'opacity-80' : 'text-[var(--muted-foreground)]'} tabular-nums">Bán: ${vnd(m.price)}</div>
          </div>
        </div>
        <span class="shrink-0 text-xs font-bold tabular-nums px-2 py-0.5 rounded-full ${active ? 'bg-white/20' : 'bg-[var(--success)]/15 text-[var(--success)]'}">Lãi ${margin}%</span>
      </button>
    `;
  }).join('');

  const dish = state.menu.find(m => m.id === state.selectedRecipeId) || state.menu[0];
  if (!dish) return;
  const totalCost = calcDishCost(dish);
  const profit = dish.price - totalCost;
  const margin = Math.round((profit / dish.price) * 100);

  document.getElementById('recipe-detail-panel').innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
      <div class="flex items-center gap-3">
        <span class="text-3xl">${esc(dish.emoji)}</span>
        <div>
          <h2 class="text-base font-bold">${esc(dish.name)}</h2>
          <p class="text-xs text-[var(--muted-foreground)]">Danh mục: ${esc(dish.cat)}</p>
        </div>
      </div>
      <div class="flex gap-3 text-right tabular-nums">
        <div><div class="text-xs text-[var(--muted-foreground)]">Giá Cost</div><div class="text-sm font-bold text-[var(--warning)]">${vnd(totalCost)}</div></div>
        <div><div class="text-xs text-[var(--muted-foreground)]">Giá bán</div><div class="text-sm font-bold">${vnd(dish.price)}</div></div>
        <div><div class="text-xs text-[var(--muted-foreground)]">Biên lãi</div><div class="text-sm font-bold text-[var(--success)]">${margin}% (${vnd(profit)})</div></div>
      </div>
    </div>
    <div class="space-y-2.5">
      <div class="text-xs font-semibold text-[var(--muted-foreground)]">Định lượng nguyên liệu (bấm +/- để thử thay đổi giá Cost):</div>
      ${dish.recipe.map((r, idx) => {
        const ing = getIng(r.ingId);
        const lineCost = ing ? ing.costPerUnit * r.qty : 0;
        return `
          <div class="flex items-center justify-between gap-2 p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="min-w-0">
              <div class="text-xs font-bold truncate">${esc(ing.name)}</div>
              <div class="text-xs text-[var(--muted-foreground)] tabular-nums">${vnd(ing.costPerUnit)} / ${esc(ing.unit)}</div>
            </div>
            <div class="flex items-center gap-2 shrink-0 tabular-nums">
              <button onclick="adjustRecipeQty('${dish.id}', ${idx}, -1)" class="w-7 h-7 rounded-lg border border-[var(--border)] text-xs font-bold">-</button>
              <span class="text-xs font-bold w-14 text-center">${r.qty} ${esc(ing.unit)}</span>
              <button onclick="adjustRecipeQty('${dish.id}', ${idx}, 1)" class="w-7 h-7 rounded-lg border border-[var(--border)] text-xs font-bold">+</button>
              <span class="text-xs font-bold w-20 text-right">${vnd(lineCost)}</span>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function adjustRecipeQty(dishId, idx, delta) {
  const dish = state.menu.find(m => m.id === dishId);
  if (!dish) return;
  const step = dish.recipe[idx].qty >= 10 ? 5 : 1;
  const line = dish.recipe[idx];
  const qty = Math.max(1, line.qty + delta * step);
  run(async () => {
    await api('/api/recipe', { dishId, ingredientId: line.ingId, qty });
    line.qty = qty;
    renderRecipes();
    renderPOS();
  });
}

function openNewDishModal() { document.getElementById('new-dish-modal').classList.remove('hidden'); }
function submitNewDish() {
  const name = document.getElementById('nd-name').value.trim();
  const cat = document.getElementById('nd-cat').value.trim() || 'Cà phê';
  const price = parseInt(document.getElementById('nd-price').value, 10) || 40000;
  if (!name) { showToast('Vui lòng nhập tên món!', '⚠️'); return; }
  run(async () => {
    const { id } = await api('/api/menu', { name, cat, price });
    state.selectedRecipeId = id;
    closeModal('new-dish-modal');
    document.getElementById('nd-name').value = '';
    await refresh();
    showToast(`Đã thêm món "${name}"!`, '🎉');
  });
}

// --- TAB 4: INVENTORY ---
function setInvFilter(f) {
  state.invFilter = f;
  renderInventory();
}

function quickRestock(ingId) {
  const ing = getIng(ingId);
  if (!ing) return;
  const addAmount = ing.min >= 100 ? ing.min * 2 : 50;
  // Hỏi số thật để kho không bị lệch.
  const input = prompt(`Nhập thêm bao nhiêu ${ing.unit} "${ing.name}"?`, addAmount);
  if (input === null) return;
  const amount = Number(input.replace(',', '.'));
  if (!(amount > 0)) return showToast('Số lượng không hợp lệ.', '⚠️');
  run(async () => {
    await api('/api/restock', { ingredientId: ingId, amount });
    await refresh();
    showToast(`Đã nhập +${amount}${ing.unit} ${ing.name}`, '📦');
  });
}

function renderInventory() {
  document.getElementById('inv-filter-all').className = `px-3 py-1.5 rounded-xl text-xs font-semibold border ${state.invFilter === 'all' ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'border-[var(--border)]'}`;
  document.getElementById('inv-filter-low').className = `px-3 py-1.5 rounded-xl text-xs font-semibold border ${state.invFilter === 'low' ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-transparent' : 'border-[var(--border)]'}`;

  const items = state.invFilter === 'low' ? getLowStockItems() : state.inventory;
  document.getElementById('inventory-grid').innerHTML = items.length === 0
    ? `<div class="col-span-full p-6 text-center bg-[var(--card)] border border-[var(--border)] rounded-2xl text-sm text-[var(--muted-foreground)]">Không có nguyên liệu nào dưới ngưỡng cảnh báo.</div>`
    : items.map(i => {
        const isOut = i.stock <= 0;
        const isLow = i.stock <= i.min;
        const pct = Math.min(100, Math.round((i.stock / (i.min * 2.5)) * 100));
        const statusBadge = isOut
          ? `<span class="px-2 py-0.5 rounded-full bg-[var(--error)]/15 text-[var(--error)] text-xs font-bold">Hết hàng</span>`
          : isLow
            ? `<span class="px-2 py-0.5 rounded-full bg-[var(--warning)]/20 text-[var(--warning)] text-xs font-bold">Sắp hết</span>`
            : `<span class="px-2 py-0.5 rounded-full bg-[var(--success)]/15 text-[var(--success)] text-xs font-bold">Đủ dùng</span>`;
        const barColor = isOut ? 'bg-[var(--error)]' : isLow ? 'bg-[var(--warning)]' : 'bg-[var(--success)]';

        return `
          <div class="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="text-sm font-bold leading-snug">${esc(i.name)}</div>
              ${statusBadge}
            </div>
            <div class="space-y-1.5">
              <div class="flex justify-between text-xs tabular-nums">
                <span class="text-[var(--muted-foreground)]">Tồn kho: <strong class="text-[var(--foreground)]">${num2(i.stock)} ${esc(i.unit)}</strong></span>
                <span class="text-[var(--muted-foreground)]">Tối thiểu: ${i.min} ${esc(i.unit)}</span>
              </div>
              <div class="w-full h-2 rounded-full bg-[var(--background)] overflow-hidden">
                <div class="h-full ${barColor} transition-all" style="width:${pct}%"></div>
              </div>
            </div>
            <div class="flex items-center justify-between pt-1">
              <span class="text-xs text-[var(--muted-foreground)] tabular-nums">Giá nhập: ${vnd(i.costPerUnit)}/${esc(i.unit)}</span>
              <button onclick="quickRestock('${i.id}')" class="px-3 py-1.5 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs font-semibold hover:border-[var(--primary)]">
                + Nhập kho
              </button>
            </div>
          </div>
        `;
      }).join('');
}

// --- TAB 5: STAFF, PASSWORD RESET, ANTI-FRAUD & PAYROLL ---
function rotateCounterPin() {
  run(async () => {
    const { counterPin } = await api('/api/pin', {});
    state.counterPin = counterPin;
    renderStaffAdmin();
    showToast(`Đã đổi mã PIN quầy mới: ${counterPin}`, '🛡️');
  });
}

function saveShopLocation() {
  const radius = Number(document.getElementById('shop-radius').value);
  if (!confirm('Bạn đang đứng TẠI QUÁN chứ? Vị trí hiện tại sẽ được lưu làm vị trí quán.')) return;
  run(async () => {
    const pos = await getPosition();
    if (pos.accuracy > 100) throw new Error(`GPS đang sai số ${Math.round(pos.accuracy)}m. Ra gần cửa/bật Wifi rồi thử lại.`);
    await api('/api/shop', { lat: pos.lat, lng: pos.lng, radius });
    await refresh();
    showToast('Đã lưu vị trí quán.', '📍');
  });
}

function openResetStaffModal(staffId) {
  const s = state.staff.find(x => x.id === staffId);
  if (!s) return;
  state.resetStaffId = staffId;
  document.getElementById('rsm-staff-name').textContent = s.name;
  document.getElementById('rsm-new-pass').value = '';
  document.getElementById('reset-staff-modal').classList.remove('hidden');
}

function submitStaffPasswordReset() {
  const newPass = document.getElementById('rsm-new-pass').value.trim();
  if (newPass.length !== 8) {
    showToast('Mật khẩu phải có đúng 8 ký tự!', '⚠️');
    return;
  }
  const s = state.staff.find(x => x.id === state.resetStaffId);
  if (!s) return;
  run(async () => {
    await api('/api/staff/password', { staffId: s.id, password: newPass });
    closeModal('reset-staff-modal');
    showToast(`Đã đặt lại mật khẩu cho ${s.name}!`, '🔑');
  });
}

function openAddStaffModal() { document.getElementById('add-staff-modal').classList.remove('hidden'); }

function submitAddStaff() {
  const name = document.getElementById('as-name').value.trim();
  const role = document.getElementById('as-role').value.trim() || 'Nhân viên';
  const email = document.getElementById('as-email').value.trim();
  const phone = document.getElementById('as-phone').value.trim();
  const pass = document.getElementById('as-pass').value.trim();
  const rate = parseInt(document.getElementById('as-rate').value, 10) || 0;

  if (!name || (!email && !phone)) { showToast('Vui lòng nhập Tên và Email hoặc SĐT!', '⚠️'); return; }
  if (pass.length !== 8) { showToast('Mật khẩu nhân viên phải đúng 8 ký tự!', '⚠️'); return; }

  run(async () => {
    await api('/api/staff', { name, title: role, email, phone, password: pass, rate });
    ['as-name', 'as-role', 'as-email', 'as-phone', 'as-pass'].forEach(id => document.getElementById(id).value = '');
    closeModal('add-staff-modal');
    await refresh();
    showToast(`Đã tạo tài khoản cho ${name}!`, '🎉');
  });
}

function renderStaffAdmin() {
  document.getElementById('owner-pin-display').textContent = state.counterPin;
  document.getElementById('shop-status').textContent = state.shop
    ? `✅ Đã lưu. Cho phép chấm công trong ${state.shop.radius}m.`
    : '⚠️ CHƯA CÀI — nhân viên chưa chấm công được. Đứng tại quán rồi bấm nút bên cạnh.';
  let totalPayroll = 0;
  state.staff.forEach(s => { totalPayroll += s.hours * s.rate + s.allowance; });
  document.getElementById('total-payroll-badge').textContent = `Tổng quỹ lương: ${vnd(totalPayroll)}`;

  document.getElementById('staff-cards').innerHTML = state.staff.length === 0
    ? `<div class="col-span-full text-xs text-[var(--muted-foreground)]">Chưa có nhân viên. Bấm "+ Thêm nhân viên".</div>`
    : state.staff.map(s => `
    <div class="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 space-y-2.5">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-sm font-bold truncate">${esc(s.name)}</div>
          <div class="text-xs text-[var(--muted-foreground)]">${esc(s.title)} • ${vnd(s.rate)}/giờ</div>
        </div>
        <span class="shrink-0 px-2 py-0.5 rounded-full text-xs font-semibold ${s.checkInAt ? 'bg-[var(--success)]/15 text-[var(--success)]' : 'bg-[var(--muted-foreground)]/15 text-[var(--muted-foreground)]'}">
          ${s.checkInAt ? `● Đang làm (${fmtTime(s.checkInAt)})` : 'Nghỉ ca'}
        </span>
      </div>
      <div class="text-xs text-[var(--muted-foreground)]">📧 ${esc(s.email || '—')} • 📱 ${esc(s.phone || '—')}</div>
      <div class="pt-1 flex justify-end">
        <button onclick="openResetStaffModal(${Number(s.id)})" class="px-3 py-1.5 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs font-semibold hover:border-[var(--primary)]">
          🔑 Đặt lại mật khẩu
        </button>
      </div>
    </div>
  `).join('');

  document.getElementById('audit-log-list').innerHTML = state.auditLogs.map(l => `
    <div class="p-2.5 rounded-xl bg-[var(--background)] border ${l.flag === 'fraud' ? 'border-[var(--error)]/40 bg-[var(--error)]/5' : 'border-[var(--border)]'} flex flex-col sm:flex-row sm:items-center justify-between gap-2">
      <div>
        <div class="font-bold">${esc(l.staffName)} — ${esc(l.action)} (${fmtWhen(l.at)})</div>
        <div class="text-[var(--muted-foreground)]">${esc(l.note)} • Thiết bị: <span class="font-mono">${esc(l.device)}</span> • GPS: ${esc(l.gps)}</div>
      </div>
      <span class="shrink-0 self-start sm:self-center px-2.5 py-0.5 rounded-full font-bold ${l.flag === 'ok' ? 'bg-[var(--success)]/15 text-[var(--success)]' : 'bg-[var(--error)]/15 text-[var(--error)]'}">
        ${l.flag === 'ok' ? '✓ Hợp lệ' : '🚨 Nghi gian lận'}
      </span>
    </div>
  `).join('');

  document.getElementById('payroll-table-body').innerHTML = state.staff.map(s => {
    const net = s.hours * s.rate + s.allowance;
    return `
      <tr>
        <td class="py-2.5 pr-3 font-semibold">${esc(s.name)}</td>
        <td class="py-2.5 px-3 text-[var(--muted-foreground)]">${esc(s.title)}</td>
        <td class="py-2.5 px-3 text-right">${Math.round(s.hours * 10) / 10}h</td>
        <td class="py-2.5 px-3 text-right">${vnd(s.rate)}</td>
        <td class="py-2.5 px-3 text-right">${vnd(s.allowance)}</td>
        <td class="py-2.5 pl-3 text-right font-bold text-[var(--primary)]">${vnd(net)}</td>
      </tr>
    `;
  }).join('');
}

function renderAllOwner() {
  renderNav();
  renderDashboard();
  renderPOS();
  renderRecipes();
  renderInventory();
  renderStaffAdmin();
}

// Live clock for staff portal
setInterval(() => {
  const el = document.getElementById('sp-live-clock');
  if (el) {
    el.textContent = new Date(Date.now() + state.clockOffset).toLocaleTimeString('vi-VN', { timeZone: TZ, hour12: false });
  }
}, 1000);

// Init
run(refresh);
