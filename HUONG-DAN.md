# Hướng dẫn đưa BrewOps lên mạng (gói miễn phí Cloudflare)

Bạn không cần cài gì trên máy. Làm hết trên trình duyệt, khoảng 20–30 phút.

**Từ ngữ:**
- **Worker**: "nhân viên" chạy trên máy chủ Cloudflare, nhận lệnh từ điện thoại.
- **D1**: cuốn sổ ghi chép (database) lưu tài khoản, chấm công, kho, đơn hàng.
- **SETUP_KEY**: chìa khoá riêng của chủ quán, dùng để tạo hoặc lấy lại tài khoản.

## Bước 1 — Tạo database
1. Vào https://dash.cloudflare.com (chưa có tài khoản thì đăng ký, chọn gói Free).
2. Menu trái: **Storage & databases** → **D1 SQL database** → **Create database**.
3. Tên: `brewops-db` → **Create**.
4. Copy dòng **Database ID** và gửi cho Claude để điền vào code. Mã này không phải mật khẩu.

## Bước 2 — Gộp code vào nhánh chính
Mở Pull Request trên GitHub → **Ready for review** → **Merge pull request**.
(Chỉ làm sau khi Claude đã điền Database ID.)

## Bước 3 — Đưa lên mạng
1. Cloudflare: **Workers & Pages** → **Create application** → **GitHub**.
2. Chọn repo `brewops-cafe-pos-demo`.
3. Điền:
   - Project name: `brewops` (bắt buộc đúng chữ này)
   - Build command: để trống
   - Deploy command: `npm run deploy`
   - Bỏ tick phần build cho nhánh khác (non-production branches), nếu có.
4. **Save and Deploy**. Đợi vài phút, bạn nhận link dạng `https://brewops.<tên-bạn>.workers.dev`.

## Bước 4 — Đặt SETUP_KEY
1. Mở Worker `brewops` → **Settings** → **Variables and Secrets** → **Add**.
2. Type: **Secret**. Name: `SETUP_KEY`. Value: một câu dài ít nhất 12 ký tự, tự bạn nghĩ.
3. **Deploy**. Ghi mã này ra giấy, cất kỹ. **Không gửi mã này vào chat.**

## Bước 5 — Thiết lập lần đầu
1. Mở link ở Bước 3.
2. Nhập SETUP_KEY, tên, email/SĐT, mật khẩu 8 ký tự → đăng nhập.
3. **Đứng tại quán**, mở bằng điện thoại: **Nhân sự** → **Lấy vị trí tôi đang đứng**.
4. **Nhân sự** → **+ Thêm nhân viên**.

## Tự kiểm tra (10 phút)
| Thử | Kết quả đúng |
|---|---|
| Nhân viên nhập sai PIN | Bị chặn, chủ quán thấy cảnh báo đỏ |
| Nhân viên nhập đúng PIN tại quán | Check-in thành công |
| Đứng xa quán rồi chấm công | Bị chặn |
| 2 nhân viên dùng chung 1 điện thoại | Có cảnh báo đỏ |
| Bán 1 ly ở POS | Kho tự giảm |

## Cần biết trước khi dùng thật
- **Menu và kho đang là số liệu mẫu** của bản demo. Chưa có màn hình sửa giá, đổi tên, xoá món.
- **GPS có thể bị giả** bằng app giả vị trí. PIN + thiết bị + nhật ký giúp phát hiện, không chặn được 100%.
- Ô "tôi có mặt tại quán" chỉ là lời xác nhận, **không chụp ảnh**.
- **Chưa có OTP** qua Email/SĐT. Lấy lại mật khẩu chủ quán bằng SETUP_KEY. OTP qua SMS tốn tiền.
- **Chưa có nút xoá nhân viên.** Ai nghỉ việc thì bấm "Đặt lại mật khẩu" để họ hết đăng nhập được.
- Quên check-out quá 16 giờ: ca đó tính 0 giờ, có cảnh báo, bạn tự cộng công.
- Sai mật khẩu 5 lần: khoá 15 phút. Sai PIN 5 lần: khoá 10 phút.
- Bán hàng cần có mạng.

## Giới hạn miễn phí
100.000 lượt gọi/ngày, mỗi lượt 10 ms CPU. D1: đọc 5 triệu dòng/ngày, ghi 100.000 dòng/ngày,
500 MB mỗi database. Một quán nhỏ thường dùng rất ít so với mức này.
Nguồn: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
[D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/),
[D1 limits](https://developers.cloudflare.com/d1/platform/limits/).

## Cho người làm kỹ thuật
```
npm install
echo "SETUP_KEY=local-test-setup-key" > .dev.vars
npm run dev      # http://localhost:5173
npm test         # cửa sổ khác; cần database trống (xoá thư mục .cloudflare)
```
Cấu trúc bảng nằm ở `src/schema.js`, tự tạo khi thiết lập lần đầu. Đổi cấu trúc bảng đã có dữ liệu
thì phải viết thêm lệnh `ALTER TABLE`.
