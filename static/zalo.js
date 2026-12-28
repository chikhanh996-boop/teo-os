"use strict";
// Đăng nhập Zalo cá nhân bằng mã QR. Dùng ở trang Ứng dụng (thẻ Zalo Agent) và khi tạo bot kênh Zalo cá nhân.
const ZALO_STEP = { install: "Đang tải chương trình Zalo, lần đầu mất khoảng một phút...", wait: "Đang lấy mã QR...", join: "Đã quét, đang nối vào Tèo..." };

function zaloPanel(ready = () => {}) {
  const box = el("div", { className: "zl" });
  let was = null, busyNow = false;
  const act = action => async () => { draw(await post("zalo-me", { action })); };
  const draw = s => {
    busyNow = !!s.step;
    const now = JSON.stringify(s);
    if (now === was) return;
    was = now;
    ready(!!s.who && !s.step);
    box.replaceChildren(...[
      s.step === "qr" ? [el("img", { src: "/api/zalo-qr?" + s.n, alt: "Mã QR đăng nhập Zalo", width: 220, height: 220 }),
        el("p", {}, "Mở Zalo trên điện thoại, bấm biểu tượng quét mã QR, quét hình này rồi bấm Đăng nhập."), btn("Huỷ", act("cancel"))]
      : s.step ? [el("p", {}, ZALO_STEP[s.step]), btn("Huỷ", act("cancel"))]
      : s.who ? [el("p", {}, lkDot("ok"), "Đã đăng nhập: ", el("b", {}, s.who.name || s.who.id)),
        el("div", { className: "row" }, btn([icon("refresh-cw"), "Quét lại mã QR"], act("login")),
          btn([icon("log-out"), "Đăng xuất"], async () => { if (confirm("Đăng xuất Zalo cá nhân khỏi Tèo? Bot dùng tài khoản này sẽ dừng.")) await act("logout")(); }, "bad"))]
      : [btn([icon("log-in"), "Quét mã QR"], act("login"), "go")],
      s.note && el("p", { className: "lk-warn late" }, icon("triangle-alert", 15), s.note),
    ].flat().filter(Boolean));
  };
  // Hỏi lại khi khung còn hiện trên màn hình; đóng khung giữa chừng thì huỷ lần đăng nhập.
  const look = async first => {
    if (!first && !box.isConnected) { if (busyNow) post("zalo-me", { action: "cancel" }); return; }
    try { draw(await get("zalo-me")); } catch { /* lần sau hỏi lại */ }
    setTimeout(look, 1500);
  };
  look(true);
  return el("div", {},
    el("p", { className: "lk-risk" }, icon("triangle-alert", 15), el("span", {}, "Đây không phải cách chính thức của Zalo, tài khoản có thể bị hạn chế hoặc khoá. Nên dùng Zalo phụ. Đừng quét cùng tài khoản đang nối ở Javis, và đừng mở Zalo Web cùng lúc.")), box);
}

function zaloSheet(again) {
  const s = lkSheet([el("img", { src: "/logos/zalo-mark.png", alt: "", width: 22 }), el("b", { className: "grow" }, "Zalo cá nhân")], el("div", { className: "lk-form" },
    el("p", { className: "dim" }, "Đăng nhập xong, Tèo đọc được tin, tìm cuộc chat, xem nhóm. Muốn Tèo tự gửi tin thì chỉnh mức quyền ở thẻ kết nối. Muốn Tèo Em trả lời trong Zalo này thì vào Chatbot, tạo bot kênh Zalo cá nhân."),
    zaloPanel()));
  s.addEventListener("close", again);
}
