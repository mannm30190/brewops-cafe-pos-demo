import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.js" with { type: "cf-worker" };

// Một Worker duy nhất: phục vụ giao diện (file tĩnh) và API (/api/*), dữ liệu lưu ở D1.
export default defineConfig(({ mode }) => ({
  worker: {
    name: "phuctea",
    entrypoint,
    compatibilityDate: "2026-12-01",
    assets: { runWorkerFirst: ["/api/*"] },
    env: {
      DB: bindings.d1({ name: "phuctea-db", id: "535c513d-4618-44ec-8147-793169260c16" }),
      // SETUP_KEY trên Cloudflare được đặt tay trong Dashboard. Chỉ khai báo khi chạy thử ở máy,
      // vì khai báo lúc deploy sẽ làm lần deploy đầu tiên bị lỗi "thiếu secret".
      ...(mode === "development" ? { SETUP_KEY: bindings.secret() } : {}),
    },
  },
}));
