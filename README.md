# Gói Bàn Giao Dự Án: BrewOps — Web App POS & Chấm Công Quán Cafe

Tài liệu này đóng gói toàn bộ yêu cầu, bản demo đã kiểm thử và prompt khởi tạo để bạn mang sang dự án/phiên chat mới phát triển tiếp (nối database Cloudflare D1 và đưa lên mạng miễn phí).

---

## 1. File đính kèm trong gói
- **Bản giao diện Demo hoàn chỉnh (đã test 0 lỗi):** [cafe_pos_demo.html](file:///home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/5ce17af5-6885-47bd-bd17-cca92afa1993/cafe_pos_demo.html)
- **File nén đóng gói sẵn (gồm `index.html` + tài liệu):** `/home/antigravity/cafe_pos_package.zip`

---

## 2. Đặc tả hệ thống đã chốt
1. **Đăng nhập & Bảo mật:**
   - Chọn đăng nhập bằng **Email** hoặc **Số điện thoại**.
   - **Mật khẩu bắt buộc đúng 8 ký tự** (validate cả phía giao diện lẫn backend).
   - **Chủ quán:** Có luồng Quên mật khẩu qua OTP (Email/SĐT) để tự đặt lại mật khẩu 8 ký tự mới.
   - **Nhân viên:** Không tự đổi/khôi phục mật khẩu; Chủ quán đặt lại mật khẩu 8 ký tự giúp trong mục Quản lý Nhân sự.
2. **Phân quyền giao diện:**
   - **Nhân viên:** Chỉ hiển thị màn hình **Chấm công** (Check-in / Check-out, lịch sử ca của riêng mình). Ẩn toàn bộ doanh thu, POS, kho, công thức, bảng lương người khác.
   - **Chủ quán:** Đầy đủ 5 phân hệ (Tổng quan, POS Bán hàng, Công thức & Giá Cost, Kho & Cảnh báo tự động, Nhân sự & Lương & Nhật ký chống gian lận).
3. **Chống nhân viên gian lận chấm công:**
   - Bắt buộc **Mã PIN quầy** (Chủ quán đổi được theo ngày/ca).
   - Kiểm tra **Vị trí GPS** trong bán kính quán.
   - **Khóa/nhận diện thiết bị:** Gắn cờ cảnh báo đỏ nếu 2 nhân viên chấm công trên cùng 1 thiết bị.
   - Giờ chấm công lấy theo đồng hồ máy chủ (Server timestamp), không cho sửa tay.
4. **Hạ tầng chạy miễn phí (0đ/tháng) trên Cloudflare:**
   - Frontend: **Cloudflare Pages** (Free)
   - Backend API: **Cloudflare Workers** (Free: 100.000 requests/ngày)
   - Database: **Cloudflare D1** (Free: 5 triệu lượt đọc/ngày, 100.000 lượt ghi/ngày, 5 GB lưu trữ)

---

## 3. Prompt Copy-Paste để mang sang Dự án / Phiên chat mới

```text
Tôi muốn tiếp tục xây dựng Web App POS & Chấm công chống gian lận cho quán cafe (chạy miễn phí 0đ/tháng trên Cloudflare Pages + Workers + D1). Tôi không biết code, hãy hướng dẫn và làm trọn gói giúp tôi.

Tóm tắt những gì đã chốt ở bản Demo trước:
1. Đăng nhập bằng Email hoặc Số điện thoại, mật khẩu bắt buộc đúng 8 ký tự.
2. Quên mật khẩu: Chủ quán tự lấy lại qua OTP; Nhân viên không tự đổi mà Chủ quán đặt lại mật khẩu 8 ký tự giúp.
3. Phân quyền: Giao diện Nhân viên CHỈ có chức năng Chấm công; Giao diện Chủ quán có đủ Tổng quan, POS bán hàng (tự trừ kho theo công thức), Công thức & Giá Cost, Kho & Cảnh báo tự động hết nguyên liệu, Nhân sự & Bảng lương.
4. Chống nhân viên gian lận chấm công: Mã PIN quầy (Chủ quán đổi được), kiểm tra GPS tại quán, phát hiện dùng chung thiết bị chấm công hộ, giờ lấy theo server không cho sửa tay, lưu Nhật ký kiểm toán (Audit Log).

Nhiệm vụ tiếp theo ở dự án này:
1. Thiết kế cấu trúc Database trên Cloudflare D1 (SQLite) cho toàn bộ bảng: users, attendance_logs, ingredients, menu_items, recipes, orders.
2. Xây dựng Backend API bằng Cloudflare Workers (có xác thực phiên đăng nhập, mã hóa mật khẩu, kiểm tra quyền Owner/Staff và chống gian lận phía server).
3. Kết nối giao diện Demo hiện có với API thật và hướng dẫn tôi từng bước đưa lên Cloudflare chạy miễn phí.
```
