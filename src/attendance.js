import { HttpError, str } from './http.js';
import { limit, clearAttempts, safeEqual } from './auth.js';

// Việt Nam là UTC+7 quanh năm.
const VN = 7 * 3600e3;
export function startOfDay(now) {
  return Math.floor((now + VN) / 86400e3) * 86400e3 - VN;
}
export function startOfMonth(now) {
  const d = new Date(now + VN);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - VN;
}

// Ca dài hơn mức này coi như quên check-out: không tự cộng công.
const MAX_SHIFT_HOURS = 16;

export function distanceMeters(lat1, lng1, lat2, lng2) {
  const rad = (x) => (x * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

export async function punch(db, user, body, settings) {
  const now = Date.now(); // Giờ máy chủ, không nhận giờ từ điện thoại.
  const device = str(body.deviceId, 40);
  if (!/^DEV-[A-Z0-9]{6,32}$/.test(device)) throw new HttpError(400, 'Thiếu mã thiết bị.');

  const open = await db.prepare('SELECT * FROM shifts WHERE user_id = ? AND check_out_at IS NULL')
    .bind(user.id).first();
  const action = open ? 'Check-out' : 'Check-in';
  const log = (label, gps, flag, note) => db.prepare(
    'INSERT INTO attendance_logs (user_id, at, action, device, gps, flag, note) VALUES (?,?,?,?,?,?,?)')
    .bind(user.id, now, label, device, gps, flag, note);

  if (!settings.shop_lat) throw new HttpError(409, 'Chủ quán chưa cài vị trí quán nên chưa chấm công được.');

  const { lat, lng, accuracy } = body;
  if (![lat, lng, accuracy].every(Number.isFinite)) {
    throw new HttpError(400, 'Không lấy được GPS. Hãy bật định vị và cho phép trình duyệt truy cập vị trí.');
  }
  const distance = Math.round(distanceMeters(lat, lng, Number(settings.shop_lat), Number(settings.shop_lng)));
  const gps = `${distance}m (±${Math.round(accuracy)}m)`;

  // Khoá thử PIN trước khi kiểm tra bất cứ thứ gì có thể dò được.
  const key = `pin:${user.id}`;
  await limit(db, key, 5, 10 * 60e3);

  // Cho phép sai số GPS tối đa 50m.
  if (distance > Number(settings.radius_m) + Math.min(Math.max(accuracy, 0), 50)) {
    await log(`${action} (Bị chặn)`, gps, 'fraud', 'Chấm công ngoài phạm vi quán').run();
    throw new HttpError(403, `Bị chặn: bạn đang cách quán ${distance}m.`);
  }

  if (!(await safeEqual(str(body.pin, 8), settings.counter_pin))) {
    await log(`${action} (Sai PIN)`, gps, 'fraud', 'Nhập sai mã PIN quầy').run();
    throw new HttpError(403, 'Sai mã PIN quầy. Hãy hỏi lại tại quầy.');
  }

  if (body.confirmed !== true) throw new HttpError(400, 'Hãy tick xác nhận đang có mặt tại quán.');
  await clearAttempts(db, key);

  const shared = await db.prepare(
    'SELECT 1 AS x FROM attendance_logs WHERE device = ? AND user_id != ? AND at >= ? LIMIT 1')
    .bind(device, user.id, startOfDay(now)).first();
  let flag = shared ? 'fraud' : 'ok';
  let note = shared
    ? 'CẢNH BÁO: dùng chung thiết bị với nhân viên khác (nghi chấm công hộ)'
    : 'PIN đúng + GPS hợp lệ';

  if (!open) {
    // Chỉ mục one_open_shift chặn việc bấm 2 lần tạo 2 ca.
    await db.batch([
      db.prepare('INSERT INTO shifts (user_id, check_in_at) VALUES (?,?)').bind(user.id, now),
      log('Check-in', gps, flag, note),
    ]);
    return { action: 'in', flag };
  }

  let hours = Math.round(((now - open.check_in_at) / 3600e3) * 10) / 10;
  if (hours > MAX_SHIFT_HOURS) {
    note = `Ca mở ${hours}h, nghi quên check-out. Chưa cộng công, chủ quán tự tính.`;
    flag = 'fraud';
    hours = 0;
  }
  await db.batch([
    db.prepare('UPDATE shifts SET check_out_at = ?, hours = ? WHERE id = ? AND check_out_at IS NULL')
      .bind(now, hours, open.id),
    log(`Check-out (+${hours}h)`, gps, flag, note),
  ]);
  return { action: 'out', flag, hours };
}
