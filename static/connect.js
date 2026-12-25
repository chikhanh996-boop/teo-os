"use strict";
// Trang Ứng dụng: nối dịch vụ ngoài và chọn mức quyền. Bố cục theo Javis OS: hai tab pill, thẻ kết nối, lưới dịch vụ.
// Dùng chung tiện ích trong app.js, check trong crew.js, icon trong shell.js, các hàm lk* trong channels.js.
Object.assign(state, { appTab: "have" });
const LEVEL_HELP = { read: "Chỉ xem, không đổi được gì.", draft: "Xem và tạo mới, ví dụ thư nháp hay trang mới. Không gửi, sửa, xoá.", full: "Gửi, sửa, xoá thật khi bạn nhờ, không hỏi lại." };
const APP_ICON = { google: "mail", notion: "notebook", canva: "palette", composio: "puzzle", shopify: "package", pancake: "layers", meta: "chart-column", tiktok: "trending-up", other: "plug", program: "terminal" };
// Nhóm trong tab Kết nối sẵn có, chia theo cách nối của dịch vụ (kind do máy chủ trả về).
const APP_GROUPS = [["Ứng dụng làm việc", ["oauth", "key"]], ["Bán hàng và quảng cáo, chỉ xem số liệu", ["rest"]], ["Tự nối máy chủ MCP", ["any", "stdio"]]];
const appIcon = (id, size) => el("span", { className: "lk-ico" }, icon(APP_ICON[id] || "plug", size));

async function viewConnect() {
  const data = await get("connections");
  if (state.view !== "connect") return;
  const again = () => viewConnect();
  const more = () => { state.appTab = "more"; return again(); };
  const pill = (id, text) => el("button", { type: "button", className: state.appTab === id ? "on" : "", ariaPressed: String(state.appTab === id), onclick: () => { state.appTab = id; again(); } }, text);
  main.replaceChildren(el("div", { className: "lk-pills" }, pill("have", "Đã kết nối"), pill("more", "Kết nối sẵn có")),
    ...(state.appTab === "more" ? appsMore(data, again) : appsHave(data, again, more)));
}

// Tab Đã kết nối: mỗi kết nối một thẻ, kèm mức quyền.
function appsHave(data, again, more) {
  const have = data.connections;
  return [
    el("p", { className: "lk-note" }, icon("shield", 16), el("span", {}, "Tèo chỉ làm trong mức quyền bạn chọn cho từng kết nối, kết nối mới luôn ở mức Chỉ đọc. Khoá và phiên đăng nhập được mã hoá, cất trên máy này. Phần dữ liệu liên quan tới câu bạn hỏi sẽ được gửi cho bộ não AI đang dùng.")),
    lkHead("Đã kết nối", have.length > 0 && have.length + " kết nối"),
    el("div", { className: "lk-list" }, have.length ? have.map(c => connectionCard(c, data, again))
      : el("div", { className: "card" }, lkBlank("plug", "Chưa nối dịch vụ nào", "Nối Gmail, Notion, cửa hàng hay tài khoản quảng cáo để Tèo đọc số liệu và làm việc giúp bạn.", btn([icon("plus"), LOCAL ? "Xem kết nối sẵn có" : "Xem dịch vụ nối được"], more, "go")))),
    LOCAL ? have.length > 0 && el("div", { className: "lk-next" }, el("span", { className: "grow" }, "Cần thêm dịch vụ khác, hoặc thêm một tài khoản nữa của dịch vụ đã nối?"), btn([icon("plus"), "Thêm kết nối"], more, "lk-soft"))
      : el("p", { className: "dim" }, "Kết nối chỉ thêm và đổi được khi ngồi trước máy tính.")];
}

// Tab Kết nối sẵn có: lưới thẻ dịch vụ, bấm thẻ mở hướng dẫn và ô nhập.
function appsMore(data, again) {
  const count = id => data.connections.filter(c => c.service === id).length;
  const card = s => el("div", { className: "lk-app", onclick: LOCAL ? () => serviceSheet(s, data, again) : null },
    el("div", { className: "lk-top" }, appIcon(s.id, 18), el("div", { className: "lk-name grow" }, s.name), count(s.id) > 0 && lkPill("ok", "Đã nối " + count(s.id))),
    el("div", { className: "lk-desc" }, s.about),
    LOCAL && btn("Kết nối", null, "lk-soft"));
  return [el("p", { className: "lk-intro" }, LOCAL ? "Bấm một thẻ để xem cách nối. Mỗi dịch vụ nối được nhiều tài khoản, kết nối mới luôn ở mức Chỉ đọc." : "Kết nối chỉ thêm và đổi được khi ngồi trước máy tính."),
    ...APP_GROUPS.flatMap(([name, kinds]) => {
      const list = data.services.filter(s => kinds.includes(s.kind));
      return list.length ? [lkHead(name), el("div", { className: "lk-grid" }, list.map(card))] : [];
    })];
}

function openLogin(url, card, again) {
  window.open(url, "_blank", "noopener");
  card.querySelector(".lk-login")?.remove();
  card.append(el("p", { className: "row lk-login" }, el("a", { href: url, target: "_blank", rel: "noopener", className: "grow" }, "Trang đăng nhập chưa mở? Bấm vào đây"), btn("Tôi đăng nhập xong", again, "go")));
}

function connectionCard(c, data, again) {
  const service = data.services.find(s => s.id === c.service), rest = service.kind === "rest", level = rest ? "read" : c.level;
  const act = (action, value) => post("connection", { id: c.id, action, value });
  const setLevel = async value => {
    if (value === c.level) return;
    if (value === "full" && !confirm(`Cho Tèo gửi, sửa và xoá thật trong ${c.name}? Việc đã làm có thể không lấy lại được.`)) return;
    try { await act("level", value); } finally { again(); }
  };
  const seg = el("div", { className: "seg", role: "group", ariaLabel: "Mức quyền của " + c.name }, Object.entries(data.levels).map(([id, text]) =>
    el("button", { type: "button", className: id === c.level ? "on" : "", ariaPressed: String(id === c.level), title: LEVEL_HELP[id], onclick: () => setLevel(id) }, text)));
  const test = btn([icon("refresh-cw"), "Kiểm tra"], () => busy(test, "Đang thử...", async () => { try { await act("test"); toast(c.name + " vẫn chạy tốt"); } finally { again(); } }));
  const login = btn([icon("log-in"), c.ready ? "Đăng nhập lại" : "Đăng nhập"], () => busy(login, "Đang mở...", async () => openLogin((await act("login")).url, card, again)), c.ready && !c.note ? "" : "go");
  const power = check("", c.active, async on => { try { await act("active", !!on); } finally { again(); } });
  power.box.ariaLabel = "Bật kết nối " + c.name;
  power.title = c.active ? "Tắt kết nối này" : "Bật kết nối này";
  const [kind, text] = c.note ? ["bad", "Chưa dùng được"] : c.active ? ["ok", "Đang bật"] : ["off", "Đang tắt"];
  const card = el("div", { className: "card lk-conn" + (c.active ? "" : " off") },
    el("div", { className: "lk-top" }, appIcon(c.service, 20),
      el("div", { className: "grow" }, el("div", { className: "lk-name" }, c.name, c.name !== service.name && el("span", { className: "tag" }, service.name)),
        el("div", { className: "lk-stat" }, lkDot(kind), text + (c.count ? ` · ${c.count} công cụ` : ""))),
      LOCAL && power),
    c.note && el("p", { className: "lk-warn late" }, icon("triangle-alert", 15), c.note),
    el("div", { className: "lk-perm" }, el("span", { className: "lk-label" }, "Mức quyền"), LOCAL && !rest ? seg : lkPill("", data.levels[level]), el("span", { className: "dim" }, LEVEL_HELP[level])),
    LOCAL && el("div", { className: "lk-acts" }, c.ready && test, c.oauth && login, el("span", { className: "grow" }),
      btn([icon("trash-2"), "Gỡ"], async () => { if (confirm(`Gỡ ${c.name} khỏi Tèo? Dữ liệu bên dịch vụ vẫn còn.`)) { await act("delete"); again(); } }, "bad")));
  return card;
}

// Hộp thoại của một dịch vụ: các bước làm, ô nhập, nút Kết nối.
function serviceSheet(s, data, again) {
  const inputs = (s.fields || []).map(f => [f, el("input", { type: f.secret ? "password" : "text", autocomplete: "off", required: !f.optional, placeholder: f.hint || "" })]);
  const name = el("input", { placeholder: s.name, maxLength: 60 });
  const go = el("button", { className: "go" }, "Kết nối");
  let made = false;
  const step = t => {
    const [text, label, url] = Array.isArray(t) ? t : [t];
    const [before, after] = text.split("{redirect}");
    return [before, ...(after === undefined ? [] : [el("code", {}, data.redirect), btn([icon("copy", 13), "Chép"], async () => { await navigator.clipboard.writeText(data.redirect); toast("Đã chép"); }, "lk-mini"), after]),
      url && el("a", { href: url, target: "_blank", rel: "noopener" }, label, icon("external-link", 13))];
  };
  const form = el("form", { className: "lk-form", onsubmit: async e => {
    e.preventDefault();
    const fields = Object.fromEntries(inputs.map(([f, i]) => [f.key, i.value]));
    const r = await busy(go, "Đang kết nối...", () => post("connect", { service: s.id, name: name.value, fields }));
    inputs.forEach(([, i]) => { i.value = ""; });
    made = true;
    state.appTab = "have";
    if (r.url) { go.disabled = true; openLogin(r.url, form, again); } else { toast("Đã nối " + s.name); again(); }
  } },
    el("p", { className: "dim" }, s.about),
    (s.steps || []).length > 0 && lkSteps(s.steps, step),
    inputs.map(([f, i]) => field(f.label, i)), field("Đặt tên (khi có nhiều tài khoản)", name),
    s.warn && el("p", { className: "lk-risk" }, icon("triangle-alert", 15), el("span", {}, s.warn)),
    el("div", { className: "lk-foot" }, btn("Huỷ", () => sheet.close()), go));
  const sheet = lkSheet([appIcon(s.id, 18), el("b", { className: "grow" }, s.name)], form);
  // Đóng giữa chừng lúc đang chờ đăng nhập: vẽ lại để thấy kết nối vừa tạo.
  sheet.addEventListener("close", () => made && again());
}

VIEWS.connect = viewConnect;
