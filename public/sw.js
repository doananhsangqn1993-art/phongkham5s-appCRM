// Service worker tối giản để cài trang quản trị lên màn hình chính như một ứng dụng.
// Không lưu dữ liệu khách vào bộ nhớ đệm: mọi yêu cầu đều đi thẳng lên máy chủ.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CRM 5S</title>' +
    '<body style="font-family:system-ui;padding:32px;text-align:center;color:#16211e;background:#f3f5f4"><h2>Mất kết nối mạng</h2><p>Kiểm tra wifi hoặc 4G rồi mở lại.</p><button onclick="location.reload()" style="font:inherit;padding:10px 20px;border:0;border-radius:10px;background:#0d6b5c;color:#fff">Thử lại</button></body>',
    { headers: { "content-type": "text/html; charset=utf-8" } })));
});
