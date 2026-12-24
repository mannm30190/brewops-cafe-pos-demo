export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

export async function readBody(request) {
  // Bắt buộc JSON + cùng nguồn: trang web lạ không thể giả lệnh thay bạn (CSRF).
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) {
    throw new HttpError(415, 'Yêu cầu không hợp lệ.');
  }
  const origin = request.headers.get('Origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) {
    throw new HttpError(403, 'Nguồn gửi không hợp lệ.');
  }
  const text = await request.text();
  if (text.length > 20000) throw new HttpError(413, 'Dữ liệu quá lớn.');
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Dữ liệu không đọc được.');
  }
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Dữ liệu không đọc được.');
  return body;
}

export const str = (v, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function num(v, min, max, label) {
  const n = Number(v);
  if (v === '' || v === null || !Number.isFinite(n) || n < min || n > max) {
    throw new HttpError(400, `${label} không hợp lệ.`);
  }
  return n;
}
