# Hướng dẫn chuyển đổi & khôi phục deploy (Cloudflare Workers ↔ Vercel)

Dự án đã được cấu hình **dual-target** qua biến môi trường `DEPLOY_TARGET`:
- Mặc định (`DEPLOY_TARGET` không đặt hoặc `cloudflare`): build cho **Cloudflare Workers** tại `https://lop12.com/lms/`.
- Khi `DEPLOY_TARGET=vercel`: build cho **Vercel** tại `https://lms.lop12.com`.

---

## 1. Cấu hình đang chạy mặc định: Cloudflare Workers (`lop12.com/lms/`)

- Build local kiểm tra:
  ```bash
  npm run build
  ```
- Deploy thủ công từ local (nếu cần):
  ```bash
  npm run deploy:cf
  ```
- Nếu dùng **Cloudflare Workers Builds** (auto-deploy từ GitHub):
  1. Build command: `npm run build`
  2. Kiểm tra **Routes** trên Cloudflare Dashboard: gắn route `lop12.com/lms*` cho Worker `lop12-cf` (hoặc theo cấu hình Worker route của zone `lop12.com`).
  3. Kiểm tra **Variables and Secrets** trong Cloudflare Dashboard (`Workers & Pages → lop12-cf → Settings → Variables and Secrets`) có đủ các secret:
     - `SUPABASE_SERVICE_ROLE_KEY`
     - `GEMINI_API_KEY`
     - `CLOUDINARY_API_KEY`
     - `CLOUDINARY_API_SECRET`

---

## 2. Tắt trên Vercel & giữ SEO cho `lms.lop12.com`

- `vercel.json` ở thư mục gốc đã cấu hình:
  ```json
  "ignoreCommand": "test \"$DEPLOY_TARGET\" != \"vercel\""
  ```
  Khi đẩy code lên Git, Vercel tự động bỏ qua build (không tốn build minutes và không deploy nhầm) chừng nào `DEPLOY_TARGET=vercel` chưa được bật trên Vercel Dashboard.
- Trên **Vercel Dashboard**:
  1. Vào **Project Settings → Domains**: gỡ hoặc chuyển hướng domain `lms.lop12.com` (nếu chưa muốn tắt hẳn project thì gỡ domain `lms.lop12.com` khỏi Vercel để tránh xung đột DNS).
  2. (Tùy chọn) Vào **Project Settings → General** nếu muốn tạm dừng hoàn toàn webhook Git.
- Trên **Cloudflare DNS / Redirect Rules** (nếu trước đây `lms.lop12.com` đã được Google index):
  - Tạo Redirect Rule (301 Permanent Redirect) từ `https://lms.lop12.com/*` sang `https://lop12.com/lms/$1` để giữ nguyên thứ hạng SEO khi người dùng hoặc Googlebot truy cập link cũ.

---

## 3. Khôi phục lại Vercel (`lms.lop12.com`) nhanh chóng

### Cách 1: Nhanh nhất (không cần sửa code)
1. Vào **Vercel Dashboard → Project Settings → Environment Variables**.
2. Thêm biến:
   - Key: `DEPLOY_TARGET`
   - Value: `vercel`
   - Environments: Production (và Preview nếu cần)
3. Vào **Domains** gắn lại `lms.lop12.com` (và tắt rule redirect 301 trên Cloudflare nếu có).
4. Nhấn **Redeploy** bản build gần nhất (hoặc push commit mới).
5. Kiểm tra build local trước khi đẩy:
   ```bash
   npm run build:vercel
   ```

### Cách 2: Khôi phục trực tiếp từ file backup
Nếu muốn đưa toàn bộ repo về trạng thái chỉ dùng Vercel như trước:
- Copy `deploy-backups/vercel/astro.config.vercel.mjs` đè vào `astro.config.mjs`.
- Copy `deploy-backups/vercel/vercel.active.json` đè vào `vercel.json`.
- Sửa `package.json` `"build": "astro build"`.
