"use strict";
// Thông báo đẩy chỉ là tiếng gõ cửa không nội dung, nên phải về hỏi Tèo xem có tin gì.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => e.waitUntil((async () => {
  let m;
  try {
    const r = await fetch("/api/inbox?read=0");
    m = r.ok && (await r.json()).at(-1);
  } catch { /* máy tính vừa tắt hoặc Tailscale chưa bật: vẫn báo chung bên dưới */ }
  await self.registration.showNotification(m ? m.title : "Tèo có tin mới", {
    body: m ? m.body.slice(0, 200) : "Mở Tèo để xem. Nếu không vào được, kiểm tra Tailscale đang bật.", icon: "/icon-192.png", tag: m ? "tin-" + m.id : "teo" });
})()));
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window" });
    if (!open) return self.clients.openWindow("/#inbox");
    open.postMessage("inbox");
    return open.focus();
  })());
});
