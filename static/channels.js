"use strict";
// Trang Kênh Admin: nối bot Telegram, Zalo để chủ máy nhắn cho Tèo và chọn ai được nhắn. Bố cục theo Javis OS.
// Dùng chung tiện ích trong app.js, check trong crew.js, icon và goPage trong shell.js.
// Các hàm lk* ở đầu file dùng chung cho cả connect.js và customers.js.
Object.assign(state, { chanTab: "" });
const GUIDE = {
  telegram: ["Trong Telegram, tìm @BotFather (có dấu tick xanh), bấm Start.", "Gửi /newbot, đặt tên hiển thị, rồi đặt tên người dùng kết thúc bằng bot, ví dụ teo_cua_toi_bot.",
    "BotFather gửi lại một dòng dạng 123456789:ABCdef... Chép nguyên dòng đó, dán vào ô dưới."],
  zalo: ["Trong Zalo, tìm Official Account tên Zalo Bot Manager, mở khung chat.", "Chọn Tạo bot. Tên bot phải bắt đầu bằng chữ Bot, ví dụ Bot Tèo.",
    "Zalo nhắn lại token dạng 123456789:abc-xyz. Chép nguyên dòng đó, dán vào ô dưới."],
};
const CHAN_ICON = { telegram: "send", zalo: "message-circle", messenger: "messages-square" };
// Trạng thái bot đang chạy: [lớp màu của chấm và pill, chữ].
const LIGHT = { on: ["ok", "Đang nhận tin"], starting: ["wait", "Đang khởi động"], error: ["bad", "Có lỗi"], off: ["", "Đang tắt"] };

// ---------- Khối dùng chung của ba trang nhóm Kết nối ----------
function lkDot(kind, title = "") { return el("i", { className: "lk-dot " + kind, title }); }
function lkPill(kind, text) { return el("span", { className: "lk-pill " + kind }, text); }
function lkHead(text, more) { return el("h3", { className: "lk-h" }, "◆ " + text, more && el("span", {}, more)); }
function lkAva(name) { return el("span", { className: "lk-ava" }, (name || "").trim().charAt(0).toUpperCase() || "?"); }
function lkSteps(list, draw = t => t) { return el("ol", { className: "lk-steps" }, list.map(t => el("li", {}, draw(t)))); }
function lkBlank(pic, title, ...kids) { return el("div", { className: "lk-blank" }, icon(pic, 34), title && el("b", {}, title), ...kids); }
// Hộp thoại nổi, dùng thẻ dialog của trình duyệt (có nền mờ, phím Esc đóng). Gắn vào main nên vẽ lại trang là tự mất.
function lkSheet(title, ...body) {
  const sheet = el("dialog", { className: "lk-sheet" }, el("div", { className: "lk-sheet-head" }, title, btn(icon("x", 18), () => sheet.close(), "sq", "Đóng")), el("div", { className: "lk-sheet-body" }, ...body));
  sheet.addEventListener("close", () => sheet.remove());
  main.append(sheet);
  sheet.showModal();
  return sheet;
}

// ---------- Kênh Admin ----------
const chanState = c => c.token ? LIGHT[c.state] : ["", "Chưa cài đặt"];
const botHandle = c => c.bot ? (c.id === "telegram" ? "@" : "") + c.bot : "";

// quiet = lượt tự làm mới: số liệu không đổi thì giữ nguyên trang, khỏi giật.
async function viewChannels(quiet) {
  clearTimeout(viewChannels.timer);
  const list = await get("channels"), mark = JSON.stringify(list);
  if (state.view !== "channels") return;
  // Tự vẽ lại để thấy bot chạy và người mới nhắn tới, trừ lúc đang dán token dở.
  const again = () => {
    if (state.view !== "channels") return;
    const typing = [...main.querySelectorAll("input[type=password]")].some(i => i.value || i === document.activeElement);
    typing ? viewChannels.timer = setTimeout(again, 4000) : viewChannels(true).catch(() => { viewChannels.timer = setTimeout(again, 4000); });
  };
  viewChannels.timer = setTimeout(again, 4000);
  if (quiet === true && mark === viewChannels.mark && main.querySelector(".lk-chan")) return;
  viewChannels.mark = mark;
  // Lần đầu mở kênh đang chạy hoặc đang lỗi, không có thì Telegram.
  const cur = list.find(c => c.id === state.chanTab) || list.find(c => c.token && c.state !== "off") || list[0];
  state.chanTab = cur.id;
  main.replaceChildren(el("div", { className: "lk-chan" },
    el("p", { className: "lk-intro" }, "Nơi bạn nhắn cho Tèo từ Telegram hoặc Zalo như nhắn cho một người, đủ quyền như ngồi trước máy. Máy tính phải đang bật. Bot trả lời khách hàng nằm ở trang khác: ",
      btn("Chatbot", () => goPage("customers", 1), "link"), "."),
    el("div", { className: "lk-tabs" }, list.map(c => el("button", { type: "button", className: c === cur ? "on" : "", ariaCurrent: c === cur ? "page" : null, onclick: () => { state.chanTab = c.id; viewChannels(); } },
      icon(CHAN_ICON[c.id], 18), c.name, lkDot(chanState(c)[0], chanState(c)[1])))),
    channelCard(cur),
    !LOCAL && el("p", { className: "dim" }, "Token và người được nhắn chỉ đổi được khi ngồi trước máy tính.")));
}

// Một câu nói kênh đang thế nào và việc cần làm tiếp.
function channelLine(c, allowed) {
  const at = botHandle(c) && ` (${botHandle(c)})`;
  if (!c.token) return [icon("circle", 14), "Chưa kết nối. Làm bước 1 bên dưới rồi bấm Lưu và bật kênh."];
  if (c.state === "on") return [lkDot("ok"), `Đang nhận tin${at}, ${allowed ? allowed + " người được nhắn" : "chưa cho phép ai"}.`];
  if (c.state === "starting") return [icon("loader", 14), `Đang khởi động${at}...`];
  if (c.state === "error") return [lkDot("bad"), "Kênh đang lỗi, xem dòng dưới."];
  return [icon("circle", 14), c.on ? "Kênh vừa bật, đang chờ khởi động." : "Đã có token nhưng kênh đang tắt. Gạt công tắc để bật."];
}

function channelCard(c) {
  const again = () => viewChannels();
  const save = body => post("channel", { channel: c.id, ...body });
  const waiting = c.people.filter(p => !p.allowed), allowed = c.people.filter(p => p.allowed);
  const [kind, pill] = chanState(c);
  const token = el("input", { type: "password", autocomplete: "off", ariaLabel: "Token bot " + c.name, placeholder: c.token ? "Đã lưu. Để trống nếu không đổi" : "Dán token bot vào đây" });
  const go = el("button", { className: "go" }, c.on ? "Lưu thay đổi" : "Lưu và bật kênh");
  const power = check("Bật kênh", c.on, async on => { try { await save({ on: !!on }); } finally { again(); } });
  power.box.disabled = !c.token;
  power.title = c.token ? "Bật hoặc tắt kênh này ngay, không cần bấm Lưu" : "Dán token ở bước 1 rồi bấm Lưu và bật kênh";
  const who = !c.token ? [el("p", { className: "lk-hint" }, "Lưu token xong thì nhắn cho bot một câu. Tên bạn sẽ hiện ở đây kèm mã, bấm Cho phép là xong.")] : [
    waiting.length > 0 && el("p", { className: "lk-hint" }, "Đang chờ bạn cho phép. Chỉ bấm khi mã giống mã bot vừa nhắn cho bạn:"), ...waiting.map(p => personRow(p, again)),
    allowed.length > 0 && el("p", { className: "lk-hint" }, "Được nhắn với Tèo. Người ở đây đọc được trí nhớ, ghi chú, file trong thư mục làm việc và dịch vụ bạn đã kết nối:"), ...allowed.map(p => personRow(p, again)),
    !c.people.length && el("p", { className: "lk-hint" }, c.state === "on" ? `Còn một bước: mở ${c.name} trên điện thoại, tìm bot${botHandle(c) && " " + botHandle(c)}, nhắn một câu bất kỳ. Tên và mã của bạn sẽ hiện ở đây.` : "Bật kênh rồi nhắn cho bot một câu để ghép nối.")];
  return el("form", { className: "card lk-card", onsubmit: async e => {
    e.preventDefault();
    const fresh = token.value.trim();
    if (!fresh && (!c.token || c.on)) return toast(c.token ? "Chưa có gì để lưu. Muốn đổi bot thì dán token mới." : "Còn thiếu: Bot token.");
    await busy(go, "Đang kiểm tra...", () => save({ ...(fresh && { token: fresh }), on: true }));
    token.value = "";
    again();
  } },
    el("div", { className: "lk-cardhead" },
      el("div", { className: "lk-title" }, icon(CHAN_ICON[c.id], 26), el("b", {}, c.name), botHandle(c) && el("small", {}, botHandle(c)), lkPill(kind, pill)), LOCAL && power),
    el("div", { className: "lk-status", role: "status" }, el("div", {}, ...channelLine(c, allowed.length)), c.note && el("div", { className: "late" }, icon("triangle-alert", 14), c.note)),
    el("div", { className: "lk-step" }, el("h4", {}, el("span", { className: "lk-num" }, "1"), "Kết nối bot"),
      el("details", { className: "lk-guide", open: !c.token }, el("summary", {}, "Cách lấy token"), el("ol", {}, GUIDE[c.id].map(t => el("li", {}, t)))),
      LOCAL && field(["Bot token", c.token && el("span", { className: "lk-saved" }, icon("check", 12), "đã lưu")], token)),
    el("div", { className: "lk-step" }, el("h4", {}, el("span", { className: "lk-num" }, "2"), "Ai được dùng"), ...who),
    LOCAL && el("div", { className: "lk-foot" },
      c.token && btn("Gỡ token", async () => { if (confirm(`Gỡ bot ${c.name} khỏi Tèo?`)) { await save({ token: "", on: false }); again(); } }, "bad"),
      el("span", { className: "grow" }),
      allowed.length > 0 && c.on && btn("Gửi test", async () => { await post("channel-test", { channel: c.id }); toast("Đã gửi, xem điện thoại nhé"); }),
      go));
}

function personRow(p, again) {
  const act = body => async () => { await post("person", { id: p.id, ...body }); again(); };
  return el("div", { className: "lk-person" }, lkAva(p.name), el("div", { className: "grow" }, p.name || "Không tên", !p.allowed && el("span", { className: "lk-code" }, "mã " + p.code)),
    LOCAL && (p.allowed ? check("Nhận mọi thông báo", p.alerts, on => act({ alerts: on })()) : btn("Cho phép", act({ allow: true }), "go")),
    LOCAL && btn(p.allowed ? "Gỡ" : "Bỏ qua", act({ remove: true }), "bad"));
}

VIEWS.channels = viewChannels;
